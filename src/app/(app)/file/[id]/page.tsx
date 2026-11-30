import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Download } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { orNotFound } from "@/lib/errors";
import { listVersions } from "@/lib/drive/files";
import { formatBytes, formatDateTime } from "@/lib/format";
import { previewMode } from "@/lib/mime";
import { Button } from "@/components/ui/button";
import { ItemMenu } from "@/components/app/item-actions";
import { Preview } from "@/components/app/preview";
import { Uploader } from "@/components/app/uploader";
import { moveTargets } from "@/lib/drive/folders";
import { Versions } from "./versions";

export const metadata: Metadata = { title: "File" };

export default async function FilePage({ params }: PageProps<"/file/[id]">) {
  const { id } = await params;
  const user = await requireUser(`/file/${id}`);
  const { file, role, versions } = await orNotFound(listVersions(user.id, id));
  const targets = role === "OWNER" ? await moveTargets(user.id, file.ownerId) : [];
  const back = file.folderId && role === "OWNER" ? `/files/${file.folderId}` : role === "OWNER" ? "/files" : "/shared";

  return (
    <div>
      <Link href={back} className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> Back
      </Link>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="break-words text-3xl font-semibold">{file.name}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {formatBytes(file.sizeBytes)}, {file.mimeType}, updated {formatDateTime(file.updatedAt)}
            {role !== "OWNER" && `. Shared with you to ${role === "EDITOR" ? "edit" : "view"}.`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button asChild>
            <a href={`/api/files/${file.id}/content`}>
              <Download aria-hidden="true" /> Download
            </a>
          </Button>
          <ItemMenu item={{ type: "file", id: file.id, name: file.name }} role={role} moveTargets={targets} />
        </div>
      </div>

      <Preview mode={previewMode(file.mimeType)} name={file.name} source={{ kind: "owner", fileId: file.id, versionId: file.currentVersionId ?? undefined }} downloadHref={`/api/files/${file.id}/content`} />

      <section className="mt-10" aria-labelledby="versions">
        <h2 id="versions" className="mb-3 text-xl font-semibold">
          Versions
        </h2>
        <p className="mb-4 text-sm text-muted-foreground">Uploading a file with a new version keeps the old ones. Older versions count toward your storage until you delete them.</p>
        <Versions
          fileId={file.id}
          canEdit={role !== "VIEWER"}
          versions={versions.map((v) => ({
            id: v.id,
            number: v.number,
            size: formatBytes(v.sizeBytes),
            uploadedBy: v.uploadedBy?.name ?? "Unknown",
            when: formatDateTime(v.createdAt),
            current: v.id === file.currentVersionId,
          }))}
        />
        {role !== "VIEWER" && (
          <div className="mt-4">
            <Uploader fileId={file.id} label="Upload a new version, or" compact />
          </div>
        )}
      </section>
    </div>
  );
}
