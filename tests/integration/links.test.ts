import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createLink, linkPreviewUrl, linkState, listLinks, redeemDownload, resolveLink, revokeLink, unlockLink } from "@/lib/drive/links";
import { trashItem } from "@/lib/drive/files";
import { expectStatus, makeUser, resetDb, text, upload } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

async function setup(opts: { expiresInDays?: number; password?: string | null; maxDownloads?: number } = {}) {
  const owner = await makeUser();
  const file = await upload(owner.id, { name: "handbook.txt", body: text("welcome to the team") });
  const { link, token } = await createLink(owner.id, {
    fileId: file.id,
    expiresInDays: opts.expiresInDays ?? 0,
    password: opts.password ?? null,
    maxDownloads: opts.maxDownloads ?? 0,
  });
  return { owner, file, link, token };
}

describe("public links", () => {
  it("stores only a hash of the token and serves the file as a download", async () => {
    const { link, token } = await setup();
    expect(link.tokenHash).not.toContain(token);
    expect(JSON.stringify(await db.publicLink.findMany())).not.toContain(token);
    expect(await resolveLink(token)).not.toBeNull();
    const res = await fetch(await redeemDownload(token, undefined));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("welcome to the team");
    expect(res.headers.get("content-disposition")).toMatch(/^attachment/);
    expect((await db.publicLink.findUniqueOrThrow({ where: { id: link.id } })).downloadCount).toBe(1);
  });

  it("stops working the moment it is revoked", async () => {
    const { owner, link, token } = await setup();
    await revokeLink(owner.id, link.id);
    expect(await resolveLink(token)).toBeNull();
    await expectStatus(redeemDownload(token, undefined), 404);
    expect(linkState((await listLinks(owner.id, link.fileId))[0])).toBe("revoked");
  });

  it("stops working once expired", async () => {
    const { link, token } = await setup({ expiresInDays: 7 });
    expect(await resolveLink(token)).not.toBeNull();
    await db.publicLink.update({ where: { id: link.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await resolveLink(token)).toBeNull();
    await expectStatus(redeemDownload(token, undefined), 404);
  });

  it("stops working while the file is in the trash", async () => {
    const { owner, file, token } = await setup();
    await trashItem(owner.id, { type: "file", id: file.id });
    expect(await resolveLink(token)).toBeNull();
  });

  it("allows exactly the download limit, even under concurrent requests", async () => {
    const { link, token } = await setup({ maxDownloads: 3 });
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => redeemDownload(token, undefined)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    expect((await db.publicLink.findUniqueOrThrow({ where: { id: link.id } })).downloadCount).toBe(3);
    expect(await resolveLink(token)).toBeNull();
    // Previews would bypass the count, so links with a limit don't offer them.
    const other = await setup({ maxDownloads: 5 });
    await expectStatus(linkPreviewUrl(other.token, undefined), 403);
  });

  it("requires the password, stores it hashed, and rate-limits guesses", async () => {
    const { link, token } = await setup({ password: "harbour-lights" });
    expect(link.passwordHash).toMatch(/^\$2[aby]\$12\$/);
    await expectStatus(redeemDownload(token, undefined), 401);
    await expectStatus(unlockLink(token, "wrong", "ip-1"), 401);
    const unlock = await unlockLink(token, "harbour-lights", "ip-1");
    expect((await fetch(await redeemDownload(token, unlock))).status).toBe(200);
    // An unlock token for one link doesn't open another.
    const other = await setup({ password: "another-pass" });
    await expectStatus(redeemDownload(other.token, unlock), 401);

    // 8 attempts per visitor per 15 minutes; the 9th is refused even with the right password.
    for (let i = 0; i < 8; i++) await expectStatus(unlockLink(token, `guess-${i}`, "ip-2"), 401);
    await expectStatus(unlockLink(token, "harbour-lights", "ip-2"), 429);
  });

  it("only the owner can create, list or revoke links", async () => {
    const { owner, file, link } = await setup();
    const other = await makeUser();
    await expectStatus(listLinks(other.id, file.id), 404);
    await expectStatus(revokeLink(other.id, link.id), 404);
    expect(await resolveLink("not-a-token")).toBeNull();
    expect((await listLinks(owner.id, file.id)).length).toBe(1);
  });
});
