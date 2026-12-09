// E2E for the landing REMOVAL (2026-12-09) — run against the LOCAL-mode
// production build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3104   (one shell)
//   node scripts/e2e-landing-redesign.mjs                                     (another)
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
// The purple landing/intro page is GONE (Sumit 2026-12-09 17:54 IST:
// "Haan, landing page hata do"). Verifies, in a real browser:
//  - "/" renders FullHome DIRECTLY, signed out: "Choose Your Battle",
//    16 tiles (15 + Play as Guest), full Navbar + full Footer with links
//  - NO landing anywhere: no "PLAY NOW", no "ANIME DRAFTING UNIVERSE"
//    pill, no landing hero image, no landing-menu testids, no
//    MinimalFooter text (the "Draft. Battle. Dominate." headline is
//    shared with the FullHome hero, so it is not a landing marker)
//  - login-on-play preserved: the Play Online tile opens the auth modal
//    when signed out (Google/Apple/email + Continue as Guest), Escape
//    dismisses, the tile reopens it; guest entry lands on FullHome
//  - signed-in fresh tab: "/" is FullHome directly, no modal, Play Online
//    goes straight to /create; no sdx-entered flag is ever set
//  - mobile 390 + reduced-motion + video of the same flow.
// 0 horizontal overflow + 0 console/page errors throughout.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const BASE = process.env.SDX_BASE || "http://localhost:3104";
const OUT = path.resolve("docs/live-preview/landing-redesign");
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
// The Play Online tile is the PLAY entry now that the landing is gone:
// a button opening the auth modal while signed out, a link to /create
// once signed in.
const playTile = (page) => page.locator('[data-mode-tile="play-online"]');
async function openPlayModal(page) {
  await playTile(page).click();
  await page.getByRole("dialog", { name: "Sign in or sign up" }).waitFor({ timeout: 5000 });
}

const browser = await chromium.launch({ executablePath: exe });

// ---------- Part 1: desktop 1440 — no landing, FullHome direct, modal, guest ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  attachLog(page, "desktop");
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);

  // No landing: FullHome renders directly, signed out.
  check("home: FullHome heading renders directly on /", (await page.getByRole("heading", { name: "Choose Your Battle" }).count()) === 1);
  check("home: full Navbar present (header)", (await page.locator("header").count()) === 1);
  check("home: full Footer with links present", (await page.locator("footer a").count()) > 0, `${await page.locator("footer a").count()} links`);
  check("home: 16 tiles for a signed-out visitor (guest tile shown)", (await page.locator("[data-mode-tile]").count()) === 16, `${await page.locator("[data-mode-tile]").count()} tiles`);
  check("home: Play as Guest tile present while signed out", (await page.locator('[data-mode-tile="play-as-guest"]').count()) === 1);
  check("no-landing: no PLAY NOW button anywhere", (await page.getByRole("button", { name: "PLAY NOW", exact: true }).count()) === 0);
  check("no-landing: no ANIME DRAFTING UNIVERSE pill", (await page.getByText("ANIME DRAFTING UNIVERSE", { exact: true }).count()) === 0);
  check("no-landing: no landing hero image", (await page.locator('img[src*="landing-hero"]').count()) === 0);
  check("no-landing: no landing menu button/panel testids", (await page.getByTestId("landing-menu-button").count()) === 0 && (await page.getByTestId("landing-menu-panel").count()) === 0);
  check("no-landing: no MinimalFooter text", (await page.getByText("Made for Anime Fans").count()) === 0);
  check("home: sage background canvas present", (await page.locator("canvas").count()) >= 1, `${await page.locator("canvas").count()} canvas`);
  check("home: no sdx-entered flag in sessionStorage", (await page.evaluate(() => sessionStorage.getItem("sdx-entered"))) === null);
  await page.screenshot({ path: path.join(OUT, "01-home-desktop.png") });

  // Login-on-play: NO modal on first load.
  const dialog = page.getByRole("dialog", { name: "Sign in or sign up" });
  check("home: NO auth modal on first load (login only on play)", (await dialog.count()) === 0);

  // Play Online tile opens the auth modal.
  await openPlayModal(page);
  check("modal: Play Online tile opens it", true);
  check("modal: Google button present", (await page.getByRole("button", { name: "Continue with Google" }).count()) === 1);
  check("modal: Email button present", (await page.getByRole("button", { name: "Continue with email" }).count()) === 1);
  check("modal: Apple button present", (await page.getByRole("button", { name: "Continue with Apple" }).count()) === 1);
  check("modal: prominent Continue as Guest button", (await page.getByRole("button", { name: "Continue as Guest", exact: true }).count()) === 1);
  await page.screenshot({ path: path.join(OUT, "02-modal-desktop.png") });

  // Dismiss with Escape; Play Online tile reopens the modal.
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  check("modal: Escape dismisses it", (await dialog.count()) === 0);
  await openPlayModal(page);
  check("modal: Play Online tile reopens it after dismiss", true);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);

  // Guest entry via the modal lands on FullHome (same page, 15 tiles).
  await openPlayModal(page);
  await page.getByRole("button", { name: "Continue as Guest", exact: true }).click();
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("guest: Continue as Guest -> FullHome on /", page.url() === BASE + "/");
  check("guest: 15 tiles after entry (guest tile hidden)", (await page.locator("[data-mode-tile]").count()) === 15, `${await page.locator("[data-mode-tile]").count()} tiles`);
  check("guest: no sdx-entered flag after entry", (await page.evaluate(() => sessionStorage.getItem("sdx-entered"))) === null);
  check("guest: header shows GUEST badge", (await page.locator("header").getByText("GUEST").count()) >= 1);
  check("guest: header has no Log in / Sign up after entry", (await page.locator("header").getByText("Log in", { exact: true }).count()) === 0 && (await page.locator('header a[href="/signup"]').count()) === 0);
  await page.screenshot({ path: path.join(OUT, "03-home-after-guest.png") });

  // Reload: still FullHome, no modal, no landing.
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("reload: / still shows FullHome directly", true);
  check("reload: no auth modal on load", (await dialog.count()) === 0);
  check("reload: still no PLAY NOW", (await page.getByRole("button", { name: "PLAY NOW", exact: true }).count()) === 0);
  check("desktop: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);

  // ---------- Part 2: signed-in, fresh tab in the same context ----------
  // localStorage guest session persists, so the user exists: "/" must be
  // FullHome directly, no modal, and Play Online goes straight to /create.
  const page2 = await ctx.newPage();
  attachLog(page2, "signed-in");
  await page2.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page2.waitForTimeout(1500);
  const dialog2 = page2.getByRole("dialog", { name: "Sign in or sign up" });
  check("signed-in: FullHome renders directly in a fresh tab", (await page2.getByRole("heading", { name: "Choose Your Battle" }).count()) === 1);
  check("signed-in: auth modal does NOT open on load", (await dialog2.count()) === 0);
  check("signed-in: header shows GUEST badge", (await page2.locator("header").getByText("GUEST").count()) >= 1);
  await page2.screenshot({ path: path.join(OUT, "04-signed-in-home.png") });
  await playTile(page2).click();
  try {
    await page2.waitForURL("**/create", { timeout: 8000 });
    check("signed-in: Play Online tile goes straight to /create (no modal)", true);
  } catch {
    check("signed-in: Play Online tile goes straight to /create (no modal)", false, `landed on ${page2.url()}`);
  }
  check("signed-in: no modal appeared during Play Online", (await dialog2.count()) === 0);
  check("signed-in: no sdx-entered flag in the new tab", (await page2.evaluate(() => sessionStorage.getItem("sdx-entered"))) === null);

  // ---------- Part 3: reload hydration check ----------
  // The server renders FullHome directly now — reload must keep it with
  // no hydration warnings.
  const hydraBefore = log.length;
  await page2.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page2.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("hydration: reload keeps FullHome", true);
  check("hydration: ModeButtons grid present after reload", (await page2.locator("[data-mode-tile]").count()) === 15, `${await page2.locator("[data-mode-tile]").count()} tiles`);
  check("hydration: full Navbar present after reload", (await page2.locator("header").count()) === 1);
  check("hydration: no auth modal after reload", (await dialog2.count()) === 0);
  const hydraLogs = log.slice(hydraBefore).filter((l) => /hydrat/i.test(l));
  check("hydration: zero hydration warnings/errors on reload", hydraLogs.length === 0, hydraLogs.join(" | "));
  check("hydration: no horizontal overflow after reload", (await overflow(page2)) === 0, `${await overflow(page2)}px`);
  await ctx.close();
}

// ---------- Part 4: mobile 390 — no landing, modal, guest entry ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await ctx.newPage();
  attachLog(page, "mobile");
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  const dialog = page.getByRole("dialog", { name: "Sign in or sign up" });
  check("mobile: NO auth modal on first load (login only on play)", (await dialog.count()) === 0);
  check("mobile: FullHome renders directly", (await page.getByRole("heading", { name: "Choose Your Battle" }).count()) === 1);
  check("mobile: no PLAY NOW button", (await page.getByRole("button", { name: "PLAY NOW", exact: true }).count()) === 0);
  check("mobile: Navbar menu button present (nav-menu-button)", (await page.getByTestId("nav-menu-button").count()) === 1);
  await page.screenshot({ path: path.join(OUT, "05-home-mobile.png") });
  // Play Online tile opens the modal; X dismisses it back to the homepage.
  await openPlayModal(page);
  check("mobile: Play Online tile opens the auth modal", true);
  await page.screenshot({ path: path.join(OUT, "06-modal-mobile.png") });
  await page.locator('[aria-label="Close sign-in"]').last().click();
  await page.waitForTimeout(400);
  check("mobile: X dismisses the modal", (await dialog.count()) === 0);
  // Navbar menu opens (SAKURA MENU) and its Log in reopens the modal.
  await page.getByTestId("nav-menu-button").click();
  await page.getByTestId("nav-menu-panel").waitFor({ timeout: 5000 });
  check("mobile menu: SAKURA MENU panel opens", true);
  await page.getByTestId("nav-menu-login").click();
  await dialog.waitFor({ timeout: 5000 });
  check("mobile menu: Log in opens the auth modal", true);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  // Guest entry via the Play Online tile.
  await openPlayModal(page);
  await page.getByRole("button", { name: "Continue as Guest", exact: true }).click();
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("mobile guest: Continue as Guest -> FullHome on /", page.url() === BASE + "/");
  check("mobile: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.screenshot({ path: path.join(OUT, "07-home-mobile-after-guest.png") });
  await ctx.close();
}

// ---------- Part 5: reduced-motion — the same flow still works ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  attachLog(page, "reduced-motion");
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  const dialog = page.getByRole("dialog", { name: "Sign in or sign up" });
  check("reduced-motion: NO auth modal on first load", (await dialog.count()) === 0);
  check("reduced-motion: FullHome renders directly", (await page.getByRole("heading", { name: "Choose Your Battle" }).count()) === 1);
  check("reduced-motion: no PLAY NOW button", (await page.getByRole("button", { name: "PLAY NOW", exact: true }).count()) === 0);
  await openPlayModal(page);
  check("reduced-motion: Play Online tile opens the auth modal", true);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  check("reduced-motion: Escape dismisses the modal", (await dialog.count()) === 0);
  await openPlayModal(page);
  await page.getByRole("button", { name: "Continue as Guest", exact: true }).click();
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("reduced-motion: guest entry -> FullHome on /", page.url() === BASE + "/");
  check("reduced-motion: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.screenshot({ path: path.join(OUT, "08-reduced-motion.png") });
  await ctx.close();
}

// ---------- Part 6: video — record the desktop flow ----------
// Viewport 700px so the Navbar hamburger is visible (.menu-btn hides
// at >=768px via globals.css, whatever Tailwind's xl breakpoint says).
{
  const ctx = await browser.newContext({
    viewport: { width: 700, height: 800 },
    recordVideo: { dir: OUT, size: { width: 700, height: 800 } },
  });
  const page = await ctx.newPage();
  attachLog(page, "video");
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  const dialog = page.getByRole("dialog", { name: "Sign in or sign up" });
  check("video: homepage loads directly with NO auth modal", (await dialog.count()) === 0 && (await page.getByRole("heading", { name: "Choose Your Battle" }).count()) === 1);
  await openPlayModal(page);
  check("video: Play Online tile opens the auth modal", true);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  await page.getByTestId("nav-menu-button").click();
  await page.waitForTimeout(900);
  check("video: navbar menu panel visible", (await page.getByTestId("nav-menu-panel").count()) === 1);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  await openPlayModal(page);
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: "Continue as Guest", exact: true }).click();
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("video: guest entry -> FullHome on /", page.url() === BASE + "/");
  await page.waitForTimeout(800);
  const videoPath = await page.video().path();
  await ctx.close();
  const target = path.join(OUT, "landing-redesign.webm");
  fs.renameSync(videoPath, target);
  check("video: recording saved", fs.existsSync(target) && fs.statSync(target).size > 10000, `${target} (${fs.existsSync(target) ? fs.statSync(target).size : 0} bytes)`);
  try {
    execFileSync("ffmpeg", ["-y", "-v", "error", "-i", target, "-c:v", "libx264", "-pix_fmt", "yuv420p", path.join(OUT, "landing-redesign.mp4")]);
    check("video: mp4 transcode done", fs.existsSync(path.join(OUT, "landing-redesign.mp4")));
  } catch { console.log("ffmpeg unavailable — keeping .webm only"); }
}

await browser.close();
const fails = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`\n${results.length - fails} passed, ${fails} failed`);
if (log.length) console.log("console/page errors:\n" + log.join("\n"));
process.exit(fails ? 1 : 0);
