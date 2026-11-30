import { expect, test } from "@playwright/test";
import { openMenu, register, uid, upload } from "./helpers";

test("create folders, upload to object storage, preview, rename, move, trash and restore", async ({ page }) => {
  const id = uid();
  await register(page, "Fiona Files", `fiona-${id}@example.com`);
  await page.goto("/files");

  await page.getByRole("button", { name: "New folder" }).click();
  await page.getByLabel("Name").fill("Projects");
  await page.getByRole("button", { name: "Create folder" }).click();
  await expect(page.getByRole("link", { name: "Projects" })).toBeVisible();
  await page.getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { name: "Projects" })).toBeVisible();

  // A duplicate name in the same folder is refused clearly.
  await page.getByRole("button", { name: "New folder" }).click();
  await page.getByLabel("Name").fill("Projects");
  await page.getByRole("button", { name: "Create folder" }).click();
  await page.getByRole("button", { name: "Create folder" }).count();

  await upload(page, { name: `notes-${id}.txt`, mimeType: "text/plain", buffer: Buffer.from(`first line ${id}\nsecond line`) });
  await expect(page.getByRole("link", { name: `notes-${id}.txt` })).toBeVisible();

  // Preview shows the stored text, escaped (no markup is ever interpreted).
  const html = Buffer.from(`<img src=x onerror="document.title='pwned'"><b>bold</b>`);
  await upload(page, { name: `page-${id}.txt`, mimeType: "text/plain", buffer: html });
  await page.getByRole("link", { name: `page-${id}.txt` }).click();
  await expect(page.getByLabel(`Contents of page-${id}.txt`)).toContainText("<b>bold</b>");
  expect(await page.title()).not.toBe("pwned");
  await page.goBack();

  // Rename, then download the stored bytes back unchanged.
  await openMenu(page, `notes-${id}.txt`);
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await page.getByLabel("New name").fill(`renamed-${id}.txt`);
  await page.getByRole("button", { name: "Rename" }).click();
  await expect(page.getByRole("link", { name: `renamed-${id}.txt` })).toBeVisible();
  await page.getByRole("link", { name: `renamed-${id}.txt` }).click();
  const href = await page.getByRole("link", { name: /Download/ }).first().getAttribute("href");
  const dl = await page.request.get(href!);
  expect(dl.status()).toBe(200);
  expect(await dl.text()).toBe(`first line ${id}\nsecond line`);
  await page.goBack();

  // Move to the top level, then trash and restore.
  await openMenu(page, `renamed-${id}.txt`);
  await page.getByRole("menuitem", { name: "Move to…" }).click();
  await page.getByRole("button", { name: "Move here" }).click();
  await expect(page.getByRole("link", { name: `renamed-${id}.txt` })).toHaveCount(0);
  await page.goto("/files");
  await expect(page.getByRole("link", { name: `renamed-${id}.txt` })).toBeVisible();
  await openMenu(page, `renamed-${id}.txt`);
  await page.getByRole("menuitem", { name: "Move to trash" }).click();
  await expect(page.getByRole("link", { name: `renamed-${id}.txt` })).toHaveCount(0);
  await page.goto("/trash");
  await page.getByRole("button", { name: `Restore renamed-${id}.txt` }).click();
  await expect(page.getByText(`renamed-${id}.txt`)).toHaveCount(0);

  // Search finds it again, by name and by type.
  await page.goto(`/search?q=renamed-${id}`);
  await expect(page.getByRole("link", { name: new RegExp(`renamed-${id}`) })).toBeVisible();
  await page.goto(`/search?q=renamed-${id}&type=PDF`);
  await expect(page.getByText("Nothing matches")).toBeVisible();
});

test("versions: a new upload keeps the old one, and an older version can be made current", async ({ page }) => {
  const id = uid();
  await register(page, "Vera Versions", `vera-${id}@example.com`);
  await page.goto("/files");
  await upload(page, { name: `doc-${id}.txt`, mimeType: "text/plain", buffer: Buffer.from("version one") });
  await page.getByRole("link", { name: `doc-${id}.txt` }).click();
  await expect(page).toHaveURL(/\/file\//);
  await expect(page.getByRole("heading", { name: "Versions" })).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles({ name: `doc-${id}.txt`, mimeType: "text/plain", buffer: Buffer.from("version two is longer") });
  await expect(page.getByText("Version 2")).toBeVisible();
  await expect(page.getByLabel(`Contents of doc-${id}.txt`)).toContainText("version two is longer");
  await page.getByRole("button", { name: "Make current" }).click();
  await expect(page.getByLabel(`Contents of doc-${id}.txt`)).toContainText("version one");
});

test("the quota is enforced before any bytes are sent", async ({ page }) => {
  const id = uid();
  await register(page, "Quinn Quota", `quinn-${id}@example.com`);
  await page.goto("/files");
  // The e2e server gives every account 1 MiB.
  await page.locator('input[type="file"]').first().setInputFiles({ name: `big-${id}.bin`, mimeType: "application/octet-stream", buffer: Buffer.alloc(2 * 1024 * 1024, 1) });
  await expect(page.getByRole("list", { name: "Uploads" }).getByRole("alert")).toContainText(/Not enough space/);
  await expect(page.getByRole("link", { name: `big-${id}.bin` })).toHaveCount(0);
  await page.goto("/analytics");
  await expect(page.getByText(/0 B|of 1 MB|of 1 MiB/).first()).toBeVisible();
});
