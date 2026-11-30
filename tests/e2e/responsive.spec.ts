import { expect, test } from "@playwright/test";
import { register, uid, upload } from "./helpers";

test("the drive fits a phone with no sideways scroll", async ({ browser }) => {
  const id = uid();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await register(page, "Mia Mobile", `mia-${id}@example.com`);
  await page.goto("/files");
  await upload(page, { name: `phone-${id}.txt`, mimeType: "text/plain", buffer: Buffer.from("on a phone") });
  for (const path of ["/dashboard", "/files", "/shared", "/search?q=phone", "/analytics", "/trash", "/"]) {
    await page.goto(path);
    await expect(page.locator("body")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `sideways scroll on ${path}`).toBeLessThanOrEqual(0);
  }
  await page.goto("/dashboard");
  await page.getByRole("button", { name: /menu/i }).first().click();
  await page.getByRole("dialog").getByRole("link", { name: "Trash" }).click();
  await expect(page).toHaveURL(/\/trash/);
  await ctx.close();
});
