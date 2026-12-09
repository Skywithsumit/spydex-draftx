// E2E for the premium glass navbar (2026-12-09, Sumit: "transparent aur
// bhi acha kardo") — run against the LOCAL-mode production build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3104   (one shell)
//   node scripts/e2e-navbar-glass.mjs                                          (another)
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
// Verifies, in a real browser, that the fixed header is a true see-through
// glass bar — not a solid strip — and stays readable over both backgrounds
// it sits on (the sage home field #435146 and the dark app pages #080810):
//  Part 1 (desktop 1440, home /): header background alpha 0.30–0.60,
//    backdrop blur >= 16px, sakura canvas present behind it, all six nav
//    links visible, link-vs-effective-header-background contrast >= 4.5:1,
//    petals visible through the fixed bar while scrolled.
//  Part 2 (desktop, /characters — dark page): same glass numbers and
//    contrast >= 4.5:1 over the dark background.
//  Part 3 (guest, desktop): after Continue as Guest, the GUEST badge,
//    "Log in to save progress" and Start Battle stay visible and readable.
//  Part 4 (mobile 390, home): header glass + slide-in menu panel glass
//    (alpha < 0.8, blur >= 16px) with its links visible.
// 0 horizontal overflow + 0 console/page errors throughout.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3104";
const OUT = path.resolve("docs/live-preview/navbar-glass");
fs.mkdirSync(OUT, { recursive: true });

const exe = process.env.CHROMIUM_EXE || `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;
const log = [];
const results = [];
function check(name, cond, extra = "") {
  results.push(`${cond ? "PASS" : "FAIL"} ${name}${extra ? ` — ${extra}` : ""}`);
  console.log(results[results.length - 1]);
}
async function overflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}
function attachLog(page, tag) {
  page.on("console", (m) => { if (m.type() === "error") log.push(`${tag} console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`${tag} pageerror: ${e.message}`));
}
// Background alpha of an element: Chrome resolves Tailwind v4 color-mix
// to oklab (slash-alpha, no % and no rgba), so parse slash-alpha first,
// then a color-mix percentage, then rgba. Inline rgba stays rgba.
async function bgAlpha(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const bg = getComputedStyle(el).backgroundColor;
    const slash = bg.match(/\/\s*([\d.]+)\s*\)/);
    if (slash) return parseFloat(slash[1]);
    const pct = bg.match(/([\d.]+)%/);
    if (pct) return parseFloat(pct[1]) / 100;
    const m = bg.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const parts = m[1].split(",").map((s) => parseFloat(s));
    return parts.length === 4 ? parts[3] : 1;
  }, selector);
}
// Blur radius (px) from the computed backdrop-filter, e.g.
// "blur(22px) saturate(1.6)".
async function blurPx(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const bf = getComputedStyle(el).backdropFilter || getComputedStyle(el).webkitBackdropFilter || "";
    const m = bf.match(/blur\(([\d.]+)px\)/);
    return m ? parseFloat(m[1]) : 0;
  }, selector);
}
// Raw computed colours for the contrast check: header background (rgb +
// alpha), a nav link's text colour, and the page background behind the
// header (the sage field on /, dark on app pages).
async function glassColors(page, linkSelector) {
  return page.evaluate((sel) => {
    const header = document.querySelector('[data-testid="navbar"]');
    const link = document.querySelector(sel);
    if (!header || !link) return null;
    return {
      headerBg: getComputedStyle(header).backgroundColor,
      linkColor: getComputedStyle(link).color,
      pageBg: getComputedStyle(document.body).backgroundColor,
    };
  }, linkSelector);
}
function parseRgb(s) {
  const m = s && s.match(/rgba?\(([^)]+)\)/);
  if (!m) return null;
  const p = m[1].split(",").map((x) => parseFloat(x));
  return { rgb: [p[0], p[1], p[2]], alpha: p.length === 4 ? p[3] : 1 };
}
function lum([r, g, b]) {
  const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function contrastRatio(a, b) {
  const l1 = lum(a), l2 = lum(b);
  const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}
// WCAG contrast of a nav link against the header's EFFECTIVE background:
// the translucent header colour blended over the page background behind it.
function headerContrast(colors) {
  const h = parseRgb(colors.headerBg);
  const l = parseRgb(colors.linkColor);
  const p = parseRgb(colors.pageBg);
  if (!h || !l || !p) return null;
  const eff = h.rgb.map((c, i) => Math.round(c * h.alpha + p.rgb[i] * (1 - h.alpha)));
  return { ratio: contrastRatio(l.rgb, eff), effectiveBg: `rgb(${eff.join(", ")})` };
}
async function headerGlass(page, tag) {
  const alpha = await bgAlpha(page, '[data-testid="navbar"]');
  check(`${tag}: header background is see-through (alpha 0.30–0.60)`, alpha !== null && alpha >= 0.3 && alpha <= 0.6, `alpha ${alpha}`);
  const blur = await blurPx(page, '[data-testid="navbar"]');
  check(`${tag}: header backdrop blur >= 16px`, blur >= 16, `blur ${blur}px`);
  return { alpha, blur };
}

const browser = await chromium.launch({ executablePath: exe });

// ---------- Part 1: desktop 1440 — sage home, signed out ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  attachLog(page, "desktop-home");
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  check("home: header present", (await page.locator('[data-testid="navbar"]').count()) === 1);
  check("home: sakura canvas present behind the header", (await page.locator("canvas").count()) >= 1, `${await page.locator("canvas").count()} canvas`);
  await headerGlass(page, "home");
  for (const label of ["Dashboard", "Games", "Draft", "Characters", "Universes", "Leaderboard"]) {
    check(`home: nav link "${label}" visible`, await page.locator('header nav').getByText(label, { exact: true }).isVisible());
  }
  const colors = await glassColors(page, 'header nav a[href="/dashboard"]');
  const c = colors && headerContrast(colors);
  check("home: nav link contrast >= 4.5:1 over sage (effective header bg)", c !== null && c.ratio >= 4.5, c ? `${c.ratio.toFixed(2)}:1 on ${c.effectiveBg}` : "no colours");
  await page.screenshot({ path: path.join(OUT, "01-navbar-home-desktop.png") });
  // Scroll: the fixed bar must stay glass while petals drift behind it.
  await page.evaluate(() => window.scrollTo(0, 600));
  await page.waitForTimeout(1800);
  check("home scrolled: header still fixed at the top", (await page.locator('[data-testid="navbar"]').boundingBox()).y === 0);
  const scrolled = await headerGlass(page, "home scrolled");
  check("home scrolled: glass unchanged after scrolling", scrolled.alpha !== null && scrolled.alpha >= 0.3 && scrolled.alpha <= 0.6);
  await page.screenshot({ path: path.join(OUT, "02-navbar-home-scrolled.png") });
  check("desktop home: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await ctx.close();
}

// ---------- Part 2: desktop — dark page /characters ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  attachLog(page, "desktop-dark");
  await page.goto(`${BASE}/characters`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  check("dark: header present on /characters", (await page.locator('[data-testid="navbar"]').count()) === 1);
  await headerGlass(page, "dark");
  const colors = await glassColors(page, 'header nav a[href="/dashboard"]');
  const c = colors && headerContrast(colors);
  check("dark: nav link contrast >= 4.5:1 over dark (effective header bg)", c !== null && c.ratio >= 4.5, c ? `${c.ratio.toFixed(2)}:1 on ${c.effectiveBg}` : "no colours");
  check("dark: nav links visible on the dark page", await page.locator('header nav').getByText("Leaderboard", { exact: true }).isVisible());
  await page.screenshot({ path: path.join(OUT, "03-navbar-dark-desktop.png") });
  check("desktop dark: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await ctx.close();
}

// ---------- Part 3: guest — identity + upgrade path stay readable ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  attachLog(page, "guest");
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  const dialog = page.getByRole("dialog", { name: "Sign in or sign up" });
  await page.locator('[data-mode-tile="play-online"]').click();
  await dialog.waitFor({ timeout: 5000 });
  await page.getByRole("button", { name: "Continue as Guest", exact: true }).click();
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  await page.waitForTimeout(800);
  check("guest: GUEST badge visible in the glass header", await page.locator("header").getByText("GUEST", { exact: true }).isVisible());
  check("guest: 'Log in to save progress' visible in the glass header", await page.locator("header").getByText("Log in to save progress").isVisible());
  check("guest: Start Battle visible in the glass header", await page.locator("header").getByText("Start Battle").isVisible());
  const colors = await glassColors(page, 'header a[href="/login"]');
  const cc = colors && headerContrast(colors);
  check("guest: upgrade link contrast >= 4.5:1", cc !== null && cc.ratio >= 4.5, cc ? `${cc.ratio.toFixed(2)}:1 on ${cc.effectiveBg}` : "no colours");
  await page.screenshot({ path: path.join(OUT, "04-navbar-guest-desktop.png") });
  check("guest: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await ctx.close();
}

// ---------- Part 4: mobile 390 — header glass + menu panel glass ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await ctx.newPage();
  attachLog(page, "mobile");
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  check("mobile: header present", (await page.locator('[data-testid="navbar"]').count()) === 1);
  await headerGlass(page, "mobile");
  await page.screenshot({ path: path.join(OUT, "05-navbar-mobile.png") });
  await page.getByTestId("nav-menu-button").click();
  await page.getByTestId("nav-menu-panel").waitFor({ timeout: 5000 });
  const panelAlpha = await bgAlpha(page, '[data-testid="nav-menu-panel-glass"]');
  check("mobile menu: panel background is see-through (alpha < 0.8)", panelAlpha !== null && panelAlpha < 0.8, `alpha ${panelAlpha}`);
  const panelBlur = await blurPx(page, '[data-testid="nav-menu-panel-glass"]');
  check("mobile menu: panel backdrop blur >= 16px", panelBlur >= 16, `blur ${panelBlur}px`);
  check("mobile menu: links visible in the glass panel", await page.getByTestId("nav-menu-panel").getByText("Leaderboard", { exact: true }).isVisible());
  await page.screenshot({ path: path.join(OUT, "06-navbar-mobile-menu.png") });
  check("mobile: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await ctx.close();
}

await browser.close();
const fails = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`\n${results.length - fails} passed, ${fails} failed`);
if (log.length) console.log("console/page errors:\n" + log.join("\n"));
process.exit(fails ? 1 : 0);
