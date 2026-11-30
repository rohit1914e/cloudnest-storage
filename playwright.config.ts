import { defineConfig, devices } from "@playwright/test";
import { rmSync } from "node:fs";
import { siblingDatabaseUrl } from "./tests/db-url";

// Stored objects from earlier runs are removed here, before any web server starts. Playwright also
// loads this file inside every test worker (which has TEST_WORKER_INDEX set), and a worker must not
// delete the folder the running emulator is using.
if (process.env.TEST_WORKER_INDEX === undefined) rmSync(".s3-e2e", { recursive: true, force: true });

const PORT = 3230;
const S3_PORT = 4570;
const DATABASE_URL = siblingDatabaseUrl("E2E_DATABASE_URL", "_e2e");
const s3 = {
  S3_ENDPOINT: `http://127.0.0.1:${S3_PORT}`,
  S3_PUBLIC_ENDPOINT: `http://localhost:${S3_PORT}`,
  S3_REGION: "us-east-1",
  S3_BUCKET: "cloudnest-e2e",
  S3_ACCESS_KEY_ID: "cloudnest-e2e",
  S3_SECRET_ACCESS_KEY: "cloudnest-e2e-secret",
  S3_FORCE_PATH_STYLE: "true",
};

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  globalSetup: "./tests/e2e/global-setup.ts",
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      // A real S3-compatible server; it enforces signatures and presigned-URL expiry.
      command: `node scripts/s3-emulator.mjs --port ${S3_PORT} --dir .s3-e2e`,
      url: `http://127.0.0.1:${S3_PORT}/`,
      timeout: 60_000,
      reuseExistingServer: false,
      env: { ...s3, APP_ORIGINS: `http://localhost:${PORT}` },
    },
    {
      // A production build. Migrations run first because servers start before globalSetup.
      command: `npx prisma migrate deploy && npx next build && npx next start -p ${PORT}`,
      url: `http://localhost:${PORT}`,
      timeout: 300_000,
      reuseExistingServer: false,
      env: { ...s3, DATABASE_URL, APP_URL: `http://localhost:${PORT}`, RATE_LIMIT_SCALE: "10", DEFAULT_QUOTA_MB: "1" },
    },
  ],
});
