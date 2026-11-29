import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { dashboardCounts, recentFiles, storageUsage } from "@/lib/drive/analytics";
import { formatBytes, formatRelative } from "@/lib/format";
import { FileIcon } from "@/components/app/file-icon";
import { Strata } from "@/components/app/strata";
import { Uploader } from "@/components/app/uploader";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const user = await requireUser("/dashboard");
  const [usage, counts, recent] = await Promise.all([storageUsage(user.id), dashboardCounts(user.id), recentFiles(user.id)]);
  const stats: [string, number, string][] = [
    ["Files", counts.files, "/files"],
    ["Folders", counts.folders, "/files"],
    ["Shared with you", counts.sharedWithMe, "/shared"],
    ["Active public links", counts.activeLinks, "/files"],
    ["In trash", counts.trashed, "/trash"],
  ];
  return (
    <div className="grid gap-8">
      <div>
        <h1 className="text-3xl font-semibold">Hello, {user.name.split(" ")[0]}</h1>
        <p className="mt-1 text-muted-foreground">Everything you store, share and have shared with you, in one place.</p>
      </div>
      <section aria-label="Storage" className="rounded-2xl border border-border bg-card p-6">
        <Strata usage={usage} />
        <Link href="/analytics" className="mt-4 inline-block text-sm text-straw hover:underline">
          Storage details
        </Link>
      </section>
      <Uploader folderId={null} label="Upload to the top level, or" />
      <ul className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {stats.map(([label, n, href]) => (
          <li key={label}>
            <Link href={href} className="block rounded-xl border border-border bg-card p-4 transition-colors hover:border-straw/50">
              <p className="text-sm text-muted-foreground">{label}</p>
              <p className="mt-1 font-heading text-3xl font-semibold tabular-nums">{n}</p>
            </Link>
          </li>
        ))}
      </ul>
      <section aria-labelledby="recent">
        <h2 id="recent" className="mb-3 text-xl font-semibold">
          Recently changed
        </h2>
        {recent.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">No files yet. Upload one above.</p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {recent.map((f) => (
              <li key={f.id}>
                <Link href={`/file/${f.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-accent/40">
                  <FileIcon kind={f.kind} className="size-5" />
                  <span className="min-w-0 flex-1 truncate">{f.name}</span>
                  <span className="hidden text-sm text-muted-foreground sm:inline">{f.folder?.name ?? "Top level"}</span>
                  <span className="tabular-nums text-sm text-muted-foreground">{formatBytes(f.sizeBytes)}</span>
                  <span className="w-24 text-right text-sm text-muted-foreground">{formatRelative(f.updatedAt)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
