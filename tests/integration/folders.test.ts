import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createFolder, listFolder, moveFolder, moveTargets, renameFolder } from "@/lib/drive/folders";
import { moveFile, renameFile, trashItem } from "@/lib/drive/files";
import { expectStatus, makeUser, resetDb, text, upload } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

describe("folder tree", () => {
  it("creates nested folders and lists them with a breadcrumb", async () => {
    const me = await makeUser();
    const work = await createFolder(me.id, { parentId: null, name: "Work" });
    const q4 = await createFolder(me.id, { parentId: work.id, name: "Q4" });
    await upload(me.id, { name: "brief.txt", folderId: q4.id, body: text("brief") });
    const root = await listFolder(me.id, null);
    expect(root.folders.map((f) => [f.name, f.itemCount])).toEqual([["Work", 1]]);
    const inner = await listFolder(me.id, q4.id);
    expect(inner.breadcrumb.map((b) => b.name)).toEqual(["Work", "Q4"]);
    expect(inner.files.map((f) => f.name)).toEqual(["brief.txt"]);
  });

  it("rejects duplicate names in one place, ignoring case, but allows them elsewhere", async () => {
    const me = await makeUser();
    const a = await createFolder(me.id, { parentId: null, name: "Photos" });
    await expectStatus(createFolder(me.id, { parentId: null, name: "photos" }), 409);
    await createFolder(me.id, { parentId: a.id, name: "Photos" }); // different parent
    const other = await makeUser();
    await createFolder(other.id, { parentId: null, name: "Photos" }); // different owner
    const b = await createFolder(me.id, { parentId: null, name: "Archive" });
    await expectStatus(renameFolder(me.id, { id: b.id, name: "PHOTOS" }), 409);
  });

  it("frees a name once the folder holding it is in the trash", async () => {
    const me = await makeUser();
    const a = await createFolder(me.id, { parentId: null, name: "Drafts" });
    await trashItem(me.id, { type: "folder", id: a.id });
    await createFolder(me.id, { parentId: null, name: "Drafts" });
  });

  it("enforces name rules in the database too", async () => {
    const me = await makeUser();
    await expect(db.folder.create({ data: { ownerId: me.id, name: "a/b" } })).rejects.toThrow(/folder_name_valid/);
    await expect(db.folder.create({ data: { ownerId: me.id, name: " padded" } })).rejects.toThrow(/folder_name_valid/);
    await expect(db.folder.create({ data: { ownerId: me.id, name: ".." } })).rejects.toThrow(/folder_name_valid/);
  });

  it("moves folders and files, and renames files with collision checks", async () => {
    const me = await makeUser();
    const a = await createFolder(me.id, { parentId: null, name: "A" });
    const b = await createFolder(me.id, { parentId: null, name: "B" });
    await moveFolder(me.id, { id: b.id, targetFolderId: a.id });
    expect((await listFolder(me.id, a.id)).folders.map((f) => f.name)).toEqual(["B"]);
    const f1 = await upload(me.id, { name: "one.txt", body: text("1") });
    await upload(me.id, { name: "two.txt", folderId: b.id, body: text("2") });
    await moveFile(me.id, { id: f1.id, targetFolderId: b.id });
    await expectStatus(renameFile(me.id, { id: f1.id, name: "TWO.txt" }), 409);
    const targets = await moveTargets(me.id, me.id);
    expect(targets.map((t) => t.path)).toEqual(["My files (top level)", "A", "A / B"]);
  });

  it("never lets a folder move into itself or a descendant", async () => {
    const me = await makeUser();
    const a = await createFolder(me.id, { parentId: null, name: "A" });
    const b = await createFolder(me.id, { parentId: a.id, name: "B" });
    const c = await createFolder(me.id, { parentId: b.id, name: "C" });
    await expectStatus(moveFolder(me.id, { id: a.id, targetFolderId: a.id }), 409);
    await expectStatus(moveFolder(me.id, { id: a.id, targetFolderId: c.id }), 409);
    // The database trigger rejects it even when the application check is bypassed.
    await expect(db.folder.update({ where: { id: a.id }, data: { parentId: c.id } })).rejects.toThrow(/folder_cycle/);
  });

  it("serialises concurrent moves so two swaps can't create a cycle", async () => {
    for (let round = 0; round < 5; round++) {
      const me = await makeUser();
      const a = await createFolder(me.id, { parentId: null, name: "A" });
      const b = await createFolder(me.id, { parentId: null, name: "B" });
      const results = await Promise.allSettled([
        db.folder.update({ where: { id: a.id }, data: { parentId: b.id } }),
        db.folder.update({ where: { id: b.id }, data: { parentId: a.id } }),
      ]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const rows = await db.folder.findMany({ where: { ownerId: me.id }, select: { id: true, parentId: true } });
      expect(rows.filter((r) => r.parentId === null)).toHaveLength(1);
    }
  });

  it("refuses to mix two owners' trees", async () => {
    const me = await makeUser();
    const other = await makeUser();
    const mine = await createFolder(me.id, { parentId: null, name: "Mine" });
    const theirs = await createFolder(other.id, { parentId: null, name: "Theirs" });
    // Not visible to me at all: 404.
    await expectStatus(moveFolder(me.id, { id: mine.id, targetFolderId: theirs.id }), 404);
    // Even shared with edit rights, items stay within their owner's tree.
    await db.share.create({ data: { ownerId: other.id, granteeId: me.id, folderId: theirs.id, role: "EDITOR", createdById: other.id } });
    await expectStatus(moveFolder(me.id, { id: mine.id, targetFolderId: theirs.id }), 400);
    await expect(db.folder.update({ where: { id: mine.id }, data: { parentId: theirs.id } })).rejects.toThrow(/same_owner/);
  });
});
