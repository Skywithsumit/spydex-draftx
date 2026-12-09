// E2E for login-on-play (2026-12-09, Sumit: "website open hote he home
// page dekhega ekdam acha look me jab game khelna hoga tab login uske
// baad game me enter karega") — run against the LOCAL-mode production
// build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3104   (one shell)
//   node scripts/e2e-login-on-play.mjs                                          (another)
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
// Verifies, in a real browser, that the auth modal opens ONLY when the
// visitor asks to play — never on homepage load (landing removed
// 2026-12-09 — "/" IS the homepage now):
//  Part 1 (desktop 1440): (a) homepage loads directly with NO modal
//    (FullHome, Navbar, Footer, 16 tiles, no PLAY NOW, no landing
//    elements); (b) the Play Online tile opens the modal (Google /
//    Email / Continue as Guest); (d) dismiss via Escape, X, backdrop and
//    Back each returns to the homepage; the backdrop is transparent so
//    the home shows through behind the login; (e) header Log in opens
//    the modal; (f) header Sign up -> /signup; (c) Continue as Guest
//    enters -> FullHome on /; reload shows FullHome, no modal.
//  Part 2 (signed-in guest, same context, fresh tab): (g) no modal on
//    load and Play Online goes straight to /create, no modal; (h) the
//    Navbar (desktop + mobile menu) + footer show NO Log in / Sign up /
//    Continue as Guest after login — only the guest identity + the
//    "Log in to save progress" upgrade path.
//  Part 3 (mobile 390): homepage direct on load, Play Online tile opens
//    the modal (transparent backdrop, Back + X dismiss), menu Log in
//    opens the modal, backdrop dismiss, guest entry -> FullHome on /.
//  Part 4 (video): records the desktop homepage -> Play Online tile ->
//    modal -> Escape -> menu Log in -> modal -> guest-entry flow to
//    login-on-play.webm (+ .mp4 when ffmpeg exists).
// 0 horizontal overflow + 0 console/page errors throughout.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const BASE = process.env.SDX_BASE || "http://localhost:3104";
const OUT = path.resolve("docs/live-preview/login-on-play");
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
// The Navbar hamburger (xl:hidden) — only clickable below the xl
// breakpoint (mobile + the 700px video viewport).
async function openMenu(page) {
  await page.getByTestId("nav-menu-button").click();
  await page.getByTestId("nav-menu-panel").waitFor({ timeout: 5000 });
}
async function dismissModalEscape(page, dialog) {
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  return (await dialog.count()) === 0;
}
async function dismissModalX(page, dialog) {
  // The backdrop shares the "Close sign-in" label — the last match is
  // the X inside the card.
  await page.locator('[aria-label="Close sign-in"]').last().click();
  await page.waitForTimeout(400);
  return (await dialog.count()) === 0;
}
async function dismissModalBackdrop(page, dialog) {
  // The first "Close sign-in" match is the full-screen backdrop button;
  // click its top-left corner, well outside the centred card.
  await page.locator('[aria-label="Close sign-in"]').first().click({ position: { x: 8, y: 8 } });
  await page.waitForTimeout(400);
  return (await dialog.count()) === 0;
}
async function dismissModalBack(page, dialog) {
  // The explicit Back button at the top of the card — closes with the
  // smooth exit animation, so wait a little longer than its 0.25s exit.
  await page.getByRole("button", { name: "Back to home", exact: true }).click();
  await page.waitForTimeout(500);
  return (await dialog.count()) === 0;
}
// The backdrop must be a light tint so the home page shows through
// behind the login — return its background alpha (0 = fully clear).
// Chrome resolves Tailwind v4's color-mix to oklab: the computed value
// is "oklab(0 0 0 / 0.2)" — slash-alpha, no % and no rgba. Parse the
// slash-alpha first, then a color-mix percentage, then rgba.
async function backdropAlpha(page) {
  return page.evaluate(() => {
    const el = document.querySelector('[aria-label="Close sign-in"]');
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
  });
}
// The Play Online tile is the PLAY entry now that the landing is gone:
// a button opening the auth modal while signed out, a link to /create
// once signed in.
async function openModalViaPlayTile(page, dialog) {
  await page.locator('[data-mode-tile="play-online"]').click();
  await dialog.waitFor({ timeout: 5000 });
}

const browser = await chromium.launch({ executablePath: exe });

// ---------- Part 1: desktop 1440 — homepage direct, modal only on play ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  attachLog(page, "desktop");
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  const dialog = page.getByRole("dialog", { name: "Sign in or sign up" });

  // (a) Homepage loads directly with NO modal.
  check("home: NO auth modal on first load", (await dialog.count()) === 0);
  check("home: FullHome heading renders directly", (await page.getByRole("heading", { name: "Choose Your Battle" }).count()) === 1);
  check("home: full Navbar present (header)", (await page.locator("header").count()) === 1);
  check("home: full Footer with links present", (await page.locator("footer a").count()) > 0, `${await page.locator("footer a").count()} links`);
  check("home: 16 tiles for a signed-out visitor (guest tile shown)", (await page.locator("[data-mode-tile]").count()) === 16, `${await page.locator("[data-mode-tile]").count()} tiles`);
  check("home: no PLAY NOW button (landing removed)", (await page.getByRole("button", { name: "PLAY NOW", exact: true }).count()) === 0);
  // Note: the "Draft. Battle. Dominate." headline is shared with the
  // FullHome hero — the landing markers are the hero art + the pill.
  check("home: no landing hero art / pill", (await page.getByText("ANIME DRAFTING UNIVERSE", { exact: true }).count()) === 0 && (await page.locator('img[src*="landing-hero"]').count()) === 0);
  check("home: sage background still present (canvas)", (await page.locator("canvas").count()) >= 1, `${await page.locator("canvas").count()} canvas`);
  check("home: no sdx-entered flag in sessionStorage", (await page.evaluate(() => sessionStorage.getItem("sdx-entered"))) === null);
  check("desktop: no horizontal overflow on homepage", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.screenshot({ path: path.join(OUT, "01-home-clean-desktop.png") });

  // (b) Play Online tile opens the auth modal with all entry options.
  await openModalViaPlayTile(page, dialog);
  check("modal: Play Online tile opens it", true);
  check("modal: Google button present", (await page.getByRole("button", { name: "Continue with Google" }).count()) === 1);
  check("modal: Email button present", (await page.getByRole("button", { name: "Continue with email" }).count()) === 1);
  check("modal: Continue as Guest present", (await page.getByRole("button", { name: "Continue as Guest", exact: true }).count()) === 1);
  const alpha = await backdropAlpha(page);
  check("modal: backdrop is transparent (home visible behind it)", alpha !== null && alpha <= 0.3, `alpha ${alpha}`);
  check("modal: Back button present at the top of the card", (await page.getByRole("button", { name: "Back to home", exact: true }).count()) === 1);
  check("modal: home heading still rendered behind the login", (await page.getByRole("heading", { name: "Choose Your Battle" }).count()) === 1);
  await page.screenshot({ path: path.join(OUT, "02-modal-desktop.png") });

  // (d) Dismiss via Escape -> homepage, no modal.
  check("modal: Escape dismisses it", await dismissModalEscape(page, dialog));
  check("home: clean again after Escape (FullHome still visible)", (await page.getByRole("heading", { name: "Choose Your Battle" }).count()) === 1 && (await dialog.count()) === 0);

  // (d) Dismiss via X -> homepage, no modal.
  await openModalViaPlayTile(page, dialog);
  check("modal: Play Online tile reopens it", true);
  check("modal: X dismisses it", await dismissModalX(page, dialog));
  check("home: clean again after X", (await dialog.count()) === 0);

  // (d) Dismiss via backdrop -> homepage, no modal.
  await openModalViaPlayTile(page, dialog);
  check("modal: Play Online tile opens it a third time", true);
  check("modal: backdrop dismisses it", await dismissModalBackdrop(page, dialog));
  check("home: clean again after backdrop", (await dialog.count()) === 0);

  // (d) Dismiss via Back -> homepage, no modal (smooth exit).
  await openModalViaPlayTile(page, dialog);
  check("modal: Play Online tile opens it a fourth time", true);
  check("modal: Back button closes it smoothly", await dismissModalBack(page, dialog));
  check("home: clean again after Back (FullHome still visible)", (await dialog.count()) === 0 && (await page.getByRole("heading", { name: "Choose Your Battle" }).count()) === 1);

  // (e) Header Log in opens the modal; Escape dismisses.
  await page.getByTestId("nav-login").click();
  await dialog.waitFor({ timeout: 5000 });
  check("nav: Log in opens the auth modal", true);
  check("nav: Escape dismisses the modal after Log in", await dismissModalEscape(page, dialog));

  // (f) Header Sign up navigates to /signup; back home stays FullHome.
  await page.locator('header a[href="/signup"]').click();
  try { await page.waitForURL("**/signup", { timeout: 8000 }); check("nav: Sign up -> /signup", true); }
  catch { check("nav: Sign up -> /signup", false, `landed on ${page.url()}`); }
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("home: returning to / shows FullHome, no modal", (await dialog.count()) === 0);

  // (c) Continue as Guest enters -> FullHome on /.
  await openModalViaPlayTile(page, dialog);
  await page.getByRole("button", { name: "Continue as Guest", exact: true }).click();
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("guest: Continue as Guest -> FullHome on /", page.url() === BASE + "/");
  check("guest: modal closed after entry", (await dialog.count()) === 0);
  await page.waitForTimeout(800);
  check("guest: homepage shows full Navbar", (await page.locator("header").count()) === 1);
  check("guest: no sdx-entered flag after entry", (await page.evaluate(() => sessionStorage.getItem("sdx-entered"))) === null);
  await page.screenshot({ path: path.join(OUT, "03-homepage-after-guest.png") });

  // Reload "/": still the full homepage, no modal.
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("reload: / shows full homepage (Choose Your Battle)", true);
  check("reload: no auth modal on load", (await dialog.count()) === 0);
  check("desktop: no horizontal overflow after entry", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.screenshot({ path: path.join(OUT, "04-homepage-desktop.png") });

  // ---------- Part 2: signed-in, fresh tab in the same context ----------
  const page2 = await ctx.newPage();
  attachLog(page2, "signed-in");
  await page2.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page2.waitForTimeout(1500);
  const dialog2 = page2.getByRole("dialog", { name: "Sign in or sign up" });
  check("signed-in: FullHome renders directly in a fresh tab", (await page2.getByRole("heading", { name: "Choose Your Battle" }).count()) === 1);
  check("signed-in: NO auth modal on load in a fresh tab", (await dialog2.count()) === 0);
  // (h) After login: NO Log in / Sign up / Continue as Guest anywhere —
  // only the guest identity + the "Log in to save progress" upgrade path.
  check("signed-in: header shows the GUEST badge", (await page2.locator("header").getByText("GUEST").count()) >= 1);
  check("signed-in: header has no Log in / Sign up after login", (await page2.locator("header").getByRole("button", { name: "Log in", exact: true }).count()) === 0 && (await page2.locator('header a[href="/signup"]').count()) === 0);
  check("signed-in: footer shows the upgrade path, no Sign up", (await page2.locator("footer").getByText("Log in to save progress").count()) === 1 && (await page2.locator('footer a[href="/signup"]').count()) === 0);
  await page2.screenshot({ path: path.join(OUT, "05-signed-in-home.png") });
  // (g) Play Online goes straight to /create, no modal.
  await page2.locator('[data-mode-tile="play-online"]').click();
  try {
    await page2.waitForURL("**/create", { timeout: 8000 });
    check("signed-in: Play Online goes straight to /create (no modal)", true);
  } catch {
    check("signed-in: Play Online goes straight to /create (no modal)", false, `landed on ${page2.url()}`);
  }
  check("signed-in: no modal appeared during Play Online", (await dialog2.count()) === 0);
  check("signed-in: no sdx-entered flag in the new tab", (await page2.evaluate(() => sessionStorage.getItem("sdx-entered"))) === null);
  // (h) Mobile menu for a signed-in guest: identity + upgrade path only.
  await page2.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page2.setViewportSize({ width: 390, height: 844 });
  await page2.waitForTimeout(600);
  await openMenu(page2);
  const panel2 = page2.getByTestId("nav-menu-panel");
  check("signed-in menu: GUEST badge shown", (await panel2.getByText("GUEST").count()) >= 1);
  check("signed-in menu: upgrade path present (Log in to save progress)", (await panel2.getByText("Log in to save progress").count()) >= 1);
  check("signed-in menu: no bare Log in option", (await panel2.getByTestId("nav-menu-login").count()) === 0);
  check("signed-in menu: no Continue as Guest option", (await panel2.getByRole("button", { name: "Continue as Guest", exact: true }).count()) === 0);
  await page2.keyboard.press("Escape");
  await page2.waitForTimeout(400);
  await ctx.close();
}

// ---------- Part 3: mobile 390 — homepage direct, modal only on play ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await ctx.newPage();
  attachLog(page, "mobile");
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  const dialog = page.getByRole("dialog", { name: "Sign in or sign up" });
  check("mobile: NO auth modal on first load", (await dialog.count()) === 0);
  check("mobile: FullHome renders directly", (await page.getByRole("heading", { name: "Choose Your Battle" }).count()) === 1);
  check("mobile: no PLAY NOW button", (await page.getByRole("button", { name: "PLAY NOW", exact: true }).count()) === 0);
  check("mobile: no landing hero art / pill", (await page.locator('img[src*="landing-hero"]').count()) === 0 && (await page.getByText("ANIME DRAFTING UNIVERSE", { exact: true }).count()) === 0);
  check("mobile: footer has links (full Footer)", (await page.locator("footer a").count()) > 0, `${await page.locator("footer a").count()} links`);
  check("mobile: no horizontal overflow on homepage", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.screenshot({ path: path.join(OUT, "06-home-clean-mobile.png") });

  // Play Online tile opens the modal; X dismisses it.
  await openModalViaPlayTile(page, dialog);
  check("mobile: Play Online tile opens the auth modal", true);
  check("mobile modal: Google / Email / Guest present", (await page.getByRole("button", { name: "Continue with Google" }).count()) === 1 && (await page.getByRole("button", { name: "Continue with email" }).count()) === 1 && (await page.getByRole("button", { name: "Continue as Guest", exact: true }).count()) === 1);
  const mobAlpha = await backdropAlpha(page);
  check("mobile modal: backdrop is transparent (home visible behind it)", mobAlpha !== null && mobAlpha <= 0.3, `alpha ${mobAlpha}`);
  await page.screenshot({ path: path.join(OUT, "06b-modal-transparent-mobile.png") });
  check("mobile modal: Back button closes it smoothly", await dismissModalBack(page, dialog));
  // Reopen for the X dismiss check (Back already closed it).
  await openModalViaPlayTile(page, dialog);
  check("mobile modal: X dismisses it", await dismissModalX(page, dialog));

  // Menu Log in opens the modal; Escape dismisses.
  await openMenu(page);
  await page.getByTestId("nav-menu-login").click();
  await dialog.waitFor({ timeout: 5000 });
  check("mobile menu: Log in opens the auth modal", true);
  check("mobile menu: Escape dismisses the modal after Log in", await dismissModalEscape(page, dialog));

  // Play Online tile opens the modal again; backdrop dismisses.
  await openModalViaPlayTile(page, dialog);
  check("mobile: Play Online tile opens the auth modal again", true);
  check("mobile modal: backdrop dismisses it", await dismissModalBackdrop(page, dialog));

  // Guest entry -> FullHome on /, then reload keeps FullHome.
  await openModalViaPlayTile(page, dialog);
  await page.getByRole("button", { name: "Continue as Guest", exact: true }).click();
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("mobile guest: Continue as Guest -> FullHome on /", page.url() === BASE + "/");
  await page.waitForTimeout(600);
  check("mobile: homepage shows full Navbar", (await page.locator("header").count()) === 1);
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("mobile: / shows full homepage", true);
  check("mobile: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.screenshot({ path: path.join(OUT, "07-homepage-mobile.png") });
  await ctx.close();
}

// ---------- Part 4: video — record the desktop flow ----------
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
  await openModalViaPlayTile(page, dialog);
  check("video: Play Online tile opens the auth modal", true);
  await page.waitForTimeout(500);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  await openMenu(page);
  await page.waitForTimeout(900);
  check("video: navbar menu panel visible", (await page.getByTestId("nav-menu-panel").count()) === 1);
  await page.getByTestId("nav-menu-login").click();
  await dialog.waitFor({ timeout: 5000 });
  check("video: menu Log in opens the modal", true);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  await openModalViaPlayTile(page, dialog);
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
  const target = path.join(OUT, "login-on-play.webm");
  fs.renameSync(videoPath, target);
  check("video: recording saved", fs.existsSync(target) && fs.statSync(target).size > 10000, `${target} (${fs.existsSync(target) ? fs.statSync(target).size : 0} bytes)`);
  try {
    execFileSync("ffmpeg", ["-y", "-v", "error", "-i", target, "-c:v", "libx264", "-pix_fmt", "yuv420p", path.join(OUT, "login-on-play.mp4")]);
    check("video: mp4 transcode done", fs.existsSync(path.join(OUT, "login-on-play.mp4")));
  } catch { console.log("ffmpeg unavailable — keeping .webm only"); }
}

await browser.close();
const fails = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`\n${results.length - fails} passed, ${fails} failed`);
if (log.length) console.log("console/page errors:\n" + log.join("\n"));
process.exit(fails ? 1 : 0);
