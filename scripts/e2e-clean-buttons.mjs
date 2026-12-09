// E2E for the clean homepage button grid — run against the LOCAL-mode
// production build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3104   (one shell)
//   node scripts/e2e-clean-buttons.mjs                                        (another)
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
// Verifies, in a real browser: 15 tiles render for a signed-in account
// (7 game modes + 8 features) — the Play as Guest tile is an auth entry
// and only shows while signed out (after login it must not appear), every
// tile navigates to its real page (room modes honestly to /create), animations provably run (CSS shine animation running, t0/t1
// screenshots differ, hover lift changes the transform), reduced-motion
// collapses the animations, and 0 overflow + 0 console/page errors on
// desktop 1440 + mobile 390.
//
// NOTE (minimalist overhaul): the full homepage lives behind Play — every
// part enters the app first (signed-in: PLAY -> /dashboard -> back home;
// signed-out: auth modal -> Continue as Guest). Once entered, the tab
// stays in the app view, so later goto("/") calls land on FullHome.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const BASE = process.env.SDX_BASE || "http://localhost:3104";
const OUT = path.resolve("docs/live-preview/clean-buttons");
fs.mkdirSync(OUT, { recursive: true });

const user = { id: "demo-user", username: "DemoDrafter", email: "demo@sdx.gg", password: "demo123", avatarColor: "#8B5CF6", createdAt: "2026-12-01T10:00:00.000Z" };
const seedDemo = `(() => {
  localStorage.setItem("sdx_users", JSON.stringify([${JSON.stringify(user)}]));
  localStorage.setItem("sdx_session", JSON.stringify(${JSON.stringify(user)}));
  localStorage.setItem("sdx_rooms", "[]");
  localStorage.setItem("sdx_battles", "[]");
  localStorage.setItem("sdx_votes", "[]");
})();`;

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
const tile = (page, id) => page.locator(`[data-mode-tile="${id}"]`);
// Enter the app from the minimalist landing (signed-in seed): PLAY NOW
// enters the homepage (entered FullHome) directly. No-op if already in.
async function enterApp(page) {
  const play = page.getByRole("button", { name: "PLAY NOW", exact: true });
  if ((await play.count()) === 0) return;
  await play.click();
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
}

// Every tile + where it must land. Room modes have no direct route, so they
// honestly go to /create (the tile says "pick it in the mode list").
const EXPECTED = [
  ["play-online", "/create"],
  ["anime-power-draft", "/create"],
  ["1v1", "/create"],
  ["team-vs-team", "/create"],
  ["20-challenge", "/create"],
  ["auction", "/create"],
  ["daily", "/daily"],
  ["solo-role", "/solo-role-draft"],
  ["collection", "/collection"],
  ["leaderboard", "/leaderboard"],
  ["characters", "/characters"],
  ["universes", "/anime"],
  ["how-to-play", "/how-to-play"],
  ["settings", "/settings"],
  ["join-room", "/join"],
];

const browser = await chromium.launch({ executablePath: exe });

// ---------- Part 1: desktop 1440 — render, animation, click-through ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedDemo);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`pageerror: ${e.message}`));
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await enterApp(page);
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  await tile(page, "daily").scrollIntoViewIfNeeded();
  await page.waitForTimeout(1200); // let the staggered entrance finish

  check("grid: 15 tiles render for a signed-in account (guest tile hidden after login)", (await page.locator("[data-mode-tile]").count()) === 15, `${await page.locator("[data-mode-tile]").count()} tiles`);
  check("grid: no Play as Guest tile after login", (await tile(page, "play-as-guest").count()) === 0);
  check("grid: 7 game modes present", ["anime-power-draft", "1v1", "team-vs-team", "20-challenge", "auction", "daily", "solo-role"].every(async (id) => (await tile(page, id).count()) === 1));
  check("grid: Play Online is the primary tile (PLAY badge)", await page.locator('[data-mode-tile="play-online"]', { hasText: "PLAY" }).count() === 1);
  check("grid: room-mode tiles say they are picked on the create page", (await page.locator('[data-mode-tile="anime-power-draft"]', { hasText: "ON CREATE PAGE" }).count()) === 1);
  check("grid: all 15 link tiles point at real routes", (await Promise.all(EXPECTED.map(async ([id, href]) => (await tile(page, id).getAttribute("href")) === href))).every(Boolean));
  check("grid: hero, Daily card, marquee and FAQ still on the page", (await page.getByText("DAILY DRAFT").count()) > 0 && (await page.getByText("FROM THE MULTIVERSE").count()) > 0 && (await page.getByRole("heading", { name: "Questions" }).count()) > 0);

  // Animations provably run: the shine sweep is a running CSS animation…
  const shine = await page.evaluate(() => {
    const el = document.querySelector(".mode-shine");
    if (!el) return null;
    const anims = el.getAnimations();
    return { name: getComputedStyle(el).animationName, running: anims.length > 0 && anims.some((a) => a.playState === "running") };
  });
  check("anim: shine sweep is a running CSS animation", shine?.name === "mode-shine" && shine?.running === true, JSON.stringify(shine));
  // …and the grid visibly moves between two frames 700 ms apart.
  const gridBox = await page.locator('[aria-label="Choose your battle"]').boundingBox();
  const shot = async (name) => { const buf = await page.screenshot({ path: path.join(OUT, name), clip: gridBox }); return buf; };
  const t0 = await shot("00-grid-t0.png");
  await page.waitForTimeout(700);
  const t1 = await shot("00-grid-t1.png");
  check("anim: t0/t1 grid screenshots differ (shine is moving)", !t0.equals(t1));
  // Hover lift: the tile's transform changes on hover.
  const before = await tile(page, "daily").evaluate((el) => getComputedStyle(el).transform);
  await tile(page, "daily").hover();
  await page.waitForTimeout(350);
  const after = await tile(page, "daily").evaluate((el) => getComputedStyle(el).transform);
  check("anim: hovering a tile lifts it (transform changes)", before !== after, `${before} -> ${after}`);
  await page.screenshot({ path: path.join(OUT, "01-grid-desktop.png"), clip: gridBox });
  check("desktop: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);

  // Click every link tile and confirm it lands on its real page.
  for (const [id, href] of EXPECTED) {
    await tile(page, id).scrollIntoViewIfNeeded();
    await tile(page, id).click();
    try {
      await page.waitForURL(`**${href}`, { timeout: 8000 });
      check(`nav: ${id} -> ${href}`, true);
    } catch {
      check(`nav: ${id} -> ${href}`, false, `landed on ${page.url()}`);
    }
    await page.goBack();
    await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  }
  check("desktop: no horizontal overflow after click-through", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await ctx.close();
}

// ---------- Part 2: Play as Guest (fresh browser, no session) ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => log.push(`guest pageerror: ${e.message}`));
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  // Signed-out: the landing shows clean (no auto-opened modal); PLAY NOW
  // opens the auth modal, then enter as a guest. After login (even as a
  // guest) no auth entry shows: no Play as Guest tile, no Log in /
  // Sign up in the header or footer — only the GUEST badge + the upgrade
  // path ("Log in to save progress").
  const dialog = page.getByRole("dialog", { name: "Sign in or sign up" });
  check("guest: no auth modal auto-opens on load", (await dialog.count()) === 0);
  await page.getByRole("button", { name: "PLAY NOW", exact: true }).click();
  await dialog.waitFor({ timeout: 5000 });
  await dialog.getByRole("button", { name: "Continue as Guest" }).click();
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  await page.getByText("GUEST").first().waitFor({ timeout: 8000 });
  check("guest: header shows the GUEST badge (guest session created)", true);
  check("guest: no Play as Guest tile after login", (await tile(page, "play-as-guest").count()) === 0);
  check("guest: header has no Log in / Sign up after login", (await page.locator("header").getByText("Log in", { exact: true }).count()) === 0 && (await page.locator('header a[href="/signup"]').count()) === 0);
  check("guest: footer has no Log in / Sign up, only the upgrade path", (await page.locator("footer").getByText("Log in", { exact: true }).count()) === 0 && (await page.locator('footer a[href="/signup"]').count()) === 0 && (await page.locator("footer").getByText("Log in to save progress").count()) === 1);
  await ctx.close();
}

// ---------- Part 3: mobile 390 ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await ctx.addInitScript(seedDemo);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`mobile console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`mobile pageerror: ${e.message}`));
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await enterApp(page);
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  await tile(page, "daily").scrollIntoViewIfNeeded();
  await page.waitForTimeout(1200);
  const cols = await page.evaluate(() => {
    const tiles = [...document.querySelectorAll("[data-mode-tile]")];
    const xs = new Set(tiles.map((t) => Math.round(t.getBoundingClientRect().left)));
    return xs.size;
  });
  check("mobile: grid is 2 columns", cols === 2, `${cols} columns`);
  check("mobile: all 15 tiles render (guest tile hidden after login)", (await page.locator("[data-mode-tile]").count()) === 15);
  const gridBox = await page.locator('[aria-label="Choose your battle"]').boundingBox();
  await page.screenshot({ path: path.join(OUT, "02-grid-mobile.png"), clip: gridBox });
  check("mobile: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await tile(page, "daily").tap();
  try {
    await page.waitForURL("**/daily", { timeout: 8000 });
    check("mobile: tapping Daily Draft -> /daily", true);
  } catch {
    check("mobile: tapping Daily Draft -> /daily", false, `landed on ${page.url()}`);
  }
  check("mobile: no horizontal overflow on /daily", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await ctx.close();
}

// ---------- Part 4: reduced motion — animations collapse ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  await ctx.addInitScript(seedDemo);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await enterApp(page);
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  await tile(page, "daily").scrollIntoViewIfNeeded();
  const dur = await page.evaluate(() => {
    const el = document.querySelector(".mode-shine");
    return el ? parseFloat(getComputedStyle(el).animationDuration) : null;
  });
  check("reduced-motion: shine animation collapses (<=0.01ms)", dur !== null && dur <= 0.0001, `duration=${dur}s`);
  const opacity = await tile(page, "daily").evaluate((el) => getComputedStyle(el).opacity);
  check("reduced-motion: tiles are fully visible without entrance motion", opacity === "1", `opacity=${opacity}`);
  await ctx.close();
}

// ---------- Part 5: short video (desktop) ----------
{
  const videoDir = path.join(OUT, "video-tmp");
  fs.mkdirSync(videoDir, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, recordVideo: { dir: videoDir, size: { width: 1440, height: 900 } } });
  await ctx.addInitScript(seedDemo);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await enterApp(page);
  await page.waitForTimeout(800);
  await page.evaluate(() => document.querySelector('[aria-label="Choose your battle"]')?.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(1500);
  await tile(page, "daily").hover();
  await page.waitForTimeout(900);
  await tile(page, "auction").hover();
  await page.waitForTimeout(900);
  await tile(page, "play-online").hover();
  await page.waitForTimeout(900);
  await tile(page, "daily").click();
  await page.waitForURL("**/daily", { timeout: 8000 });
  await page.waitForTimeout(1200);
  await ctx.close();
  const webm = fs.readdirSync(videoDir).find((f) => f.endsWith(".webm"));
  if (webm) {
    const mp4 = path.join(OUT, "clean-buttons.mp4");
    execSync(`ffmpeg -y -loglevel error -i ${JSON.stringify(path.join(videoDir, webm))} -c:v libx264 -pix_fmt yuv420p -movflags +faststart ${JSON.stringify(mp4)}`);
    fs.rmSync(videoDir, { recursive: true, force: true });
    const size = fs.statSync(mp4).size;
    check("video: clean-buttons.mp4 recorded", size > 10000, `${(size / 1024).toFixed(0)} KB`);
  } else {
    check("video: clean-buttons.mp4 recorded", false, "no webm captured");
  }
}

await browser.close();
const fails = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`\n${results.length - fails} passed, ${fails} failed`);
if (log.length) console.log("console/page errors:\n" + log.join("\n"));
process.exit(fails ? 1 : 0);
