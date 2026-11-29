import Link from "next/link";
import { cn } from "@/lib/utils";

/** An egg resting in a woven nest: the CloudNest mark. */
export function NestMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-7", className)}>
      <path d="M4.5 18.5c3.2 6.4 19.8 6.4 23 0" fill="none" stroke="var(--straw)" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M7 17c3 4.2 15 4.2 18 0" fill="none" stroke="#a88346" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M9 21.6c4 1.6 10 1.6 14 0" fill="none" stroke="#a88346" strokeWidth="1.2" strokeLinecap="round" />
      <ellipse cx="16" cy="12.6" rx="5.2" ry="6.4" fill="var(--egg)" />
      <circle cx="14.1" cy="10.6" r="0.9" fill="#4f86a6" />
      <circle cx="17.7" cy="13.4" r="0.75" fill="#4f86a6" />
      <circle cx="15.2" cy="15.6" r="0.55" fill="#4f86a6" />
    </svg>
  );
}

export function Brand({ href = "/", className }: { href?: string; className?: string }) {
  return (
    <Link href={href} className={cn("inline-flex items-center gap-2 rounded-md", className)}>
      <NestMark />
      <span className="font-heading text-lg font-semibold tracking-tight">CloudNest</span>
    </Link>
  );
}
