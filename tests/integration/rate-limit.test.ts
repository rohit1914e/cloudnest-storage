import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

describe("rateLimit", () => {
  it("allows up to the limit in a window, then blocks", async () => {
    const results = [];
    for (let i = 0; i < 5; i++) results.push(await rateLimit("t:key", 3, 60));
    expect(results).toEqual([true, true, true, false, false]);
    expect(await rateLimit("t:other", 3, 60)).toBe(true);
  });

  it("counts concurrent requests atomically", async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () => rateLimit("t:burst", 4, 60)));
    expect(results.filter(Boolean)).toHaveLength(4);
  });

  it("starts a fresh window once the old one has passed", async () => {
    for (let i = 0; i < 3; i++) await rateLimit("t:win", 3, 60);
    expect(await rateLimit("t:win", 3, 60)).toBe(false);
    await db.rateLimit.update({ where: { key: "t:win" }, data: { windowStart: new Date(Date.now() - 120_000) } });
    expect(await rateLimit("t:win", 3, 60)).toBe(true);
  });
});
