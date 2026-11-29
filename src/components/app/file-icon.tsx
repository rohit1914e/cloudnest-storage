import {
  FileArchive,
  FileAudio,
  FileCode2,
  FileImage,
  FileText,
  FileType2,
  FileVideo,
  File as FileGeneric,
  Folder,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { FileKind } from "@/lib/mime";

const ICONS: Record<FileKind, typeof FileGeneric> = {
  IMAGE: FileImage,
  VIDEO: FileVideo,
  AUDIO: FileAudio,
  PDF: FileType2,
  DOCUMENT: FileText,
  TEXT: FileCode2,
  ARCHIVE: FileArchive,
  OTHER: FileGeneric,
};

export const KIND_COLOR: Record<FileKind, string> = {
  IMAGE: "var(--kind-image)",
  VIDEO: "var(--kind-video)",
  AUDIO: "var(--kind-audio)",
  PDF: "var(--kind-pdf)",
  DOCUMENT: "var(--kind-document)",
  TEXT: "var(--kind-text)",
  ARCHIVE: "var(--kind-archive)",
  OTHER: "var(--kind-other)",
};

/** A tinted tile identifying a file's type (the label is always shown nearby, so colour is never alone). */
export function FileIcon({ kind, className }: { kind: FileKind | string; className?: string }) {
  const k = (kind in ICONS ? kind : "OTHER") as FileKind;
  const Icon = ICONS[k];
  return (
    <span
      aria-hidden="true"
      className={cn("inline-flex size-9 shrink-0 items-center justify-center rounded-lg", className)}
      style={{ color: KIND_COLOR[k], backgroundColor: `color-mix(in oklab, ${KIND_COLOR[k]} 16%, transparent)` }}
    >
      <Icon className="size-[18px]" />
    </span>
  );
}

export function FolderIcon({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-straw/15 text-straw", className)}
    >
      <Folder className="size-[18px]" fill="currentColor" fillOpacity={0.25} />
    </span>
  );
}
