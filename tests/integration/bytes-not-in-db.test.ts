import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { randomBytes } from "node:crypto";
import { makeUser, randomMarker, resetDb, upload, ALL_TABLES } from "./helpers";
import { contentUrl } from "@/lib/drive/files";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

describe("file bytes live only in object storage", () => {
  it("has no binary or large-object columns anywhere in the schema", async () => {
    const binary = await db.$queryRaw<{ table_name: string; column_name: string }[]>`
      SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND data_type IN ('bytea', 'oid')`;
    expect(binary).toEqual([]);
  });

  it("never writes uploaded content into any table", async () => {
    const me = await makeUser();
    const marker = randomMarker();
    const binary = Buffer.concat([randomBytes(64), Buffer.from(marker), randomBytes(64)]);
    const textBody = Buffer.from(`notes ${marker} end`);
    const a = await upload(me.id, { name: "secret.bin", body: binary, type: "application/octet-stream" });
    await upload(me.id, { name: "secret.txt", body: textBody, type: "text/plain" });

    // Every column of every row, as text, must not contain the marker (raw, hex or base64).
    const needles = [marker, Buffer.from(marker).toString("hex"), Buffer.from(marker).toString("base64").slice(0, 20)];
    for (const table of ALL_TABLES) {
      const rows = await db.$queryRawUnsafe<{ row: string }[]>(`SELECT row_to_json(t)::text AS row FROM "${table}" t`);
      for (const { row } of rows) for (const needle of needles) expect(row.includes(needle), `${table} contains file bytes`).toBe(false);
    }
    const largeObjects = await db.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM pg_largeobject_metadata`;
    expect(Number(largeObjects[0].n)).toBe(0);

    // ...while the bytes are in storage, intact.
    const res = await fetch(await contentUrl(me.id, a.id, { versionId: null, inline: false }));
    expect(Buffer.from(await res.arrayBuffer()).equals(binary)).toBe(true);
  });
});
