import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

/**
 * Browsers talk to object storage directly (presigned PUT for uploads, presigned
 * GET for previews), so the storage origin is the one extra origin the CSP allows.
 * It is read at build time: set S3_PUBLIC_ENDPOINT before `next build`.
 */
function storageOrigin(): string {
  const raw = process.env.S3_PUBLIC_ENDPOINT || process.env.S3_ENDPOINT || "http://localhost:4569";
  try {
    return new URL(raw).origin;
  } catch {
    return "";
  }
}

const storage = storageOrigin();

// Next.js needs inline scripts for hydration; everything else is locked down.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${storage}`,
  `media-src 'self' ${storage}`,
  // PDFs preview in an iframe served from the storage origin, never from ours.
  `frame-src ${storage}`,
  "font-src 'self'",
  `connect-src 'self' ${storage}${isDev ? " ws:" : ""}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const nextConfig: NextConfig = {
  // Every page is per-user and per-request (sessions, permissions, live usage),
  // so Cache Components / partial prefetching are intentionally not enabled.
  poweredByHeader: false,
  devIndicators: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]),
        ],
      },
      {
        // Public link pages carry a secret token in the path; never leak it via Referer.
        source: "/s/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },
};

export default nextConfig;
