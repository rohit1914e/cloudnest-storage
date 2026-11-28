import "server-only";
import { randomUUID } from "node:crypto";
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateBucketCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  ListPartsCommand,
  PutBucketCorsCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
  type Part,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { limits } from "@/lib/config";

/**
 * The only module that talks to object storage. Everything goes through the S3
 * API, so the same code runs against the local emulator, Cloudflare R2, Supabase
 * Storage or AWS S3. File bytes never pass through PostgreSQL.
 */

type StorageConfig = {
  endpoint?: string;
  publicEndpoint?: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
};

function readConfig(): StorageConfig {
  const bucket = process.env.S3_BUCKET;
  const accessKeyId = process.env.S3_ACCESS_KEY_ID;
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY;
  if (!bucket || !accessKeyId || !secretAccessKey) {
    throw new Error("Object storage is not configured: set S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY.");
  }
  return {
    endpoint: process.env.S3_ENDPOINT || undefined,
    publicEndpoint: process.env.S3_PUBLIC_ENDPOINT || process.env.S3_ENDPOINT || undefined,
    region: process.env.S3_REGION || "us-east-1",
    bucket,
    accessKeyId,
    secretAccessKey,
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== "false",
  };
}

function makeClient(cfg: StorageConfig, endpoint: string | undefined) {
  return new S3Client({
    endpoint,
    region: cfg.region,
    forcePathStyle: cfg.forcePathStyle,
    credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
    // Only send checksums S3 requires. Default CRC32 trailers would end up in the
    // signed headers of presigned URLs, which browsers can't compute.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
}

type Clients = { cfg: StorageConfig; internal: S3Client; presign: S3Client };
const globalForStorage = globalThis as unknown as { cloudnestStorage?: Clients; cloudnestStorageKey?: string };

function clients(): Clients {
  const cfg = readConfig();
  const key = JSON.stringify(cfg);
  // Rebuilt if the environment changes (tests point at a fresh emulator per run).
  if (!globalForStorage.cloudnestStorage || globalForStorage.cloudnestStorageKey !== key) {
    globalForStorage.cloudnestStorage = {
      cfg,
      internal: makeClient(cfg, cfg.endpoint),
      // URLs handed to browsers must use the host they can reach.
      presign: makeClient(cfg, cfg.publicEndpoint),
    };
    globalForStorage.cloudnestStorageKey = key;
  }
  return globalForStorage.cloudnestStorage;
}

/** Object keys are random and never contain user input (names live in the database). */
export function newStorageKey(ownerId: string): string {
  return `u/${ownerId}/${randomUUID()}`;
}

/**
 * A URL the browser can PUT exactly one object to. Content-Type and Content-Length
 * are signed, so storage rejects a body of another size or type.
 */
export async function presignPut(key: string, contentType: string, size: number): Promise<string> {
  const { cfg, presign } = clients();
  return getSignedUrl(
    presign,
    new PutObjectCommand({ Bucket: cfg.bucket, Key: key, ContentType: contentType, ContentLength: size }),
    { expiresIn: limits.putUrlSeconds, signableHeaders: new Set(["content-type", "content-length"]) },
  );
}

export async function createMultipart(key: string, contentType: string): Promise<string> {
  const { cfg, internal } = clients();
  const res = await internal.send(new CreateMultipartUploadCommand({ Bucket: cfg.bucket, Key: key, ContentType: contentType }));
  if (!res.UploadId) throw new Error("Storage did not return a multipart upload id");
  return res.UploadId;
}

export async function presignPart(key: string, uploadId: string, partNumber: number, size: number, expiresIn: number) {
  const { cfg, presign } = clients();
  return getSignedUrl(
    presign,
    new UploadPartCommand({ Bucket: cfg.bucket, Key: key, UploadId: uploadId, PartNumber: partNumber, ContentLength: size }),
    { expiresIn, signableHeaders: new Set(["content-length"]) },
  );
}

/** Parts storage actually holds for a multipart upload (the client's word is not trusted). */
export async function listParts(key: string, uploadId: string): Promise<Part[]> {
  const { cfg, internal } = clients();
  const parts: Part[] = [];
  let marker: string | undefined;
  for (;;) {
    const res = await internal.send(
      new ListPartsCommand({ Bucket: cfg.bucket, Key: key, UploadId: uploadId, PartNumberMarker: marker }),
    );
    parts.push(...(res.Parts ?? []));
    if (!res.IsTruncated) break;
    marker = res.NextPartNumberMarker;
  }
  return parts.sort((a, b) => (a.PartNumber ?? 0) - (b.PartNumber ?? 0));
}

export async function completeMultipart(key: string, uploadId: string, parts: Part[]) {
  const { cfg, internal } = clients();
  await internal.send(
    new CompleteMultipartUploadCommand({
      Bucket: cfg.bucket,
      Key: key,
      UploadId: uploadId,
      MultipartUpload: { Parts: parts.map((p) => ({ ETag: p.ETag, PartNumber: p.PartNumber })) },
    }),
  );
}

export async function abortMultipart(key: string, uploadId: string) {
  const { cfg, internal } = clients();
  try {
    await internal.send(new AbortMultipartUploadCommand({ Bucket: cfg.bucket, Key: key, UploadId: uploadId }));
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }
}

export type ObjectHead = { size: number; contentType: string | null; etag: string | null };

/** Size and type of a stored object, or null if storage has no such object. */
export async function headObject(key: string): Promise<ObjectHead | null> {
  const { cfg, internal } = clients();
  try {
    const res = await internal.send(new HeadObjectCommand({ Bucket: cfg.bucket, Key: key }));
    return { size: Number(res.ContentLength ?? 0), contentType: res.ContentType ?? null, etag: res.ETag ?? null };
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

/** Reads bytes [start, end] (inclusive) of an object. */
export async function readRange(key: string, start: number, end: number): Promise<Buffer> {
  const { cfg, internal } = clients();
  const res = await internal.send(new GetObjectCommand({ Bucket: cfg.bucket, Key: key, Range: `bytes=${start}-${end}` }));
  if (!res.Body) return Buffer.alloc(0);
  return Buffer.from(await res.Body.transformToByteArray());
}

/**
 * A short-lived GET URL. Storage serves the response with the Content-Type and
 * Content-Disposition chosen here, not whatever the uploader declared.
 */
export async function presignGet(
  key: string,
  opts: { contentType: string; contentDisposition: string; expiresIn: number },
): Promise<string> {
  const { cfg, presign } = clients();
  return getSignedUrl(
    presign,
    new GetObjectCommand({
      Bucket: cfg.bucket,
      Key: key,
      ResponseContentType: opts.contentType,
      ResponseContentDisposition: opts.contentDisposition,
      ResponseCacheControl: "private, max-age=60",
    }),
    { expiresIn: opts.expiresIn },
  );
}

export async function deleteObject(key: string): Promise<void> {
  const { cfg, internal } = clients();
  try {
    await internal.send(new DeleteObjectCommand({ Bucket: cfg.bucket, Key: key }));
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }
}

/**
 * Creates the bucket and its CORS rule if missing. Used by the local emulator,
 * the seed script and tests; production buckets are configured once by hand.
 */
export async function ensureBucket(allowedOrigins: string[]): Promise<void> {
  const { cfg, internal } = clients();
  try {
    await internal.send(new HeadBucketCommand({ Bucket: cfg.bucket }));
  } catch (error) {
    if (!isNotFound(error)) throw error;
    await internal.send(new CreateBucketCommand({ Bucket: cfg.bucket }));
  }
  await internal.send(
    new PutBucketCorsCommand({
      Bucket: cfg.bucket,
      CORSConfiguration: {
        CORSRules: [
          {
            AllowedOrigins: allowedOrigins,
            AllowedMethods: ["PUT", "GET", "HEAD"],
            AllowedHeaders: ["content-type", "content-length"],
            ExposeHeaders: ["ETag"],
            MaxAgeSeconds: 3000,
          },
        ],
      },
    }),
  );
}

function isNotFound(error: unknown): boolean {
  const e = error as { name?: string; Code?: string; $metadata?: { httpStatusCode?: number } };
  return (
    e?.$metadata?.httpStatusCode === 404 ||
    e?.name === "NotFound" ||
    e?.name === "NoSuchKey" ||
    e?.name === "NoSuchBucket" ||
    e?.name === "NoSuchUpload"
  );
}
