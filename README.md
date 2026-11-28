# CloudNest

> **Work in progress.** This project is being built right now; features, tests and docs are not finished yet.

CloudNest is a secure cloud file manager. File bytes go straight from the browser to S3-compatible object storage through presigned URLs; PostgreSQL holds only metadata. It covers folders, previews, search, per-user sharing with viewer/editor roles, expiring and password-protected public links, trash with restore, version history and storage analytics.

Stack: Next.js 16, TypeScript, PostgreSQL 17 with Prisma 7, AWS SDK v3 (S3 API), Tailwind CSS 4, Vitest and Playwright.
