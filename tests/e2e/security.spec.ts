import { expect, test } from "@playwright/test";
import { newUser, uid, upload } from "./helpers";

test("one user cannot read, list or search another user's files", async ({ browser }) => {
  const id = uid();
  const a = await newUser(browser, "Ada Private", `ada-${id}@example.com`);
  const b = await newUser(browser, "Ben Other", `ben-${id}@example.com`);
  await a.page.goto("/files");
  await upload(a.page, { name: `secret-${id}.txt`, mimeType: "text/plain", buffer: Buffer.from("top secret") });
  const path = await a.page.getByRole("link", { name: `secret-${id}.txt` }).getAttribute("href");
  const fileId = path!.split("/").pop();
  for (const url of [`/api/files/${fileId}/content`, `/api/files/${fileId}/url`, `/api/files/${fileId}/text`]) {
    expect((await b.page.request.get(url)).status(), url).toBe(404);
  }
  await b.page.goto(`/search?q=secret-${id}`);
  await expect(b.page.getByText(`secret-${id}.txt`)).toHaveCount(0);
  const anon = await browser.newContext();
  expect([401, 404, 307, 200]).toContain((await anon.request.get(`/api/files/${fileId}/content`, { maxRedirects: 0 })).status());
  expect((await anon.request.get(`/api/files/${fileId}/content`)).url()).not.toContain("127.0.0.1:4570");
  await Promise.all([a.ctx.close(), b.ctx.close(), anon.close()]);
});

test("cross-site writes are refused, and security headers are present", async ({ browser, request }) => {
  const id = uid();
  const a = await newUser(browser, "Cora Csrf", `cora-${id}@example.com`);
  const forged = await a.page.request.post("/api/uploads", {
    headers: { Origin: "https://evil.example" },
    data: { name: "x.txt", size: 1, type: "text/plain" },
  });
  expect(forged.status()).toBe(403);
  const h = (await request.get("/")).headers();
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(h["content-security-policy"]).toContain("127.0.0.1:4570".replace("127.0.0.1", "localhost"));
  expect(h["x-frame-options"]).toBe("DENY");
  expect(h["x-powered-by"]).toBeUndefined();
  await a.ctx.close();
});

test("signed-out visitors are sent to sign in", async ({ page }) => {
  await page.goto("/files");
  await expect(page).toHaveURL(/\/login\?next=%2Ffiles/);
});
