import "server-only";
import { db } from "@/lib/db";
import { conflict, invalid } from "@/lib/errors";
import { folderAccess, requireRole, visibleChain, type ChainLink, type Role } from "@/lib/drive/access";
import { translateDbError } from "@/lib/drive/names";
import type { File, Folder } from "@/generated/prisma/client";

export type FolderListing = {
  folder: Folder | null;
  role: Role;
  ownerId: string;
  breadcrumb: ChainLink[];
  folders: (Folder & { itemCount: number })[];
  files: File[];
};

/** Contents of a folder (or the actor's root when folderId is null). */
export async function listFolder(actorId: string, folderId: string | null): Promise<FolderListing> {
  let folder: Folder | null = null;
  let role: Role = "OWNER";
  let ownerId = actorId;
  let breadcrumb: ChainLink[] = [];
  if (folderId) {
    const access = await folderAccess(actorId, folderId);
    folder = access.folder;
    role = access.role;
    ownerId = folder.ownerId;
    breadcrumb = visibleChain(access.chain, role === "OWNER");
  }
  const [folders, files] = await Promise.all([
    db.folder.findMany({
      where: { ownerId, parentId: folderId, trashedAt: null },
      orderBy: { name: "asc" },
      include: { _count: { select: { children: { where: { trashedAt: null } }, files: { where: { trashedAt: null } } } } },
    }),
    db.file.findMany({ where: { ownerId, folderId, trashedAt: null }, orderBy: { name: "asc" } }),
  ]);
  return {
    folder,
    role,
    ownerId,
    breadcrumb,
    folders: folders.map(({ _count, ...f }) => ({ ...f, itemCount: _count.children + _count.files })),
    files,
  };
}

export async function createFolder(actorId: string, input: { parentId: string | null; name: string }): Promise<Folder> {
  let ownerId = actorId;
  if (input.parentId) {
    const { folder, role } = await folderAccess(actorId, input.parentId);
    requireRole(role, "EDITOR", "add folders here");
    ownerId = folder.ownerId;
  }
  try {
    return await db.folder.create({ data: { ownerId, parentId: input.parentId, name: input.name } });
  } catch (error) {
    translateDbError(error, "folder", input.name);
  }
}

export async function renameFolder(actorId: string, input: { id: string; name: string }): Promise<Folder> {
  const { folder, role } = await folderAccess(actorId, input.id);
  requireRole(role, "EDITOR", "rename this folder");
  if (folder.name === input.name) return folder;
  try {
    return await db.folder.update({ where: { id: folder.id }, data: { name: input.name } });
  } catch (error) {
    translateDbError(error, "folder", input.name);
  }
}

/**
 * Moves a folder under another folder of the same owner (or to the owner's root).
 * The application rejects cycles up front for a clear message; the database
 * trigger rejects them for real, under a per-owner lock, so concurrent moves
 * can't combine into a loop.
 */
export async function moveFolder(actorId: string, input: { id: string; targetFolderId: string | null }): Promise<Folder> {
  const { folder, role } = await folderAccess(actorId, input.id);
  requireRole(role, "EDITOR", "move this folder");
  if (input.targetFolderId === folder.parentId) return folder;
  if (input.targetFolderId === null) {
    requireRole(role, "OWNER", "move items to the top level of their files");
  } else {
    if (input.targetFolderId === folder.id) throw conflict("A folder can't be moved inside itself.");
    const target = await folderAccess(actorId, input.targetFolderId);
    requireRole(target.role, "EDITOR", "move items into that folder");
    if (target.folder.ownerId !== folder.ownerId) throw invalid("Items can only be moved within the same owner's files.");
    if (target.chain.some((c) => c.id === folder.id)) {
      throw conflict("A folder can't be moved inside itself or one of its subfolders.");
    }
  }
  try {
    return await db.folder.update({ where: { id: folder.id }, data: { parentId: input.targetFolderId } });
  } catch (error) {
    translateDbError(error, "folder", folder.name);
  }
}

export type FolderOption = { id: string | null; path: string; depth: number };

/**
 * Folders the actor may move or upload into within one owner's tree: all of them
 * for the owner (plus the top level), or the subtrees shared with editor access.
 */
export async function moveTargets(actorId: string, ownerId: string): Promise<FolderOption[]> {
  const rows =
    ownerId === actorId
      ? await db.$queryRaw<{ id: string; path: string; depth: number }[]>`
          WITH RECURSIVE tree AS (
            SELECT id, name::text AS path, 0 AS depth FROM "Folder"
            WHERE "ownerId" = ${ownerId} AND "parentId" IS NULL AND "trashedAt" IS NULL
            UNION ALL
            SELECT f.id, t.path || ' / ' || f.name, t.depth + 1 FROM "Folder" f JOIN tree t ON f."parentId" = t.id
            WHERE f."trashedAt" IS NULL AND t.depth < 50
          )
          SELECT id, path, depth FROM tree ORDER BY lower(path)`
      : await db.$queryRaw<{ id: string; path: string; depth: number }[]>`
          WITH RECURSIVE tree AS (
            SELECT f.id, f.name::text AS path, 0 AS depth FROM "Folder" f
            JOIN "Share" s ON s."folderId" = f.id AND s."granteeId" = ${actorId} AND s.role = 'EDITOR'
            WHERE f."ownerId" = ${ownerId} AND f."trashedAt" IS NULL
            UNION ALL
            SELECT f.id, t.path || ' / ' || f.name, t.depth + 1 FROM "Folder" f JOIN tree t ON f."parentId" = t.id
            WHERE f."trashedAt" IS NULL AND t.depth < 50
          )
          SELECT DISTINCT ON (id) id, path, depth FROM tree ORDER BY id, depth`;
  const options: FolderOption[] = rows
    .map((r) => ({ id: r.id, path: r.path, depth: Number(r.depth) }))
    .sort((a, b) => a.path.localeCompare(b.path));
  return ownerId === actorId ? [{ id: null, path: "My files (top level)", depth: 0 }, ...options] : options;
}
