import { randomBytes } from "node:crypto";
import { HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { db } from "@/lib/db";
import { completeUpload, initiateUpload } from "@/lib/drive/uploads";

export const MB = 1024 * 1024;

export const ALL_TABLES = [
  "LinkUnlock",
  "PublicLink",
  "Share",
  "StorageDeletion",
  "Upload",
  "FileVersion",
  "File",
  "Folder",
  "Session",
  "RateLimit",
  "User",
];

export async function resetDb() {
  // File.currentVersionId <-> FileVersion is circular; TRUNCATE ... CASCADE handles it.
  await db.$executeRawUnsafe(`TRUNCATE ${ALL_TABLES.map((t) => `"${t}"`).join(",")} CASCADE`);
}

let n = 0;
export async function makeUser(opts: { quotaBytes?: number; name?: string } = {}) {
  n++;
  const id = `${Date.now().toString(36)}${n}`;
  return db.user.create({
    data: {
      name: opts.name ?? `User ${n}`,
      email: `user-${id}@example.test`,
      passwordHash: "x",
      quotaBytes: BigInt(opts.quotaBytes ?? 100 * MB),
    },
  });
}

/** A client with the emulator's credentials, for inspecting storage directly. */
export function s3() {
  return new S3Client({
    endpoint: process.env.S3_ENDPOINT,
    region: "us-east-1",
    forcePathStyle: true,
    credentials: { accessKeyId: process.env.S3_ACCESS_KEY_ID!, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY! },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
}

export async function objectExists(key: string): Promise<boolean> {
  try {
    await s3().send(new HeadObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key }));
    return true;
  } catch {
    return false;
  }
}

/** Writes an object straight into storage, bypassing the presigned URL (to simulate tampering). */
export async function putRaw(key: string, body: Buffer, contentType: string) {
  await s3().send(new PutObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key, Body: body, ContentType: contentType }));
}

export const text = (s: string) => Buffer.from(s, "utf8");

/** 1x1 transparent PNG. */
export const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d4948445200000001000000010806000000" +
    "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082",
  "hex",
);

/** Sends the bytes the way the browser does: to the presigned URL(s), never via the app. */
export async function putTicket(ticket: Awaited<ReturnType<typeof initiateUpload>>, body: Buffer) {
  if (ticket.method === "single") {
    const res = await fetch(ticket.url, { method: "PUT", body: new Uint8Array(body), headers: ticket.headers });
    if (!res.ok) throw new Error(`PUT failed: ${res.status} ${await res.text()}`);
    return;
  }
  let offset = 0;
  for (const part of ticket.parts) {
    const res = await fetch(part.url, { method: "PUT", body: new Uint8Array(body.subarray(offset, offset + part.size)) });
    if (!res.ok) throw new Error(`part PUT failed: ${res.status}`);
    offset += part.size;
  }
}

/** Full upload: initiate, PUT to storage, confirm. */
export async function upload(
  actorId: string,
  opts: { name: string; body: Buffer; type?: string; folderId?: string | null; fileId?: string | null },
) {
  const ticket = await initiateUpload(actorId, {
    folderId: opts.folderId ?? null,
    fileId: opts.fileId ?? null,
    name: opts.name,
    size: opts.body.length,
    type: opts.type ?? "text/plain",
  });
  await putTicket(ticket, opts.body);
  return completeUpload(actorId, ticket.uploadId);
}

export const randomMarker = () => `CNMARK${randomBytes(12).toString("hex")}`;

export async function expectStatus(promise: Promise<unknown>, status: number) {
  try {
    await promise;
  } catch (error) {
    const s = (error as { status?: number }).status;
    if (s === status) return error as Error;
    throw new Error(`Expected status ${status}, got ${s ?? "a non-app error"}: ${(error as Error).message}`);
  }
  throw new Error(`Expected status ${status}, but it succeeded`);
}
