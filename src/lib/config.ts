/** Limits and settings, read once from the environment. */

const MiB = 1024 * 1024;

function intEnv(name: string, fallback: number): number {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : fallback;
}

export const limits = {
  /** Quota for a new account. */
  defaultQuotaBytes: () => intEnv("DEFAULT_QUOTA_MB", 1024) * MiB,
  /** Largest single file. */
  maxFileBytes: 512 * MiB,
  /** Files above this go up in parts (S3 multipart upload). */
  multipartThreshold: 16 * MiB,
  /** Part size for multipart uploads (S3 minimum is 5 MiB). */
  partSize: 8 * MiB,
  /** How long a started upload may take before its reservation is released. */
  uploadTtlMs: 2 * 60 * 60 * 1000,
  /** Presigned PUT lifetime for single uploads and parts. */
  putUrlSeconds: 15 * 60,
  partUrlSeconds: 60 * 60,
  /** Presigned GET lifetimes: a download starts at once; media may seek for a while. */
  downloadUrlSeconds: 60,
  previewUrlSeconds: 5 * 60,
  /** Text previews read at most this much of a file. */
  textPreviewBytes: 256 * 1024,
  /** Trashed items are deleted for good after this many days. */
  trashRetentionDays: 30,
} as const;

export function appUrl(): string {
  return (process.env.APP_URL || "http://localhost:3130").replace(/\/$/, "");
}
