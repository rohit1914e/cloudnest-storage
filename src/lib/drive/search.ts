import "server-only";
import { db } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import type { SearchInput } from "@/lib/validation";

export type SearchHit = {
  type: "file" | "folder";
  id: string;
  name: string;
  kind: string | null;
  mimeType: string | null;
  sizeBytes: number;
  updatedAt: Date;
  ownerId: string;
  ownerName: string;
  /** Folder path within the owner's files, as far as the actor may see it. */
  location: string | null;
};

/** Escapes LIKE wildcards so a search for "100%" means the text "100%". */
export function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/**
 * Searches everything the actor can open: their own files plus files and folders
 * shared with them (including everything inside shared folders). Trash excluded.
 * Filters: name contains, type, modified date range (UTC days), owner.
 */
export async function searchDrive(actorId: string, input: SearchInput, limit = 100): Promise<SearchHit[]> {
  const conditions: Prisma.Sql[] = [];
  if (input.q) conditions.push(Prisma.sql`lower(i.name) LIKE lower(${likePattern(input.q)})`);
  if (input.type) conditions.push(Prisma.sql`i.kind = ${input.type}`);
  if (input.from) conditions.push(Prisma.sql`i."updatedAt" >= ${new Date(`${input.from}T00:00:00Z`)}`);
  if (input.to) conditions.push(Prisma.sql`i."updatedAt" < ${new Date(new Date(`${input.to}T00:00:00Z`).getTime() + 86_400_000)}`);
  if (input.owner === "me") conditions.push(Prisma.sql`i."ownerId" = ${actorId}`);
  if (input.owner === "others") conditions.push(Prisma.sql`i."ownerId" <> ${actorId}`);
  const where = conditions.length ? Prisma.sql`AND ${Prisma.join(conditions, " AND ")}` : Prisma.empty;
  const order =
    input.sort === "name"
      ? Prisma.sql`lower(i.name) ASC`
      : input.sort === "size"
        ? Prisma.sql`i."sizeBytes" DESC, lower(i.name) ASC`
        : Prisma.sql`i."updatedAt" DESC`;
  const includeFolders = !input.type;

  const rows = await db.$queryRaw<
    (Omit<SearchHit, "sizeBytes" | "location"> & { sizeBytes: bigint; folderId: string | null })[]
  >`
    WITH RECURSIVE shared_tree AS (
      SELECT f.id FROM "Folder" f
      JOIN "Share" s ON s."folderId" = f.id AND s."granteeId" = ${actorId}
      WHERE f."trashedAt" IS NULL
      UNION
      SELECT c.id FROM "Folder" c JOIN shared_tree t ON c."parentId" = t.id WHERE c."trashedAt" IS NULL
    ),
    items AS (
      SELECT 'file' AS type, f.id, f.name, f.kind::text AS kind, f."mimeType", f."sizeBytes", f."updatedAt", f."ownerId", f."folderId"
      FROM "File" f
      WHERE f."trashedAt" IS NULL AND (
        f."ownerId" = ${actorId}
        OR f.id IN (SELECT "fileId" FROM "Share" WHERE "granteeId" = ${actorId} AND "fileId" IS NOT NULL)
        OR f."folderId" IN (SELECT id FROM shared_tree)
      )
      UNION ALL
      SELECT 'folder', d.id, d.name, NULL, NULL, 0::bigint, d."updatedAt", d."ownerId", d."parentId"
      FROM "Folder" d
      WHERE ${includeFolders} AND d."trashedAt" IS NULL AND (d."ownerId" = ${actorId} OR d.id IN (SELECT id FROM shared_tree))
    )
    SELECT i.type, i.id, i.name, i.kind, i."mimeType", i."sizeBytes", i."updatedAt", i."ownerId", u.name AS "ownerName", i."folderId"
    FROM items i JOIN "User" u ON u.id = i."ownerId"
    WHERE true ${where}
    ORDER BY ${order}
    LIMIT ${limit}`;

  // Locations: folder names the actor may see (owner: full path; others: within the share).
  const folderIds = [...new Set(rows.map((r) => r.folderId).filter((v): v is string => !!v))];
  const paths = new Map<string, string>();
  if (folderIds.length) {
    const chains = await db.$queryRaw<{ start: string; id: string; name: string; depth: number; ownerId: string; shared: boolean }[]>`
      WITH RECURSIVE chain AS (
        SELECT f.id AS start, f.id, f."parentId", f.name, f."ownerId", 0 AS depth FROM "Folder" f WHERE f.id = ANY(${folderIds})
        UNION ALL
        SELECT c.start, p.id, p."parentId", p.name, p."ownerId", c.depth + 1 FROM "Folder" p JOIN chain c ON p.id = c."parentId"
        WHERE c.depth < 60
      )
      SELECT c.start, c.id, c.name, c.depth, c."ownerId",
        EXISTS (SELECT 1 FROM "Share" s WHERE s."folderId" = c.id AND s."granteeId" = ${actorId}) AS shared
      FROM chain c ORDER BY c.start, c.depth DESC`;
    const byStart = new Map<string, typeof chains>();
    for (const c of chains) byStart.set(c.start, [...(byStart.get(c.start) ?? []), c]);
    for (const [start, chain] of byStart) {
      const own = chain[0]?.ownerId === actorId;
      const from = own ? 0 : chain.findIndex((c) => c.shared);
      if (from >= 0) paths.set(start, chain.slice(from).map((c) => c.name).join(" / "));
    }
  }
  return rows.map(({ folderId, ...r }) => ({
    ...r,
    type: r.type as "file" | "folder",
    sizeBytes: Number(r.sizeBytes),
    location: folderId ? (paths.get(folderId) ?? null) : r.ownerId === actorId ? "My files" : null,
  }));
}
