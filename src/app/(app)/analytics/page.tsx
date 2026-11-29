import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { largestFiles, storageUsage, uploadsOverTime } from "@/lib/drive/analytics";
import { formatBytes } from "@/lib/format";
import { FileIcon } from "@/components/app/file-icon";
import { Strata } from "@/components/app/strata";

export const metadata: Metadata = { title: "Storage" };

export default async function AnalyticsPage() {
  const user = await requireUser("/analytics");
  const [usage, largest, days] = await Promise.all([storageUsage(user.id), largestFiles(user.id), uploadsOverTime(user.id, 30)]);
  const maxBytes = Math.max(1, ...days.map((d) => d.bytes));
  const total30 = days.reduce((s, d) => s + d.bytes, 0);
  const count30 = days.reduce((s, d) => s + d.count, 0);
  return (
    <div className="grid gap-8">
      <div>
        <h1 className="text-3xl font-semibold">Storage</h1>
        <p className="mt-1 text-muted-foreground">What is using your space, computed from your stored files and their versions.</p>
      </div>
      <section aria-label="Usage by type" className="rounded-2xl border border-border bg-card p-6">
        <Strata usage={usage} />
        <p className="mt-4 text-sm text-muted-foreground">Hatched bands are older versions and the trash. Delete them to free space.</p>
      </section>
      <section aria-labelledby="uploads">
        <h2 id="uploads" className="mb-1 text-xl font-semibold">Uploads, last 30 days</h2>
        <p className="mb-4 text-sm text-muted-foreground">{count30} upload{count30 === 1 ? "" : "s"}, {formatBytes(total30)} in total (UTC days).</p>
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex h-40 items-end gap-1" role="img" aria-label={`Bytes uploaded per day for 30 days; ${formatBytes(total30)} in total`}>
            {days.map((d) => (
              <div key={d.day} className="group relative flex h-full flex-1 items-end" title={`${d.day}: ${d.count} upload${d.count === 1 ? "" : "s"}, ${formatBytes(d.bytes)}`}>
                <div className="w-full rounded-t-sm bg-straw" style={{ height: `${d.bytes ? Math.max(4, (d.bytes / maxBytes) * 100) : 0}%` }} />
              </div>
            ))}
          </div>
          <div className="mt-2 flex justify-between text-xs text-muted-foreground tabular-nums">
            <span>{days[0]?.day}</span>
            <span>{days.at(-1)?.day}</span>
          </div>
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer text-straw">Show as table</summary>
            <table className="mt-2 w-full text-left">
              <thead className="text-xs text-muted-foreground"><tr><th className="py-1 font-medium">Day</th><th className="py-1 text-right font-medium">Uploads</th><th className="py-1 text-right font-medium">Size</th></tr></thead>
              <tbody className="tabular-nums">
                {days.filter((d) => d.count > 0).map((d) => (
                  <tr key={d.day} className="border-t border-border/60"><td className="py-1">{d.day}</td><td className="py-1 text-right">{d.count}</td><td className="py-1 text-right">{formatBytes(d.bytes)}</td></tr>
                ))}
              </tbody>
            </table>
          </details>
        </div>
      </section>
      <section aria-labelledby="largest">
        <h2 id="largest" className="mb-3 text-xl font-semibold">Largest files</h2>
        {largest.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">Nothing stored yet.</p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {largest.map((f) => (
              <li key={f.id}>
                <Link href={`/file/${f.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-accent/40">
                  <FileIcon kind={f.kind} className="size-5" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{f.name}</span>
                    <span className="block text-xs text-muted-foreground">{f.folderName ?? "Top level"}{f.versions > 1 ? `, ${f.versions} versions` : ""}</span>
                  </span>
                  <span className="tabular-nums">{formatBytes(f.sizeBytes)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
