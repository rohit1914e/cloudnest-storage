import { expect, type Browser, type Page } from "@playwright/test";

export const uid = () => Math.random().toString(36).slice(2, 8);
export const PASSWORD = "correct-horse-1";

export async function register(page: Page, name: string, email: string) {
  await page.goto("/register");
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

export async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

export async function newUser(browser: Browser, name: string, email: string) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await register(page, name, email);
  return { ctx, page };
}

/** Uploads through the real uploader (browser to object storage) and waits for it to finish. */
export async function upload(page: Page, file: { name: string; mimeType: string; buffer: Buffer }, scope?: ReturnType<Page["locator"]>) {
  await (scope ?? page).locator('input[type="file"]').first().setInputFiles(file);
  await expect(page.getByRole("list", { name: "Uploads" }).getByText(file.name)).toBeVisible();
}

export async function openMenu(page: Page, name: string) {
  await page.getByRole("button", { name: `Actions for ${name}` }).click();
}
