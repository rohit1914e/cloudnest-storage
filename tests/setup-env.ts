import { inject } from "vitest";
import { siblingDatabaseUrl } from "./db-url";

// Tests always use the dedicated test database and the run's own S3 emulator.
process.env.DATABASE_URL = siblingDatabaseUrl("TEST_DATABASE_URL", "_test");
process.env.S3_ENDPOINT = inject("s3Endpoint");
process.env.S3_PUBLIC_ENDPOINT = inject("s3Endpoint");
process.env.S3_BUCKET = "cloudnest-test";
process.env.S3_ACCESS_KEY_ID = "cloudnest-test";
process.env.S3_SECRET_ACCESS_KEY = "cloudnest-test-secret";
process.env.S3_REGION = "us-east-1";
process.env.S3_FORCE_PATH_STYLE = "true";
