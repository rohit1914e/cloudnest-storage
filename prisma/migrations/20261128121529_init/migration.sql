-- CreateEnum
CREATE TYPE "FileKind" AS ENUM ('IMAGE', 'PDF', 'TEXT', 'AUDIO', 'VIDEO', 'DOCUMENT', 'ARCHIVE', 'OTHER');

-- CreateEnum
CREATE TYPE "UploadStatus" AS ENUM ('PENDING', 'COMPLETED', 'FAILED', 'ABORTED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ShareRole" AS ENUM ('VIEWER', 'EDITOR');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "quotaBytes" BIGINT NOT NULL,
    "usedBytes" BIGINT NOT NULL DEFAULT 0,
    "reservedBytes" BIGINT NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RateLimit" (
    "key" TEXT NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL,

    CONSTRAINT "RateLimit_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "Folder" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "parentId" TEXT,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "trashedAt" TIMESTAMP(3),
    "trashRootId" TEXT,

    CONSTRAINT "Folder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "File" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "folderId" TEXT,
    "name" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "kind" "FileKind" NOT NULL,
    "sizeBytes" BIGINT NOT NULL,
    "currentVersionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "trashedAt" TIMESTAMP(3),
    "trashRootId" TEXT,

    CONSTRAINT "File_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FileVersion" (
    "id" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "storageKey" TEXT NOT NULL,
    "sizeBytes" BIGINT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "etag" TEXT,
    "uploadedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FileVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Upload" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "uploaderId" TEXT NOT NULL,
    "folderId" TEXT,
    "fileId" TEXT,
    "name" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" BIGINT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "multipartUploadId" TEXT,
    "partSize" INTEGER,
    "status" "UploadStatus" NOT NULL DEFAULT 'PENDING',
    "failureReason" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "Upload_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Share" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "granteeId" TEXT NOT NULL,
    "fileId" TEXT,
    "folderId" TEXT,
    "role" "ShareRole" NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Share_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PublicLink" (
    "id" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "passwordHash" TEXT,
    "expiresAt" TIMESTAMP(3),
    "maxDownloads" INTEGER,
    "downloadCount" INTEGER NOT NULL DEFAULT 0,
    "revokedAt" TIMESTAMP(3),
    "lastAccessedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PublicLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LinkUnlock" (
    "id" TEXT NOT NULL,
    "linkId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LinkUnlock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StorageDeletion" (
    "id" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "notBefore" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StorageDeletion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Folder_ownerId_parentId_idx" ON "Folder"("ownerId", "parentId");

-- CreateIndex
CREATE INDEX "Folder_trashRootId_idx" ON "Folder"("trashRootId");

-- CreateIndex
CREATE UNIQUE INDEX "File_currentVersionId_key" ON "File"("currentVersionId");

-- CreateIndex
CREATE INDEX "File_ownerId_folderId_idx" ON "File"("ownerId", "folderId");

-- CreateIndex
CREATE INDEX "File_ownerId_updatedAt_idx" ON "File"("ownerId", "updatedAt");

-- CreateIndex
CREATE INDEX "File_trashRootId_idx" ON "File"("trashRootId");

-- CreateIndex
CREATE UNIQUE INDEX "FileVersion_storageKey_key" ON "FileVersion"("storageKey");

-- CreateIndex
CREATE INDEX "FileVersion_ownerId_createdAt_idx" ON "FileVersion"("ownerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "FileVersion_fileId_number_key" ON "FileVersion"("fileId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "Upload_storageKey_key" ON "Upload"("storageKey");

-- CreateIndex
CREATE INDEX "Upload_ownerId_status_idx" ON "Upload"("ownerId", "status");

-- CreateIndex
CREATE INDEX "Upload_status_expiresAt_idx" ON "Upload"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "Share_fileId_idx" ON "Share"("fileId");

-- CreateIndex
CREATE INDEX "Share_folderId_idx" ON "Share"("folderId");

-- CreateIndex
CREATE UNIQUE INDEX "Share_granteeId_fileId_key" ON "Share"("granteeId", "fileId");

-- CreateIndex
CREATE UNIQUE INDEX "Share_granteeId_folderId_key" ON "Share"("granteeId", "folderId");

-- CreateIndex
CREATE UNIQUE INDEX "PublicLink_tokenHash_key" ON "PublicLink"("tokenHash");

-- CreateIndex
CREATE INDEX "PublicLink_fileId_idx" ON "PublicLink"("fileId");

-- CreateIndex
CREATE UNIQUE INDEX "LinkUnlock_tokenHash_key" ON "LinkUnlock"("tokenHash");

-- CreateIndex
CREATE INDEX "LinkUnlock_linkId_idx" ON "LinkUnlock"("linkId");

-- CreateIndex
CREATE UNIQUE INDEX "StorageDeletion_storageKey_key" ON "StorageDeletion"("storageKey");

-- CreateIndex
CREATE INDEX "StorageDeletion_notBefore_idx" ON "StorageDeletion"("notBefore");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Folder" ADD CONSTRAINT "Folder_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Folder" ADD CONSTRAINT "Folder_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Folder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "File" ADD CONSTRAINT "File_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "File" ADD CONSTRAINT "File_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "Folder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "File" ADD CONSTRAINT "File_currentVersionId_fkey" FOREIGN KEY ("currentVersionId") REFERENCES "FileVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FileVersion" ADD CONSTRAINT "FileVersion_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "File"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FileVersion" ADD CONSTRAINT "FileVersion_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FileVersion" ADD CONSTRAINT "FileVersion_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Upload" ADD CONSTRAINT "Upload_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Share" ADD CONSTRAINT "Share_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Share" ADD CONSTRAINT "Share_granteeId_fkey" FOREIGN KEY ("granteeId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Share" ADD CONSTRAINT "Share_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "File"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Share" ADD CONSTRAINT "Share_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "Folder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublicLink" ADD CONSTRAINT "PublicLink_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "File"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublicLink" ADD CONSTRAINT "PublicLink_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LinkUnlock" ADD CONSTRAINT "LinkUnlock_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "PublicLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Integrity rules Prisma can't express. These are the real guarantees; the
-- application checks the same things first only to give friendlier messages.
-- ---------------------------------------------------------------------------

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Quota: confirmed plus reserved bytes can never exceed the account's quota,
-- however many uploads confirm at once (each UPDATE locks the user row).
ALTER TABLE "User" ADD CONSTRAINT "user_quota_holds"
  CHECK ("usedBytes" >= 0 AND "reservedBytes" >= 0 AND "usedBytes" + "reservedBytes" <= "quotaBytes");

-- Names: 1-255 characters, no slashes or control characters, no "." or "..",
-- no leading/trailing whitespace.
ALTER TABLE "Folder" ADD CONSTRAINT "folder_name_valid"
  CHECK (char_length("name") BETWEEN 1 AND 255 AND strpos("name", '/') = 0 AND strpos("name", chr(92)) = 0 AND "name" !~ '[[:cntrl:]]' AND "name" NOT IN ('.', '..') AND "name" = btrim("name"));
ALTER TABLE "File" ADD CONSTRAINT "file_name_valid"
  CHECK (char_length("name") BETWEEN 1 AND 255 AND strpos("name", '/') = 0 AND strpos("name", chr(92)) = 0 AND "name" !~ '[[:cntrl:]]' AND "name" NOT IN ('.', '..') AND "name" = btrim("name"));

-- No two live folders (or two live files) with the same name, ignoring case,
-- in one place. Root items have a NULL parent, hence NULLS NOT DISTINCT.
CREATE UNIQUE INDEX "folder_name_unique" ON "Folder" ("ownerId", "parentId", lower("name")) NULLS NOT DISTINCT WHERE "trashedAt" IS NULL;
CREATE UNIQUE INDEX "file_name_unique" ON "File" ("ownerId", "folderId", lower("name")) NULLS NOT DISTINCT WHERE "trashedAt" IS NULL;

-- Search by name.
CREATE INDEX "file_name_trgm" ON "File" USING gin (lower("name") gin_trgm_ops);
CREATE INDEX "folder_name_trgm" ON "Folder" USING gin (lower("name") gin_trgm_ops);

-- A tree never mixes owners: a folder's parent, a file's folder, a version's
-- file, a share's target and a link's file all belong to the same owner.
CREATE UNIQUE INDEX "folder_id_owner" ON "Folder" ("id", "ownerId");
CREATE UNIQUE INDEX "file_id_owner" ON "File" ("id", "ownerId");
CREATE UNIQUE INDEX "version_id_file" ON "FileVersion" ("id", "fileId");
ALTER TABLE "Folder" ADD CONSTRAINT "folder_parent_same_owner"
  FOREIGN KEY ("parentId", "ownerId") REFERENCES "Folder" ("id", "ownerId") ON DELETE CASCADE;
ALTER TABLE "File" ADD CONSTRAINT "file_folder_same_owner"
  FOREIGN KEY ("folderId", "ownerId") REFERENCES "Folder" ("id", "ownerId") ON DELETE CASCADE;
ALTER TABLE "FileVersion" ADD CONSTRAINT "version_file_same_owner"
  FOREIGN KEY ("fileId", "ownerId") REFERENCES "File" ("id", "ownerId") ON DELETE CASCADE;
ALTER TABLE "Share" ADD CONSTRAINT "share_file_same_owner"
  FOREIGN KEY ("fileId", "ownerId") REFERENCES "File" ("id", "ownerId") ON DELETE CASCADE;
ALTER TABLE "Share" ADD CONSTRAINT "share_folder_same_owner"
  FOREIGN KEY ("folderId", "ownerId") REFERENCES "Folder" ("id", "ownerId") ON DELETE CASCADE;
ALTER TABLE "PublicLink" ADD CONSTRAINT "link_file_same_owner"
  FOREIGN KEY ("fileId", "ownerId") REFERENCES "File" ("id", "ownerId") ON DELETE CASCADE;

-- A file's current version must be one of its own versions (in addition to Prisma's
-- plain foreign key). Deferred, so a file
-- and all its versions can be deleted in one statement.
ALTER TABLE "File" ADD CONSTRAINT "file_current_version_own"
  FOREIGN KEY ("currentVersionId", "id") REFERENCES "FileVersion" ("id", "fileId")
  DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE "File" ADD CONSTRAINT "file_size_nonneg" CHECK ("sizeBytes" >= 0);
ALTER TABLE "FileVersion" ADD CONSTRAINT "version_size_nonneg" CHECK ("sizeBytes" >= 0 AND "number" >= 1);
ALTER TABLE "Upload" ADD CONSTRAINT "upload_size_nonneg" CHECK ("sizeBytes" >= 0);

-- A share targets exactly one file or one folder, and never the owner themself.
ALTER TABLE "Share" ADD CONSTRAINT "share_one_target" CHECK (num_nonnulls("fileId", "folderId") = 1);
ALTER TABLE "Share" ADD CONSTRAINT "share_not_self" CHECK ("granteeId" <> "ownerId");

-- A public link can never be downloaded more times than its limit allows.
ALTER TABLE "PublicLink" ADD CONSTRAINT "link_download_limit"
  CHECK ("downloadCount" >= 0 AND ("maxDownloads" IS NULL OR ("maxDownloads" > 0 AND "downloadCount" <= "maxDownloads")));

-- Folders form a tree: moving a folder into itself or one of its descendants is
-- rejected. The per-owner advisory lock serialises concurrent moves, so two moves
-- that are each fine alone (A into B, B into A) can't together create a cycle.
CREATE FUNCTION folder_prevent_cycle() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_depth integer;
  v_found boolean;
BEGIN
  IF NEW."parentId" IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW."parentId" IS NOT DISTINCT FROM OLD."parentId" THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('folder-tree:' || NEW."ownerId", 0));
  WITH RECURSIVE ancestors(id, "parentId", depth) AS (
    SELECT f.id, f."parentId", 1 FROM "Folder" f WHERE f.id = NEW."parentId"
    UNION ALL
    SELECT p.id, p."parentId", a.depth + 1 FROM "Folder" p JOIN ancestors a ON p.id = a."parentId" WHERE a.depth < 1000
  )
  SELECT bool_or(a.id = NEW.id), max(a.depth) INTO v_found, v_depth FROM ancestors a;
  IF v_found THEN
    RAISE EXCEPTION 'folder_cycle: a folder cannot be moved inside itself' USING ERRCODE = 'check_violation';
  END IF;
  IF v_depth >= 50 THEN
    RAISE EXCEPTION 'folder_too_deep: folders can be nested at most 50 levels' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER folder_prevent_cycle
  BEFORE INSERT OR UPDATE OF "parentId" ON "Folder"
  FOR EACH ROW EXECUTE FUNCTION folder_prevent_cycle();
