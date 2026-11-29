import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { db } from "@/lib/db";
import { createFolder, listFolder, moveFolder, renameFolder } from "@/lib/drive/folders";
import { contentUrl, deleteForever, listVersions, renameFile, restoreItem, textPreview, trashItem } from "@/lib/drive/files";
import { listShares, removeShare, sharedWithMe, shareItem, updateShareRole } from "@/lib/drive/shares";
import { createLink } from "@/lib/drive/links";
import { initiateUpload } from "@/lib/drive/uploads";
import { searchDrive } from "@/lib/drive/search";
import { searchSchema } from "@/lib/validation";
import { expectStatus, makeUser, resetDb, s3, text, upload } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

async function world() {
  const owner = await makeUser({ name: "Asha" });
  const viewer = await makeUser({ name: "Vikram" });
  const editor = await makeUser({ name: "Elena" });
  const stranger = await makeUser({ name: "Sam" });
  const team = await createFolder(owner.id, { parentId: null, name: "Team" });
  const nested = await createFolder(owner.id, { parentId: team.id, name: "Designs" });
  const privateFolder = await createFolder(owner.id, { parentId: null, name: "Private" });
  const shared = await upload(owner.id, { name: "spec.md", folderId: nested.id, body: text("# spec"), type: "text/markdown" });
  const secret = await upload(owner.id, { name: "salary.txt", folderId: privateFolder.id, body: text("secret") });
  await shareItem(owner.id, { targetType: "folder", targetId: team.id, email: viewer.email, role: "VIEWER" });
  await shareItem(owner.id, { targetType: "folder", targetId: team.id, email: editor.email, role: "EDITOR" });
  return { owner, viewer, editor, stranger, team, nested, privateFolder, shared, secret };
}

describe("tenant isolation", () => {
  it("returns 404 for everything another user owns and hasn't shared", async () => {
    const w = await world();
    const s = w.stranger.id;
    await expectStatus(listFolder(s, w.team.id), 404);
    await expectStatus(contentUrl(s, w.shared.id, { versionId: null, inline: false }), 404);
    await expectStatus(textPreview(s, w.shared.id, null), 404);
    await expectStatus(listVersions(s, w.shared.id), 404);
    await expectStatus(renameFile(s, { id: w.shared.id, name: "x.md" }), 404);
    await expectStatus(renameFolder(s, { id: w.team.id, name: "x" }), 404);
    await expectStatus(trashItem(s, { type: "file", id: w.shared.id }), 404);
    await expectStatus(createFolder(s, { parentId: w.team.id, name: "x" }), 404);
    await expectStatus(shareItem(s, { targetType: "file", targetId: w.shared.id, email: w.stranger.email, role: "EDITOR" }), 404);
    await expectStatus(createLink(s, { fileId: w.shared.id, expiresInDays: 0, password: null, maxDownloads: 0 }), 404);
    await expectStatus(initiateUpload(s, { folderId: w.team.id, fileId: null, name: "x.txt", size: 1, type: "" }), 404);
    await expectStatus(initiateUpload(s, { folderId: null, fileId: w.shared.id, name: "x.txt", size: 1, type: "" }), 404);
    const hits = await searchDrive(s, searchSchema.parse({ q: "spec" }));
    expect(hits).toHaveLength(0);
  });

  it("keeps the bucket private: objects can't be read without a valid, unexpired signature", async () => {
    const w = await world();
    const version = await db.fileVersion.findFirstOrThrow({ where: { fileId: w.secret.id } });
    const direct = `${process.env.S3_ENDPOINT}/${process.env.S3_BUCKET}/${version.storageKey}`;
    expect((await fetch(direct)).status).toBe(403);

    const url = await contentUrl(w.owner.id, w.secret.id, { versionId: null, inline: false });
    const ok = await fetch(url);
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe("secret");
    expect(ok.headers.get("content-disposition")).toMatch(/^attachment; filename="salary.txt"/);

    // Pointing a signed URL at another object breaks the signature.
    const other = await db.fileVersion.findFirstOrThrow({ where: { fileId: w.shared.id } });
    expect((await fetch(url.replace(version.storageKey, other.storageKey))).status).toBe(403);

    const shortLived = await getSignedUrl(
      s3(),
      new GetObjectCommand({ Bucket: process.env.S3_BUCKET, Key: version.storageKey }),
      { expiresIn: 1 },
    );
    await new Promise((r) => setTimeout(r, 2100));
    expect((await fetch(shortLived)).status).toBe(403);
  });
});

describe("shared folders", () => {
  it("lets viewers browse and read the shared subtree only", async () => {
    const w = await world();
    const listing = await listFolder(w.viewer.id, w.nested.id);
    expect(listing.role).toBe("VIEWER");
    // The breadcrumb starts at the shared folder, never above it.
    expect(listing.breadcrumb.map((b) => b.name)).toEqual(["Team", "Designs"]);
    expect((await textPreview(w.viewer.id, w.shared.id, null)).text).toBe("# spec");
    await expectStatus(listFolder(w.viewer.id, w.privateFolder.id), 404);
    await expectStatus(contentUrl(w.viewer.id, w.secret.id, { versionId: null, inline: false }), 404);
  });

  it("refuses edits from viewers with 403", async () => {
    const w = await world();
    const v = w.viewer.id;
    await expectStatus(renameFile(v, { id: w.shared.id, name: "x.md" }), 403);
    await expectStatus(createFolder(v, { parentId: w.team.id, name: "x" }), 403);
    await expectStatus(trashItem(v, { type: "file", id: w.shared.id }), 403);
    await expectStatus(initiateUpload(v, { folderId: w.team.id, fileId: null, name: "x.txt", size: 1, type: "" }), 403);
    await expectStatus(initiateUpload(v, { folderId: null, fileId: w.shared.id, name: "x.txt", size: 1, type: "" }), 403);
  });

  it("lets editors add, rename, move and trash inside the share, but not share or delete for good", async () => {
    const w = await world();
    const e = w.editor.id;
    const sub = await createFolder(e, { parentId: w.team.id, name: "From Elena" });
    expect(sub.ownerId).toBe(w.owner.id);
    await renameFile(e, { id: w.shared.id, name: "spec-v2.md" });
    await moveFolder(e, { id: sub.id, targetFolderId: w.nested.id });
    await expectStatus(moveFolder(e, { id: sub.id, targetFolderId: null }), 403); // owner's root isn't theirs
    await expectStatus(moveFolder(e, { id: sub.id, targetFolderId: w.privateFolder.id }), 404);
    await expectStatus(shareItem(e, { targetType: "folder", targetId: w.team.id, email: w.stranger.email, role: "VIEWER" }), 403);
    await expectStatus(createLink(e, { fileId: w.shared.id, expiresInDays: 0, password: null, maxDownloads: 0 }), 403);
    await trashItem(e, { type: "file", id: w.shared.id });
    await expectStatus(restoreItem(e, { type: "file", id: w.shared.id }), 404);
    await expectStatus(deleteForever(e, { type: "file", id: w.shared.id }), 404);
    await restoreItem(w.owner.id, { type: "file", id: w.shared.id });
  });

  it("uses the strongest share when several apply", async () => {
    const w = await world();
    await shareItem(w.owner.id, { targetType: "file", targetId: w.shared.id, email: w.viewer.email, role: "EDITOR" });
    await renameFile(w.viewer.id, { id: w.shared.id, name: "renamed.md" });
    await expectStatus(renameFolder(w.viewer.id, { id: w.nested.id, name: "x" }), 403);
  });

  it("hides trashed items from grantees and lists what's shared with them", async () => {
    const w = await world();
    expect((await sharedWithMe(w.viewer.id)).map((s) => s.name)).toEqual(["Team"]);
    await trashItem(w.owner.id, { type: "folder", id: w.team.id });
    expect(await sharedWithMe(w.viewer.id)).toHaveLength(0);
    await expectStatus(listFolder(w.viewer.id, w.nested.id), 404);
    await expectStatus(contentUrl(w.viewer.id, w.shared.id, { versionId: null, inline: true }), 404);
  });

  it("revoking a share removes access immediately; only the owner manages shares", async () => {
    const w = await world();
    const shares = await listShares(w.owner.id, { targetType: "folder", targetId: w.team.id });
    expect(shares.map((s) => [s.grantee.name, s.role])).toEqual([
      ["Vikram", "VIEWER"],
      ["Elena", "EDITOR"],
    ]);
    const viewerShare = shares[0];
    await expectStatus(updateShareRole(w.editor.id, viewerShare.id, "EDITOR"), 404);
    await expectStatus(listShares(w.editor.id, { targetType: "folder", targetId: w.team.id }), 403);
    await removeShare(w.owner.id, viewerShare.id);
    await expectStatus(listFolder(w.viewer.id, w.team.id), 404);
    // A grantee may remove an item from their own "Shared with me".
    await removeShare(w.editor.id, shares[1].id);
    await expectStatus(listFolder(w.editor.id, w.team.id), 404);
  });

  it("only shares with existing accounts, never with yourself", async () => {
    const w = await world();
    await expectStatus(shareItem(w.owner.id, { targetType: "file", targetId: w.shared.id, email: "nobody@example.test", role: "VIEWER" }), 404);
    await expectStatus(shareItem(w.owner.id, { targetType: "file", targetId: w.shared.id, email: w.owner.email, role: "VIEWER" }), 400);
  });
});
