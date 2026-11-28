import "server-only";
import { db } from "@/lib/db";
import { limits } from "@/lib/config";
import { conflict, invalid, notFound } from "@/lib/errors";
import { kindOf, previewMode, servingHeaders } from "@/lib/mime";
import { presignGet, readRange } from "@/lib/storage";
import { fileAccess, folderAccess, requireRole } from "@/lib/drive/access";
import { availableName, isUniqueViolation, translateDbError } from "@/lib/drive/names";
import { drainDeletions, enqueueDeletions } from "@/lib/drive/deletions";
import type { File, Prisma } from "@/generated/prisma/client";

export async function renameFile(actorId: string, input: { id: string; name: string }): Promise<File> {
  const { file, role } = await fileAccess(actorId, input.id);
  requireRole(role, "EDITOR", "rename this file");
  if (file.name === input.name) return file;
  try {
    return await db.file.update({ where: { id: file.id }, data: { name: input.name } });
  } catch (error) {
    translateDbError(error, "file", input.name);
  }
}

export async function moveFile(actorId: string, input: { id: string; targetFolderId: string | null }): Promise<File> {
  const { file, role } = await fileAccess(actorId, input.id);
  requireRole(role, "EDITOR", "move this file");
  if (input.targetFolderId === file.folderId) return file;
  if (input.targetFolderId === null) {
    requireRole(role, "OWNER", "move items to the top level of their files");
  } else {
    const target = await folderAccess(actorId, input.targetFolderId);
    requireRole(target.role, "EDITOR", "move items into that folder");
    if (target.folder.ownerId !== file.ownerId) throw invalid("Items can only be moved within the same owner's files.");
  }
  try {
    return await db.file.update({ where: { id: file.id }, data: { folderId: input.targetFolderId } });
  } catch (error) {
    translateDbError(error, "file", file.name);
  }
}

// ---------------------------------------------------------------------------
// Trash
// ---------------------------------------------------------------------------

export type ItemRef = { type: "file" | "folder"; id: string };

/**
 * Moves an item to its owner's trash. Trashing a folder hides everything inside
 * it too; those items remember which folder took them, so a restore brings back
 * exactly that set. Trashed items still count towards storage until deleted.
 */
export async function trashItem(actorId: string, ref: ItemRef): Promise<void> {
  if (ref.type === "file") {
    const { file, role } = await fileAccess(actorId, ref.id);
    requireRole(role, "EDITOR", "move this file to the trash");
    await db.file.update({ where: { id: file.id }, data: { trashedAt: new Date(), trashRootId: null } });
    return;
  }
  const { folder, role } = await folderAccess(actorId, ref.id);
  requireRole(role, "EDITOR", "move this folder to the trash");
  await db.$transaction(async (tx) => {
    const now = new Date();
    await tx.$executeRaw`
      WITH RECURSIVE sub AS (
        SELECT id FROM "Folder" WHERE "parentId" = ${folder.id} AND "trashedAt" IS NULL
        UNION ALL
        SELECT f.id FROM "Folder" f JOIN sub s ON f."parentId" = s.id WHERE f."trashedAt" IS NULL
      )
      UPDATE "Folder" SET "trashedAt" = ${now}, "trashRootId" = ${folder.id} WHERE id IN (SELECT id FROM sub)`;
    await tx.$executeRaw`
      WITH RECURSIVE sub AS (
        SELECT ${folder.id}::text AS id
        UNION ALL
        SELECT f.id FROM "Folder" f JOIN sub s ON f."parentId" = s.id WHERE f."trashRootId" = ${folder.id}
      )
      UPDATE "File" SET "trashedAt" = ${now}, "trashRootId" = ${folder.id}
      WHERE "folderId" IN (SELECT id FROM sub) AND "trashedAt" IS NULL`;
    await tx.folder.update({ where: { id: folder.id }, data: { trashedAt: now, trashRootId: null } });
  });
}

export type TrashEntry = {
  type: "file" | "folder";
  id: string;
  name: string;
  trashedAt: Date;
  sizeBytes: number;
  kind?: string;
  mimeType?: string;
  /** Items trashed along with a folder. */
  containedCount: number;
};

/** Top-level trash items of an owner (things trashed directly). */
export async function listTrash(ownerId: string): Promise<TrashEntry[]> {
  const [folders, files] = await Promise.all([
    db.$queryRaw<{ id: string; name: string; trashedAt: Date; bytes: bigint | null; count: bigint }[]>`
      SELECT f.id, f.name, f."trashedAt",
        (WITH RECURSIVE sub AS (
           SELECT f.id AS id UNION ALL SELECT c.id FROM "Folder" c JOIN sub ON c."parentId" = sub.id
         )
         SELECT coalesce(sum(v."sizeBytes"), 0) FROM "File" x JOIN "FileVersion" v ON v."fileId" = x.id
         WHERE x."folderId" IN (SELECT id FROM sub)) AS bytes,
        (SELECT count(*) FROM "File" x WHERE x."trashRootId" = f.id)
          + (SELECT count(*) FROM "Folder" y WHERE y."trashRootId" = f.id) AS count
      FROM "Folder" f
      WHERE f."ownerId" = ${ownerId} AND f."trashedAt" IS NOT NULL AND f."trashRootId" IS NULL
      ORDER BY f."trashedAt" DESC`,
    db.file.findMany({
      where: { ownerId, trashedAt: { not: null }, trashRootId: null },
      orderBy: { trashedAt: "desc" },
      include: { versions: { select: { sizeBytes: true } } },
    }),
  ]);
  const entries: TrashEntry[] = [
    ...folders.map((f) => ({
      type: "folder" as const,
      id: f.id,
      name: f.name,
      trashedAt: f.trashedAt,
      sizeBytes: Number(f.bytes ?? 0),
      containedCount: Number(f.count),
    })),
    ...files.map((f) => ({
      type: "file" as const,
      id: f.id,
      name: f.name,
      trashedAt: f.trashedAt!,
      sizeBytes: f.versions.reduce((s, v) => s + Number(v.sizeBytes), 0),
      kind: f.kind,
      mimeType: f.mimeType,
      containedCount: 0,
    })),
  ];
  return entries.sort((a, b) => b.trashedAt.getTime() - a.trashedAt.getTime());
}

async function trashedRoot(actorId: string, ref: ItemRef) {
  if (ref.type === "file") {
    const { file, role } = await fileAccess(actorId, ref.id, { includeTrashed: true });
    requireRole(role, "OWNER", "restore or delete items in the trash");
    if (!file.trashedAt || file.trashRootId) throw notFound("item in the trash");
    return { ownerId: file.ownerId, file, folder: null };
  }
  const { folder, role } = await folderAccess(actorId, ref.id, { includeTrashed: true });
  requireRole(role, "OWNER", "restore or delete items in the trash");
  if (!folder.trashedAt || folder.trashRootId) throw notFound("item in the trash");
  return { ownerId: folder.ownerId, file: null, folder };
}

/**
 * Restores an item to where it was. If that folder is gone or in the trash, it
 * goes to the top level; if the name is taken there, it gets a "(2)" suffix.
 * Returns the name it was restored under.
 */
export async function restoreItem(actorId: string, ref: ItemRef): Promise<{ name: string; parentId: string | null }> {
  const root = await trashedRoot(actorId, ref);
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.$transaction(async (tx) => {
        const parentId = root.file ? root.file.folderId : root.folder!.parentId;
        let destination = parentId;
        if (parentId) {
          const parent = await tx.folder.findUnique({ where: { id: parentId }, select: { trashedAt: true } });
          if (!parent || parent.trashedAt) destination = null;
        }
        if (root.file) {
          const name = await availableName(tx, "File", root.ownerId, destination, root.file.name);
          await tx.file.update({
            where: { id: root.file.id },
            data: { trashedAt: null, trashRootId: null, folderId: destination, name },
          });
          return { name, parentId: destination };
        }
        const folder = root.folder!;
        const name = await availableName(tx, "Folder", root.ownerId, destination, folder.name);
        await tx.folder.update({
          where: { id: folder.id },
          data: { trashedAt: null, trashRootId: null, parentId: destination, name },
        });
        await tx.folder.updateMany({ where: { trashRootId: folder.id }, data: { trashedAt: null, trashRootId: null } });
        await tx.file.updateMany({ where: { trashRootId: folder.id }, data: { trashedAt: null, trashRootId: null } });
        return { name, parentId: destination };
      });
    } catch (error) {
      if (isUniqueViolation(error) && attempt < 5) continue;
      throw error;
    }
  }
}

/** Deletes files (all versions) and folders for good, inside a transaction. */
async function purge(tx: Prisma.TransactionClient, ownerId: string, fileIds: string[], folderIds: string[]) {
  const versions = await tx.fileVersion.findMany({
    where: { OR: [{ fileId: { in: fileIds } }, { file: { folderId: { in: folderIds } } }] },
    select: { storageKey: true, sizeBytes: true, fileId: true },
  });
  const freed = versions.reduce((s, v) => s + v.sizeBytes, BigInt(0));
  await enqueueDeletions(
    tx,
    versions.map((v) => v.storageKey),
  );
  const allFileIds = [...new Set([...fileIds, ...versions.map((v) => v.fileId)])];
  await tx.file.deleteMany({ where: { id: { in: allFileIds }, ownerId } });
  // Folder deletes cascade to subfolders and any files still inside them.
  await tx.folder.deleteMany({ where: { id: { in: folderIds }, ownerId } });
  if (freed > BigInt(0)) {
    await tx.$executeRaw`UPDATE "User" SET "usedBytes" = "usedBytes" - ${freed} WHERE id = ${ownerId}`;
  }
  return Number(freed);
}

/** All folder ids at or below a folder, trashed or not. */
async function subtreeFolderIds(tx: Prisma.TransactionClient, folderId: string): Promise<string[]> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    WITH RECURSIVE sub AS (
      SELECT id FROM "Folder" WHERE id = ${folderId}
      UNION ALL
      SELECT f.id FROM "Folder" f JOIN sub s ON f."parentId" = s.id
    )
    SELECT id FROM sub`;
  return rows.map((r) => r.id);
}

/** Permanently deletes a trashed item and removes its objects from storage. Returns bytes freed. */
export async function deleteForever(actorId: string, ref: ItemRef): Promise<number> {
  const root = await trashedRoot(actorId, ref);
  const freed = await db.$transaction(async (tx) => {
    if (root.file) return purge(tx, root.ownerId, [root.file.id], []);
    const folderIds = await subtreeFolderIds(tx, root.folder!.id);
    return purge(tx, root.ownerId, [], folderIds);
  });
  await drainDeletions();
  return freed;
}

export async function emptyTrash(actorId: string): Promise<number> {
  const entries = await listTrash(actorId);
  let freed = 0;
  for (const e of entries) freed += await deleteForever(actorId, { type: e.type, id: e.id });
  return freed;
}

/** Deletes items that have been in an owner's trash longer than the retention period. */
export async function purgeExpiredTrash(ownerId: string): Promise<number> {
  const cutoff = new Date(Date.now() - limits.trashRetentionDays * 86_400_000);
  const entries = (await listTrash(ownerId)).filter((e) => e.trashedAt < cutoff);
  let freed = 0;
  for (const e of entries) freed += await deleteForever(ownerId, { type: e.type, id: e.id });
  return freed;
}

// ---------------------------------------------------------------------------
// Versions
// ---------------------------------------------------------------------------

export async function listVersions(actorId: string, fileId: string) {
  const { file, role } = await fileAccess(actorId, fileId);
  const versions = await db.fileVersion.findMany({
    where: { fileId: file.id },
    orderBy: { number: "desc" },
    include: { uploadedBy: { select: { name: true } } },
  });
  return { file, role, versions };
}

/** Makes an earlier version current again. No bytes are copied. */
export async function restoreVersion(actorId: string, fileId: string, versionId: string): Promise<File> {
  const { file, role } = await fileAccess(actorId, fileId);
  requireRole(role, "EDITOR", "restore versions");
  const version = await db.fileVersion.findFirst({ where: { id: versionId, fileId: file.id } });
  if (!version) throw notFound("version");
  if (file.currentVersionId === version.id) return file;
  return db.file.update({
    where: { id: file.id },
    data: { currentVersionId: version.id, sizeBytes: version.sizeBytes, mimeType: version.mimeType, kind: kindOf(version.mimeType) },
  });
}

/** Deletes an older version for good, freeing its bytes. The current version can't be deleted. */
export async function deleteVersion(actorId: string, fileId: string, versionId: string): Promise<number> {
  const { file, role } = await fileAccess(actorId, fileId);
  requireRole(role, "OWNER", "delete versions");
  if (file.currentVersionId === versionId) throw conflict("The current version can't be deleted. Restore another version first.");
  const freed = await db.$transaction(async (tx) => {
    const version = await tx.fileVersion.findFirst({ where: { id: versionId, fileId: file.id } });
    if (!version) throw notFound("version");
    await enqueueDeletions(tx, [version.storageKey]);
    await tx.fileVersion.delete({ where: { id: version.id } });
    await tx.$executeRaw`UPDATE "User" SET "usedBytes" = "usedBytes" - ${version.sizeBytes} WHERE id = ${file.ownerId}`;
    return Number(version.sizeBytes);
  });
  await drainDeletions();
  return freed;
}

// ---------------------------------------------------------------------------
// Reading content
// ---------------------------------------------------------------------------

async function versionFor(file: File, versionId: string | null) {
  const id = versionId ?? file.currentVersionId;
  if (!id) throw notFound("file");
  const version = await db.fileVersion.findFirst({ where: { id, fileId: file.id } });
  if (!version) throw notFound("version");
  return version;
}

/**
 * A short-lived presigned GET URL for a file the actor can read. Inline only for
 * allow-listed media; everything else downloads as application/octet-stream.
 */
export async function contentUrl(
  actorId: string,
  fileId: string,
  opts: { versionId: string | null; inline: boolean },
): Promise<string> {
  const { file } = await fileAccess(actorId, fileId);
  const version = await versionFor(file, opts.versionId);
  const headers = servingHeaders(version.mimeType, file.name, opts.inline);
  return presignGet(version.storageKey, {
    ...headers,
    expiresIn: opts.inline ? limits.previewUrlSeconds : limits.downloadUrlSeconds,
  });
}

/**
 * The first part of a text file, decoded as UTF-8, for the text preview. It is
 * returned to the app (never rendered by the browser as HTML) and shown escaped.
 */
export async function textPreview(actorId: string, fileId: string, versionId: string | null) {
  const { file } = await fileAccess(actorId, fileId);
  const version = await versionFor(file, versionId);
  if (previewMode(version.mimeType) !== "text") throw invalid("This file has no text preview.");
  const size = Number(version.sizeBytes);
  if (size === 0) return { text: "", truncated: false };
  const bytes = await readRange(version.storageKey, 0, Math.min(size, limits.textPreviewBytes) - 1);
  return { text: new TextDecoder("utf-8", { fatal: false }).decode(bytes), truncated: size > limits.textPreviewBytes };
}
