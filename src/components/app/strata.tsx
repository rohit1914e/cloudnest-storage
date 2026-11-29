import { KIND_LABEL, type FileKind } from "@/lib/mime";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Usage } from "@/lib/drive/analytics";
import { KIND_COLOR } from "@/components/app/file-icon";

type Segment = {
  key: string;
  label: string;
  bytes: number;
  count?: number;
  color: string;
  pattern?: "hatch" | "cross";
};

export function strataSegments(usage: Usage): Segment[] {
  const segments: Segment[] = usage.byKind
    .filter((k) => k.bytes > 0)
    .map((k) => ({ key: k.kind, label: KIND_LABEL[k.kind as FileKind], bytes: k.bytes, count: k.count, color: KIND_COLOR[k.kind as FileKind] }));
  if (usage.olderVersionsBytes > 0)
    segments.push({ key: "versions", label: "Older versions", bytes: usage.olderVersionsBytes, color: "#6e6356", pattern: "hatch" });
  if (usage.trashBytes > 0)
    segments.push({ key: "trash", label: "Trash", bytes: usage.trashBytes, color: "#5a5047", pattern: "cross" });
  if (usage.reservedBytes > 0)
    segments.push({ key: "reserved", label: "Uploads in progress", bytes: usage.reservedBytes, color: "#8cc7e855", pattern: "hatch" });
  return segments;
}

/**
 * The strata: storage as layered bands, one per file type, against the quota.
 * Older versions and the trash are hatched, so the bands never depend on colour
 * alone, and every band is also listed with its size in text.
 */
export function Strata({ usage, size = "full", className }: { usage: Usage; size?: "compact" | "full"; className?: string }) {
  const segments = strataSegments(usage);
  const quota = Math.max(1, usage.quotaBytes);
  const taken = usage.usedBytes + usage.reservedBytes;
  const free = Math.max(0, usage.quotaBytes - taken);
  const pct = Math.min(100, (taken / quota) * 100);
  const summary = `${formatBytes(taken)} of ${formatBytes(usage.quotaBytes)} used, ${formatBytes(free)} free`;

  const bar = (
    <div
      role="img"
      aria-label={`Storage: ${summary}. ${segments.map((s) => `${s.label} ${formatBytes(s.bytes)}`).join(", ")}`}
      className={cn("flex w-full gap-[2px] overflow-hidden rounded-md bg-raised", size === "full" ? "h-11" : "h-2.5")}
    >
      {segments.map((s) => (
        <div
          key={s.key}
          title={`${s.label}: ${formatBytes(s.bytes)}${s.count !== undefined ? ` in ${s.count} file${s.count === 1 ? "" : "s"}` : ""}`}
          className={cn(
            "h-full first:rounded-l-md",
            s.pattern === "hatch" && "strata-hatch",
            s.pattern === "cross" && "strata-hatch-cross",
          )}
          style={{ width: `max(${size === "full" ? 6 : 3}px, ${(s.bytes / quota) * 100}%)`, backgroundColor: s.color }}
        />
      ))}
    </div>
  );

  if (size === "compact") {
    return (
      <div className={cn("grid gap-2", className)}>
        {bar}
        <p className="text-xs text-muted-foreground tabular">
          <span className="text-foreground">{formatBytes(taken)}</span> of {formatBytes(usage.quotaBytes)} used
        </p>
      </div>
    );
  }

  return (
    <div className={cn("grid gap-5", className)}>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
        <p className="font-heading text-4xl font-semibold tabular sm:text-5xl">
          {formatBytes(taken)}
          <span className="ml-2 text-lg font-normal text-muted-foreground">of {formatBytes(usage.quotaBytes)}</span>
        </p>
        <p className="text-sm text-muted-foreground tabular">
          {pct < 0.1 && taken > 0 ? "<0.1" : pct.toFixed(pct < 10 ? 1 : 0)}% used, {formatBytes(free)} free
        </p>
      </div>
      {bar}
      {segments.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing stored yet. Upload a file to see it here.</p>
      ) : (
        <ul className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {segments.map((s) => (
            <li key={s.key} className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className={cn(
                  "size-3 shrink-0 rounded-[3px]",
                  s.pattern === "hatch" && "strata-hatch",
                  s.pattern === "cross" && "strata-hatch-cross",
                )}
                style={{ backgroundColor: s.color }}
              />
              <span className="min-w-0 flex-1 truncate">{s.label}</span>
              <span className="text-muted-foreground tabular">{formatBytes(s.bytes)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
