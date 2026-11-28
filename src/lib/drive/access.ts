import "server-only";
import { db } from "@/lib/db";
import { forbidden, notFound } from "@/lib/errors";
import type { File, Folder } from "@/generated/prisma/client";

/**
 * Permission resolution. Every drive operation starts here: the caller gets the
 * item plus their role on it, or a 404 if the item doesn't exist, is someone
 * else's and not shared with them, or is in the trash.
 *
 * Roles: OWNER (everything), EDITOR (add, rename, move and trash inside what was
 * shared), VIEWER (open, preview and download). A share on a folder covers every
 * file and folder below it; the strongest applicable share wins.
 */

export type Role = "OWNER" | "EDITOR" | "VIEWER";
const RANK: Record<Role, number> = { VIEWER: 1, EDITOR: 2, OWNER: 3 };

export function atLeast(role: Role, min: Role): boolean {
  return RANK[role] >= RANK[min];
}

const strongest = (roles: (string | null)[]): Role | null => {
  let best: Role | null = null;
  for (const r of roles) {
    if (r === "VIEWER" || r === "EDITOR") if (!best || RANK[r] > RANK[best]) best = r;
  }
  return best;
};

export type ChainLink = { id: string; name: string; shareRole: "VIEWER" | "EDITOR" | null };

/**
 * The folder and its ancestors, root first, each with the share role (if any) this
 * user holds on it. One recursive query.
 */
export async function folderChain(folderId: string, userId: string): Promise<ChainLink[]> {
  const rows = await db.$queryRaw<{ id: string; name: string; depth: number; role: string | null }[]>`
    WITH RECURSIVE chain AS (
      SELECT f.id, f."parentId", f.name, 0 AS depth FROM "Folder" f WHERE f.id = ${folderId}
      UNION ALL
      SELECT p.id, p."parentId", p.name, c.depth + 1 FROM "Folder" p JOIN chain c ON p.id = c."parentId"
      WHERE c.depth < 1000
    )
    SELECT c.id, c.name, c.depth, s.role::text AS role
    FROM chain c
    LEFT JOIN "Share" s ON s."folderId" = c.id AND s."granteeId" = ${userId}
    ORDER BY c.depth DESC`;
  return rows.map((r) => ({ id: r.id, name: r.name, shareRole: (r.role as ChainLink["shareRole"]) ?? null }));
}

export type FolderAccess = { folder: Folder; role: Role; chain: ChainLink[] };
export type FileAccess = { file: File; role: Role; chain: ChainLink[] };

/** A folder the user may see, with their role. Throws 404 otherwise. */
export async function folderAccess(userId: string, folderId: string, opts: { includeTrashed?: boolean } = {}): Promise<FolderAccess> {
  const folder = await db.folder.findUnique({ where: { id: folderId } });
  if (!folder) throw notFound("folder");
  const isOwner = folder.ownerId === userId;
  if (folder.trashedAt && !(isOwner && opts.includeTrashed)) throw notFound("folder");
  const chain = await folderChain(folder.id, userId);
  const role: Role | null = isOwner ? "OWNER" : strongest(chain.map((c) => c.shareRole));
  if (!role) throw notFound("folder");
  return { folder, role, chain };
}

/** A file the user may see, with their role. Throws 404 otherwise. */
export async function fileAccess(userId: string, fileId: string, opts: { includeTrashed?: boolean } = {}): Promise<FileAccess> {
  const file = await db.file.findUnique({ where: { id: fileId } });
  if (!file) throw notFound("file");
  const isOwner = file.ownerId === userId;
  if (file.trashedAt && !(isOwner && opts.includeTrashed)) throw notFound("file");
  const chain = file.folderId ? await folderChain(file.folderId, userId) : [];
  if (isOwner) return { file, role: "OWNER", chain };
  const direct = await db.share.findUnique({ where: { granteeId_fileId: { granteeId: userId, fileId } }, select: { role: true } });
  const role = strongest([direct?.role ?? null, ...chain.map((c) => c.shareRole)]);
  if (!role) throw notFound("file");
  return { file, role, chain };
}

export function requireRole(role: Role, min: Role, action: string): void {
  if (atLeast(role, min)) return;
  throw forbidden(
    min === "OWNER"
      ? `Only the owner can ${action}.`
      : `You can view this but not ${action}. Ask the owner for editor access.`,
  );
}

/**
 * The breadcrumb a user may see: the whole chain for the owner; for anyone else,
 * only from the highest folder shared with them downwards.
 */
export function visibleChain(chain: ChainLink[], isOwner: boolean): ChainLink[] {
  if (isOwner) return chain;
  const start = chain.findIndex((c) => c.shareRole !== null);
  return start === -1 ? [] : chain.slice(start);
}
