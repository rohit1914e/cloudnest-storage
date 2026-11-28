/** Display helpers shared by server and client components. */

const UNITS = ["B", "KB", "MB", "GB", "TB"];

/** 1536 -> "1.5 KB". Binary multiples, labelled the way file managers do. */
export function formatBytes(bytes: number | bigint): string {
  let value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) return "0 B";
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  const digits = unit === 0 || value >= 100 ? 0 : value >= 10 ? 1 : 1;
  return `${value.toFixed(digits).replace(/\.0$/, "")} ${UNITS[unit]}`;
}

const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const dateTimeFmt = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "UTC",
});

export function formatDate(d: Date | string): string {
  return dateFmt.format(new Date(d));
}

/** Absolute timestamp, in UTC so server and client render the same text. */
export function formatDateTime(d: Date | string): string {
  return `${dateTimeFmt.format(new Date(d))} UTC`;
}

/** "3 minutes ago", "2 days ago", or the date for anything older than a month. */
export function formatRelative(d: Date | string, now: Date = new Date()): string {
  const then = new Date(d);
  const seconds = Math.round((now.getTime() - then.getTime()) / 1000);
  if (seconds < 0) {
    const ahead = -seconds;
    if (ahead < 3600) return `in ${Math.max(1, Math.round(ahead / 60))} min`;
    if (ahead < 86_400) return `in ${Math.round(ahead / 3600)} h`;
    return `in ${Math.round(ahead / 86_400)} days`;
  }
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
  if (seconds < 86_400) return `${Math.round(seconds / 3600)} h ago`;
  if (seconds < 30 * 86_400) {
    const days = Math.round(seconds / 86_400);
    return days === 1 ? "yesterday" : `${days} days ago`;
  }
  return formatDate(then);
}
