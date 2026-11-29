import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Download } from "lucide-react";
import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Preview } from "@/components/app/preview";
import { FileIcon } from "@/components/app/file-icon";
import { formatBytes } from "@/lib/format";
import { linkCookieName } from "@/lib/link-cookie";
import { isUnlocked, linkPreviewUrl, resolveLink } from "@/lib/drive/links";
import { previewMode } from "@/lib/mime";
import { UnlockForm } from "./unlock-form";

export const metadata: Metadata = { title: "Shared file", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function PublicLinkPage({ params }: PageProps<"/s/[token]">) {
  const { token } = await params;
  const resolved = await resolveLink(token);
  const shell = (children: React.ReactNode) => (
    <div className="min-h-dvh">
      <header className="mx-auto flex max-w-4xl items-center justify-between px-5 py-5">
        <Brand />
      </header>
      <main className="mx-auto max-w-4xl px-5 pb-16">{children}</main>
    </div>
  );

  if (!resolved) {
    return shell(
      <div className="rounded-2xl border border-border bg-card px-6 py-14 text-center">
        <h1 className="text-2xl font-semibold">This link isn&apos;t available</h1>
        <p className="mx-auto mt-2 max-w-md text-muted-foreground">It may have expired, been revoked, reached its download limit, or never existed. Ask the person who sent it for a new one.</p>
      </div>,
    );
  }

  const { file, link, needsPassword, previewAllowed } = resolved;
  const unlock = (await cookies()).get(linkCookieName(token))?.value;
  const open = !needsPassword || (await isUnlocked(link, unlock));
  const mode = previewAllowed ? previewMode(file.mimeType) : "none";
  const url = open && previewAllowed && mode !== "none" && mode !== "text" ? await linkPreviewUrl(token, unlock) : null;

  return shell(
    <div>
      <div className="mb-6 flex flex-wrap items-center gap-4 rounded-2xl border border-border bg-card p-5">
        <FileIcon kind={file.kind} className="size-8" />
        <div className="min-w-0 flex-1">
          <h1 className="break-words text-xl font-semibold">{file.name}</h1>
          <p className="text-sm text-muted-foreground">
            {formatBytes(file.sizeBytes)}
            {link.maxDownloads ? `, ${Math.max(0, link.maxDownloads - link.downloadCount)} download${link.maxDownloads - link.downloadCount === 1 ? "" : "s"} left` : ""}
            {link.expiresAt ? `, available until ${link.expiresAt.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}` : ""}
          </p>
        </div>
        {open && (
          <Button asChild>
            <a href={`/s/${token}/download`}>
              <Download aria-hidden="true" /> Download
            </a>
          </Button>
        )}
      </div>
      {!open ? (
        <UnlockForm token={token} />
      ) : mode === "none" ? (
        <p className="rounded-xl border border-border bg-card px-6 py-10 text-center text-sm text-muted-foreground">
          {previewAllowed ? "This file type can't be previewed. Use Download." : "Previews are off for links with a download limit. Use Download."}
        </p>
      ) : (
        <Preview mode={mode} name={file.name} source={{ kind: "public", url, textUrl: `/s/${token}/text` }} downloadHref={`/s/${token}/download`} />
      )}
    </div>,
  );
}
