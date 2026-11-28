import "server-only";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { limits } from "@/lib/config";
import { AppError, notFound } from "@/lib/errors";
import { previewMode, servingHeaders } from "@/lib/mime";
import { hashToken, newToken } from "@/lib/tokens";
import { presignGet, readRange } from "@/lib/storage";
import { rateLimit } from "@/lib/rate-limit";
import { fileAccess, requireRole } from "@/lib/drive/access";
import type { File, PublicLink } from "@/generated/prisma/client";

/**
 * Public links: anyone with the URL can open one file, optionally only until a
 * date, only with a password, or only a set number of times. The token is shown
 * once; only its SHA-256 hash is stored, and the password only as a bcrypt hash.
 */

export async function createLink(
  actorId: string,
  input: { fileId: string; expiresInDays: number; password: string | null; maxDownloads: number },
): Promise<{ link: PublicLink; token: string }> {
  const { file, role } = await fileAccess(actorId, input.fileId);
  requireRole(role, "OWNER", "create public links");
  const token = newToken();
  const link = await db.publicLink.create({
    data: {
      fileId: file.id,
      ownerId: file.ownerId,
      tokenHash: hashToken(token),
      passwordHash: input.password ? await bcrypt.hash(input.password, 12) : null,
      expiresAt: input.expiresInDays > 0 ? new Date(Date.now() + input.expiresInDays * 86_400_000) : null,
      maxDownloads: input.maxDownloads > 0 ? input.maxDownloads : null,
    },
  });
  return { link, token };
}

export async function listLinks(actorId: string, fileId: string) {
  const { file, role } = await fileAccess(actorId, fileId);
  requireRole(role, "OWNER", "manage public links");
  return db.publicLink.findMany({ where: { fileId: file.id }, orderBy: { createdAt: "desc" } });
}

export async function revokeLink(actorId: string, linkId: string): Promise<void> {
  const link = await db.publicLink.findUnique({ where: { id: linkId } });
  if (!link || link.ownerId !== actorId) throw notFound("link");
  if (!link.revokedAt) await db.publicLink.update({ where: { id: link.id }, data: { revokedAt: new Date() } });
}

export type LinkState = "active" | "expired" | "revoked" | "used up";

export function linkState(link: PublicLink, now = new Date()): LinkState {
  if (link.revokedAt) return "revoked";
  if (link.expiresAt && link.expiresAt <= now) return "expired";
  if (link.maxDownloads !== null && link.downloadCount >= link.maxDownloads) return "used up";
  return "active";
}

export type ResolvedLink = {
  link: PublicLink;
  file: File;
  needsPassword: boolean;
  /** Previews are only offered when downloads aren't counted. */
  previewAllowed: boolean;
};

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/** The link and file behind a token, or null for unknown, revoked, expired or used-up links. */
export async function resolveLink(token: string): Promise<ResolvedLink | null> {
  if (!TOKEN_RE.test(token)) return null;
  const link = await db.publicLink.findUnique({ where: { tokenHash: hashToken(token) }, include: { file: true } });
  if (!link || linkState(link) !== "active" || link.file.trashedAt || !link.file.currentVersionId) return null;
  const { file, ...rest } = link;
  return { link: rest, file, needsPassword: rest.passwordHash !== null, previewAllowed: rest.maxDownloads === null };
}

async function requireActive(token: string): Promise<ResolvedLink> {
  const resolved = await resolveLink(token);
  if (!resolved) throw new AppError(404, "This link doesn't exist or is no longer available.");
  return resolved;
}

export const UNLOCK_HOURS = 12;

/**
 * Checks a link's password. Rate limited per visitor and per link, so a password
 * can't be guessed by brute force. Returns a token to keep in a cookie.
 */
export async function unlockLink(token: string, password: string, clientKey: string): Promise<string> {
  const { link } = await requireActive(token);
  if (!link.passwordHash) throw new AppError(400, "This link has no password.");
  const okVisitor = await rateLimit(`link-pw:${link.id}:${clientKey}`, 8, 900);
  const okLink = await rateLimit(`link-pw:${link.id}`, 40, 3600);
  if (!okVisitor || !okLink) throw new AppError(429, "Too many wrong passwords. Wait 15 minutes and try again.");
  if (!(await bcrypt.compare(password, link.passwordHash))) throw new AppError(401, "That password isn't right.");
  const unlock = newToken();
  await db.linkUnlock.create({
    data: { linkId: link.id, tokenHash: hashToken(unlock), expiresAt: new Date(Date.now() + UNLOCK_HOURS * 3_600_000) },
  });
  return unlock;
}

export async function isUnlocked(link: PublicLink, unlockToken: string | undefined): Promise<boolean> {
  if (!link.passwordHash) return true;
  if (!unlockToken || !TOKEN_RE.test(unlockToken)) return false;
  const row = await db.linkUnlock.findUnique({ where: { tokenHash: hashToken(unlockToken) } });
  return !!row && row.linkId === link.id && row.expiresAt > new Date();
}

async function openable(token: string, unlockToken: string | undefined): Promise<ResolvedLink> {
  const resolved = await requireActive(token);
  if (!(await isUnlocked(resolved.link, unlockToken))) throw new AppError(401, "Enter the link's password first.");
  return resolved;
}

/**
 * Counts one download and returns a presigned URL for it. The count, expiry and
 * revocation are checked in the same UPDATE, so a 3-download link gives exactly 3.
 */
export async function redeemDownload(token: string, unlockToken: string | undefined): Promise<string> {
  const { link, file } = await openable(token, unlockToken);
  const counted = await db.$queryRaw<{ id: string }[]>`
    UPDATE "PublicLink" SET "downloadCount" = "downloadCount" + 1, "lastAccessedAt" = now()
    WHERE id = ${link.id} AND "revokedAt" IS NULL
      AND ("expiresAt" IS NULL OR "expiresAt" > now())
      AND ("maxDownloads" IS NULL OR "downloadCount" < "maxDownloads")
    RETURNING id`;
  if (counted.length === 0) throw new AppError(404, "This link doesn't exist or is no longer available.");
  const version = await db.fileVersion.findUniqueOrThrow({ where: { id: file.currentVersionId! } });
  return presignGet(version.storageKey, { ...servingHeaders(version.mimeType, file.name, false), expiresIn: limits.downloadUrlSeconds });
}

/** An inline preview URL, for links without a download limit. */
export async function linkPreviewUrl(token: string, unlockToken: string | undefined): Promise<string> {
  const { file, previewAllowed } = await openable(token, unlockToken);
  if (!previewAllowed) throw new AppError(403, "Previews are off for links with a download limit.");
  const version = await db.fileVersion.findUniqueOrThrow({ where: { id: file.currentVersionId! } });
  return presignGet(version.storageKey, { ...servingHeaders(version.mimeType, file.name, true), expiresIn: limits.previewUrlSeconds });
}

export async function linkTextPreview(token: string, unlockToken: string | undefined) {
  const { file, previewAllowed } = await openable(token, unlockToken);
  if (!previewAllowed) throw new AppError(403, "Previews are off for links with a download limit.");
  const version = await db.fileVersion.findUniqueOrThrow({ where: { id: file.currentVersionId! } });
  if (previewMode(version.mimeType) !== "text") throw new AppError(400, "This file has no text preview.");
  const size = Number(version.sizeBytes);
  if (size === 0) return { text: "", truncated: false };
  const bytes = await readRange(version.storageKey, 0, Math.min(size, limits.textPreviewBytes) - 1);
  return { text: new TextDecoder().decode(bytes), truncated: size > limits.textPreviewBytes };
}

/** For the owner: verifies a file belongs to them before showing link details. */
export async function ownedFile(actorId: string, fileId: string) {
  const { file, role } = await fileAccess(actorId, fileId);
  requireRole(role, "OWNER", "manage public links");
  return file;
}
