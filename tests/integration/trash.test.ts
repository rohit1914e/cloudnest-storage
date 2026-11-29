import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createFolder, listFolder } from "@/lib/drive/folders";
import { deleteForever, emptyTrash, listTrash, purgeExpiredTrash, restoreItem, trashItem } from "@/lib/drive/files";
import { largestFiles, storageUsage, uploadsOverTime } from "@/lib/drive/analytics";
import { makeUser, objectExists, PNG, resetDb, text, upload } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const used = async (id: string) => Number((await db.user.findUniqueOrThrow({ where: { id } })).usedBytes);
const keysOf = async (fileIds: string[]) =>
  (await db.fileVersion.findMany({ where: { fileId: { in: fileIds } } })).map((v) => v.storageKey);

describe("trash", () => {
  it("trashes a folder with everything inside and restores exactly that", async () => {
    const me = await makeUser();
    const trip = await createFolder(me.id, { parentId: null, name: "Trip" });
    const day1 = await createFolder(me.id, { parentId: trip.id, name: "Day 1" });
    const a = await upload(me.id, { name: "a.txt", folderId: day1.id, body: text("a") });
    const b = await upload(me.id, { name: "b.txt", folderId: trip.id, body: text("b") });
    // Trashed separately before the folder: stays in the trash after the folder is restored.
    await trashItem(me.id, { type: "file", id: b.id });
    await trashItem(me.id, { type: "folder", id: trip.id });
    expect((await listFolder(me.id, null)).folders).toHaveLength(0);
    const trash = await listTrash(me.id);
    expect(trash.map((t) => [t.type, t.name])).toEqual([
      ["folder", "Trip"],
      ["file", "b.txt"],
    ]);
    expect(trash[0].containedCount).toBe(2); // Day 1 and a.txt
    await restoreItem(me.id, { type: "folder", id: trip.id });
    expect((await listFolder(me.id, day1.id)).files.map((f) => f.id)).toEqual([a.id]);
    expect((await listFolder(me.id, trip.id)).files).toHaveLength(0);
    expect((await listTrash(me.id)).map((t) => t.name)).toEqual(["b.txt"]);
  });

  it("restores to the top level when the old folder is gone, renaming on a clash", async () => {
    const me = await makeUser();
    const docs = await createFolder(me.id, { parentId: null, name: "Docs" });
    const f = await upload(me.id, { name: "cv.txt", folderId: docs.id, body: text("cv") });
    await trashItem(me.id, { type: "file", id: f.id });
    await trashItem(me.id, { type: "folder", id: docs.id });
    await upload(me.id, { name: "cv.txt", body: text("new cv") });
    const restored = await restoreItem(me.id, { type: "file", id: f.id });
    expect(restored).toEqual({ name: "cv (2).txt", parentId: null });
  });

  it("deleting for good removes every version from storage and frees the space", async () => {
    const me = await makeUser();
    const folder = await createFolder(me.id, { parentId: null, name: "Old" });
    const f = await upload(me.id, { name: "draft.txt", folderId: folder.id, body: text("12345") });
    await upload(me.id, { name: "draft.txt", fileId: f.id, body: text("1234567890") });
    const keys = await keysOf([f.id]);
    expect(keys).toHaveLength(2);
    expect(await used(me.id)).toBe(15);
    await trashItem(me.id, { type: "folder", id: folder.id });
    expect(await used(me.id)).toBe(15); // trash still takes space
    const freed = await deleteForever(me.id, { type: "folder", id: folder.id });
    expect(freed).toBe(15);
    expect(await used(me.id)).toBe(0);
    for (const k of keys) expect(await objectExists(k)).toBe(false);
    expect(await db.storageDeletion.count()).toBe(0);
    expect(await db.file.count()).toBe(0);
  });

  it("empties the trash and purges items older than 30 days", async () => {
    const me = await makeUser();
    const a = await upload(me.id, { name: "a.txt", body: text("aa") });
    const b = await upload(me.id, { name: "b.txt", body: text("bbb") });
    await trashItem(me.id, { type: "file", id: a.id });
    await trashItem(me.id, { type: "file", id: b.id });
    await db.file.update({ where: { id: a.id }, data: { trashedAt: new Date(Date.now() - 31 * 86_400_000) } });
    expect(await purgeExpiredTrash(me.id)).toBe(2);
    expect((await listTrash(me.id)).map((t) => t.name)).toEqual(["b.txt"]);
    expect(await emptyTrash(me.id)).toBe(3);
    expect(await used(me.id)).toBe(0);
  });
});

describe("storage analytics", () => {
  it("accounts for every stored byte: current files by type + older versions + trash = used", async () => {
    const me = await makeUser();
    const notes = await upload(me.id, { name: "notes.md", body: text("0123456789"), type: "text/markdown" });
    await upload(me.id, { name: "notes.md", fileId: notes.id, body: text("01234567890123456789"), type: "text/markdown" });
    await upload(me.id, { name: "pixel.png", body: PNG, type: "image/png" });
    const junk = await upload(me.id, { name: "junk.txt", body: text("xyz") });
    await trashItem(me.id, { type: "file", id: junk.id });

    const usage = await storageUsage(me.id);
    const byKind = Object.fromEntries(usage.byKind.map((k) => [k.kind, k.bytes]));
    expect(byKind.TEXT).toBe(20);
    expect(byKind.IMAGE).toBe(PNG.length);
    expect(usage.olderVersionsBytes).toBe(10);
    expect(usage.trashBytes).toBe(3);
    const total = usage.byKind.reduce((s, k) => s + k.bytes, 0) + usage.olderVersionsBytes + usage.trashBytes;
    expect(total).toBe(usage.usedBytes);

    const largest = await largestFiles(me.id);
    expect(largest.map((f) => f.name)).toEqual(["pixel.png", "notes.md"]);

    const series = await uploadsOverTime(me.id, 30);
    expect(series).toHaveLength(30);
    const today = new Date().toISOString().slice(0, 10);
    expect(series.at(-1)).toEqual({ day: today, count: 4, bytes: 10 + 20 + PNG.length + 3 });
    expect(series.slice(0, -1).every((d) => d.count === 0)).toBe(true);
  });
});
