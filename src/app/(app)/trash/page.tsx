import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { listTrash } from "@/lib/drive/files";
import { limits } from "@/lib/config";
import { formatBytes, formatRelative } from "@/lib/format";
import { FileIcon, FolderIcon } from "@/components/app/file-icon";
import { EmptyTrashButton, TrashRowActions } from "./trash-actions";

export const metadata: Metadata = { title: "Trash" };

export default async function TrashPage() {
  const user = await requireUser("/trash");
  const entries = await listTrash(user.id);
  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold">Trash</h1>
          <p className="mt-1 text-muted-foreground">Items stay here for {limits.trashRetentionDays} days, then they and their stored files are deleted for good.</p>
        </div>
        {entries.length > 0 && <EmptyTrashButton />}
      </div>
      {entries.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border px-6 py-12 text-center text-sm text-muted-foreground">The trash is empty.</p>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-card">
          {entries.map((e) => (
            <li key={`${e.type}-${e.id}`} className="flex flex-wrap items-center gap-3 px-4 py-3">
              {e.type === "folder" ? <FolderIcon className="size-5" /> : <FileIcon kind={e.kind ?? "OTHER"} className="size-5" />}
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{e.name}</span>
                <span className="block text-xs text-muted-foreground">
                  Trashed {formatRelative(e.trashedAt)}
                  {e.type === "folder" && e.containedCount > 0 && `, with ${e.containedCount} item${e.containedCount === 1 ? "" : "s"} inside`}
                </span>
              </span>
              <span className="tabular-nums text-sm text-muted-foreground">{formatBytes(e.sizeBytes)}</span>
              <TrashRowActions type={e.type} id={e.id} name={e.name} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
