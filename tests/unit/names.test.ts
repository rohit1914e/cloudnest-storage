import { describe, expect, it } from "vitest";
import { numberedName, splitName } from "@/lib/drive/names";
import { likePattern } from "@/lib/drive/search";
import { formatBytes, formatRelative } from "@/lib/format";
import { itemNameSchema, linkSchema } from "@/lib/validation";

describe("names", () => {
  it("splits and numbers names like a file manager", () => {
    expect(splitName("report.final.pdf")).toEqual(["report.final", ".pdf"]);
    expect(splitName(".env")).toEqual([".env", ""]);
    expect(numberedName("photo.jpg", 2)).toBe("photo (2).jpg");
    expect(numberedName("Notes", 3)).toBe("Notes (3)");
    expect(numberedName(`${"a".repeat(251)}.txt`, 12).length).toBeLessThanOrEqual(255);
  });

  it("validates item names with the same rules as the database", () => {
    expect(itemNameSchema.parse("  Holiday plans  ")).toBe("Holiday plans");
    for (const bad of ["", "   ", "a/b", String.raw`a\b`, "..", ".", "tab\there", "x".repeat(256)]) {
      expect(itemNameSchema.safeParse(bad).success, bad).toBe(false);
    }
  });

  it("escapes LIKE wildcards", () => {
    expect(likePattern(String.raw`50%_off\ `.trim())).toBe(String.raw`%50\%\_off\\%`);
  });

  it("validates link options", () => {
    expect(linkSchema.parse({ fileId: "abc", expiresInDays: "7", password: "", maxDownloads: "0" })).toEqual({
      fileId: "abc",
      expiresInDays: 7,
      password: null,
      maxDownloads: 0,
    });
    expect(linkSchema.safeParse({ fileId: "abc", password: "123" }).success).toBe(false);
  });
});

describe("format", () => {
  it("formats sizes and relative times", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(10 * 1024 * 1024)).toBe("10 MB");
    expect(formatBytes(BigInt(3) * BigInt(1024 ** 3))).toBe("3 GB");
    const now = new Date("2026-11-28T12:00:00Z");
    expect(formatRelative(new Date("2026-11-28T11:58:00Z"), now)).toBe("2 min ago");
    expect(formatRelative(new Date("2026-11-27T12:00:00Z"), now)).toBe("yesterday");
  });
});
