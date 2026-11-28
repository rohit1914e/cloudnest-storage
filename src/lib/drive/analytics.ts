import "server-only";
import { db } from "@/lib/db";
import { KIND_ORDER, type FileKind } from "@/lib/mime";

/** Storage analytics, computed from metadata on every request. */

export type KindUsage = { kind: FileKind; bytes: number; count: number };

export type Usage = {
  quotaBytes: number;
  usedBytes: number;
  reservedBytes: number;
  /** Current versions of files that aren't in the trash, by type. */
  byKind: KindUsage[];
  /** Earlier versions of files that aren't in the trash. */
  olderVersionsBytes: number;
  /** Every version of trashed files. */
  trashBytes: number;
};

export async function storageUsage(ownerId: string): Promise<Usage> {
  const [user, kinds, split] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: ownerId }, select: { quotaBytes: true, usedBytes: true, reservedBytes: true } }),
    db.$queryRaw<{ kind: FileKind; bytes: bigint; count: bigint }[]>`
      SELECT f.kind, sum(v."sizeBytes") AS bytes, count(*) AS count
      FROM "File" f JOIN "FileVersion" v ON v.id = f."currentVersionId"
      WHERE f."ownerId" = ${ownerId} AND f."trashedAt" IS NULL
      GROUP BY f.kind`,
    db.$queryRaw<{ older: bigint | null; trash: bigint | null }[]>`
      SELECT
        sum(v."sizeBytes") FILTER (WHERE f."trashedAt" IS NULL AND v.id IS DISTINCT FROM f."currentVersionId") AS older,
        sum(v."sizeBytes") FILTER (WHERE f."trashedAt" IS NOT NULL) AS trash
      FROM "FileVersion" v JOIN "File" f ON f.id = v."fileId"
      WHERE v."ownerId" = ${ownerId}`,
  ]);
  const byKindMap = new Map(kinds.map((k) => [k.kind, k]));
  return {
    quotaBytes: Number(user.quotaBytes),
    usedBytes: Number(user.usedBytes),
    reservedBytes: Number(user.reservedBytes),
    byKind: KIND_ORDER.map((kind) => ({
      kind,
      bytes: Number(byKindMap.get(kind)?.bytes ?? 0),
      count: Number(byKindMap.get(kind)?.count ?? 0),
    })),
    olderVersionsBytes: Number(split[0]?.older ?? 0),
    trashBytes: Number(split[0]?.trash ?? 0),
  };
}

export async function largestFiles(ownerId: string, take = 10) {
  const files = await db.file.findMany({
    where: { ownerId, trashedAt: null },
    orderBy: [{ sizeBytes: "desc" }, { name: "asc" }],
    take,
    include: { folder: { select: { name: true } }, _count: { select: { versions: true } } },
  });
  return files.map((f) => ({
    id: f.id,
    name: f.name,
    kind: f.kind,
    mimeType: f.mimeType,
    sizeBytes: Number(f.sizeBytes),
    folderName: f.folder?.name ?? null,
    versions: f._count.versions,
    updatedAt: f.updatedAt,
  }));
}

export type DayPoint = { day: string; count: number; bytes: number };

/** Versions uploaded per UTC day for the last `days` days, zero-filled. */
export async function uploadsOverTime(ownerId: string, days = 30): Promise<DayPoint[]> {
  const rows = await db.$queryRaw<{ day: Date; count: bigint; bytes: bigint }[]>`
    WITH days AS (
      SELECT generate_series(
        (now() AT TIME ZONE 'UTC')::date - ${days - 1}::int,
        (now() AT TIME ZONE 'UTC')::date,
        interval '1 day'
      )::date AS day
    )
    SELECT d.day, count(v.id) AS count, coalesce(sum(v."sizeBytes"), 0) AS bytes
    FROM days d
    LEFT JOIN "FileVersion" v ON v."ownerId" = ${ownerId} AND (v."createdAt" AT TIME ZONE 'UTC')::date = d.day
    GROUP BY d.day ORDER BY d.day`;
  return rows.map((r) => ({
    day: new Date(r.day).toISOString().slice(0, 10),
    count: Number(r.count),
    bytes: Number(r.bytes),
  }));
}

export async function dashboardCounts(userId: string) {
  const now = new Date();
  const [files, folders, sharedWithMe, sharesGiven, activeLinks, trashed] = await Promise.all([
    db.file.count({ where: { ownerId: userId, trashedAt: null } }),
    db.folder.count({ where: { ownerId: userId, trashedAt: null } }),
    db.share.count({ where: { granteeId: userId, OR: [{ file: { trashedAt: null } }, { folder: { trashedAt: null } }] } }),
    db.share.count({ where: { ownerId: userId } }),
    db.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM "PublicLink" l JOIN "File" f ON f.id = l."fileId"
      WHERE l."ownerId" = ${userId} AND l."revokedAt" IS NULL AND f."trashedAt" IS NULL
        AND (l."expiresAt" IS NULL OR l."expiresAt" > ${now})
        AND (l."maxDownloads" IS NULL OR l."downloadCount" < l."maxDownloads")`.then((r) => Number(r[0]?.n ?? 0)),
    db.file.count({ where: { ownerId: userId, trashedAt: { not: null } } }),
  ]);
  return { files, folders, sharedWithMe, sharesGiven, activeLinks, trashed };
}

export async function recentFiles(userId: string, take = 8) {
  return db.file.findMany({
    where: { ownerId: userId, trashedAt: null },
    orderBy: { updatedAt: "desc" },
    take,
    include: { folder: { select: { name: true } } },
  });
}
