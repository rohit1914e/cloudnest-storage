import "server-only";
import { db } from "@/lib/db";
import { limits } from "@/lib/config";
import { AppError, conflict, notFound } from "@/lib/errors";
import { kindOf, normalizeMime, signatureMatches, SIGNATURE_BYTES } from "@/lib/mime";
import {
  abortMultipart,
  completeMultipart,
  createMultipart,
  deleteObject,
  headObject,
  listParts,
  newStorageKey,
  presignPart,
  presignPut,
  readRange,
} from "@/lib/storage";
import { fileAccess, folderAccess, requireRole } from "@/lib/drive/access";
import { availableName, isUniqueViolation } from "@/lib/drive/names";
import { drainDeletions, enqueueDeletions } from "@/lib/drive/deletions";
import { formatBytes } from "@/lib/format";
import type { File, Upload } from "@/generated/prisma/client";

/**
 * Uploads go straight from the browser to object storage:
 *
 *  1. initiate: check permissions, reserve the bytes against the owner's quota
 *     (one conditional UPDATE, so concurrent uploads can't overshoot), and hand out
 *     a presigned PUT URL (or one URL per part for large files).
 *  2. the browser PUTs the bytes to storage; this server never sees them.
 *  3. complete: HEAD the object, check its size and type match what was declared
 *     (and that images/PDFs really are images/PDFs), then turn the reservation
 *     into used bytes and create the file or version, in one transaction.
 */

export type InitiateInput = {
  folderId: string | null;
  fileId: string | null;
  name: string;
  size: number;
  type: string;
};

export type UploadTicket =
  | { uploadId: string; method: "single"; url: string; headers: Record<string, string> }
  | { uploadId: string; method: "multipart"; partSize: number; parts: { partNumber: number; url: string; size: number }[] };

export class QuotaError extends AppError {
  constructor(message: string) {
    super(413, message);
  }
}

/** Where an upload lands and whose quota pays for it, after checking the actor may write there. */
async function resolveDestination(actorId: string, input: { folderId: string | null; fileId: string | null }) {
  if (input.fileId) {
    const { file, role } = await fileAccess(actorId, input.fileId);
    requireRole(role, "EDITOR", "upload new versions");
    return { ownerId: file.ownerId, folderId: file.folderId, fileId: file.id };
  }
  if (input.folderId) {
    const { folder, role } = await folderAccess(actorId, input.folderId);
    requireRole(role, "EDITOR", "upload here");
    return { ownerId: folder.ownerId, folderId: folder.id, fileId: null };
  }
  return { ownerId: actorId, folderId: null, fileId: null };
}

function partSizes(total: number, partSize: number): number[] {
  const sizes: number[] = [];
  for (let offset = 0; offset < total; offset += partSize) sizes.push(Math.min(partSize, total - offset));
  return sizes;
}

export async function initiateUpload(actorId: string, input: InitiateInput): Promise<UploadTicket> {
  const dest = await resolveDestination(actorId, input);
  await expireStaleUploads(dest.ownerId);

  const mimeType = normalizeMime(input.type, input.name);
  const size = input.size;
  const storageKey = newStorageKey(dest.ownerId);
  const multipart = size > limits.multipartThreshold;
  const multipartUploadId = multipart ? await createMultipart(storageKey, mimeType) : null;

  let upload: Upload;
  try {
    upload = await db.$transaction(async (tx) => {
      // The reservation: succeeds only if it still fits. Row lock + CHECK constraint
      // make this exact under any number of concurrent requests.
      const reserved = await tx.$queryRaw<{ id: string }[]>`
        UPDATE "User" SET "reservedBytes" = "reservedBytes" + ${BigInt(size)}
        WHERE id = ${dest.ownerId} AND "usedBytes" + "reservedBytes" + ${BigInt(size)} <= "quotaBytes"
        RETURNING id`;
      if (reserved.length === 0) {
        const owner = await tx.user.findUniqueOrThrow({ where: { id: dest.ownerId } });
        const free = Number(owner.quotaBytes - owner.usedBytes - owner.reservedBytes);
        const whose = dest.ownerId === actorId ? "You have" : "The owner has";
        throw new QuotaError(
          `Not enough space for ${input.name} (${formatBytes(size)}). ${whose} ${formatBytes(Math.max(0, free))} free.`,
        );
      }
      return tx.upload.create({
        data: {
          ownerId: dest.ownerId,
          uploaderId: actorId,
          folderId: dest.folderId,
          fileId: dest.fileId,
          name: input.name,
          mimeType,
          sizeBytes: BigInt(size),
          storageKey,
          multipartUploadId,
          partSize: multipart ? limits.partSize : null,
          expiresAt: new Date(Date.now() + limits.uploadTtlMs),
        },
      });
    });
  } catch (error) {
    if (multipartUploadId) await abortMultipart(storageKey, multipartUploadId).catch(() => {});
    throw error;
  }

  if (!multipartUploadId) {
    return {
      uploadId: upload.id,
      method: "single",
      url: await presignPut(storageKey, mimeType, size),
      headers: { "Content-Type": mimeType },
    };
  }
  const sizes = partSizes(size, limits.partSize);
  const parts = await Promise.all(
    sizes.map(async (partSizeBytes, i) => ({
      partNumber: i + 1,
      size: partSizeBytes,
      url: await presignPart(storageKey, multipartUploadId, i + 1, partSizeBytes, limits.partUrlSeconds),
    })),
  );
  return { uploadId: upload.id, method: "multipart", partSize: limits.partSize, parts };
}

/** Releases a pending upload's reservation and schedules its object for deletion. */
async function closeUpload(upload: Upload, status: "FAILED" | "ABORTED" | "EXPIRED", reason: string | null) {
  const urlsMayStillWork = status !== "EXPIRED";
  // A PUT URL handed out for this upload may still be used until it expires, so
  // the object is deleted once now and once more after that.
  const later = new Date(Date.now() + limits.partUrlSeconds * 1000 + 60_000);
  const closed = await db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      UPDATE "Upload" SET status = ${status}::"UploadStatus", "failureReason" = ${reason}
      WHERE id = ${upload.id} AND status = 'PENDING' RETURNING id`;
    if (rows.length === 0) return false;
    await tx.$executeRaw`
      UPDATE "User" SET "reservedBytes" = "reservedBytes" - ${upload.sizeBytes} WHERE id = ${upload.ownerId}`;
    await enqueueDeletions(tx, [upload.storageKey], urlsMayStillWork ? later : undefined);
    return true;
  });
  if (!closed) return;
  if (upload.multipartUploadId) await abortMultipart(upload.storageKey, upload.multipartUploadId).catch(() => {});
  if (urlsMayStillWork) {
    // Remove anything already uploaded right away; the outbox row covers late PUTs.
    await deleteObject(upload.storageKey).catch(() => {});
  } else {
    await drainDeletions();
  }
}

/** Releases reservations of uploads that were started but never finished. */
export async function expireStaleUploads(ownerId?: string): Promise<number> {
  const stale = await db.upload.findMany({
    where: { status: "PENDING", expiresAt: { lt: new Date() }, ...(ownerId ? { ownerId } : {}) },
    take: 100,
  });
  for (const upload of stale) await closeUpload(upload, "EXPIRED", "The upload wasn't finished in time.");
  return stale.length;
}

export async function abortUpload(actorId: string, uploadId: string): Promise<void> {
  const upload = await db.upload.findFirst({ where: { id: uploadId, uploaderId: actorId } });
  if (!upload) throw notFound("upload");
  if (upload.status !== "PENDING") return;
  await closeUpload(upload, "ABORTED", "Cancelled.");
}

async function rejectUpload(upload: Upload, reason: string): Promise<never> {
  await closeUpload(upload, "FAILED", reason);
  throw new AppError(422, reason);
}

/**
 * Confirms an upload once the browser says the bytes are in storage. Nothing the
 * browser claims is trusted: size, type and content are checked against storage.
 */
export async function completeUpload(actorId: string, uploadId: string): Promise<File> {
  const upload = await db.upload.findFirst({ where: { id: uploadId, uploaderId: actorId } });
  if (!upload) throw notFound("upload");
  if (upload.status === "COMPLETED") throw conflict("This upload was already confirmed.");
  if (upload.status !== "PENDING") throw new AppError(410, upload.failureReason ?? "This upload was cancelled.");
  if (upload.expiresAt < new Date()) {
    await closeUpload(upload, "EXPIRED", "The upload wasn't finished in time.");
    throw new AppError(410, "The upload wasn't finished in time. Start it again.");
  }

  // The actor must still be allowed to write to the destination.
  try {
    await resolveDestination(actorId, { folderId: upload.folderId, fileId: upload.fileId });
  } catch (error) {
    await closeUpload(upload, "FAILED", "The destination is no longer available.");
    throw error;
  }

  const declaredSize = Number(upload.sizeBytes);
  if (upload.multipartUploadId) {
    const parts = await listParts(upload.storageKey, upload.multipartUploadId).catch(() => null);
    const expected = partSizes(declaredSize, upload.partSize ?? limits.partSize);
    const ok =
      parts !== null &&
      parts.length === expected.length &&
      parts.every((p, i) => p.PartNumber === i + 1 && Number(p.Size) === expected[i]);
    if (!ok) return rejectUpload(upload, "Some parts of the file didn't reach storage. Upload it again.");
    await completeMultipart(upload.storageKey, upload.multipartUploadId, parts);
  }

  const head = await headObject(upload.storageKey);
  if (!head) return rejectUpload(upload, "The file never reached storage. Upload it again.");
  if (head.size !== declaredSize) {
    return rejectUpload(upload, `Storage holds ${formatBytes(head.size)} but ${formatBytes(declaredSize)} was declared.`);
  }
  const storedType = (head.contentType ?? "").split(";")[0].trim().toLowerCase();
  if (storedType !== upload.mimeType) {
    return rejectUpload(upload, "The stored file's type doesn't match the declared type.");
  }
  if (declaredSize > 0) {
    const first = await readRange(upload.storageKey, 0, Math.min(SIGNATURE_BYTES, declaredSize) - 1);
    if (!signatureMatches(upload.mimeType, first)) {
      return rejectUpload(upload, `The content of ${upload.name} isn't a valid ${upload.mimeType} file.`);
    }
  }

  for (let attempt = 0; ; attempt++) {
    try {
      return await db.$transaction(async (tx) => {
        const claimed = await tx.$queryRaw<{ id: string }[]>`
          UPDATE "Upload" SET status = 'COMPLETED', "completedAt" = now()
          WHERE id = ${upload.id} AND status = 'PENDING' RETURNING id`;
        if (claimed.length === 0) throw conflict("This upload was already confirmed or cancelled.");

        // Reserved bytes become used bytes; guarded again by the quota CHECK constraint.
        const moved = await tx.$queryRaw<{ id: string }[]>`
          UPDATE "User"
          SET "reservedBytes" = "reservedBytes" - ${upload.sizeBytes}, "usedBytes" = "usedBytes" + ${BigInt(head.size)}
          WHERE id = ${upload.ownerId} AND "usedBytes" + "reservedBytes" - ${upload.sizeBytes} + ${BigInt(head.size)} <= "quotaBytes"
          RETURNING id`;
        if (moved.length === 0) throw new QuotaError("Not enough space to keep this file.");

        const kind = kindOf(upload.mimeType);
        if (upload.fileId) {
          const file = await tx.file.findFirst({ where: { id: upload.fileId, ownerId: upload.ownerId, trashedAt: null } });
          if (!file) throw notFound("file");
          const last = await tx.fileVersion.aggregate({ where: { fileId: file.id }, _max: { number: true } });
          const version = await tx.fileVersion.create({
            data: {
              fileId: file.id,
              ownerId: upload.ownerId,
              number: (last._max.number ?? 0) + 1,
              storageKey: upload.storageKey,
              sizeBytes: BigInt(head.size),
              mimeType: upload.mimeType,
              etag: head.etag,
              uploadedById: actorId,
            },
          });
          return tx.file.update({
            where: { id: file.id },
            data: { currentVersionId: version.id, sizeBytes: version.sizeBytes, mimeType: upload.mimeType, kind },
          });
        }

        if (upload.folderId) {
          const folder = await tx.folder.findFirst({ where: { id: upload.folderId, ownerId: upload.ownerId, trashedAt: null } });
          if (!folder) throw notFound("folder");
        }
        const name = await availableName(tx, "File", upload.ownerId, upload.folderId, upload.name);
        const file = await tx.file.create({
          data: {
            ownerId: upload.ownerId,
            folderId: upload.folderId,
            name,
            mimeType: upload.mimeType,
            kind,
            sizeBytes: BigInt(head.size),
          },
        });
        const version = await tx.fileVersion.create({
          data: {
            fileId: file.id,
            ownerId: upload.ownerId,
            number: 1,
            storageKey: upload.storageKey,
            sizeBytes: BigInt(head.size),
            mimeType: upload.mimeType,
            etag: head.etag,
            uploadedById: actorId,
          },
        });
        return tx.file.update({ where: { id: file.id }, data: { currentVersionId: version.id } });
      });
    } catch (error) {
      // Another upload took the same name a moment earlier: pick the next free one.
      if (isUniqueViolation(error) && attempt < 5) continue;
      if (error instanceof AppError && error.status === 409) throw error;
      await closeUpload(upload, "FAILED", error instanceof AppError ? error.message : "The upload couldn't be saved.");
      throw error;
    }
  }
}
