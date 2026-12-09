// E2E for the new SPYDEX logo — run against the LOCAL-mode production
// build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3104   (one shell)
//   node scripts/e2e-new-logo.mjs            (another)
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
// Verifies, in a real browser: the red emblem renders in the navbar and the
// footer (with the SVG fallback intact in the DOM path), the logo banner is
// NOT on the homepage (removed 2026-12-09 per Sumit), /favicon.svg serves
// HTTP 200, no broken images, and 0 horizontal overflow on desktop 1440 +
// mobile 390.
//
// NOTE (landing removal 2026-12-09): "/" renders FullHome directly —
// enter as a guest via the Play Online tile -> auth modal -> Continue
// as Guest; "/" then shows the full homepage with navbar + hero + footer.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3100";
const OUT = path.resolve("docs/live-preview/new-logo");
fs.mkdirSync(OUT, { recursive: true });

const exe = process.env.CHROMIUM_EXE || `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;
const results = [];
function check(name, cond, extra = "") {
  results.push(`${cond ? "PASS" : "FAIL"} ${name}${extra ? ` — ${extra}` : ""}`);
  console.log(results[results.length - 1]);
}
async function overflow(page) {
  return await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}
async function imgOk(page, locator) {
  return await locator.evaluate((el) => el.complete && el.naturalWidth > 0).catch(() => false);
}
// Enter as a guest from the homepage (signed-out): the Play Online tile
// opens the auth modal (no auto-open on load), then Continue as Guest
// enters. No-op once signed in (the tile is a link to /create then).
async function enterApp(page) {
  const tile = page.locator('[data-mode-tile="play-online"]');
  if ((await tile.count()) === 0) return;
  if ((await tile.getAttribute("href")) !== null) return; // already signed in
  await tile.click();
  await page.getByRole("dialog", { name: "Sign in or sign up" }).waitFor({ timeout: 5000 });
  await page.getByRole("button", { name: "Continue as Guest", exact: true }).click();
  // Guest entry stays on the homepage (FullHome) with all options + PLAY.
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
}

const browser = await chromium.launch({ executablePath: exe });
try {
  // ---------- Desktop 1440 ----------
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  await enterApp(page);

  const logos = page.locator('a[aria-label="SPYDEX DRAFTX — home"] img');
  check("navbar emblem img present", (await logos.count()) >= 2);
  check("navbar emblem loaded", await imgOk(page, logos.first()));
  check("footer emblem loaded", await imgOk(page, logos.last()));
  const navbarSrc = await logos.first().getAttribute("src").catch(() => "");
  check("navbar emblem is logo-emblem", (navbarSrc || "").includes("logo-emblem"));

  // Logo banner removed 2026-12-09 (Sumit: "yeh wla remove kardo") — the
  // hero keeps the pill + "DRAFT. BATTLE. DOMINATE." headline, no banner.
  const banner = page.locator('img[src*="logo-banner"], img[alt*="logo banner"]');
  check("no logo-banner image on homepage", (await banner.count()) === 0);

  const fav = await page.request.get(BASE + "/favicon.svg");
  check("favicon.svg HTTP 200", fav.status() === 200, `status ${fav.status()}`);
  const favType = fav.headers()["content-type"] || "";
  check("favicon.svg is SVG", favType.includes("svg"), favType);

  // Broken-image check AFTER scrolling to the footer: the footer backdrop
  // is lazy-loaded, so checking before it enters the viewport is a false
  // negative (naturalWidth 0 while not yet requested).
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(1200);
  const broken = await page.evaluate(() =>
    [...document.querySelectorAll("img")].filter((i) => !i.complete || i.naturalWidth === 0).map((i) => i.getAttribute("src") || i.alt || "?")
  );
  check("no broken images on homepage", broken.length === 0, broken.join(", "));
  check("no horizontal overflow (desktop)", (await overflow(page)) <= 0, `overflow ${(await overflow(page))}px`);
  check("no console/page errors (desktop)", errors.length === 0, errors.slice(0, 3).join(" | "));

  await page.locator("header, nav").first().screenshot({ path: path.join(OUT, "01-navbar-desktop.png") }).catch(() => {});
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, "02-hero-desktop.png") });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(800);
  await page.locator("footer").screenshot({ path: path.join(OUT, "03-footer-desktop.png") });
  check("no horizontal overflow after footer scroll (desktop)", (await overflow(page)) <= 0);
  await page.close();

  // ---------- Mobile 390 ----------
  const m = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const mErrors = [];
  m.on("console", (msg) => { if (msg.type() === "error") mErrors.push(msg.text()); });
  m.on("pageerror", (e) => mErrors.push(String(e)));
  await m.goto(BASE + "/", { waitUntil: "networkidle" });
  await m.waitForTimeout(1500);
  await enterApp(m);
  const mLogos = m.locator('a[aria-label="SPYDEX DRAFTX — home"] img');
  check("mobile navbar emblem loaded", await imgOk(m, mLogos.first()));
  const mBanner = m.locator('img[src*="logo-banner"], img[alt*="logo banner"]');
  check("no logo-banner image (mobile)", (await mBanner.count()) === 0);
  check("no horizontal overflow (mobile)", (await overflow(m)) <= 0, `overflow ${(await overflow(m))}px`);
  check("no console/page errors (mobile)", mErrors.length === 0, mErrors.slice(0, 3).join(" | "));
  await m.screenshot({ path: path.join(OUT, "04-hero-mobile.png") });
  await m.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await m.waitForTimeout(800);
  await m.locator("footer").screenshot({ path: path.join(OUT, "05-footer-mobile.png") });
  check("no horizontal overflow after footer scroll (mobile)", (await overflow(m)) <= 0);
  await m.close();
} finally {
  await browser.close();
}
const fails = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`\n${results.length - fails}/${results.length} checks passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
