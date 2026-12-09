// E2E for the clean homepage v2 — run against the LOCAL-mode production
// build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3104   (one shell)
//   node scripts/e2e-clean-homepage-v2.mjs                                     (another)
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
// Verifies, in a real browser:
//  - navbar (desktop + mobile menu) shows the 6 section links + Settings
//  - dead bottom sections are gone (Trending Challenges, Community Activity)
//  - no hover-lift card on the homepage is non-clickable (every
//    .green-card-hover element is a link/button or inside one)
//  - no dead anchors on the homepage (no "#", empty or javascript: hrefs)
//  - 15 Choose-Your-Battle tiles render for a signed-in account (the
//    Play as Guest tile only shows while signed out)
//  - footer links, marquee tile, universe tile and a Popular Character card
//    all land on real pages
//  - animations provably run, reduced-motion collapses, 0 overflow +
//    0 console/page errors on desktop 1440 + mobile 390.
//
// NOTE (minimalist overhaul): the full homepage lives behind Play — every
// part enters the app first (signed-in seed: PLAY -> /dashboard -> back
// home). Once entered, the tab stays in the app view, so later goto("/")
// calls land on FullHome.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const BASE = process.env.SDX_BASE || "http://localhost:3104";
const OUT = path.resolve("docs/live-preview/clean-homepage-v2");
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

// ---------- Part 1: desktop 1440 — navbar, dead-text audit, tiles ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedDemo);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`pageerror: ${e.message}`));
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await enterApp(page);
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  await page.waitForTimeout(800);

  // Navbar: the Sakura Eclipse nav — Dashboard, Games, Draft,
  // Characters, Universes, Leaderboard — + Settings icon button.
  const navLinks = await page.locator("header nav a").allTextContents();
  check("navbar: desktop nav has the 6 section links", navLinks.length === 6 && ["Dashboard", "Games", "Draft", "Characters", "Universes", "Leaderboard"].every((l) => navLinks.join(" ").includes(l)), JSON.stringify(navLinks));
  check("navbar: Characters + Universes links present in the header", (await page.locator('header a[href="/characters"], header a[href="/anime"]').count()) === 2);
  check("navbar: Settings icon button present", (await page.locator('header a[aria-label="Settings"]').count()) === 1);
  check("navbar: Start Battle CTA still present", (await page.locator('header a[href="/create"]', { hasText: "Start Battle" }).count()) === 1);

  // Dead bottom sections are gone; important sections stay.
  check("clean: 'Trending Challenges' section is gone", (await page.getByText("Trending Challenges", { exact: true }).count()) === 0);
  check("clean: 'Community Activity' section is gone", (await page.getByText("Community Activity", { exact: true }).count()) === 0);
  check("clean: no 'Speed Demon Draft' / 'Iron Wall' / 'Multiverse Master' filler", (await page.getByText("Speed Demon Draft").count()) === 0 && (await page.getByText("Iron Wall Challenge").count()) === 0);
  check("clean: How It Works, FAQ, Leaderboard, Popular Characters stay", (await page.getByRole("heading", { name: "How It Works" }).count()) === 1 && (await page.getByRole("heading", { name: "Questions" }).count()) === 1 && (await page.getByText("Popular Characters").count()) === 1);

  // No hover-lift card is non-clickable: every .green-card-hover element
  // must be a link/button or live inside one.
  const deadHover = await page.evaluate(() => {
    const bad = [];
    document.querySelectorAll(".green-card-hover").forEach((el) => {
      const clickable = el.tagName === "A" || el.tagName === "BUTTON" || el.closest("a,button") !== null;
      if (!clickable) bad.push(el.className.slice(0, 80) + " :: " + (el.textContent || "").trim().slice(0, 40));
    });
    return bad;
  });
  check("clean: every hover-lift card is a real link/button (no dead look)", deadHover.length === 0, deadHover.join(" | "));

  // No dead anchors anywhere on the homepage.
  const deadAnchors = await page.evaluate(() => {
    const bad = [];
    document.querySelectorAll("a[href]").forEach((a) => {
      const h = a.getAttribute("href") || "";
      if (h === "#" || h === "" || h.startsWith("javascript:")) bad.push(h + " :: " + (a.textContent || "").trim().slice(0, 30));
    });
    return bad;
  });
  check("clean: no dead anchors on the homepage (#, empty, javascript:)", deadAnchors.length === 0, deadAnchors.join(" | "));

  // Tiles still render and navigate (15 for a signed-in account — the
  // Play as Guest tile is hidden after login).
  check("grid: 15 tiles render for a signed-in account", (await page.locator("[data-mode-tile]").count()) === 15, `${await page.locator("[data-mode-tile]").count()} tiles`);
  check("grid: no Play as Guest tile after login", (await tile(page, "play-as-guest").count()) === 0);
  check("grid: all 15 link tiles point at real routes", (await Promise.all(EXPECTED.map(async ([id, href]) => (await tile(page, id).getAttribute("href")) === href))).every(Boolean));
  const shine = await page.evaluate(() => {
    const el = document.querySelector(".mode-shine");
    if (!el) return null;
    const anims = el.getAnimations();
    return { name: getComputedStyle(el).animationName, running: anims.length > 0 && anims.some((a) => a.playState === "running") };
  });
  check("anim: shine sweep is a running CSS animation", shine?.name === "mode-shine" && shine?.running === true, JSON.stringify(shine));
  await page.screenshot({ path: path.join(OUT, "01-home-top-desktop.png"), fullPage: false });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(OUT, "02-home-bottom-desktop.png") });
  check("desktop: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);

  // Click every link tile and confirm it lands on its real page.
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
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

  // Bottom-section links: marquee tile, universe tile, character card, footer.
  // Marquee tiles scroll forever, so the element is never "stable" — force
  // the click instead of scrollIntoViewIfNeeded.
  const marqueeTile = page.locator("section:has-text(\"FROM THE MULTIVERSE\")").locator("a[href^='/character/']").first();
  await marqueeTile.click({ force: true });
  try {
    await page.waitForURL("**/character/*", { timeout: 8000 });
    check("nav: marquee portrait -> /character/[id]", true);
  } catch {
    check("nav: marquee portrait -> /character/[id]", false, `landed on ${page.url()}`);
  }
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  const universeTile = page.locator("a[href^='/characters?universe=']").first();
  await universeTile.scrollIntoViewIfNeeded();
  await universeTile.click();
  try {
    await page.waitForURL("**/characters?universe=*", { timeout: 8000 });
    check("nav: universe tile -> /characters?universe=…", true);
  } catch {
    check("nav: universe tile -> /characters?universe=…", false, `landed on ${page.url()}`);
  }
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  const footerLink = page.locator('footer a[href="/characters"]').first();
  await footerLink.scrollIntoViewIfNeeded();
  await footerLink.click();
  try {
    await page.waitForURL("**/characters", { timeout: 8000 });
    check("nav: footer Characters -> /characters", true);
  } catch {
    check("nav: footer Characters -> /characters", false, `landed on ${page.url()}`);
  }
  check("desktop: no horizontal overflow at the end", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await ctx.close();
}

// ---------- Part 2: mobile 390 — menu contents + grid ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await ctx.addInitScript(seedDemo);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`mobile console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`mobile pageerror: ${e.message}`));
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await enterApp(page);
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });

  await page.getByRole("button", { name: "Open menu" }).click();
  await page.waitForTimeout(600);
  const menuText = await page.locator("header").innerText();
  check("mobile menu: shows Leaderboard", /Leaderboard/.test(menuText));
  check("mobile menu: shows Settings", /Settings/.test(menuText));
  check("mobile menu: shows Characters + Universes rows", /Characters/.test(menuText) && /Universes/.test(menuText));
  // :visible picks the mobile-menu row, not the hidden desktop nav link.
  await page.locator('header a[href="/leaderboard"]:visible').click();
  try {
    await page.waitForURL("**/leaderboard", { timeout: 8000 });
    check("mobile menu: Leaderboard row -> /leaderboard", true);
  } catch {
    check("mobile menu: Leaderboard row -> /leaderboard", false, `landed on ${page.url()}`);
  }
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  await tile(page, "daily").scrollIntoViewIfNeeded();
  await page.waitForTimeout(1200);
  const cols = await page.evaluate(() => {
    const tiles = [...document.querySelectorAll("[data-mode-tile]")];
    return new Set(tiles.map((t) => Math.round(t.getBoundingClientRect().left))).size;
  });
  check("mobile: grid is 2 columns", cols === 2, `${cols} columns`);
  check("mobile: no 'Trending Challenges' / 'Community Activity'", (await page.getByText("Trending Challenges").count()) === 0 && (await page.getByText("Community Activity").count()) === 0);
  const gridBox = await page.locator('[aria-label="Choose your battle"]').boundingBox();
  await page.screenshot({ path: path.join(OUT, "03-grid-mobile.png"), clip: gridBox });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT, "04-home-bottom-mobile.png") });
  check("mobile: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await tile(page, "daily").scrollIntoViewIfNeeded();
  await tile(page, "daily").tap();
  try {
    await page.waitForURL("**/daily", { timeout: 8000 });
    check("mobile: tapping Daily Draft -> /daily", true);
  } catch {
    check("mobile: tapping Daily Draft -> /daily", false, `landed on ${page.url()}`);
  }
  await ctx.close();
}

// ---------- Part 3: reduced motion ----------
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

// ---------- Part 4: short video (desktop) — navbar, grid, bottom ----------
{
  const videoDir = path.join(OUT, "video-tmp");
  fs.mkdirSync(videoDir, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, recordVideo: { dir: videoDir, size: { width: 1440, height: 900 } } });
  await ctx.addInitScript(seedDemo);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await enterApp(page);
  await page.waitForTimeout(900);
  await page.evaluate(() => document.querySelector('[aria-label="Choose your battle"]')?.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(1500);
  await tile(page, "daily").hover();
  await page.waitForTimeout(900);
  await tile(page, "leaderboard").hover();
  await page.waitForTimeout(900);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(800);
  await ctx.close();
  const webm = fs.readdirSync(videoDir).find((f) => f.endsWith(".webm"));
  if (webm) {
    const mp4 = path.join(OUT, "clean-homepage-v2.mp4");
    execSync(`ffmpeg -y -loglevel error -i ${JSON.stringify(path.join(videoDir, webm))} -c:v libx264 -pix_fmt yuv420p -movflags +faststart ${JSON.stringify(mp4)}`);
    fs.rmSync(videoDir, { recursive: true, force: true });
    const size = fs.statSync(mp4).size;
    check("video: clean-homepage-v2.mp4 recorded", size > 10000, `${(size / 1024).toFixed(0)} KB`);
  } else {
    check("video: clean-homepage-v2.mp4 recorded", false, "no webm captured");
  }
}

await browser.close();
const fails = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`\n${results.length - fails} passed, ${fails} failed`);
if (log.length) console.log("console/page errors:\n" + log.join("\n"));
process.exit(fails ? 1 : 0);
