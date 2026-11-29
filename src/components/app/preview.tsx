"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PreviewMode } from "@/lib/mime";

type Source = { kind: "owner"; fileId: string; versionId?: string } | { kind: "public"; url: string | null; textUrl: string };

/**
 * Shows a file without ever rendering user-supplied markup: images, video, audio and
 * PDFs come from the storage origin; text is fetched as data and shown escaped.
 */
export function Preview({ mode, name, source, downloadHref }: { mode: PreviewMode; name: string; source: Source; downloadHref: string }) {
  const [url, setUrl] = useState<string | null>(source.kind === "public" ? source.url : null);
  const [text, setText] = useState<{ text: string; truncated: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const version = source.kind === "owner" ? (source.versionId ?? "") : "";
  const fileId = source.kind === "owner" ? source.fileId : "";
  const textUrl = source.kind === "public" ? source.textUrl : null;

  useEffect(() => {
    let live = true;
    const q = version ? `?version=${version}` : "";
    (async () => {
      try {
        if (mode === "text") {
          const res = await fetch(textUrl ?? `/api/files/${fileId}/text${q}`, { cache: "no-store" });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error ?? "Couldn't load the preview.");
          if (live) setText(data);
        } else if (mode !== "none" && fileId) {
          const res = await fetch(`/api/files/${fileId}/url${q}`, { cache: "no-store" });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error ?? "Couldn't load the preview.");
          if (live) setUrl(data.url);
        }
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : "Couldn't load the preview.");
      }
    })();
    return () => {
      live = false;
    };
  }, [mode, fileId, version, textUrl]);

  if (mode === "none") {
    return (
      <div className="grid place-items-center gap-3 rounded-xl border border-border bg-card px-6 py-16 text-center">
        <p className="text-muted-foreground">This file type can&apos;t be previewed.</p>
        <Button asChild>
          <a href={downloadHref}>
            <Download aria-hidden="true" /> Download {name}
          </a>
        </Button>
      </div>
    );
  }
  if (error) return <p role="alert" className="rounded-xl border border-rose/40 bg-rose/10 px-4 py-6 text-sm text-rose">{error}</p>;
  if (mode === "text") {
    return text === null ? (
      <p className="py-10 text-center text-sm text-muted-foreground">Loading preview…</p>
    ) : (
      <div>
        <pre tabIndex={0} aria-label={`Contents of ${name}`} className="max-h-[70dvh] overflow-auto rounded-xl border border-border bg-card p-4 font-mono text-sm whitespace-pre-wrap break-words">
          {text.text || "(empty file)"}
        </pre>
        {text.truncated && <p className="mt-2 text-xs text-muted-foreground">Showing the start of the file. Download it to see everything.</p>}
      </div>
    );
  }
  if (!url) return <p className="py-10 text-center text-sm text-muted-foreground">Loading preview…</p>;
  if (mode === "image") {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt={name} className="mx-auto max-h-[70dvh] max-w-full rounded-xl border border-border bg-card object-contain" />;
  }
  if (mode === "video") return <video src={url} controls preload="metadata" className="mx-auto max-h-[70dvh] w-full rounded-xl border border-border bg-black" aria-label={name} />;
  if (mode === "audio") return <audio src={url} controls preload="metadata" className="w-full" aria-label={name} />;
  return <iframe src={url} title={`Preview of ${name}`} sandbox="allow-same-origin" referrerPolicy="no-referrer" className="h-[75dvh] w-full rounded-xl border border-border bg-white" />;
}
