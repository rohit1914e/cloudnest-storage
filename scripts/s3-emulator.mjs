// A local S3-compatible server for development and end-to-end tests (npm package s3-test-server).
// It enforces signatures and presigned-URL expiry like real S3, so it exercises the same code paths
// as Cloudflare R2 or Supabase Storage. Usage: node scripts/s3-emulator.mjs --port 4569 --dir .s3-data
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import S3TestServer from "s3-test-server";
import { PutBucketCorsCommand, S3Client } from "@aws-sdk/client-s3";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const port = Number(arg("port", "4569"));
const dir = path.resolve(arg("dir", ".s3-data"));
const bucket = process.env.S3_BUCKET ?? "cloudnest-dev";
fs.mkdirSync(dir, { recursive: true });

const server = new S3TestServer({
  port,
  address: "127.0.0.1",
  directory: dir,
  silent: true,
  accessKeyId: process.env.S3_ACCESS_KEY_ID ?? "cloudnest-dev",
  secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "cloudnest-dev-secret",
  configureBuckets: [{ name: bucket }],
});
const { endpoint } = await server.run();

// Browsers PUT uploads straight to storage from the app's origin, so the bucket needs a CORS rule,
// exactly as a real R2 or S3 bucket does. Origins: APP_ORIGINS="http://localhost:3130,..." (comma separated).
const origins = (process.env.APP_ORIGINS ?? "http://localhost:3130,http://localhost:3230").split(",");
const client = new S3Client({
  endpoint,
  region: "us-east-1",
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY_ID ?? "cloudnest-dev",
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "cloudnest-dev-secret",
  },
});
await client.send(
  new PutBucketCorsCommand({
    Bucket: bucket,
    CORSConfiguration: {
      CORSRules: [{ AllowedOrigins: origins, AllowedMethods: ["PUT", "GET", "HEAD"], AllowedHeaders: ["*"], ExposeHeaders: ["ETag"], MaxAgeSeconds: 3000 }],
    },
  }),
);
console.log(`S3 emulator on ${endpoint}, bucket "${bucket}", data in ${dir}`);
const stop = async () => {
  await server.close();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
