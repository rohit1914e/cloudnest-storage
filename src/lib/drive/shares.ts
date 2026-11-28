import "server-only";
import { db } from "@/lib/db";
import { AppError, invalid, notFound } from "@/lib/errors";
import { fileAccess, folderAccess, requireRole } from "@/lib/drive/access";
import type { ShareRole } from "@/generated/prisma/enums";

/**
 * Per-user sharing. Only an item's owner can share it or change who has access;
 * a folder share covers everything inside it.
 */

type Target = { targetType: "file" | "folder"; targetId: string };

async function ownedTarget(actorId: string, target: Target) {
  if (target.targetType === "file") {
    const { file, role } = await fileAccess(actorId, target.targetId);
    requireRole(role, "OWNER", "share this file");
    return { ownerId: file.ownerId, fileId: file.id, folderId: null, name: file.name };
  }
  const { folder, role } = await folderAccess(actorId, target.targetId);
  requireRole(role, "OWNER", "share this folder");
  return { ownerId: folder.ownerId, fileId: null, folderId: folder.id, name: folder.name };
}

export async function shareItem(actorId: string, input: Target & { email: string; role: ShareRole }) {
  const target = await ownedTarget(actorId, input);
  const grantee = await db.user.findUnique({ where: { email: input.email }, select: { id: true, name: true, email: true } });
  if (!grantee) throw new AppError(404, "No CloudNest account uses that email. Ask them to sign up first.");
  if (grantee.id === actorId) throw invalid("You already own this.");
  const where = target.fileId
    ? { granteeId_fileId: { granteeId: grantee.id, fileId: target.fileId } }
    : { granteeId_folderId: { granteeId: grantee.id, folderId: target.folderId! } };
  const share = await db.share.upsert({
    where,
    update: { role: input.role },
    create: {
      ownerId: target.ownerId,
      granteeId: grantee.id,
      fileId: target.fileId,
      folderId: target.folderId,
      role: input.role,
      createdById: actorId,
    },
  });
  return { share, grantee };
}

/** Shares on one item, for its owner. */
export async function listShares(actorId: string, target: Target) {
  const owned = await ownedTarget(actorId, target);
  return db.share.findMany({
    where: owned.fileId ? { fileId: owned.fileId } : { folderId: owned.folderId },
    orderBy: { createdAt: "asc" },
    include: { grantee: { select: { id: true, name: true, email: true } } },
  });
}

async function ownedShare(actorId: string, shareId: string) {
  const share = await db.share.findUnique({ where: { id: shareId } });
  if (!share || share.ownerId !== actorId) throw notFound("share");
  return share;
}

export async function updateShareRole(actorId: string, shareId: string, role: ShareRole) {
  const share = await ownedShare(actorId, shareId);
  return db.share.update({ where: { id: share.id }, data: { role } });
}

/** The owner removes someone's access, or a grantee removes an item from their "Shared with me". */
export async function removeShare(actorId: string, shareId: string): Promise<void> {
  const share = await db.share.findUnique({ where: { id: shareId } });
  if (!share || (share.ownerId !== actorId && share.granteeId !== actorId)) throw notFound("share");
  await db.share.delete({ where: { id: share.id } });
}

export type SharedEntry = {
  shareId: string;
  role: ShareRole;
  sharedAt: Date;
  owner: { name: string; email: string };
  type: "file" | "folder";
  id: string;
  name: string;
  kind?: string;
  mimeType?: string;
  sizeBytes?: number;
  updatedAt: Date;
};

/** Items other people have shared with the actor (skipping anything in the owner's trash). */
export async function sharedWithMe(actorId: string, take = 200): Promise<SharedEntry[]> {
  const shares = await db.share.findMany({
    where: {
      granteeId: actorId,
      OR: [{ file: { trashedAt: null } }, { folder: { trashedAt: null } }],
    },
    orderBy: { createdAt: "desc" },
    take,
    include: {
      owner: { select: { name: true, email: true } },
      file: true,
      folder: true,
    },
  });
  return shares.map((s) =>
    s.file
      ? {
          shareId: s.id,
          role: s.role,
          sharedAt: s.createdAt,
          owner: s.owner,
          type: "file" as const,
          id: s.file.id,
          name: s.file.name,
          kind: s.file.kind,
          mimeType: s.file.mimeType,
          sizeBytes: Number(s.file.sizeBytes),
          updatedAt: s.file.updatedAt,
        }
      : {
          shareId: s.id,
          role: s.role,
          sharedAt: s.createdAt,
          owner: s.owner,
          type: "folder" as const,
          id: s.folder!.id,
          name: s.folder!.name,
          updatedAt: s.folder!.updatedAt,
        },
  );
}
