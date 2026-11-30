<div align="center">

# CloudNest

**A cloud drive where file bytes live in object storage, access is checked on the server, and you can see exactly what is using your space.**

Uploads go straight from the browser to S3-compatible storage. PostgreSQL holds only metadata. Folders, versions, sharing with people, controlled public links, trash and storage analytics.

[![CI](https://github.com/rohit1914e/cloudnest-storage/actions/workflows/ci.yml/badge.svg)](https://github.com/rohit1914e/cloudnest-storage/actions/workflows/ci.yml)
![Next.js 16](https://img.shields.io/badge/Next.js-16-000?logo=nextdotjs)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-336791?logo=postgresql&logoColor=white)
![S3 API](https://img.shields.io/badge/S3_API-AWS_SDK_v3-ff9900?logo=amazons3&logoColor=white)

<img src="docs/screenshots/dashboard.png" alt="CloudNest dashboard with storage broken into layered bands by file type, older versions and trash" width="900" />

</div>

## What it does

- **Uploads to object storage.** The browser asks the server to reserve space, then sends the file straight to storage with a presigned URL (in 8 MiB parts for files over 16 MiB), then the server verifies it before it appears. Drag and drop, several files at once, per-file progress.
- **Folders** that nest, with move and rename. Names are unique within a folder, and the database rejects invalid names and folder cycles.
- **Previews** for images, PDF, video, audio and text, served from short-lived presigned URLs. Text is shown escaped; user content is never rendered as markup.
- **Versions.** Uploading a new version keeps the old ones. Make an earlier version current again (no bytes copied) or delete old versions to free space.
- **Sharing with people.** Give someone *view* or *edit* access to a file or a whole folder (everything inside is covered). Only the owner can share, change access or remove it.
- **Public links** for one file: optional expiry, optional password, optional download limit, revocable at any moment. See Security for how they are protected.
- **Search** across your files and everything shared with you, by name, type and date.
- **Trash** with restore for 30 days, then permanent deletion that also removes the stored objects.
- **Storage view**: usage by file type against your quota, older versions and trash called out separately, uploads over the last 30 days, and your largest files.

| Files | Preview and versions |
| --- | --- |
| <img src="docs/screenshots/files.png" alt="A folder with image files" /> | <img src="docs/screenshots/preview.png" alt="Image preview with version history" /> |
| **Public link settings** | **Storage** |
| <img src="docs/screenshots/public-link.png" alt="Dialog for creating a public link with expiry, password and download limit" /> | <img src="docs/screenshots/storage.png" alt="Storage analytics with usage bands and uploads per day" /> |

<p align="center"><img src="docs/screenshots/mobile-files.png" alt="The file list on a phone" width="300" /></p>

## How the guarantees are kept

- **Bytes never touch the database.** `File` and `FileVersion` rows hold a storage key, size and type. An integration test asserts that no file content ends up in PostgreSQL.
- **Quota can't be overshot, even by parallel uploads.** Starting an upload reserves its size in one conditional `UPDATE ... WHERE used + reserved + size <= quota`; a `CHECK` constraint backs it up. The reservation becomes used space only when the upload is confirmed, and is released if it is cancelled or expires.
- **An upload is verified before it exists.** On completion the server `HEAD`s the object and checks its size and content type match what was declared, and that images and PDFs really start with the right file signature. A mismatch is rejected and the object removed.
- **Permissions are enforced on the server, for every route.** Role checks (`OWNER`, `EDITOR`, `VIEWER`) live in one module (`src/lib/drive/access.ts`). Files you can't see return 404, the same as files that don't exist.
- **Download-limited links are exact.** The count, expiry and revocation are checked in the same `UPDATE`, so a 2-download link serves exactly two downloads, even under concurrent requests.

## Architecture

```
Browser ── POST /api/uploads ───────────► reserve quota, return presigned URL(s)
        ── PUT bytes ──────────────────► S3-compatible storage (R2, Supabase, S3, emulator)
        ── POST /api/uploads/:id/complete ► verify object, create file / version
        ── GET  /api/files/:id/content ──► 302 to a short-lived presigned URL
```

- **Next.js 16 App Router**: Server Components for pages, Server Actions for mutations, route handlers for uploads and downloads. `proxy.ts` only does an optimistic redirect; authorisation is in each page, action and route.
- **Object storage** through the AWS SDK v3, which works unchanged with Cloudflare R2, Supabase Storage, AWS S3 and the local emulator.
- **Prisma 7** with the `pg` adapter. Migrations add the constraints and a trigger against folder cycles.
- Deleted objects are queued in `StorageDeletion` and removed by a drain, so a failed storage call never leaves the database and storage disagreeing silently.

**Data model:** `User` · `Session` · `Folder` · `File` · `FileVersion` · `Upload` · `Share` · `PublicLink` · `LinkUnlock` · `StorageDeletion` · `RateLimit`. See [`prisma/schema.prisma`](prisma/schema.prisma).

## Security

- bcrypt passwords; sessions are random tokens in `HttpOnly` cookies with only their hashes stored.
- **Public link tokens are never stored**, only their SHA-256 hash, and are shown once at creation. Link passwords are bcrypt hashed; wrong passwords are rate limited per visitor and per link (a brute-force attempt is cut off), and unlocking one link never unlocks another.
- Downloads use presigned URLs that expire in about a minute (previews in five), sent with `Referrer-Policy: no-referrer` and `Cache-Control: no-store`. Content is served with safe headers (`Content-Disposition`, `X-Content-Type-Options: nosniff`); only allow-listed media is shown inline, and everything else downloads as `application/octet-stream`.
- State-changing API calls reject a cross-site `Origin`. CSP restricts connections, images, media and frames to this origin plus the storage origin.
- Rate limits on sign-up, sign-in, link passwords and abuse-prone routes, stored in PostgreSQL.

## Tech stack

Next.js 16 · React 19 · TypeScript · Tailwind CSS 4 · shadcn/ui (Radix) · Prisma 7 · PostgreSQL 17 · AWS SDK v3 · Zod · bcryptjs · Vitest · Playwright · `s3-test-server` (local S3)

## Getting started

Requires Node.js 20.9+ and PostgreSQL 15+ (it uses `pg_trgm` and `NULLS NOT DISTINCT`).

```bash
git clone https://github.com/rohit1914e/cloudnest-storage.git
cd cloudnest-storage
npm install
cp .env.example .env        # set DATABASE_URL and the S3_* values
npm run db:deploy
npm run s3:dev              # terminal 1: local S3-compatible server on :4569
npm run db:seed             # optional demo drive (needs the S3 server running)
npm run dev                 # terminal 2: http://localhost:3130
```

With the seed loaded, sign in as `demo@cloudnest.dev` (or `ravi@cloudnest.dev`, who has things shared with them) with the password `cloudnest-demo-2026`. This is local demo data only, and the demo images are generated gradients.

### Using Cloudflare R2 or Supabase Storage

Create a private bucket, add a CORS rule allowing `PUT`, `GET` and `HEAD` from your app's origin, then set:

| Variable | Cloudflare R2 | Supabase Storage |
| --- | --- | --- |
| `S3_ENDPOINT` | `https://<account-id>.r2.cloudflarestorage.com` | `https://<project-ref>.storage.supabase.co/storage/v1/s3` |
| `S3_REGION` | `auto` | your project region |
| `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | from the provider | from the provider |

`S3_PUBLIC_ENDPOINT` is what browsers use for presigned URLs (defaults to `S3_ENDPOINT`) and is added to the CSP at **build** time, so set it before `next build`.

| Other variables | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `APP_URL` | Public base URL, used in share links |
| `DEFAULT_QUOTA_MB` | Quota for new accounts (default 1024) |
| `TRUSTED_PROXY_HOPS` | Reverse proxies in front of the app (default 1) |

## Testing

```bash
npm test            # Vitest against real PostgreSQL and a real S3-compatible server
npm run test:e2e    # Playwright against a production build, its own database and its own S3 server
npm run typecheck && npm run lint
```

- **Unit and integration (64 tests):** file-type detection, name handling, folder trees and cycle prevention, permissions across owner, editor, viewer and strangers, uploads and quota (including parallel uploads and multipart), public links, trash and restore, search, rate limits, and the rule that file bytes never reach the database.
- **End to end (9 tests):** real browser uploads to object storage; folders, previews (including text that contains markup), rename, move, trash, restore and search; versions; quota refusal; sharing roles, changing and removing access; password and download-limited public links and revocation; isolation between users; cross-site write refusal and security headers; phone layout without sideways scroll.

CI runs all of it on every push.

## Deployment

Deploy the Next.js app on any Node host with PostgreSQL, and point `S3_*` at R2, Supabase or S3. Run `npm run db:deploy` on each release, and call the storage drain on a schedule (the trash purge and queued object deletions are functions in `src/lib/drive`). No live deployment is linked yet.

## Known limitations

- Sharing is by email to existing accounts; there are no invitations to people without an account.
- The trash purge and queued deletions need a scheduler to run; none is bundled.
- No in-browser editing, and no image thumbnails (previews load the full file).
- Local development uses an emulator, not a real cloud bucket, so provider-specific behaviour (R2 and Supabase quirks) is documented but not exercised in CI.

## License

[MIT](LICENSE) © 2026 Rohit A
