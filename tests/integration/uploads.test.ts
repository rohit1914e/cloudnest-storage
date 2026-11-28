import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { abortUpload, completeUpload, expireStaleUploads, initiateUpload } from "@/lib/drive/uploads";
import { deleteVersion, listVersions, restoreVersion } from "@/lib/drive/files";
import { createFolder } from "@/lib/drive/folders";
import { expectStatus, makeUser, MB, objectExists, PNG, putRaw, putTicket, resetDb, text, upload } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const user = (id: string) => db.user.findUniqueOrThrow({ where: { id } });

describe("direct-to-storage uploads", () => {
  it("stores the bytes in object storage and only metadata in PostgreSQL", async () => {
    const me = await makeUser();
    const file = await upload(me.id, { name: "notes.txt", body: text("hello nest") });
    expect(file.name).toBe("notes.txt");
    expect(file.kind).toBe("TEXT");
    expect(Number(file.sizeBytes)).toBe(10);
    const version = await db.fileVersion.findUniqueOrThrow({ where: { id: file.currentVersionId! } });
    expect(version.storageKey).toMatch(new RegExp(`^u/${me.id}/[0-9a-f-]{36}$`));
    expect(await objectExists(version.storageKey)).toBe(true);
    const after = await user(me.id);
    expect(Number(after.usedBytes)).toBe(10);
    expect(Number(after.reservedBytes)).toBe(0);
  });

  it("signs size and type into the PUT URL, so storage refuses a different body", async () => {
    const me = await makeUser();
    const ticket = await initiateUpload(me.id, { folderId: null, fileId: null, name: "a.txt", size: 5, type: "text/plain" });
    if (ticket.method !== "single") throw new Error("expected single");
    const longer = await fetch(ticket.url, { method: "PUT", body: new Uint8Array(text("much longer")), headers: ticket.headers });
    expect(longer.status).toBe(403);
    const otherType = await fetch(ticket.url, { method: "PUT", body: new Uint8Array(text("hello")), headers: { "Content-Type": "text/html" } });
    expect(otherType.status).toBe(403);
  });

  it("rejects an object whose size doesn't match the declaration, and releases the reservation", async () => {
    const me = await makeUser();
    const ticket = await initiateUpload(me.id, { folderId: null, fileId: null, name: "a.txt", size: 5, type: "text/plain" });
    const up = await db.upload.findUniqueOrThrow({ where: { id: ticket.uploadId } });
    expect(Number((await user(me.id)).reservedBytes)).toBe(5);
    await putRaw(up.storageKey, text("twelve bytes"), "text/plain");
    const err = await expectStatus(completeUpload(me.id, ticket.uploadId), 422);
    expect(err.message).toMatch(/declared/);
    const after = await user(me.id);
    expect(Number(after.reservedBytes)).toBe(0);
    expect(Number(after.usedBytes)).toBe(0);
    expect(await objectExists(up.storageKey)).toBe(false);
    expect(await db.file.count()).toBe(0);
  });

  it("rejects a content type that differs from the declared one", async () => {
    const me = await makeUser();
    const ticket = await initiateUpload(me.id, { folderId: null, fileId: null, name: "a.txt", size: 5, type: "text/plain" });
    const up = await db.upload.findUniqueOrThrow({ where: { id: ticket.uploadId } });
    await putRaw(up.storageKey, text("<b>!</b>").subarray(0, 5), "text/html");
    await expectStatus(completeUpload(me.id, ticket.uploadId), 422);
  });

  it("rejects content that isn't really the declared image type", async () => {
    const me = await makeUser();
    const fake = text("<script>alert(1)</script>");
    await expectStatus(upload(me.id, { name: "cat.png", body: fake, type: "image/png" }), 422);
    const ok = await upload(me.id, { name: "cat.png", body: PNG, type: "image/png" });
    expect(ok.kind).toBe("IMAGE");
  });

  it("fails cleanly when the bytes never reached storage", async () => {
    const me = await makeUser();
    const ticket = await initiateUpload(me.id, { folderId: null, fileId: null, name: "a.txt", size: 5, type: "text/plain" });
    await expectStatus(completeUpload(me.id, ticket.uploadId), 422);
    expect(Number((await user(me.id)).reservedBytes)).toBe(0);
  });

  it("confirms an upload once, even when two confirmations race", async () => {
    const me = await makeUser();
    const ticket = await initiateUpload(me.id, { folderId: null, fileId: null, name: "a.txt", size: 5, type: "text/plain" });
    await putTicket(ticket, text("hello"));
    const results = await Promise.allSettled([completeUpload(me.id, ticket.uploadId), completeUpload(me.id, ticket.uploadId)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.file.count()).toBe(1);
    expect(Number((await user(me.id)).usedBytes)).toBe(5);
  });

  it("only the uploader can confirm or cancel an upload", async () => {
    const me = await makeUser();
    const other = await makeUser();
    const ticket = await initiateUpload(me.id, { folderId: null, fileId: null, name: "a.txt", size: 5, type: "text/plain" });
    await putTicket(ticket, text("hello"));
    await expectStatus(completeUpload(other.id, ticket.uploadId), 404);
    await expectStatus(abortUpload(other.id, ticket.uploadId), 404);
  });

  it("cancelling releases the reservation and removes any uploaded bytes", async () => {
    const me = await makeUser();
    const ticket = await initiateUpload(me.id, { folderId: null, fileId: null, name: "a.txt", size: 5, type: "text/plain" });
    await putTicket(ticket, text("hello"));
    const up = await db.upload.findUniqueOrThrow({ where: { id: ticket.uploadId } });
    await abortUpload(me.id, ticket.uploadId);
    expect(Number((await user(me.id)).reservedBytes)).toBe(0);
    expect(await objectExists(up.storageKey)).toBe(false);
    await expectStatus(completeUpload(me.id, ticket.uploadId), 410);
  });

  it("expires abandoned uploads and gives their space back", async () => {
    const me = await makeUser();
    const ticket = await initiateUpload(me.id, { folderId: null, fileId: null, name: "a.txt", size: 4 * MB, type: "text/plain" });
    expect(Number((await user(me.id)).reservedBytes)).toBe(4 * MB);
    await db.upload.update({ where: { id: ticket.uploadId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await expireStaleUploads(me.id)).toBe(1);
    expect(Number((await user(me.id)).reservedBytes)).toBe(0);
    expect((await db.upload.findUniqueOrThrow({ where: { id: ticket.uploadId } })).status).toBe("EXPIRED");
  });

  it("uploads large files in parts (multipart) and verifies every part", async () => {
    const me = await makeUser();
    const body = Buffer.alloc(17 * MB, 7);
    const ticket = await initiateUpload(me.id, { folderId: null, fileId: null, name: "big.bin", size: body.length, type: "" });
    expect(ticket.method).toBe("multipart");
    if (ticket.method !== "multipart") return;
    expect(ticket.parts.map((p) => p.size)).toEqual([8 * MB, 8 * MB, 1 * MB]);
    // Missing a part: refused.
    const missing = await initiateUpload(me.id, { folderId: null, fileId: null, name: "big2.bin", size: body.length, type: "" });
    if (missing.method !== "multipart") return;
    await fetch(missing.parts[0].url, { method: "PUT", body: new Uint8Array(body.subarray(0, 8 * MB)) });
    await expectStatus(completeUpload(me.id, missing.uploadId), 422);

    await putTicket(ticket, body);
    const file = await completeUpload(me.id, ticket.uploadId);
    expect(Number(file.sizeBytes)).toBe(17 * MB);
    expect(file.mimeType).toBe("application/octet-stream");
    expect(Number((await user(me.id)).usedBytes)).toBe(17 * MB);
  });

  it("gives a free name when the upload's name is taken", async () => {
    const me = await makeUser();
    await upload(me.id, { name: "Report.txt", body: text("1") });
    const second = await upload(me.id, { name: "report.txt", body: text("2") });
    const third = await upload(me.id, { name: "report.txt", body: text("3") });
    expect(second.name).toBe("report (2).txt");
    expect(third.name).toBe("report (3).txt");
  });

  it("refuses to upload into a folder that was trashed after the upload started", async () => {
    const me = await makeUser();
    const folder = await createFolder(me.id, { parentId: null, name: "Inbox" });
    const ticket = await initiateUpload(me.id, { folderId: folder.id, fileId: null, name: "a.txt", size: 5, type: "text/plain" });
    await putTicket(ticket, text("hello"));
    await db.folder.update({ where: { id: folder.id }, data: { trashedAt: new Date() } });
    await expectStatus(completeUpload(me.id, ticket.uploadId), 404);
    expect(Number((await user(me.id)).reservedBytes)).toBe(0);
  });
});

describe("version history", () => {
  it("keeps every version on re-upload, restores an earlier one and deletes old ones", async () => {
    const me = await makeUser();
    const v1 = await upload(me.id, { name: "plan.md", body: text("first draft"), type: "text/markdown" });
    const v2 = await upload(me.id, { name: "plan.md", fileId: v1.id, body: text("second, longer draft"), type: "text/markdown" });
    expect(v2.id).toBe(v1.id);
    const { versions } = await listVersions(me.id, v1.id);
    expect(versions.map((v) => v.number)).toEqual([2, 1]);
    expect(Number((await user(me.id)).usedBytes)).toBe(11 + 20);

    const restored = await restoreVersion(me.id, v1.id, versions[1].id);
    expect(restored.currentVersionId).toBe(versions[1].id);
    expect(Number(restored.sizeBytes)).toBe(11);

    await expectStatus(deleteVersion(me.id, v1.id, versions[1].id), 409); // current one
    const freed = await deleteVersion(me.id, v1.id, versions[0].id);
    expect(freed).toBe(20);
    expect(await objectExists(versions[0].storageKey)).toBe(false);
    expect(Number((await user(me.id)).usedBytes)).toBe(11);
  });
});

describe("quota", () => {
  it("holds under concurrent uploads: reservations never exceed the quota", async () => {
    const me = await makeUser({ quotaBytes: 10 * MB });
    const size = 3 * MB;
    const attempts = await Promise.allSettled(
      Array.from({ length: 8 }, (_, i) =>
        initiateUpload(me.id, { folderId: null, fileId: null, name: `part-${i}.bin`, size, type: "" }),
      ),
    );
    const ok = attempts.filter((a) => a.status === "fulfilled");
    expect(ok).toHaveLength(3);
    for (const a of attempts) if (a.status === "rejected") expect((a.reason as { status: number }).status).toBe(413);
    expect(Number((await user(me.id)).reservedBytes)).toBe(9 * MB);

    const body = Buffer.alloc(size, 1);
    const tickets = ok.map((a) => (a as PromiseFulfilledResult<Awaited<ReturnType<typeof initiateUpload>>>).value);
    await Promise.all(tickets.map((t) => putTicket(t, body)));
    const done = await Promise.allSettled(tickets.map((t) => completeUpload(me.id, t.uploadId)));
    expect(done.every((d) => d.status === "fulfilled")).toBe(true);
    const after = await user(me.id);
    expect(Number(after.usedBytes)).toBe(9 * MB);
    expect(Number(after.reservedBytes)).toBe(0);

    await expectStatus(initiateUpload(me.id, { folderId: null, fileId: null, name: "x.bin", size: 2 * MB, type: "" }), 413);
  });

  it("is also enforced by the database itself, whatever the application does", async () => {
    const me = await makeUser({ quotaBytes: 1000 });
    await expect(db.$executeRaw`UPDATE "User" SET "usedBytes" = 1001 WHERE id = ${me.id}`).rejects.toThrow(/user_quota_holds/);
    const writes = await Promise.allSettled(
      Array.from({ length: 6 }, () => db.$executeRaw`UPDATE "User" SET "usedBytes" = "usedBytes" + 300 WHERE id = ${me.id}`),
    );
    expect(writes.filter((w) => w.status === "fulfilled")).toHaveLength(3);
    expect(Number((await user(me.id)).usedBytes)).toBe(900);
  });

  it("charges uploads into a shared folder to the folder's owner", async () => {
    const owner = await makeUser({ quotaBytes: 10 * MB });
    const editor = await makeUser({ quotaBytes: 10 * MB });
    const folder = await createFolder(owner.id, { parentId: null, name: "Team" });
    await db.share.create({ data: { ownerId: owner.id, granteeId: editor.id, folderId: folder.id, role: "EDITOR", createdById: owner.id } });
    const file = await upload(editor.id, { name: "from-editor.txt", folderId: folder.id, body: text("12345") });
    expect(file.ownerId).toBe(owner.id);
    expect(Number((await user(owner.id)).usedBytes)).toBe(5);
    expect(Number((await user(editor.id)).usedBytes)).toBe(0);
  });
});
