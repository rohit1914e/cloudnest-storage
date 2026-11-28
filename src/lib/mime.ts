/**
 * Content types: what a file is (for icons, filters and analytics), how it may be
 * previewed, and the headers it is served with. Pure functions, unit tested.
 */

export type FileKind = "IMAGE" | "PDF" | "TEXT" | "AUDIO" | "VIDEO" | "DOCUMENT" | "ARCHIVE" | "OTHER";

export const KIND_LABEL: Record<FileKind, string> = {
  IMAGE: "Images",
  VIDEO: "Video",
  AUDIO: "Audio",
  PDF: "PDFs",
  DOCUMENT: "Documents",
  TEXT: "Text and code",
  ARCHIVE: "Archives",
  OTHER: "Other",
};

/** Fixed order: used for legends, filters and the storage strata. */
export const KIND_ORDER: FileKind[] = ["IMAGE", "VIDEO", "AUDIO", "PDF", "DOCUMENT", "TEXT", "ARCHIVE", "OTHER"];

const EXTENSION_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  svg: "image/svg+xml",
  heic: "image/heic",
  pdf: "application/pdf",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  tsv: "text/tab-separated-values",
  log: "text/plain",
  json: "application/json",
  xml: "application/xml",
  yaml: "application/yaml",
  yml: "application/yaml",
  toml: "application/toml",
  html: "text/html",
  htm: "text/html",
  css: "text/css",
  js: "text/javascript",
  mjs: "text/javascript",
  ts: "text/x-typescript",
  tsx: "text/x-typescript",
  jsx: "text/javascript",
  py: "text/x-python",
  java: "text/x-java",
  c: "text/x-c",
  h: "text/x-c",
  cpp: "text/x-c++",
  go: "text/x-go",
  rs: "text/x-rust",
  rb: "text/x-ruby",
  php: "text/x-php",
  sh: "text/x-shellscript",
  sql: "application/sql",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  m4a: "audio/mp4",
  flac: "audio/flac",
  aac: "audio/aac",
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  ogv: "video/ogg",
  mov: "video/quicktime",
  zip: "application/zip",
  gz: "application/gzip",
  tar: "application/x-tar",
  "7z": "application/x-7z-compressed",
  rar: "application/vnd.rar",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  rtf: "application/rtf",
};

const MIME_RE = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,63}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/;

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/**
 * The content type to store for an upload: the browser's declared type if it is
 * well formed, otherwise a guess from the extension, otherwise octet-stream.
 * Parameters such as "; charset=utf-8" are dropped.
 */
export function normalizeMime(declared: string | null | undefined, name: string): string {
  const base = (declared ?? "").split(";")[0].trim().toLowerCase();
  if (base && base !== "application/octet-stream" && MIME_RE.test(base)) return base;
  return EXTENSION_TYPES[extensionOf(name)] ?? "application/octet-stream";
}

const TEXT_APP_TYPES = new Set([
  "application/json",
  "application/xml",
  "application/yaml",
  "application/toml",
  "application/sql",
  "application/x-yaml",
  "application/javascript",
]);
const DOCUMENT_TYPES = new Set([
  "application/msword",
  "application/rtf",
  "application/vnd.ms-excel",
  "application/vnd.ms-powerpoint",
]);
const ARCHIVE_TYPES = new Set([
  "application/zip",
  "application/gzip",
  "application/x-gzip",
  "application/x-tar",
  "application/x-7z-compressed",
  "application/vnd.rar",
  "application/x-rar-compressed",
]);

export function kindOf(mime: string): FileKind {
  if (mime.startsWith("image/")) return "IMAGE";
  if (mime === "application/pdf") return "PDF";
  if (mime.startsWith("audio/")) return "AUDIO";
  if (mime.startsWith("video/")) return "VIDEO";
  if (mime.startsWith("text/") || TEXT_APP_TYPES.has(mime)) return "TEXT";
  if (DOCUMENT_TYPES.has(mime) || mime.startsWith("application/vnd.openxmlformats") || mime.startsWith("application/vnd.oasis"))
    return "DOCUMENT";
  if (ARCHIVE_TYPES.has(mime)) return "ARCHIVE";
  return "OTHER";
}

/** Types a browser can show safely from the storage origin, as-is. */
const INLINE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/avif",
  "application/pdf",
  "audio/mpeg",
  "audio/wav",
  "audio/ogg",
  "audio/mp4",
  "audio/flac",
  "audio/aac",
  "audio/webm",
  "video/mp4",
  "video/webm",
  "video/ogg",
]);

export type PreviewMode = "image" | "pdf" | "audio" | "video" | "text" | "none";

/**
 * How the app previews a file. HTML, SVG, XML and scripts are shown as escaped
 * text (never rendered); anything else without a safe viewer is download-only.
 */
export function previewMode(mime: string): PreviewMode {
  if (INLINE_TYPES.has(mime)) {
    if (mime.startsWith("image/")) return "image";
    if (mime === "application/pdf") return "pdf";
    if (mime.startsWith("audio/")) return "audio";
    return "video";
  }
  if (kindOf(mime) === "TEXT" || mime === "image/svg+xml") return "text";
  return "none";
}

/**
 * Headers storage must serve an object with. Only allow-listed media is served
 * inline with its own type; everything else (HTML, SVG, scripts, unknown types)
 * becomes an application/octet-stream attachment, so it can never run as a page.
 */
export function servingHeaders(mime: string, filename: string, wantInline: boolean) {
  const inline = wantInline && INLINE_TYPES.has(mime);
  return {
    contentType: inline ? mime : "application/octet-stream",
    contentDisposition: contentDisposition(inline ? "inline" : "attachment", filename),
  };
}

/** RFC 6266 Content-Disposition with an ASCII fallback and a UTF-8 filename*. */
export function contentDisposition(type: "inline" | "attachment", filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_") || "download";
  const encoded = encodeURIComponent(filename).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/** Leading bytes that identify common binary formats. */
const SIGNATURES: Record<string, (b: Buffer) => boolean> = {
  "image/png": (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  "image/jpeg": (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  "image/gif": (b) => b.subarray(0, 6).toString("latin1") === "GIF87a" || b.subarray(0, 6).toString("latin1") === "GIF89a",
  "image/webp": (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP",
  "application/pdf": (b) => b.subarray(0, 5).toString("latin1") === "%PDF-",
  "audio/wav": (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WAVE",
  "video/webm": (b) => b.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])),
  "application/zip": (b) => b[0] === 0x50 && b[1] === 0x4b,
};

/** Bytes needed by signatureMatches. */
export const SIGNATURE_BYTES = 16;

/**
 * For formats we can recognise, checks the first bytes really are that format,
 * so a script can't be stored as "image/png" and previewed. Unknown formats pass.
 */
export function signatureMatches(mime: string, head: Buffer): boolean {
  const check = SIGNATURES[mime];
  return check ? check(head) : true;
}
