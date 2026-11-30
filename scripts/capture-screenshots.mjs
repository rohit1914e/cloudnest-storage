// README screenshots. Needs the S3 emulator, a dev server and the demo seed:
//   npm run s3:dev    npm run db:seed    npm run dev    npm run screenshots
import { chromium } from "@playwright/test";

const BASE = process.env.BASE_URL ?? "http://localhost:3130";
const OUT = "docs/screenshots";
const browser = await chromium.launch();
const shot = async (page, name, opts = {}) => {
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/${name}.png`, ...opts });
  console.log("saved", name);
};

const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
await page.goto(`${BASE}/`);
await shot(page, "landing");
await page.goto(`${BASE}/login`);
await page.getByLabel("Email").fill("demo@cloudnest.dev");
await page.getByLabel("Password").fill("cloudnest-demo-2026");
await page.getByRole("button", { name: "Sign in" }).click();
await page.waitForFunction(() => location.pathname === "/dashboard", null, { timeout: 120_000 });
await shot(page, "dashboard", { fullPage: true });

await page.goto(`${BASE}/files`);
await page.getByRole("link", { name: "Photos" }).click();
await page.waitForURL(/\/files\/[a-z0-9]+$/);
await page.getByRole("link", { name: "Coorg trip" }).click();
await page.waitForURL(/\/files\/[a-z0-9]+$/);
await shot(page, "files");

await page.getByRole("link", { name: "waterfall.png" }).click();
await page.waitForURL(/\/file\//);
await page.locator("main img").waitFor();
await shot(page, "preview", { fullPage: true });

await page.getByRole("button", { name: "Actions for waterfall.png" }).click();
await page.getByRole("menuitem", { name: "Public link" }).click();
await page.getByText("Existing links").waitFor();
await page.waitForTimeout(600);
await shot(page, "public-link");
await page.keyboard.press("Escape");

await page.goto(`${BASE}/analytics`);
await shot(page, "storage", { fullPage: true });
await page.goto(`${BASE}/search?q=invoice`);
await shot(page, "search");

const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await phone.addCookies(await ctx.cookies());
const m = await phone.newPage();
await m.goto(`${BASE}/files`);
await shot(m, "mobile-files");
await browser.close();
