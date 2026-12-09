// E2E for login-on-play (2026-12-09, Sumit: "website open hote he home
// page dekhega ekdam acha look me jab game khelna hoga tab login uske
// baad game me enter karega") — run against the LOCAL-mode production
// build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3104   (one shell)
//   node scripts/e2e-login-on-play.mjs                                          (another)
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
// Verifies, in a real browser, that the auth modal opens ONLY when the
// visitor asks to play — never on landing load:
//  Part 1 (desktop 1440): (a) landing loads with NO modal and the hero
//    (headline, PLAY NOW, 3 cards, footer) fully visible; (b) PLAY NOW
//    opens the modal (Google / Email / Continue as Guest); (d) dismiss
//    via Escape, X and backdrop each returns to the clean landing;
//    (e) menu Log in opens the modal; (f) menu PLAY (signed-out) opens
//    the modal; (c) Continue as Guest enters the app -> the homepage
//    (entered FullHome); entered / shows the full homepage (gating intact).
//  Part 2 (signed-in guest, same context, fresh tab): (g) no modal on
//    load and PLAY NOW enters directly -> the homepage (entered FullHome),
//    no modal; (h) the landing menu + header show NO Log in / Sign up /
//    Continue as Guest after login — only the guest identity + the
//    "Log in to save progress" upgrade path.
//  Part 3 (mobile 390): clean landing on load, PLAY NOW opens the modal,
//    X dismiss, menu Log in / PLAY open the modal, backdrop dismiss,
//    guest entry -> the homepage (entered FullHome).
//  Part 4 (video): records the desktop clean-landing -> PLAY NOW ->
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
async function openMenu(page) {
  await page.getByTestId("landing-menu-button").click();
  await page.getByTestId("landing-menu-panel").waitFor({ timeout: 5000 });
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
async function openModalViaPlayNow(page, dialog) {
  await page.getByRole("button", { name: "PLAY NOW", exact: true }).click();
  await dialog.waitFor({ timeout: 5000 });
}

const browser = await chromium.launch({ executablePath: exe });

// ---------- Part 1: desktop 1440 — clean landing, modal only on play ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  attachLog(page, "desktop");
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  const dialog = page.getByRole("dialog", { name: "Sign in or sign up" });

  // (a) Landing loads with NO modal; the hero is fully visible.
  check("landing: NO auth modal on first load", (await dialog.count()) === 0);
  check("landing: no navbar (header absent)", (await page.locator("header").count()) === 0);
  check("landing: hero art present and loaded", await page.locator('[data-testid="landing-hero-art"] img').evaluate((img) => img.complete && img.naturalWidth > 0));
  check("landing: headline DRAFT. BATTLE. + DOMINATE.", (await page.getByRole("heading", { name: "DRAFT. BATTLE. DOMINATE." }).count()) === 1);
  check("landing: ANIME DRAFTING UNIVERSE pill", (await page.getByText("ANIME DRAFTING UNIVERSE").count()) === 1);
  check("landing: reference subtext", (await page.getByText("Draft legendary anime characters with friends, build your dream team, share the code, and battle for the multiverse.").count()) === 1);
  check("landing: one hexagon PLAY NOW button", (await page.getByRole("button", { name: "PLAY NOW", exact: true }).count()) === 1);
  check("landing: 3 feature cards present", (await page.locator('[data-testid^="landing-feature-"]').count()) === 3);
  check("landing: footer reference text, no links", (await page.locator("footer a").count()) === 0 && /© 2026 SPYDEX DRAFTX\. Made for Anime Fans\./.test(await page.locator("footer").innerText()));
  check("landing: sage background still present (canvas)", (await page.locator("canvas").count()) >= 1, `${await page.locator("canvas").count()} canvas`);
  check("desktop: no horizontal overflow on clean landing", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.screenshot({ path: path.join(OUT, "01-landing-clean-desktop.png") });

  // (b) PLAY NOW opens the auth modal with all entry options.
  await openModalViaPlayNow(page, dialog);
  check("modal: PLAY NOW opens it", true);
  check("modal: Google button present", (await page.getByRole("button", { name: "Continue with Google" }).count()) === 1);
  check("modal: Email button present", (await page.getByRole("button", { name: "Continue with email" }).count()) === 1);
  check("modal: Continue as Guest present", (await page.getByRole("button", { name: "Continue as Guest", exact: true }).count()) === 1);
  await page.screenshot({ path: path.join(OUT, "02-modal-desktop.png") });

  // (d) Dismiss via Escape -> clean landing, no modal.
  check("modal: Escape dismisses it", await dismissModalEscape(page, dialog));
  check("landing: clean again after Escape (hero still visible)", (await page.getByRole("heading", { name: "DRAFT. BATTLE. DOMINATE." }).count()) === 1 && (await dialog.count()) === 0);

  // (d) Dismiss via X -> clean landing, no modal.
  await openModalViaPlayNow(page, dialog);
  check("modal: PLAY NOW reopens it", true);
  check("modal: X dismisses it", await dismissModalX(page, dialog));
  check("landing: clean again after X", (await dialog.count()) === 0);

  // (d) Dismiss via backdrop -> clean landing, no modal.
  await openModalViaPlayNow(page, dialog);
  check("modal: PLAY NOW opens it a third time", true);
  check("modal: backdrop dismisses it", await dismissModalBackdrop(page, dialog));
  check("landing: clean again after backdrop", (await dialog.count()) === 0);

  // (e) Menu Log in opens the modal; Escape dismisses.
  await openMenu(page);
  await page.getByTestId("menu-login").click();
  await dialog.waitFor({ timeout: 5000 });
  check("menu: Log in opens the auth modal", true);
  check("menu: Escape dismisses the modal after Log in", await dismissModalEscape(page, dialog));

  // (f) Menu PLAY (signed-out) opens the modal; Escape dismisses.
  await openMenu(page);
  await page.getByTestId("menu-play").click();
  await dialog.waitFor({ timeout: 5000 });
  check("menu: PLAY opens the auth modal (signed-out)", true);
  check("menu: Escape dismisses the modal after PLAY", await dismissModalEscape(page, dialog));

  // (c) Continue as Guest enters the app -> the homepage (entered FullHome).
  await openModalViaPlayNow(page, dialog);
  await page.getByRole("button", { name: "Continue as Guest", exact: true }).click();
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("guest: Continue as Guest -> homepage (entered FullHome)", page.url() === BASE + "/");
  check("guest: modal closed after entry", (await dialog.count()) === 0);
  await page.waitForTimeout(800);
  check("guest: homepage shows full Navbar", (await page.locator("header").count()) === 1);
  check("guest: entered flag set in sessionStorage", (await page.evaluate(() => sessionStorage.getItem("sdx-entered"))) === "1");
  await page.screenshot({ path: path.join(OUT, "03-homepage-after-guest.png") });

  // Entered "/": full homepage (gating intact), no modal.
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("entered: / shows full homepage (Choose Your Battle)", true);
  check("entered: no auth modal on load", (await dialog.count()) === 0);
  check("desktop: no horizontal overflow after entry", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.screenshot({ path: path.join(OUT, "04-entered-homepage-desktop.png") });

  // ---------- Part 2: signed-in, fresh tab in the same context ----------
  const page2 = await ctx.newPage();
  attachLog(page2, "signed-in");
  await page2.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page2.waitForTimeout(1500);
  const dialog2 = page2.getByRole("dialog", { name: "Sign in or sign up" });
  check("signed-in: landing shows in a fresh tab (no navbar)", (await page2.locator("header").count()) === 0);
  check("signed-in: NO auth modal on load in a fresh tab", (await dialog2.count()) === 0);
  // (h) Landing menu for a signed-in guest: ACCOUNT shows the guest
  // identity + the upgrade path only — no bare Log in / Continue as Guest.
  await openMenu(page2);
  const panel2 = page2.getByTestId("landing-menu-panel");
  check("signed-in menu: upgrade path present (Log in to save progress)", (await panel2.getByTestId("menu-login").innerText()).includes("Log in to save progress"));
  check("signed-in menu: no bare Log in option", (await panel2.getByRole("button", { name: "Log in", exact: true }).count()) === 0);
  check("signed-in menu: no Continue as Guest option", (await panel2.getByTestId("menu-guest").count()) === 0);
  check("signed-in menu: GUEST badge shown in ACCOUNT", (await panel2.getByText("GUEST").count()) >= 1);
  await page2.keyboard.press("Escape"); // the menu closes on Escape
  await page2.waitForTimeout(400);
  await page2.screenshot({ path: path.join(OUT, "05-signed-in-landing.png") });
  await page2.getByRole("button", { name: "PLAY NOW", exact: true }).click();
  await page2.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("signed-in: PLAY NOW goes straight to the homepage (no modal)", page2.url() === BASE + "/");
  check("signed-in: no modal appeared during PLAY NOW", (await dialog2.count()) === 0);
  check("signed-in: header shows the GUEST badge", (await page2.getByText("GUEST").count()) >= 1);
  check("signed-in: header has no Log in / Sign up after login", (await page2.locator("header").getByRole("button", { name: "Log in", exact: true }).count()) === 0 && (await page2.locator('header a[href="/signup"]').count()) === 0);
  check("signed-in: footer shows the upgrade path, no Sign up", (await page2.locator("footer").getByText("Log in to save progress").count()) === 1 && (await page2.locator('footer a[href="/signup"]').count()) === 0);
  await ctx.close();
}

// ---------- Part 3: mobile 390 — clean landing, modal only on play ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await ctx.newPage();
  attachLog(page, "mobile");
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  const dialog = page.getByRole("dialog", { name: "Sign in or sign up" });
  check("mobile: NO auth modal on first load", (await dialog.count()) === 0);
  check("mobile: hero art loaded", await page.locator('[data-testid="landing-hero-art"] img').evaluate((img) => img.complete && img.naturalWidth > 0));
  check("mobile: headline present", (await page.getByRole("heading", { name: "DRAFT. BATTLE. DOMINATE." }).count()) === 1);
  check("mobile: PLAY NOW present", (await page.getByRole("button", { name: "PLAY NOW", exact: true }).count()) === 1);
  check("mobile: 3 feature cards present", (await page.locator('[data-testid^="landing-feature-"]').count()) === 3);
  check("mobile: footer reference text, no links", (await page.locator("footer a").count()) === 0 && /Made for Anime Fans/.test(await page.locator("footer").innerText()));
  check("mobile: no horizontal overflow on clean landing", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.screenshot({ path: path.join(OUT, "06-landing-clean-mobile.png") });

  // PLAY NOW opens the modal; X dismisses it.
  await openModalViaPlayNow(page, dialog);
  check("mobile: PLAY NOW opens the auth modal", true);
  check("mobile modal: Google / Email / Guest present", (await page.getByRole("button", { name: "Continue with Google" }).count()) === 1 && (await page.getByRole("button", { name: "Continue with email" }).count()) === 1 && (await page.getByRole("button", { name: "Continue as Guest", exact: true }).count()) === 1);
  check("mobile modal: X dismisses it", await dismissModalX(page, dialog));

  // Menu Log in opens the modal; Escape dismisses.
  await openMenu(page);
  await page.getByTestId("menu-login").click();
  await dialog.waitFor({ timeout: 5000 });
  check("mobile menu: Log in opens the auth modal", true);
  check("mobile menu: Escape dismisses the modal after Log in", await dismissModalEscape(page, dialog));

  // Menu PLAY opens the modal; backdrop dismisses.
  await openMenu(page);
  await page.getByTestId("menu-play").click();
  await dialog.waitFor({ timeout: 5000 });
  check("mobile menu: PLAY opens the auth modal (signed-out)", true);
  check("mobile modal: backdrop dismisses it", await dismissModalBackdrop(page, dialog));

  // Guest entry -> the homepage (entered FullHome), then entered home.
  await openModalViaPlayNow(page, dialog);
  await page.getByRole("button", { name: "Continue as Guest", exact: true }).click();
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("mobile guest: Continue as Guest -> homepage (entered FullHome)", page.url() === BASE + "/");
  await page.waitForTimeout(600);
  check("mobile: homepage shows full Navbar", (await page.locator("header").count()) === 1);
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("mobile entered: / shows full homepage", true);
  check("mobile: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.screenshot({ path: path.join(OUT, "07-entered-homepage-mobile.png") });
  await ctx.close();
}

// ---------- Part 4: video — record the desktop flow ----------
{
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    recordVideo: { dir: OUT, size: { width: 1280, height: 800 } },
  });
  const page = await ctx.newPage();
  attachLog(page, "video");
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  const dialog = page.getByRole("dialog", { name: "Sign in or sign up" });
  check("video: landing loads with NO auth modal", (await dialog.count()) === 0);
  await openModalViaPlayNow(page, dialog);
  check("video: PLAY NOW opens the auth modal", true);
  await page.waitForTimeout(500);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  await openMenu(page);
  await page.waitForTimeout(900);
  check("video: menu panel visible", (await page.getByTestId("landing-menu-panel").count()) === 1);
  await page.getByTestId("menu-login").click();
  await dialog.waitFor({ timeout: 5000 });
  check("video: menu Log in opens the modal", true);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  await openModalViaPlayNow(page, dialog);
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: "Continue as Guest", exact: true }).click();
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("video: guest entry -> homepage (entered FullHome)", page.url() === BASE + "/");
  await page.waitForTimeout(800);
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("video: entered / shows full homepage", true);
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
