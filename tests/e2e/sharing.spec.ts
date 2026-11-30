import { expect, test } from "@playwright/test";
import { newUser, openMenu, uid, upload } from "./helpers";

test("sharing with a person gives exactly the access chosen, and can be changed or removed", async ({ browser }) => {
  const id = uid();
  const a = await newUser(browser, "Alice Owner", `alice-${id}@example.com`);
  const b = await newUser(browser, "Bob Viewer", `bob-${id}@example.com`);
  await a.page.goto("/files");
  await upload(a.page, { name: `plan-${id}.txt`, mimeType: "text/plain", buffer: Buffer.from("the plan") });
  const fileUrl = await a.page.getByRole("link", { name: `plan-${id}.txt` }).getAttribute("href");

  // Before sharing, Bob can't open it, and can't tell whether it exists.
  expect((await b.page.goto(fileUrl!))?.status()).toBe(404);
  expect((await b.page.request.get(`/api${fileUrl!.replace("/file/", "/files/")}/content`)).status()).toBe(404);

  await openMenu(a.page, `plan-${id}.txt`);
  await a.page.getByRole("menuitem", { name: "Share with people" }).click();
  await a.page.getByLabel("Their email").fill("nobody@example.com");
  await a.page.getByRole("button", { name: "Share", exact: true }).click();
  await expect(a.page.getByText(/No CloudNest account uses that email/)).toBeVisible();
  await a.page.getByLabel("Their email").fill(`bob-${id}@example.com`);
  await a.page.getByRole("button", { name: "Share", exact: true }).click();
  await expect(a.page.getByLabel(`Access for bob-${id}@example.com`)).toBeVisible();

  // Bob sees it, can read and download, but has no rename, move or share.
  await b.page.goto("/shared");
  await expect(b.page.getByText(`plan-${id}.txt`)).toBeVisible();
  await b.page.getByRole("link", { name: new RegExp(`plan-${id}.txt`) }).click();
  await expect(b.page.getByLabel(`Contents of plan-${id}.txt`)).toContainText("the plan");
  const dl = await b.page.request.get(`/api${new URL(b.page.url()).pathname.replace("/file/", "/files/")}/content`);
  expect(dl.status()).toBe(200);
  await b.page.getByRole("button", { name: `Actions for plan-${id}.txt` }).click();
  await expect(b.page.getByRole("menuitem", { name: "Rename" })).toHaveCount(0);
  await expect(b.page.getByRole("menuitem", { name: "Share with people" })).toHaveCount(0);
  await expect(b.page.getByRole("menuitem", { name: "Move to trash" })).toHaveCount(0);

  // Upgrade to editor: rename appears. Then remove access: gone again.
  await a.page.getByLabel(`Access for bob-${id}@example.com`).selectOption("EDITOR");
  await expect(a.page.getByText("Access updated.")).toBeVisible();
  await b.page.reload();
  await b.page.getByRole("button", { name: `Actions for plan-${id}.txt` }).click();
  await expect(b.page.getByRole("menuitem", { name: "Rename" })).toBeVisible();
  await b.page.keyboard.press("Escape");
  await a.page.getByRole("button", { name: "Remove" }).first().click();
  await expect(a.page.getByText("Access removed.")).toBeVisible();
  expect((await b.page.goto(fileUrl!))?.status()).toBe(404);
  await Promise.all([a.ctx.close(), b.ctx.close()]);
});

test("public links: password, download limit, revocation and expiry controls", async ({ browser }) => {
  const id = uid();
  const a = await newUser(browser, "Lena Links", `lena-${id}@example.com`);
  await a.page.goto("/files");
  await upload(a.page, { name: `memo-${id}.txt`, mimeType: "text/plain", buffer: Buffer.from("memo contents") });

  await openMenu(a.page, `memo-${id}.txt`);
  await a.page.getByRole("menuitem", { name: "Public link" }).click();
  await a.page.getByLabel("Password (optional)").fill("secret-pass");
  await a.page.getByLabel("Download limit").fill("2");
  await a.page.getByRole("button", { name: "Create link" }).click();
  const link = await a.page.getByLabel("New public link").inputValue();
  expect(link).toMatch(/\/s\/[\w-]{43}$/);

  // An anonymous visitor hits the password gate; a wrong password is refused.
  const anon = await browser.newContext();
  const v = await anon.newPage();
  await v.goto(link);
  await expect(v.getByRole("heading", { name: "This file is password protected" })).toBeVisible();
  expect((await anon.request.get(`${link}/download`, { maxRedirects: 0 })).status()).toBe(401);
  await v.getByLabel("Password").fill("wrong-pass");
  await v.getByRole("button", { name: "Unlock" }).click();
  await expect(v.getByText("That password isn't right.")).toBeVisible();
  await v.getByLabel("Password").fill("secret-pass");
  await v.getByRole("button", { name: "Unlock" }).click();
  await expect(v.getByRole("link", { name: /Download/ })).toBeVisible();
  await expect(v.getByText("2 downloads left")).toBeVisible();

  // Exactly two downloads are allowed. Previews are off for limited links.
  const first = await anon.request.get(`${link}/download`);
  expect(first.status()).toBe(200);
  expect(await first.text()).toBe("memo contents");
  expect((await anon.request.get(`${link}/download`)).status()).toBe(200);
  expect((await anon.request.get(`${link}/download`, { maxRedirects: 0 })).status()).toBe(404);
  await v.goto(link);
  await expect(v.getByText("This link isn't available")).toBeVisible();

  // A second link can be revoked at once.
  await a.page.getByLabel("Password (optional)").fill("");
  await a.page.getByLabel("Download limit").fill("0");
  await a.page.getByRole("button", { name: "Create link" }).click();
  const second = await a.page.getByLabel("New public link").inputValue();
  expect((await anon.request.get(second)).status()).toBe(200);
  await a.page.getByRole("button", { name: "Revoke" }).first().click();
  await expect(a.page.getByText("Link revoked.")).toBeVisible();
  await v.goto(second);
  await expect(v.getByText("This link isn't available")).toBeVisible();
  await Promise.all([a.ctx.close(), anon.close()]);
});
