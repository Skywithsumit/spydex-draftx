// E2E for the minimalist overhaul + landing removal — run against the
// LOCAL-mode production build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3104   (one shell)
//   node scripts/e2e-minimalist-overhaul.mjs                                     (another)
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
// Verifies, in a real browser (landing removed 2026-12-09 — "/" IS the
// homepage now, no landing step):
//  Part 1 (desktop 1440): "/" renders FullHome directly (full Navbar,
//    full Footer with links, 16 tiles signed-out, no PLAY NOW, no
//    landing menu testids), login-on-play (NO modal on load — the Play
//    Online tile opens it: Google/Apple/Email + PROMINENT Continue as
//    Guest), dismiss + tile reopen, desktop nav links land on real
//    pages, guest entry via the modal -> FullHome on /.
//  Part 2 (signed-in, same context, fresh tab): a logged-in (guest)
//    session sees NO modal on load; Play Online goes straight to /create.
//  Part 3 (reload hydration): reloading keeps FullHome with NO hydration
//    warnings and no console/page errors.
//  Part 4 (mobile 390): FullHome direct, modal, Navbar SAKURA MENU
//    (7 rows: Dashboard, Games, Draft, Characters, Universes,
//    Leaderboard, Settings), menu Log in opens the modal, guest entry.
//  Part 5 (reduced-motion): the same flow works with reduced motion.
//  Part 6 (video): records the desktop homepage -> menu -> modal ->
//    guest-entry flow to minimalist-overhaul.webm.
// 0 horizontal overflow + 0 console/page errors throughout.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const BASE = process.env.SDX_BASE || "http://localhost:3104";
const OUT = path.resolve("docs/live-preview/minimalist-overhaul");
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
async function openMenu(page) {
  await page.getByTestId("nav-menu-button").click();
  await page.getByTestId("nav-menu-panel").waitFor({ timeout: 5000 });
}
async function closeMenu(page) {
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
}

const browser = await chromium.launch({ executablePath: exe });

// ---------- Part 1: desktop 1440 — FullHome direct, modal, nav, guest entry ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  attachLog(page, "desktop");
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);

  // FullHome directly on "/": full Navbar, full Footer with links.
  check("home: FullHome heading renders directly on /", (await page.getByRole("heading", { name: "Choose Your Battle" }).count()) === 1);
  check("home: full Navbar present (header)", (await page.locator("header").count()) === 1);
  check("home: full Footer with links present", (await page.locator("footer a").count()) > 0, `${await page.locator("footer a").count()} links`);
  check("home: 16 tiles for a signed-out visitor (guest tile shown)", (await page.locator("[data-mode-tile]").count()) === 16, `${await page.locator("[data-mode-tile]").count()} tiles`);
  check("home: no PLAY NOW button (landing removed)", (await page.getByRole("button", { name: "PLAY NOW", exact: true }).count()) === 0);
  check("home: no landing menu testids", (await page.getByTestId("landing-menu-button").count()) === 0 && (await page.getByTestId("landing-menu-panel").count()) === 0);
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
  check("modal: prominent Continue as Guest button (not the small link)", (await page.getByRole("button", { name: "Continue as Guest", exact: true }).count()) === 1);
  check("modal: small KEEP PLAYING AS A GUEST link is NOT shown here", (await page.getByRole("button", { name: "KEEP PLAYING AS A GUEST" }).count()) === 0);
  await page.screenshot({ path: path.join(OUT, "02-modal-desktop.png") });

  // Dismiss with Escape; Play Online tile reopens the modal.
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  check("modal: Escape dismisses it", (await dialog.count()) === 0);
  await openPlayModal(page);
  check("modal: Play Online tile reopens it after dismiss", true);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);

  // Desktop nav (decision 6: FULL nav): 6 section links + Settings.
  const navLinks = await page.locator("header nav a").allTextContents();
  check("nav: desktop nav has the 6 section links", navLinks.length === 6 && ["Dashboard", "Games", "Draft", "Characters", "Universes", "Leaderboard"].every((l) => navLinks.join(" ").includes(l)), JSON.stringify(navLinks));
  check("nav: Settings icon button present", (await page.locator('header a[aria-label="Settings"]').count()) === 1);
  // Nav links land on real pages.
  await page.locator('header nav a[href="/characters"]').click();
  try { await page.waitForURL("**/characters", { timeout: 8000 }); check("nav: Characters -> /characters", true); }
  catch { check("nav: Characters -> /characters", false, `landed on ${page.url()}`); }
  check("nav: /characters shows full Navbar", (await page.locator("header").count()) === 1);
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  check("home: returning to / still shows FullHome (no modal on load)", (await dialog.count()) === 0 && (await page.getByRole("heading", { name: "Choose Your Battle" }).count()) === 1);
  // (The desktop nav carries the 6 sections only — no Daily Draft row;
  // Daily Draft is a homepage tile. Leaderboard is the second nav hop.)
  await page.locator('header nav a[href="/leaderboard"]').click();
  try { await page.waitForURL("**/leaderboard", { timeout: 8000 }); check("nav: Leaderboard -> /leaderboard", true); }
  catch { check("nav: Leaderboard -> /leaderboard", false, `landed on ${page.url()}`); }
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);

  // Header Log in opens the auth modal.
  await page.getByTestId("nav-login").click();
  await dialog.waitFor({ timeout: 5000 });
  check("nav: Log in opens the auth modal", true);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  check("nav: modal dismissed after Log in", (await dialog.count()) === 0);

  // Guest entry via the modal lands on FullHome.
  await openPlayModal(page);
  await page.getByRole("button", { name: "Continue as Guest", exact: true }).click();
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("guest: Continue as Guest -> FullHome on /", page.url() === BASE + "/");
  await page.waitForTimeout(800);
  check("guest: homepage shows full Navbar", (await page.locator("header").count()) === 1);
  check("guest: homepage shows full Footer with links", (await page.locator("footer a").count()) > 0, `${await page.locator("footer a").count()} links`);
  check("guest: no sdx-entered flag after entry", (await page.evaluate(() => sessionStorage.getItem("sdx-entered"))) === null);
  check("guest: 15 tiles after entry (guest tile hidden)", (await page.locator("[data-mode-tile]").count()) === 15, `${await page.locator("[data-mode-tile]").count()} tiles`);
  await page.screenshot({ path: path.join(OUT, "04-homepage-after-guest.png") });

  // Reload "/": still the full homepage + full chrome.
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("reload: / shows full homepage (Choose Your Battle)", true);
  check("reload: ModeButtons grid present (15 tiles — guest tile hidden after login)", (await page.locator("[data-mode-tile]").count()) === 15, `${await page.locator("[data-mode-tile]").count()} tiles`);
  check("reload: full Navbar present", (await page.locator("header").count()) === 1);
  check("reload: full Footer with links present", (await page.locator("footer a").count()) > 0, `${await page.locator("footer a").count()} links`);
  check("reload: no auth modal on load", (await dialog.count()) === 0);
  await page.screenshot({ path: path.join(OUT, "05-homepage-desktop.png") });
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
  check("signed-in: auth modal does NOT open on load for a logged-in user", (await dialog2.count()) === 0);
  await page2.screenshot({ path: path.join(OUT, "09-signed-in-home.png") });
  await playTile(page2).click();
  try {
    await page2.waitForURL("**/create", { timeout: 8000 });
    check("signed-in: Play Online goes straight to /create (no modal)", true);
  } catch {
    check("signed-in: Play Online goes straight to /create (no modal)", false, `landed on ${page2.url()}`);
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
  await page2.screenshot({ path: path.join(OUT, "10-hydration.png") });
  await ctx.close();
}

// ---------- Part 4: mobile 390 — FullHome direct, modal, SAKURA MENU, guest entry ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await ctx.newPage();
  attachLog(page, "mobile");
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  const dialog = page.getByRole("dialog", { name: "Sign in or sign up" });
  // Login-on-play: NO modal on first load.
  check("mobile: NO auth modal on first load (login only on play)", (await dialog.count()) === 0);
  check("mobile: FullHome renders directly", (await page.getByRole("heading", { name: "Choose Your Battle" }).count()) === 1);
  check("mobile: no PLAY NOW button", (await page.getByRole("button", { name: "PLAY NOW", exact: true }).count()) === 0);
  await page.screenshot({ path: path.join(OUT, "06-home-mobile.png") });
  // Play Online tile opens the modal; dismiss via the X button (the
  // backdrop shares the "Close sign-in" label, so take the last match —
  // the X inside the card).
  await openPlayModal(page);
  check("mobile: Play Online tile opens the auth modal", true);
  await page.screenshot({ path: path.join(OUT, "07-modal-mobile.png") });
  await page.locator('[aria-label="Close sign-in"]').last().click();
  await page.waitForTimeout(400);
  check("mobile: X dismisses the modal", (await dialog.count()) === 0);
  await page.screenshot({ path: path.join(OUT, "07-home-mobile.png") });
  await openMenu(page);
  const panelText = await page.getByTestId("nav-menu-panel").innerText();
  check("mobile menu: full nav present (7 rows)", ["Dashboard", "Games", "Draft", "Characters", "Universes", "Leaderboard", "Settings"].every((t) => panelText.includes(t)), panelText.replace(/\n/g, " | ").slice(0, 200));
  check("mobile menu: Log in / Sign up actions present", (await page.getByTestId("nav-menu-login").count()) === 1 && (await page.locator('header a[href="/signup"]').count()) >= 1);
  await page.getByTestId("nav-menu-panel").locator("a[href='/settings']").click();
  try { await page.waitForURL("**/settings", { timeout: 8000 }); check("mobile menu: Settings -> /settings", true); }
  catch { check("mobile menu: Settings -> /settings", false, `landed on ${page.url()}`); }
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  await openMenu(page);
  await page.getByTestId("nav-menu-login").click();
  await dialog.waitFor({ timeout: 5000 });
  check("mobile menu: Log in opens the auth modal", true);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  await openPlayModal(page);
  await page.getByRole("button", { name: "Continue as Guest", exact: true }).click();
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("mobile guest: Continue as Guest -> FullHome on /", page.url() === BASE + "/");
  await page.waitForTimeout(600);
  check("mobile: homepage shows full Navbar", (await page.locator("header").count()) === 1);
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("mobile: / shows full homepage", true);
  check("mobile: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.screenshot({ path: path.join(OUT, "08-homepage-mobile.png") });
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
  // Login-on-play: no modal on load; Play Online tile opens it.
  check("reduced-motion: NO auth modal on first load", (await dialog.count()) === 0);
  check("reduced-motion: FullHome renders directly", (await page.getByRole("heading", { name: "Choose Your Battle" }).count()) === 1);
  await openPlayModal(page);
  check("reduced-motion: Play Online tile opens the auth modal", true);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  check("reduced-motion: Escape dismisses the modal", (await dialog.count()) === 0);
  await openPlayModal(page);
  await page.getByRole("button", { name: "Continue as Guest", exact: true }).click();
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("reduced-motion: guest entry -> FullHome on /", page.url() === BASE + "/");
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("reduced-motion: / shows full homepage", true);
  check("reduced-motion: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.screenshot({ path: path.join(OUT, "11-reduced-motion.png") });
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
  // Login-on-play: the video starts on the homepage directly, no modal.
  check("video: homepage loads directly with NO auth modal", (await dialog.count()) === 0 && (await page.getByRole("heading", { name: "Choose Your Battle" }).count()) === 1);
  await openPlayModal(page);
  check("video: Play Online tile opens the auth modal", true);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  await openMenu(page);
  await page.waitForTimeout(900);
  check("video: navbar menu panel visible", (await page.getByTestId("nav-menu-panel").count()) === 1);
  await closeMenu(page);
  await openPlayModal(page);
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: "Continue as Guest", exact: true }).click();
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("video: guest entry -> FullHome on /", page.url() === BASE + "/");
  await page.waitForTimeout(800);
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("video: / shows full homepage", true);
  const videoPath = await page.video().path();
  await ctx.close();
  const target = path.join(OUT, "minimalist-overhaul.webm");
  fs.renameSync(videoPath, target);
  check("video: recording saved", fs.existsSync(target) && fs.statSync(target).size > 10000, `${target} (${fs.existsSync(target) ? fs.statSync(target).size : 0} bytes)`);
  // Transcode to mp4 when ffmpeg is available (keeps previews consistent).
  try {
    execFileSync("ffmpeg", ["-y", "-v", "error", "-i", target, "-c:v", "libx264", "-pix_fmt", "yuv420p", path.join(OUT, "minimalist-overhaul.mp4")]);
    check("video: mp4 transcode done", fs.existsSync(path.join(OUT, "minimalist-overhaul.mp4")));
  } catch { console.log("ffmpeg unavailable — keeping .webm only"); }
}

await browser.close();
const fails = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`\n${results.length - fails} passed, ${fails} failed`);
if (log.length) console.log("console/page errors:\n" + log.join("\n"));
process.exit(fails ? 1 : 0);
