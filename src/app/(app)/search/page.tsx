import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { searchDrive } from "@/lib/drive/search";
import { searchSchema } from "@/lib/validation";
import { formatBytes, formatRelative } from "@/lib/format";
import { KIND_LABEL, KIND_ORDER } from "@/lib/mime";
import { FileIcon, FolderIcon } from "@/components/app/file-icon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const metadata: Metadata = { title: "Search" };
const select = "h-9 rounded-lg border border-input bg-input/30 px-2 text-sm";
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function SearchPage({ searchParams }: PageProps<"/search">) {
  const sp = await searchParams;
  const user = await requireUser("/search");
  const parsed = searchSchema.safeParse({ q: one(sp.q), type: one(sp.type), from: one(sp.from), to: one(sp.to) });
  const input = parsed.success ? parsed.data : searchSchema.parse({});
  const searched = Boolean(input.q || input.type || input.from || input.to);
  const hits = searched ? await searchDrive(user.id, input) : [];

  return (
    <div>
      <h1 className="mb-6 text-3xl font-semibold">Search</h1>
      <form role="search" className="mb-6 flex flex-wrap items-end gap-2">
        <div className="grid min-w-56 flex-1 gap-1.5">
          <label htmlFor="q" className="text-sm font-medium">Name contains</label>
          <Input id="q" name="q" defaultValue={input.q} placeholder="invoice, holiday, report…" className="h-9" />
        </div>
        <div className="grid gap-1.5">
          <label htmlFor="type" className="text-sm font-medium">Type</label>
          <select id="type" name="type" defaultValue={input.type} className={select}>
            <option value="" className="bg-popover">Any type</option>
            {KIND_ORDER.map((k) => (
              <option key={k} value={k} className="bg-popover">{KIND_LABEL[k]}</option>
            ))}
          </select>
        </div>
        <div className="grid gap-1.5">
          <label htmlFor="from" className="text-sm font-medium">Changed from</label>
          <Input id="from" type="date" name="from" defaultValue={input.from ?? ""} className="h-9 w-40" />
        </div>
        <div className="grid gap-1.5">
          <label htmlFor="to" className="text-sm font-medium">To</label>
          <Input id="to" type="date" name="to" defaultValue={input.to ?? ""} className="h-9 w-40" />
        </div>
        <Button type="submit" className="h-9">Search</Button>
      </form>
      {!searched ? (
        <p className="rounded-xl border border-dashed border-border px-6 py-12 text-center text-sm text-muted-foreground">
          Search your files and everything shared with you, by name, type or date.
        </p>
      ) : hits.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border px-6 py-12 text-center text-sm text-muted-foreground">Nothing matches. Try a shorter name or fewer filters.</p>
      ) : (
        <>
          <p className="mb-3 text-sm text-muted-foreground" role="status">{hits.length} result{hits.length === 1 ? "" : "s"}</p>
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {hits.map((h) => (
              <li key={`${h.type}-${h.id}`}>
                <Link href={h.type === "folder" ? `/files/${h.id}` : `/file/${h.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-accent/40">
                  {h.type === "folder" ? <FolderIcon className="size-5" /> : <FileIcon kind={h.kind ?? "OTHER"} className="size-5" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{h.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {h.location ?? "Top level"}
                      {h.ownerId !== user.id && `, owned by ${h.ownerName}`}
                    </span>
                  </span>
                  {h.type === "file" && <span className="tabular-nums text-sm text-muted-foreground">{formatBytes(h.sizeBytes)}</span>}
                  <span className="w-24 text-right text-sm text-muted-foreground">{formatRelative(h.updatedAt)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
