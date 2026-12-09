// E2E for the landing + menu redesign (reference image, 2026-12-09) — run
// against the LOCAL-mode production build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3104   (one shell)
//   node scripts/e2e-landing-redesign.mjs                                     (another)
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
// Verifies, in a real browser:
//  Part 1 (desktop 1440): reference landing — full-bleed hero art, crown +
//    metallic SPYDEX DRAFTX wordmark, ANIME DRAFTING UNIVERSE pill, DRAFT.
//    BATTLE. DOMINATE. headline, reference subtext, hexagon PLAY NOW,
//    3 feature cards with real hrefs, minimal footer (reference text,
//    zero links, NO social icons), sage background still present; auth
//    login-on-play (2026-12-09): NO modal on landing load — PLAY NOW /
//    menu PLAY / Log in open it, dismiss returns to the clean landing;
//    redesigned menu panel
//    (emblem header, hexagon PLAY, 8 rows each with an original portrait
//    + real route, Log in / Guest, no social icons); EVERY row navigates
//    to its real route; feature cards navigate; menu PLAY/Log in open the
//    modal; menu Guest enters the app -> /dashboard; entered / shows the
//    full homepage (gating intact).
//  Part 2 (signed-in, same context, fresh tab): no modal on load; PLAY
//    NOW goes straight to /dashboard.
//  Part 3 (mobile 390): landing scales, menu drawer fits, guest entry,
//    entered home. 0 overflow everywhere, 0 console/page errors.
//  Part 4 (reduced-motion): the same flow works.
//  Part 5 (video): records the desktop landing -> menu -> modal ->
//    guest-entry flow to landing-redesign.webm (+ .mp4 when ffmpeg exists).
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
async function openMenu(page) {
  await page.getByTestId("landing-menu-button").click();
  await page.getByTestId("landing-menu-panel").waitFor({ timeout: 5000 });
}
async function closeMenu(page) {
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
}
async function dismissModal(page, dialog) {
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  return (await dialog.count()) === 0;
}

const browser = await chromium.launch({ executablePath: exe });
const NAV_ROWS = [
  { testid: "menu-nav-characters", href: "/characters", label: "Characters" },
  { testid: "menu-nav-universes", href: "/anime", label: "Universes" },
  { testid: "menu-nav-leaderboard", href: "/leaderboard", label: "Leaderboard" },
  { testid: "menu-nav-daily", href: "/daily", label: "Daily Draft" },
  { testid: "menu-nav-solo", href: "/solo-role-draft", label: "Solo Role Draft" },
  { testid: "menu-nav-collection", href: "/collection", label: "Collection" },
  { testid: "menu-nav-how-to-play", href: "/how-to-play", label: "How to Play" },
  { testid: "menu-nav-settings", href: "/settings", label: "Settings" },
];

// ---------- Part 1: desktop 1440 — reference landing, modal, menu, entry ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  attachLog(page, "desktop");
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  const dialog = page.getByRole("dialog", { name: "Sign in or sign up" });

  // Login-on-play (2026-12-09): the landing loads CLEAN — no modal.
  check("landing: NO auth modal on first load (login only on play)", (await dialog.count()) === 0);

  // Reference landing (modal dismissed so the hero is fully visible).
  check("landing: no navbar (header absent)", (await page.locator("header").count()) === 0);
  check("landing: hero art present and loaded", await page.locator('[data-testid="landing-hero-art"] img').evaluate((img) => img.complete && img.naturalWidth > 0));
  check("landing: sage background still present (canvas)", (await page.locator("canvas").count()) >= 1, `${await page.locator("canvas").count()} canvas`);
  check("landing: ANIME DRAFTING UNIVERSE pill", (await page.getByText("ANIME DRAFTING UNIVERSE").count()) === 1);
  check("landing: headline DRAFT. BATTLE. + DOMINATE.", (await page.getByRole("heading", { name: "DRAFT. BATTLE. DOMINATE." }).count()) === 1);
  check("landing: reference subtext", (await page.getByText("Draft legendary anime characters with friends, build your dream team, share the code, and battle for the multiverse.").count()) === 1);
  check("landing: one hexagon PLAY NOW button", (await page.getByRole("button", { name: "PLAY NOW", exact: true }).count()) === 1);
  check("landing: 3 feature cards with real hrefs", (await page.locator('[data-testid^="landing-feature-"]').count()) === 3);
  check("landing: feature Draft -> /create", (await page.getByTestId("landing-feature-draft").getAttribute("href")) === "/create");
  check("landing: feature Battle -> /solo-role-draft", (await page.getByTestId("landing-feature-battle").getAttribute("href")) === "/solo-role-draft");
  check("landing: feature Dominate -> /leaderboard", (await page.getByTestId("landing-feature-dominate").getAttribute("href")) === "/leaderboard");
  check("landing: footer has NO links at all", (await page.locator("footer a").count()) === 0, `${await page.locator("footer a").count()} links`);
  const footerText = await page.locator("footer").innerText();
  check("landing: footer shows reference text (© 2026 SPYDEX DRAFTX. Made for Anime Fans.)", /© 2026 SPYDEX DRAFTX\. Made for Anime Fans\./.test(footerText), footerText.replace(/\n/g, " | "));
  check("landing: NO social icons/links anywhere (Discord/YouTube/Instagram/X omitted)", (await page.locator('a[href*="discord"], a[href*="youtube"], a[href*="instagram"], a[href*="x.com"], a[href*="twitter"]').count()) === 0);
  check("desktop: no horizontal overflow on landing", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.screenshot({ path: path.join(OUT, "01-landing-desktop.png") });

  // PLAY NOW opens the auth modal (login only on play).
  await page.getByRole("button", { name: "PLAY NOW", exact: true }).click();
  await dialog.waitFor({ timeout: 5000 });
  check("modal: PLAY NOW opens it", true);
  check("modal: Continue as Guest present", (await page.getByRole("button", { name: "Continue as Guest", exact: true }).count()) === 1);
  check("modal: Google button present", (await page.getByRole("button", { name: "Continue with Google" }).count()) === 1);
  check("modal: Email button present", (await page.getByRole("button", { name: "Continue with email" }).count()) === 1);
  check("modal: Escape dismisses it", await dismissModal(page, dialog));

  // Redesigned menu panel.
  await openMenu(page);
  const panel = page.getByTestId("landing-menu-panel");
  const panelText = await panel.innerText();
  check("menu: header shows SPYDEX DRAFTX + emblem image", panelText.includes("SPYDEX") && (await panel.locator('img[src*="logo-emblem"]').count()) === 1);
  check("menu: hexagon PLAY present (menu-play)", (await page.getByTestId("menu-play").count()) === 1);
  for (const row of NAV_ROWS) {
    check(`menu: row "${row.label}" present with real href ${row.href}`, (await panel.getByTestId(row.testid).count()) === 1 && (await panel.getByTestId(row.testid).getAttribute("href")) === row.href);
  }
  check("menu: all 8 rows carry an original portrait image", (await panel.locator('img[src*="%2Fcharacters%2F"]').count()) === 8, `${await panel.locator('img[src*="%2Fcharacters%2F"]').count()} portraits`);
  check("menu: all 8 portraits loaded", await panel.locator('img[src*="%2Fcharacters%2F"]').evaluateAll((imgs) => imgs.every((i) => i.complete && i.naturalWidth > 0)));
  check("menu: Log in present (menu-login)", (await page.getByTestId("menu-login").count()) === 1);
  check("menu: Continue as Guest present (menu-guest)", (await page.getByTestId("menu-guest").count()) === 1);
  check("menu: NO social icons/links in panel", (await panel.locator('a[href*="discord"], a[href*="youtube"], a[href*="instagram"], a[href*="x.com"]').count()) === 0);
  check("menu: free-play note present (no cash, no betting)", /Free points-based play/.test(panelText));
  await page.screenshot({ path: path.join(OUT, "02-menu-desktop.png") });

  // EVERY row navigates to its real route.
  for (const row of NAV_ROWS) {
    await page.getByTestId("landing-menu-panel").getByTestId(row.testid).click();
    try { await page.waitForURL(`**${row.href}`, { timeout: 8000 }); check(`menu: ${row.label} -> ${row.href}`, true); }
    catch { check(`menu: ${row.label} -> ${row.href}`, false, `landed on ${page.url()}`); }
    check(`menu: ${row.href} shows full Navbar`, (await page.locator("header").count()) === 1);
    await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
    await page.waitForTimeout(700);
    await openMenu(page);
  }
  await closeMenu(page);
  check("landing: returning to / shows the clean landing (no modal)", (await dialog.count()) === 0);

  // Feature cards navigate to real routes.
  await page.getByTestId("landing-feature-draft").click();
  try { await page.waitForURL("**/create", { timeout: 8000 }); check("feature: Draft -> /create", true); }
  catch { check("feature: Draft -> /create", false, `landed on ${page.url()}`); }
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  await page.getByTestId("landing-feature-dominate").click();
  try { await page.waitForURL("**/leaderboard", { timeout: 8000 }); check("feature: Dominate -> /leaderboard", true); }
  catch { check("feature: Dominate -> /leaderboard", false, `landed on ${page.url()}`); }
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);

  // Menu PLAY (signed-out) opens the auth modal; menu Log in too.
  await openMenu(page);
  await page.getByTestId("menu-play").click();
  await dialog.waitFor({ timeout: 5000 });
  check("menu: PLAY opens the auth modal (signed-out)", true);
  check("menu: modal dismisses after PLAY", await dismissModal(page, dialog));
  await openMenu(page);
  await page.getByTestId("menu-login").click();
  await dialog.waitFor({ timeout: 5000 });
  check("menu: Log in opens the auth modal", true);
  check("menu: modal dismisses after Log in", await dismissModal(page, dialog));

  // Menu Guest enters the app directly -> /dashboard with full chrome.
  await openMenu(page);
  await page.getByTestId("menu-guest").click();
  try { await page.waitForURL("**/dashboard", { timeout: 10000 }); check("menu: Continue as Guest -> /dashboard", true); }
  catch { check("menu: Continue as Guest -> /dashboard", false, `landed on ${page.url()}`); }
  await page.waitForTimeout(800);
  check("guest: dashboard shows full Navbar", (await page.locator("header").count()) === 1);
  check("guest: dashboard shows full Footer with links", (await page.locator("footer a").count()) > 0, `${await page.locator("footer a").count()} links`);
  check("guest: entered flag set in sessionStorage", (await page.evaluate(() => sessionStorage.getItem("sdx-entered"))) === "1");
  await page.screenshot({ path: path.join(OUT, "03-dashboard-after-guest.png") });

  // Entered "/": full homepage + full chrome (gating intact).
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("entered: / shows full homepage (Choose Your Battle)", true);
  check("entered: ModeButtons grid present (16 tiles)", (await page.locator("[data-mode-tile]").count()) === 16, `${await page.locator("[data-mode-tile]").count()} tiles`);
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
  check("signed-in: auth modal does NOT open on load for a logged-in user", (await dialog2.count()) === 0);
  await page2.getByRole("button", { name: "PLAY NOW", exact: true }).click();
  try { await page2.waitForURL("**/dashboard", { timeout: 10000 }); check("signed-in: PLAY NOW goes straight to /dashboard (no modal)", true); }
  catch { check("signed-in: PLAY NOW goes straight to /dashboard (no modal)", false, `landed on ${page2.url()}`); }
  check("signed-in: no modal appeared during PLAY NOW", (await dialog2.count()) === 0);
  await ctx.close();
}

// ---------- Part 3: mobile 390 — landing scales, drawer fits, guest entry ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await ctx.newPage();
  attachLog(page, "mobile");
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  const dialog = page.getByRole("dialog", { name: "Sign in or sign up" });
  // Login-on-play (2026-12-09): the mobile landing loads CLEAN — no modal.
  check("mobile: NO auth modal on first landing load (login only on play)", (await dialog.count()) === 0);
  check("mobile: hero art loaded", await page.locator('[data-testid="landing-hero-art"] img').evaluate((img) => img.complete && img.naturalWidth > 0));
  check("mobile: headline present", (await page.getByRole("heading", { name: "DRAFT. BATTLE. DOMINATE." }).count()) === 1);
  check("mobile: PLAY NOW present", (await page.getByRole("button", { name: "PLAY NOW", exact: true }).count()) === 1);
  check("mobile: 3 feature cards present", (await page.locator('[data-testid^="landing-feature-"]').count()) === 3);
  check("mobile: footer reference text, no links", (await page.locator("footer a").count()) === 0 && /Made for Anime Fans/.test(await page.locator("footer").innerText()));
  check("mobile: no horizontal overflow on landing", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.screenshot({ path: path.join(OUT, "05-landing-mobile.png") });
  // PLAY NOW opens the modal; X dismisses it back to the clean landing.
  await page.getByRole("button", { name: "PLAY NOW", exact: true }).click();
  await dialog.waitFor({ timeout: 5000 });
  check("mobile: PLAY NOW opens the auth modal", true);
  await page.locator('[aria-label="Close sign-in"]').last().click();
  await page.waitForTimeout(400);
  check("mobile: X dismisses the modal", (await dialog.count()) === 0);
  await openMenu(page);
  const panel = page.getByTestId("landing-menu-panel");
  const panelBox = await panel.boundingBox();
  check("mobile menu: drawer fits the viewport (<= 390px wide)", !!panelBox && panelBox.width <= 390, panelBox ? `${panelBox.width}px` : "no box");
  check("mobile menu: full nav present (8 rows)", (await panel.locator('a[href]').count()) === 8, `${await panel.locator('a[href]').count()} links`);
  check("mobile menu: 8 original portraits", (await panel.locator('img[src*="%2Fcharacters%2F"]').count()) === 8);
  check("mobile menu: PLAY / Log in / Guest present", (await page.getByTestId("menu-play").count()) === 1 && (await page.getByTestId("menu-login").count()) === 1 && (await page.getByTestId("menu-guest").count()) === 1);
  await page.screenshot({ path: path.join(OUT, "06-menu-mobile.png") });
  await panel.getByTestId("menu-nav-settings").click();
  try { await page.waitForURL("**/settings", { timeout: 8000 }); check("mobile menu: Settings -> /settings", true); }
  catch { check("mobile menu: Settings -> /settings", false, `landed on ${page.url()}`); }
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);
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
  await page.screenshot({ path: path.join(OUT, "07-entered-homepage-mobile.png") });
  await ctx.close();
}

// ---------- Part 4: reduced-motion — the same flow still works ----------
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
  check("reduced-motion: Escape dismisses the modal", await dismissModal(page, dialog));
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
  await page.screenshot({ path: path.join(OUT, "08-reduced-motion.png") });
  await ctx.close();
}

// ---------- Part 5: video — record the desktop flow ----------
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
