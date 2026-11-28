import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import S3TestServer from "s3-test-server";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    s3Endpoint: string;
  }
}

/** A real S3-compatible server for the test run: signatures, expiry and private buckets are enforced. */
export default async function setup(project: TestProject) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "cloudnest-s3-test-"));
  const server = new S3TestServer({
    port: 0,
    address: "127.0.0.1",
    directory,
    silent: true,
    accessKeyId: "cloudnest-test",
    secretAccessKey: "cloudnest-test-secret",
    configureBuckets: [{ name: "cloudnest-test" }],
  });
  const { endpoint } = await server.run();
  project.provide("s3Endpoint", endpoint);
  return async () => {
    await server.close();
    fs.rmSync(directory, { recursive: true, force: true });
  };
}
