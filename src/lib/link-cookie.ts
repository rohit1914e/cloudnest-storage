import { createHash } from "node:crypto";

/** One cookie per link, so unlocking one link never unlocks another. Named from a hash, never the token itself. */
export function linkCookieName(token: string): string {
  return `cn_link_${createHash("sha256").update(token).digest("hex").slice(0, 16)}`;
}
