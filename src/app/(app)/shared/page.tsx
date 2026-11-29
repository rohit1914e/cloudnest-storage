import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { sharedWithMe } from "@/lib/drive/shares";
import { formatBytes, formatRelative } from "@/lib/format";
import { FileIcon, FolderIcon } from "@/components/app/file-icon";
import { LeaveShare } from "./leave-share";

export const metadata: Metadata = { title: "Shared with me" };

export default async function SharedPage() {
  const user = await requireUser("/shared");
  const entries = await sharedWithMe(user.id);
  return (
    <div>
      <h1 className="text-3xl font-semibold">Shared with me</h1>
      <p className="mt-1 mb-6 text-muted-foreground">Files and folders other people gave you access to.</p>
      {entries.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border px-6 py-12 text-center text-sm text-muted-foreground">Nothing has been shared with you yet.</p>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-card">
          {entries.map((e) => (
            <li key={e.shareId} className="flex flex-wrap items-center gap-3 px-4 py-3">
              {e.type === "folder" ? <FolderIcon className="size-5" /> : <FileIcon kind={e.kind ?? "OTHER"} className="size-5" />}
              <Link href={e.type === "folder" ? `/files/${e.id}` : `/file/${e.id}`} className="min-w-0 flex-1">
                <span className="block truncate font-medium">{e.name}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  From {e.owner.name}, can {e.role === "EDITOR" ? "edit" : "view"}, shared {formatRelative(e.sharedAt)}
                </span>
              </Link>
              {e.sizeBytes !== undefined && <span className="tabular-nums text-sm text-muted-foreground">{formatBytes(e.sizeBytes)}</span>}
              <LeaveShare shareId={e.shareId} name={e.name} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
