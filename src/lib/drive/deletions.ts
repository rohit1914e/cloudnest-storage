import "server-only";
import { db } from "@/lib/db";
import { deleteObject } from "@/lib/storage";
import type { Prisma } from "@/generated/prisma/client";

/**
 * Objects are removed from storage through an outbox: the row is written in the
 * same transaction that removes the metadata, and drained right after commit.
 * If storage is unreachable the row stays and the next drain retries it.
 */
export async function enqueueDeletions(tx: Prisma.TransactionClient, keys: string[], notBefore?: Date): Promise<void> {
  if (keys.length === 0) return;
  await tx.storageDeletion.createMany({
    data: keys.map((storageKey) => ({ storageKey, notBefore: notBefore ?? new Date() })),
    skipDuplicates: true,
  });
}

/** Deletes due objects from storage. Returns how many were removed. */
export async function drainDeletions(limit = 200): Promise<number> {
  const due = await db.storageDeletion.findMany({
    where: { notBefore: { lte: new Date() }, attempts: { lt: 20 } },
    orderBy: { createdAt: "asc" },
    take: limit,
  });
  let done = 0;
  for (const row of due) {
    try {
      await deleteObject(row.storageKey);
      await db.storageDeletion.delete({ where: { id: row.id } });
      done++;
    } catch (error) {
      await db.storageDeletion.update({
        where: { id: row.id },
        data: { attempts: { increment: 1 }, lastError: String((error as Error)?.message ?? error).slice(0, 500) },
      });
    }
  }
  return done;
}
