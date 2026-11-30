import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { orNotFound } from "@/lib/errors";
import { listFolder } from "@/lib/drive/folders";
import { moveTargets } from "@/lib/drive/folders";
import { formatBytes, formatRelative } from "@/lib/format";
import { KIND_LABEL, type FileKind } from "@/lib/mime";
import { FileIcon, FolderIcon } from "@/components/app/file-icon";
import { ItemMenu, NewFolderButton } from "@/components/app/item-actions";
import { Uploader } from "@/components/app/uploader";

/** One folder's contents, shared by the top level (My files) and every subfolder. */
export async function FolderView({ folderId }: { folderId: string | null }) {
  const user = await requireUser(folderId ? `/files/${folderId}` : "/files");
  const view = await orNotFound(listFolder(user.id, folderId));
  const canWrite = view.role !== "VIEWER";
  const targets = view.role === "OWNER" ? await moveTargets(user.id, view.ownerId) : [];
  const empty = view.folders.length === 0 && view.files.length === 0;
  // The table scroller below is `relative`: its sr-only header cell is absolutely positioned and
  // would otherwise escape the scroller and widen the whole page on phones.

  return (
    <div>
      <nav aria-label="Breadcrumb" className="mb-4 flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
        <Link href="/files" className="hover:text-foreground">
          My files
        </Link>
        {view.breadcrumb.map((b) => (
          <span key={b.id} className="flex items-center gap-1">
            <ChevronRight className="size-3.5" aria-hidden="true" />
            <Link href={`/files/${b.id}`} className="hover:text-foreground">
              {b.name}
            </Link>
          </span>
        ))}
      </nav>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold">{view.folder ? view.folder.name : "My files"}</h1>
          {view.role !== "OWNER" && <p className="mt-1 text-sm text-muted-foreground">Shared with you. You can {view.role === "EDITOR" ? "view and edit" : "view and download"}.</p>}
        </div>
        {canWrite && <NewFolderButton parentId={folderId} />}
      </div>
      {canWrite && (
        <div className="mb-6">
          <Uploader folderId={folderId} />
        </div>
      )}
      {empty ? (
        <p className="rounded-xl border border-dashed border-border px-6 py-12 text-center text-sm text-muted-foreground">
          {canWrite ? "This folder is empty. Drop files above to add some." : "This folder is empty."}
        </p>
      ) : (
        <div className="relative overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[34rem] text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b border-border">
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">Type</th>
                <th className="px-4 py-3 text-right font-medium">Size</th>
                <th className="px-4 py-3 font-medium">Modified</th>
                <th className="w-12 px-2 py-3"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {view.folders.map((f) => (
                <tr key={f.id} className="border-b border-border/60 last:border-0 hover:bg-accent/40">
                  <td className="px-4 py-2.5">
                    <Link href={`/files/${f.id}`} className="flex items-center gap-3">
                      <FolderIcon className="size-5" />
                      <span className="truncate font-medium">{f.name}</span>
                    </Link>
                  </td>
                  <td className="px-4 py-2.5 text-muted-foreground">Folder</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">{f.itemCount} item{f.itemCount === 1 ? "" : "s"}</td>
                  <td className="px-4 py-2.5 text-muted-foreground">{formatRelative(f.updatedAt)}</td>
                  <td className="px-2 py-2.5 text-right">
                    <ItemMenu item={{ type: "folder", id: f.id, name: f.name }} role={view.role} moveTargets={targets.filter((t) => t.id !== f.id)} />
                  </td>
                </tr>
              ))}
              {view.files.map((f) => (
                <tr key={f.id} className="border-b border-border/60 last:border-0 hover:bg-accent/40">
                  <td className="px-4 py-2.5">
                    <Link href={`/file/${f.id}`} className="flex items-center gap-3">
                      <FileIcon kind={f.kind} className="size-5" />
                      <span className="truncate font-medium">{f.name}</span>
                    </Link>
                  </td>
                  <td className="px-4 py-2.5 text-muted-foreground">{KIND_LABEL[f.kind as FileKind]}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">{formatBytes(f.sizeBytes)}</td>
                  <td className="px-4 py-2.5 text-muted-foreground">{formatRelative(f.updatedAt)}</td>
                  <td className="px-2 py-2.5 text-right">
                    <ItemMenu item={{ type: "file", id: f.id, name: f.name }} role={view.role} moveTargets={targets} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
