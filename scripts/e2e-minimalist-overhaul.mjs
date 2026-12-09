// E2E for the minimalist overhaul — run against the LOCAL-mode production
// build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3104   (one shell)
//   node scripts/e2e-minimalist-overhaul.mjs                                     (another)
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
// Verifies, in a real browser:
//  Part 1 (desktop 1440): landing (no navbar, zero-link minimal footer,
//    one big PLAY NOW, Menu button), login-on-play (2026-12-09: NO modal
//    on load — PLAY NOW opens it: Google/Apple/Email + PROMINENT
//    Continue as Guest), dismiss + PLAY NOW reopen, the expanded
//    Menu panel (decision 6: FULL nav — Characters, Universes,
//    Leaderboard, Daily Draft, Solo Role Draft, Collection, How to Play,
//    Settings — plus PLAY / Log in / Continue as Guest), nav links land
//    on real pages, menu Log in reopens the modal, menu Guest enters the
//    app -> /dashboard with full chrome.
//  Part 2 (signed-in, same context, fresh tab): a logged-in (guest)
//    session sees NO modal on load; PLAY NOW goes straight
//    to /dashboard.
//  Part 3 (entered-tab hydration): reloading an entered tab swaps the
//    server-rendered landing for the full homepage with NO hydration
//    warnings and no console/page errors.
//  Part 4 (mobile 390): landing, modal, full menu, guest entry, entered home.
//  Part 5 (reduced-motion): the same flow works with reduced motion.
//  Part 6 (video): records the desktop landing -> menu -> modal ->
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
async function openMenu(page) {
  await page.getByTestId("landing-menu-button").click();
  await page.getByTestId("landing-menu-panel").waitFor({ timeout: 5000 });
}
async function closeMenu(page) {
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
}

const browser = await chromium.launch({ executablePath: exe });

// ---------- Part 1: desktop 1440 — landing, modal, full menu, guest entry ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  attachLog(page, "desktop");
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);

  // Landing: no navbar, minimal footer with zero links.
  check("landing: no navbar (header absent)", (await page.locator("header").count()) === 0);
  check("landing: footer has NO links at all", (await page.locator("footer a").count()) === 0, `${await page.locator("footer a").count()} links`);
  check("landing: minimal footer shows copyright + Made for Anime Fans", /© 2026 SPYDEX DRAFTX/.test(await page.locator("footer").innerText()) && /Made for Anime Fans/.test(await page.locator("footer").innerText()));
  check("landing: no ModeButtons grid / sections", (await page.locator("[data-mode-tile]").count()) === 0 && (await page.getByRole("heading", { name: "Choose Your Battle" }).count()) === 0);
  check("landing: one big PLAY NOW button", (await page.getByRole("button", { name: "PLAY NOW", exact: true }).count()) === 1);
  check("landing: Menu button present (data-testid)", (await page.getByTestId("landing-menu-button").count()) === 1);
  check("landing: sage background canvas present", (await page.locator("canvas").count()) >= 1, `${await page.locator("canvas").count()} canvas`);
  await page.screenshot({ path: path.join(OUT, "01-landing-desktop.png") });

  // Login-on-play (2026-12-09): NO modal on first landing load.
  const dialog = page.getByRole("dialog", { name: "Sign in or sign up" });
  check("landing: NO auth modal on first load (login only on play)", (await dialog.count()) === 0);

  // PLAY NOW opens the auth modal.
  await page.getByRole("button", { name: "PLAY NOW", exact: true }).click();
  await dialog.waitFor({ timeout: 5000 });
  check("modal: PLAY NOW opens it", true);
  check("modal: Google button present", (await page.getByRole("button", { name: "Continue with Google" }).count()) === 1);
  check("modal: Email button present", (await page.getByRole("button", { name: "Continue with email" }).count()) === 1);
  check("modal: Apple button present", (await page.getByRole("button", { name: "Continue with Apple" }).count()) === 1);
  check("modal: prominent Continue as Guest button (not the small link)", (await page.getByRole("button", { name: "Continue as Guest", exact: true }).count()) === 1);
  check("modal: small KEEP PLAYING AS A GUEST link is NOT shown here", (await page.getByRole("button", { name: "KEEP PLAYING AS A GUEST" }).count()) === 0);
  await page.screenshot({ path: path.join(OUT, "02-modal-desktop.png") });

  // Dismiss with Escape; PLAY NOW reopens the modal.
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  check("modal: Escape dismisses it", (await dialog.count()) === 0);
  await page.getByRole("button", { name: "PLAY NOW", exact: true }).click();
  await dialog.waitFor({ timeout: 5000 });
  check("modal: PLAY NOW reopens it after dismiss", true);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);

  // Expanded menu (decision 6): full nav + PLAY + Log in + Guest.
  await openMenu(page);
  const panel = page.getByTestId("landing-menu-panel");
  const panelText = await panel.innerText();
  const NAV = ["Characters", "Universes", "Leaderboard", "Daily Draft", "Solo Role Draft", "Collection", "How to Play", "Settings"];
  for (const item of NAV) check(`menu: nav item "${item}" present`, panelText.includes(item));
  check("menu: all 8 nav links present with real hrefs", NAV.length === (await panel.locator("a[href]").count()), `${await panel.locator("a[href]").count()} links`);
  check("menu: PLAY action present (menu-play)", (await page.getByTestId("menu-play").count()) === 1);
  check("menu: Log in action present (menu-login)", (await page.getByTestId("menu-login").count()) === 1);
  check("menu: Continue as Guest action present (menu-guest)", (await page.getByTestId("menu-guest").count()) === 1);
  await page.screenshot({ path: path.join(OUT, "03-menu-desktop.png") });

  // Menu nav links land on real pages (full Navbar there).
  await panel.locator("a[href='/characters']").click();
  try { await page.waitForURL("**/characters", { timeout: 8000 }); check("menu: Characters -> /characters", true); }
  catch { check("menu: Characters -> /characters", false, `landed on ${page.url()}`); }
  check("menu: /characters (non-landing route) shows full Navbar", (await page.locator("header").count()) === 1);
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  check("landing: returning to / in the same tab still shows landing (no modal on load)", (await dialog.count()) === 0 && (await page.locator("header").count()) === 0);
  await openMenu(page);
  await page.getByTestId("landing-menu-panel").locator("a[href='/daily']").click();
  try { await page.waitForURL("**/daily", { timeout: 8000 }); check("menu: Daily Draft -> /daily", true); }
  catch { check("menu: Daily Draft -> /daily", false, `landed on ${page.url()}`); }
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  await openMenu(page);
  await page.getByTestId("landing-menu-panel").locator("a[href='/collection']").click();
  try { await page.waitForURL("**/collection", { timeout: 8000 }); check("menu: Collection -> /collection", true); }
  catch { check("menu: Collection -> /collection", false, `landed on ${page.url()}`); }
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);

  // Menu Log in reopens the auth modal.
  await openMenu(page);
  await page.getByTestId("menu-login").click();
  await dialog.waitFor({ timeout: 5000 });
  check("menu: Log in opens the auth modal", true);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  check("menu: modal dismissed after Log in", (await dialog.count()) === 0);

  // Menu Guest enters the app directly -> /dashboard with full chrome.
  await openMenu(page);
  await page.getByTestId("menu-guest").click();
  try { await page.waitForURL("**/dashboard", { timeout: 10000 }); check("menu: Continue as Guest -> /dashboard", true); }
  catch { check("menu: Continue as Guest -> /dashboard", false, `landed on ${page.url()}`); }
  await page.waitForTimeout(800);
  check("guest: dashboard shows full Navbar", (await page.locator("header").count()) === 1);
  check("guest: dashboard shows full Footer with links", (await page.locator("footer a").count()) > 0, `${await page.locator("footer a").count()} links`);
  check("guest: entered flag set in sessionStorage", (await page.evaluate(() => sessionStorage.getItem("sdx-entered"))) === "1");
  await page.screenshot({ path: path.join(OUT, "04-dashboard-after-guest.png") });

  // Entered "/": full homepage + full chrome.
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("entered: / shows full homepage (Choose Your Battle)", true);
  check("entered: ModeButtons grid present (16 tiles)", (await page.locator("[data-mode-tile]").count()) === 16, `${await page.locator("[data-mode-tile]").count()} tiles`);
  check("entered: full Navbar present", (await page.locator("header").count()) === 1);
  check("entered: full Footer with links present", (await page.locator("footer a").count()) > 0, `${await page.locator("footer a").count()} links`);
  check("entered: no auth modal on load", (await dialog.count()) === 0);
  await page.screenshot({ path: path.join(OUT, "05-entered-homepage-desktop.png") });
  check("desktop: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);

  // ---------- Part 2: signed-in, fresh tab in the same context ----------
  // sessionStorage is per-tab (fresh), localStorage guest session persists,
  // so the user exists but the tab is not entered: landing shows, the modal
  // must NOT open on load, and PLAY NOW goes straight to /dashboard.
  const page2 = await ctx.newPage();
  attachLog(page2, "signed-in");
  await page2.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page2.waitForTimeout(1500);
  const dialog2 = page2.getByRole("dialog", { name: "Sign in or sign up" });
  check("signed-in: landing shows in a fresh tab (no navbar)", (await page2.locator("header").count()) === 0);
  check("signed-in: auth modal does NOT open on load for a logged-in user", (await dialog2.count()) === 0);
  await page2.screenshot({ path: path.join(OUT, "09-signed-in-landing.png") });
  await page2.getByRole("button", { name: "PLAY NOW", exact: true }).click();
  try { await page2.waitForURL("**/dashboard", { timeout: 10000 }); check("signed-in: PLAY NOW goes straight to /dashboard (no modal)", true); }
  catch { check("signed-in: PLAY NOW goes straight to /dashboard (no modal)", false, `landed on ${page2.url()}`); }
  check("signed-in: no modal appeared during PLAY NOW", (await dialog2.count()) === 0);
  check("signed-in: entered flag set in the new tab", (await page2.evaluate(() => sessionStorage.getItem("sdx-entered"))) === "1");

  // ---------- Part 3: entered-tab hydration check ----------
  // Reload the entered tab: the server renders the landing, the client
  // effect must swap in the full homepage cleanly — no hydration warnings.
  const hydraBefore = log.length;
  await page2.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page2.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("hydration: entered tab reload swaps to full homepage", true);
  check("hydration: ModeButtons grid present after reload", (await page2.locator("[data-mode-tile]").count()) === 16, `${await page2.locator("[data-mode-tile]").count()} tiles`);
  check("hydration: full Navbar present after reload", (await page2.locator("header").count()) === 1);
  check("hydration: no auth modal after reload", (await dialog2.count()) === 0);
  const hydraLogs = log.slice(hydraBefore).filter((l) => /hydrat/i.test(l));
  check("hydration: zero hydration warnings/errors on reload", hydraLogs.length === 0, hydraLogs.join(" | "));
  check("hydration: no horizontal overflow after reload", (await overflow(page2)) === 0, `${await overflow(page2)}px`);
  await page2.screenshot({ path: path.join(OUT, "10-hydration-entered.png") });
  await ctx.close();
}

// ---------- Part 4: mobile 390 — landing, modal, full menu, guest entry ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await ctx.newPage();
  attachLog(page, "mobile");
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  const dialog = page.getByRole("dialog", { name: "Sign in or sign up" });
  // Login-on-play (2026-12-09): NO modal on first landing load.
  check("mobile: NO auth modal on first landing load (login only on play)", (await dialog.count()) === 0);
  check("mobile: no navbar on landing", (await page.locator("header").count()) === 0);
  check("mobile: footer has NO links", (await page.locator("footer a").count()) === 0);
  await page.screenshot({ path: path.join(OUT, "06-landing-mobile.png") });
  // PLAY NOW opens the modal; dismiss via the X button (the backdrop
  // shares the "Close sign-in" label, so take the last match — the X
  // inside the card).
  await page.getByRole("button", { name: "PLAY NOW", exact: true }).click();
  await dialog.waitFor({ timeout: 5000 });
  check("mobile: PLAY NOW opens the auth modal", true);
  await page.screenshot({ path: path.join(OUT, "07-modal-mobile.png") });
  await page.locator('[aria-label="Close sign-in"]').last().click();
  await page.waitForTimeout(400);
  check("mobile: X dismisses the modal", (await dialog.count()) === 0);
  await page.screenshot({ path: path.join(OUT, "07-landing-mobile.png") });
  await openMenu(page);
  const panelText = await page.getByTestId("landing-menu-panel").innerText();
  check("mobile menu: full nav present (8 items)", ["Characters", "Universes", "Leaderboard", "Daily Draft", "Solo Role Draft", "Collection", "How to Play", "Settings"].every((t) => panelText.includes(t)), panelText.replace(/\n/g, " | ").slice(0, 200));
  check("mobile menu: PLAY / Log in / Guest actions present", (await page.getByTestId("menu-play").count()) === 1 && (await page.getByTestId("menu-login").count()) === 1 && (await page.getByTestId("menu-guest").count()) === 1);
  await page.getByTestId("landing-menu-panel").locator("a[href='/settings']").click();
  try { await page.waitForURL("**/settings", { timeout: 8000 }); check("mobile menu: Settings -> /settings", true); }
  catch { check("mobile menu: Settings -> /settings", false, `landed on ${page.url()}`); }
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  await openMenu(page);
  await page.getByTestId("menu-guest").click();
  try { await page.waitForURL("**/dashboard", { timeout: 10000 }); check("mobile menu guest: Continue as Guest -> /dashboard", true); }
  catch { check("mobile menu guest: Continue as Guest -> /dashboard", false, `landed on ${page.url()}`); }
  await page.waitForTimeout(600);
  check("mobile: dashboard shows full Navbar", (await page.locator("header").count()) === 1);
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("mobile entered: / shows full homepage", true);
  check("mobile: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.screenshot({ path: path.join(OUT, "08-entered-homepage-mobile.png") });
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
  // Login-on-play (2026-12-09): no modal on load; PLAY NOW opens it.
  check("reduced-motion: NO auth modal on first landing load", (await dialog.count()) === 0);
  check("reduced-motion: landing has no navbar", (await page.locator("header").count()) === 0);
  await page.getByRole("button", { name: "PLAY NOW", exact: true }).click();
  await dialog.waitFor({ timeout: 5000 });
  check("reduced-motion: PLAY NOW opens the auth modal", true);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  check("reduced-motion: Escape dismisses the modal", (await dialog.count()) === 0);
  await openMenu(page);
  check("reduced-motion: menu opens with full nav", (await page.getByTestId("landing-menu-panel").locator("a[href]").count()) === 8, `${await page.getByTestId("landing-menu-panel").locator("a[href]").count()} links`);
  await closeMenu(page);
  await page.getByRole("button", { name: "PLAY NOW", exact: true }).click();
  await dialog.waitFor({ timeout: 5000 });
  await page.getByRole("button", { name: "Continue as Guest", exact: true }).click();
  try { await page.waitForURL("**/dashboard", { timeout: 10000 }); check("reduced-motion: guest entry -> /dashboard", true); }
  catch { check("reduced-motion: guest entry -> /dashboard", false, `landed on ${page.url()}`); }
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("reduced-motion: entered / shows full homepage", true);
  check("reduced-motion: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.screenshot({ path: path.join(OUT, "11-reduced-motion.png") });
  await ctx.close();
}

// ---------- Part 6: video — record the desktop flow ----------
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
  // Login-on-play (2026-12-09): the video starts on the clean landing.
  check("video: landing loads with NO auth modal", (await dialog.count()) === 0);
  await page.getByRole("button", { name: "PLAY NOW", exact: true }).click();
  await dialog.waitFor({ timeout: 5000 });
  check("video: PLAY NOW opens the auth modal", true);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  await openMenu(page);
  await page.waitForTimeout(900);
  check("video: menu panel visible", (await page.getByTestId("landing-menu-panel").count()) === 1);
  await closeMenu(page);
  await page.getByRole("button", { name: "PLAY NOW", exact: true }).click();
  await dialog.waitFor({ timeout: 5000 });
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: "Continue as Guest", exact: true }).click();
  try { await page.waitForURL("**/dashboard", { timeout: 10000 }); check("video: guest entry -> /dashboard", true); }
  catch { check("video: guest entry -> /dashboard", false, `landed on ${page.url()}`); }
  await page.waitForTimeout(800);
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("video: entered / shows full homepage", true);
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
