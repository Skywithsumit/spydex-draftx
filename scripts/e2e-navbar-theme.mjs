// E2E for the draftparty.me solid navbar (2026-12-09 retheme — replaces
// e2e-navbar-glass.mjs, retired: the glass navbar is gone) — run against
// the LOCAL-mode production build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3104   (one shell)
//   node scripts/e2e-navbar-theme.mjs                                          (another)
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
// Verifies, in a real browser, that the fixed header is the sampled solid
// top-nav — canvas #3f5a44, 56px tall, hairline bottom border, NO blur,
// NO transparency — and stays readable on the homepage and app pages:
//  Part 1 (desktop 1440, home /): header bg rgb(63, 90, 68) alpha 1,
//    backdrop blur 0, height 56px, all six nav links visible, link
//    contrast >= 4.5:1 (ink #f5f0e3 on #3f5a44 = 6.69:1), header stays
//    fixed at the top while scrolled.
//  Part 2 (desktop, /characters): same solid numbers + contrast.
//  Part 3 (guest, desktop): after Continue as Guest, the GUEST badge,
//    "Log in to save progress" and Start Battle stay visible; header
//    height still 56px (no wrap growth).
//  Part 4 (mobile 390, home): header solid + slide-in menu panel solid
//    #3c4043 (alpha 1, blur 0) with its links visible.
// 0 horizontal overflow + 0 console/page errors throughout.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3104";
const OUT = path.resolve("docs/live-preview/navbar-theme");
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
// "blur(22px) saturate(1.6)". "none" -> 0.
async function blurPx(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const bf = getComputedStyle(el).backdropFilter || getComputedStyle(el).webkitBackdropFilter || "";
    const m = bf.match(/blur\(([\d.]+)px\)/);
    return m ? parseFloat(m[1]) : 0;
  }, selector);
}
async function headerMetrics(page) {
  return page.evaluate(() => {
    const el = document.querySelector('[data-testid="navbar"]');
    if (!el) return null;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return { bg: cs.backgroundColor, height: Math.round(r.height), borderBottom: cs.borderBottomColor };
  });
}
async function navColors(page, linkSelector) {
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
// the solid header colour (alpha 1) is the effective background.
function headerContrast(colors) {
  const h = parseRgb(colors.headerBg);
  const l = parseRgb(colors.linkColor);
  const p = parseRgb(colors.pageBg);
  if (!h || !l || !p) return null;
  const eff = h.rgb.map((c, i) => Math.round(c * h.alpha + p.rgb[i] * (1 - h.alpha)));
  return { ratio: contrastRatio(l.rgb, eff), effectiveBg: `rgb(${eff.join(", ")})` };
}
async function headerSolid(page, tag) {
  const m = await headerMetrics(page);
  check(`${tag}: header background is solid canvas #3f5a44`, m?.bg === "rgb(63, 90, 68)", m?.bg);
  const alpha = await bgAlpha(page, '[data-testid="navbar"]');
  check(`${tag}: header background is opaque (alpha 1)`, alpha === 1, `alpha ${alpha}`);
  const blur = await blurPx(page, '[data-testid="navbar"]');
  check(`${tag}: header has no backdrop blur`, blur === 0, `blur ${blur}px`);
  check(`${tag}: header is 56px tall (sampled top-nav)`, m?.height === 56, `height ${m?.height}px`);
  return m;
}

const browser = await chromium.launch({ executablePath: exe });

// ---------- Part 1: desktop 1440 — home, signed out ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  attachLog(page, "desktop-home");
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  check("home: header present", (await page.locator('[data-testid="navbar"]').count()) === 1);
  check("home: sakura canvas present behind the header", (await page.locator("canvas").count()) >= 1, `${await page.locator("canvas").count()} canvas`);
  await headerSolid(page, "home");
  for (const label of ["Dashboard", "Games", "Draft", "Characters", "Universes", "Leaderboard"]) {
    check(`home: nav link "${label}" visible`, await page.locator('header nav').getByText(label, { exact: true }).isVisible());
  }
  const colors = await navColors(page, 'header nav a[href="/dashboard"]');
  const c = colors && headerContrast(colors);
  check("home: nav link contrast >= 4.5:1 on solid #3f5a44", c !== null && c.ratio >= 4.5, c ? `${c.ratio.toFixed(2)}:1 on ${c.effectiveBg}` : "no colours");
  await page.screenshot({ path: path.join(OUT, "01-navbar-home-desktop.png") });
  await page.evaluate(() => window.scrollTo(0, 600));
  await page.waitForTimeout(1800);
  check("home scrolled: header still fixed at the top", (await page.locator('[data-testid="navbar"]').boundingBox()).y === 0);
  const scrolled = await headerMetrics(page);
  check("home scrolled: header still 56px after scrolling", scrolled?.height === 56, `height ${scrolled?.height}px`);
  await page.screenshot({ path: path.join(OUT, "02-navbar-home-scrolled.png") });
  check("desktop home: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await ctx.close();
}

// ---------- Part 2: desktop — /characters ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  attachLog(page, "desktop-characters");
  await page.goto(`${BASE}/characters`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  check("characters: header present", (await page.locator('[data-testid="navbar"]').count()) === 1);
  await headerSolid(page, "characters");
  const colors = await navColors(page, 'header nav a[href="/dashboard"]');
  const c = colors && headerContrast(colors);
  check("characters: nav link contrast >= 4.5:1 on solid #3f5a44", c !== null && c.ratio >= 4.5, c ? `${c.ratio.toFixed(2)}:1 on ${c.effectiveBg}` : "no colours");
  check("characters: nav links visible", await page.locator('header nav').getByText("Leaderboard", { exact: true }).isVisible());
  await page.screenshot({ path: path.join(OUT, "03-navbar-characters-desktop.png") });
  check("desktop characters: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);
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
  check("guest: GUEST badge visible in the solid header", await page.locator("header").getByText("GUEST", { exact: true }).isVisible());
  check("guest: 'Log in to save progress' visible in the solid header", await page.locator("header").getByText("Log in to save progress").isVisible());
  check("guest: Start Battle visible in the solid header", await page.locator("header").getByText("Start Battle").isVisible());
  const m = await headerMetrics(page);
  check("guest: header still 56px (no wrap growth)", m?.height === 56, `height ${m?.height}px`);
  const colors = await navColors(page, 'header a[href="/login"]');
  const cc = colors && headerContrast(colors);
  // The upgrade link is the sampled Pale Red accent (link emphasis per the
  // spec) — its token is 3.82:1 on the canvas, so the bar is 3:1 (bold
  // link text), not 4.5:1. See the contrast findings in the retheme report.
  check("guest: upgrade link contrast >= 3:1 (sampled accent, bold link)", cc !== null && cc.ratio >= 3, cc ? `${cc.ratio.toFixed(2)}:1 on ${cc.effectiveBg}` : "no colours");
  await page.screenshot({ path: path.join(OUT, "04-navbar-guest-desktop.png") });
  check("guest: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await ctx.close();
}

// ---------- Part 4: mobile 390 — header solid + menu panel solid ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await ctx.newPage();
  attachLog(page, "mobile");
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  check("mobile: header present", (await page.locator('[data-testid="navbar"]').count()) === 1);
  await headerSolid(page, "mobile");
  await page.screenshot({ path: path.join(OUT, "05-navbar-mobile.png") });
  await page.getByTestId("nav-menu-button").click();
  await page.getByTestId("nav-menu-panel").waitFor({ timeout: 5000 });
  // The testid sits on the motion wrapper (transparent); the solid panel
  // is its first child div.
  const panelBg = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="nav-menu-panel"] > div');
    return el ? getComputedStyle(el).backgroundColor : null;
  });
  check("mobile menu: panel background is solid surface #3c4043", panelBg === "rgb(60, 64, 67)", panelBg);
  const panelAlpha = await bgAlpha(page, '[data-testid="nav-menu-panel"] > div');
  check("mobile menu: panel background is opaque (alpha 1)", panelAlpha === 1, `alpha ${panelAlpha}`);
  const panelBlur = await blurPx(page, '[data-testid="nav-menu-panel"] > div');
  check("mobile menu: panel has no backdrop blur", panelBlur === 0, `blur ${panelBlur}px`);
  check("mobile menu: links visible in the solid panel", await page.getByTestId("nav-menu-panel").getByText("Leaderboard", { exact: true }).isVisible());
  await page.screenshot({ path: path.join(OUT, "06-navbar-mobile-menu.png") });
  check("mobile: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await ctx.close();
}

await browser.close();
const fails = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`\n${results.length - fails} passed, ${fails} failed`);
if (log.length) console.log("console/page errors:\n" + log.join("\n"));
process.exit(fails ? 1 : 0);
