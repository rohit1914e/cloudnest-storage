import { describe, expect, it } from "vitest";
import { contentDisposition, kindOf, normalizeMime, previewMode, servingHeaders, signatureMatches } from "@/lib/mime";

describe("content types", () => {
  it("normalises declared types and falls back to the extension", () => {
    expect(normalizeMime("Image/PNG; charset=binary", "a.png")).toBe("image/png");
    expect(normalizeMime("", "notes.MD")).toBe("text/markdown");
    expect(normalizeMime("application/octet-stream", "song.mp3")).toBe("audio/mpeg");
    expect(normalizeMime("not a type", "x.unknownext")).toBe("application/octet-stream");
    expect(normalizeMime(undefined, "Makefile")).toBe("application/octet-stream");
  });

  it("classifies kinds", () => {
    expect(kindOf("image/svg+xml")).toBe("IMAGE");
    expect(kindOf("application/pdf")).toBe("PDF");
    expect(kindOf("application/json")).toBe("TEXT");
    expect(kindOf("application/vnd.openxmlformats-officedocument.wordprocessingml.document")).toBe("DOCUMENT");
    expect(kindOf("application/zip")).toBe("ARCHIVE");
    expect(kindOf("video/webm")).toBe("VIDEO");
    expect(kindOf("application/x-whatever")).toBe("OTHER");
  });

  it("never previews active content as a page", () => {
    expect(previewMode("text/html")).toBe("text");
    expect(previewMode("image/svg+xml")).toBe("text");
    expect(previewMode("application/xml")).toBe("text");
    expect(previewMode("image/png")).toBe("image");
    expect(previewMode("application/pdf")).toBe("pdf");
    expect(previewMode("application/zip")).toBe("none");
  });

  it("serves only allow-listed media inline; everything else as an octet-stream attachment", () => {
    expect(servingHeaders("image/png", "a.png", true)).toEqual({
      contentType: "image/png",
      contentDisposition: `inline; filename="a.png"; filename*=UTF-8''a.png`,
    });
    for (const t of ["text/html", "image/svg+xml", "text/javascript", "application/xhtml+xml", "text/plain"]) {
      const h = servingHeaders(t, "x", true);
      expect(h.contentType).toBe("application/octet-stream");
      expect(h.contentDisposition).toMatch(/^attachment;/);
    }
    expect(servingHeaders("image/png", "a.png", false).contentDisposition).toMatch(/^attachment;/);
  });

  it("builds a safe Content-Disposition for any filename", () => {
    expect(contentDisposition("attachment", 'résumé "final".pdf')).toBe(
      `attachment; filename="r_sum_ _final_.pdf"; filename*=UTF-8''r%C3%A9sum%C3%A9%20%22final%22.pdf`,
    );
    expect(contentDisposition("inline", "a\r\nb")).not.toMatch(/[\r\n]/);
  });

  it("checks magic bytes for formats it knows", () => {
    expect(signatureMatches("image/png", Buffer.from("89504e470d0a1a0a", "hex"))).toBe(true);
    expect(signatureMatches("image/png", Buffer.from("<svg onload=alert(1)>"))).toBe(false);
    expect(signatureMatches("application/pdf", Buffer.from("%PDF-1.7"))).toBe(true);
    expect(signatureMatches("image/jpeg", Buffer.from("GIF89a"))).toBe(false);
    expect(signatureMatches("text/plain", Buffer.from("anything"))).toBe(true);
  });
});
