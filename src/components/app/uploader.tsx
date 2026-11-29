"use client";

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, UploadCloud, X, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";

type Row = { key: number; name: string; size: number; sent: number; state: "queued" | "uploading" | "done" | "error"; error?: string; uploadId?: string };

type Ticket =
  | { uploadId: string; method: "single"; url: string; headers: Record<string, string> }
  | { uploadId: string; method: "multipart"; partSize: number; parts: { partNumber: number; url: string; size: number }[] };

/** PUT with progress. fetch can't report upload progress, so this uses XMLHttpRequest. */
function put(url: string, body: Blob, headers: Record<string, string>, onProgress: (n: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Storage refused the upload (${xhr.status}).`)));
    xhr.onerror = () => reject(new Error("The upload was interrupted. Check your connection and try again."));
    xhr.send(body);
  });
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, headers: { "Content-Type": "application/json", ...init?.headers } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "Something went wrong.");
  return data as T;
}

/**
 * Drag and drop or choose files. Each file is reserved on the server, sent straight to
 * object storage (in parts when large), then verified on the server before it appears.
 */
export function Uploader({ folderId, fileId, label, compact }: { folderId?: string | null; fileId?: string; label?: string; compact?: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [over, setOver] = useState(false);
  const seq = useRef(0);

  const patch = (key: number, p: Partial<Row>) => setRows((r) => r.map((x) => (x.key === key ? { ...x, ...p } : x)));

  const upload = useCallback(
    async (file: File, key: number) => {
      patch(key, { state: "uploading" });
      let uploadId: string | undefined;
      try {
        const ticket = await api<Ticket>("/api/uploads", {
          method: "POST",
          body: JSON.stringify({ folderId: folderId ?? null, fileId: fileId ?? null, name: file.name, size: file.size, type: file.type }),
        });
        uploadId = ticket.uploadId;
        patch(key, { uploadId });
        if (ticket.method === "single") {
          await put(ticket.url, file, ticket.headers, (n) => patch(key, { sent: n }));
        } else {
          let done = 0;
          let offset = 0;
          for (const part of ticket.parts) {
            const blob = file.slice(offset, offset + part.size);
            await put(part.url, blob, {}, (n) => patch(key, { sent: done + n }));
            done += part.size;
            offset += part.size;
          }
        }
        await api(`/api/uploads/${uploadId}/complete`, { method: "POST" });
        patch(key, { state: "done", sent: file.size });
      } catch (e) {
        if (uploadId) fetch(`/api/uploads/${uploadId}`, { method: "DELETE" }).catch(() => {});
        patch(key, { state: "error", error: e instanceof Error ? e.message : "Upload failed." });
      }
    },
    [folderId, fileId],
  );

  const add = useCallback(
    async (list: FileList | File[]) => {
      const files = Array.from(list);
      const added = files.map((f) => ({ key: ++seq.current, name: f.name, size: f.size, sent: 0, state: "queued" as const }));
      setRows((r) => [...added, ...r].slice(0, 12));
      // Three at a time keeps the browser responsive without flooding storage.
      const queue = files.map((f, i) => [f, added[i].key] as const);
      await Promise.all(
        Array.from({ length: Math.min(3, queue.length) }, async () => {
          for (let next = queue.shift(); next; next = queue.shift()) await upload(next[0], next[1]);
        }),
      );
      router.refresh();
    },
    [upload, router],
  );

  

  return (
    <div className="grid gap-3">
      <div
        onDragOver={(e) => (e.preventDefault(), setOver(true))}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (e.dataTransfer.files.length) add(e.dataTransfer.files);
        }}
        className={cn(
          "flex flex-wrap items-center justify-center gap-3 rounded-xl border border-dashed border-border text-center transition-colors",
          compact ? "px-4 py-3" : "px-6 py-8",
          over && "border-straw bg-straw/10",
        )}
      >
        <UploadCloud className="size-5 text-straw" aria-hidden="true" />
        <p className="text-sm text-muted-foreground">{over ? "Drop to upload" : (label ?? "Drag files here, or")}</p>
        <Button type="button" variant="secondary" size="sm" onClick={() => input.current?.click()}>
          Choose files
        </Button>
        <input
          ref={input}
          type="file"
          multiple={!fileId}
          className="sr-only"
          aria-label="Choose files to upload"
          onChange={(e) => {
            if (e.target.files?.length) add(e.target.files);
            e.target.value = "";
          }}
        />
      </div>
      {rows.length > 0 && (
        <ul className="grid gap-2" aria-live="polite" aria-label="Uploads">
          {rows.map((r) => (
            <li key={r.key} className="rounded-lg border border-border bg-card px-3 py-2 text-sm">
              <div className="flex items-center gap-2">
                {r.state === "done" ? (
                  <CheckCircle2 className="size-4 shrink-0 text-moss" aria-hidden="true" />
                ) : r.state === "error" ? (
                  <XCircle className="size-4 shrink-0 text-rose" aria-hidden="true" />
                ) : (
                  <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />
                )}
                <span className="min-w-0 flex-1 truncate">{r.name}</span>
                <span className="tabular-nums text-xs text-muted-foreground">
                  {r.state === "done" ? "Uploaded" : r.state === "error" ? "Failed" : `${formatBytes(r.sent)} of ${formatBytes(r.size)}`}
                </span>
                {(r.state === "done" || r.state === "error") && (
                  <button type="button" aria-label={`Dismiss ${r.name}`} className="text-muted-foreground hover:text-foreground" onClick={() => setRows((x) => x.filter((y) => y.key !== r.key))}>
                    <X className="size-4" />
                  </button>
                )}
              </div>
              {r.state === "uploading" && (
                <div className="mt-2 h-1 overflow-hidden rounded-full bg-raised" role="progressbar" aria-valuemin={0} aria-valuemax={r.size} aria-valuenow={r.sent} aria-label={`Uploading ${r.name}`}>
                  <div className="h-full bg-straw" style={{ width: `${r.size ? (r.sent / r.size) * 100 : 100}%` }} />
                </div>
              )}
              {r.error && (
                <p role="alert" className="mt-1 text-xs text-rose">
                  {r.error}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
