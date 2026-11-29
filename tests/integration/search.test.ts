import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createFolder } from "@/lib/drive/folders";
import { trashItem } from "@/lib/drive/files";
import { shareItem } from "@/lib/drive/shares";
import { searchDrive } from "@/lib/drive/search";
import { searchSchema } from "@/lib/validation";
import { makeUser, PNG, resetDb, text, upload } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const search = (userId: string, q: Record<string, string>) => searchDrive(userId, searchSchema.parse(q));
const names = (hits: { name: string }[]) => hits.map((h) => h.name).sort();

describe("search", () => {
  it("finds by name, type and date across own and shared files, excluding trash and others' files", async () => {
    const me = await makeUser();
    const friend = await makeUser({ name: "Priya" });
    const stranger = await makeUser();
    const budget = await createFolder(me.id, { parentId: null, name: "Budget 2026" });
    await upload(me.id, { name: "budget-q1.csv", folderId: budget.id, body: text("a,b"), type: "text/csv" });
    await upload(me.id, { name: "Budget photo.png", body: PNG, type: "image/png" });
    const old = await upload(me.id, { name: "budget-old.txt", body: text("x") });
    await trashItem(me.id, { type: "file", id: old.id });

    const shared = await createFolder(friend.id, { parentId: null, name: "Shared plans" });
    const inner = await createFolder(friend.id, { parentId: shared.id, name: "Deep" });
    await upload(friend.id, { name: "budget-friend.txt", folderId: inner.id, body: text("y") });
    await upload(friend.id, { name: "budget-private.txt", body: text("z") });
    await shareItem(friend.id, { targetType: "folder", targetId: shared.id, email: me.email, role: "VIEWER" });
    await upload(stranger.id, { name: "budget-stranger.txt", body: text("s") });

    expect(names(await search(me.id, { q: "budget" }))).toEqual(
      ["Budget 2026", "Budget photo.png", "budget-friend.txt", "budget-q1.csv"].sort(),
    );
    expect(names(await search(me.id, { q: "budget", type: "IMAGE" }))).toEqual(["Budget photo.png"]);
    expect(names(await search(me.id, { q: "budget", owner: "others" }))).toEqual(["budget-friend.txt"]);
    const hit = (await search(me.id, { q: "friend" }))[0];
    expect(hit.location).toBe("Shared plans / Deep");
    expect(hit.ownerName).toBe("Priya");

    const today = new Date().toISOString().slice(0, 10);
    expect((await search(me.id, { q: "budget", from: today, to: today })).length).toBe(4);
    expect(await search(me.id, { q: "budget", to: "2020-01-01" })).toHaveLength(0);
  });

  it("treats % and _ in the query as plain text", async () => {
    const me = await makeUser();
    await upload(me.id, { name: "100% done.txt", body: text("a") });
    await upload(me.id, { name: "1000 done.txt", body: text("b") });
    expect(names(await search(me.id, { q: "100%" }))).toEqual(["100% done.txt"]);
    expect(names(await search(me.id, { q: "_" }))).toEqual([]);
  });
});
