// Create Battle Room redesign check — drives the real production build in a
// headless browser (fresh profile, local mode):
//   signup -> /create -> reference layout (title, subtitle, 4 pills, 3 panels)
//   -> reference defaults (3 rounds, 2 players, 60s, Public) -> each Quick
//   Preset applies its values visibly -> shuffle fills a room name ->
//   create submits and lands on the /room/<code> lobby with the right
//   stored settings -> blank name defaults to "<username>'s Battle" ->
//   Browse Public Rooms still links to /join.
// Run: npm run build (local mode) && npm start -- -p 3104, then:
//   SDX_BASE=http://localhost:3104 node scripts/e2e-create.mjs
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3104";
const OUT = path.resolve("docs/live-preview/create");
fs.mkdirSync(OUT, { recursive: true });
const exe = process.env.CHROMIUM_EXE || `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;
const results = [];
const check = (name, cond, extra = "") => { results.push({ name, ok: !!cond, extra }); console.log(`  ${cond ? "PASS" : "FAIL"} ${name} ${extra}`); };

const browser = await chromium.launch({ executablePath: exe });

async function signup(page, username, email) {
  await page.goto(`${BASE}/signup`, { waitUntil: "networkidle" });
  await page.fill('input[placeholder*="ShadowDrafter"]', username);
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', "secret123");
  await page.click('button:has-text("SIGN UP")');
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
}

async function runDesktop() {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });

  await signup(page, "CreateTester", "createtest@sdx.gg");
  await page.goto(`${BASE}/create`, { waitUntil: "networkidle" });
  const body = await page.textContent("body");

  // Reference layout
  check("desktop: title BATTLE ROOM present", (body || "").includes("BATTLE ROOM"));
  check("desktop: subtitle present", (body || "").includes("Set up your draft, share the room code, and battle with your friends."));
  for (const pill of ["Live Room", "2–8 Players", "Multiple Universes", "Real-time Draft"]) {
    check(`desktop: pill "${pill}" present`, (body || "").includes(pill));
  }
  check("desktop: Room Features panel present", (body || "").includes("Room Features"));
  check("desktop: Quick Presets panel present", (body || "").includes("Quick Presets"));
  for (const f of ["Real-time Sync", "Custom Drafts", "Multiple Universes", "Private / Public"]) {
    check(`desktop: feature "${f}" present`, (body || "").includes(f));
  }
  check("desktop: flank portraits visible", await page.locator('img[src*="sasuke-rinnegan"]').isVisible() && await page.locator('img[src*="naruto-kcm"]').isVisible());
  check("desktop: background image present", await page.locator('img[src*="create-battle-room-bg"]').count() > 0);

  // Reference defaults
  check("desktop: default mode is Anime Power Draft", (await page.locator("#game-mode").inputValue()) === "draft");
  check("desktop: default universe is All Universes", (await page.locator("#universe").inputValue()) === "all");
  check("desktop: default team size 3 rounds", (await page.locator("#team-size").inputValue()) === "3" && (body || "").includes("Team size (draft rounds): 3") && (body || "").includes("3 Rounds"));
  check("desktop: default player limit 2 players", (await page.locator("#player-limit").inputValue()) === "2" && (body || "").includes("Player limit: 2") && (body || "").includes("2 Players"));
  check("desktop: default timer 60s", (await page.locator("#timer").inputValue()) === "60");
  check("desktop: default visibility Public — Listed on Join", (await page.locator("#visibility").inputValue()) === "public" && (body || "").includes("Public — Listed on Join"));
  check("desktop: Standard Draft active by default", (await page.getByRole("button", { name: "Standard Draft" }).getAttribute("aria-pressed")) === "true");

  // Shuffle fills a room name using the username
  await page.getByRole("button", { name: "Randomize room name" }).click();
  const shuffled = await page.locator("#room-name").inputValue();
  check("desktop: shuffle fills a username room name", shuffled.startsWith("CreateTester's "), shuffled);

  // Challenge Mode preset
  await page.getByRole("button", { name: "Challenge Mode" }).click();
  await page.waitForTimeout(300);
  let b2 = await page.textContent("body");
  check("preset: Challenge sets mode budget", (await page.locator("#game-mode").inputValue()) === "budget");
  check("preset: Challenge locks team size to 5", (await page.locator("#team-size").inputValue()) === "5" && (b2 || "").includes("Team size (draft rounds): 5"));
  check("preset: Challenge locks universe to Multiverse", await page.locator("#universe").isDisabled());
  check("preset: Challenge sets player limit 2", (await page.locator("#player-limit").inputValue()) === "2");
  check("preset: Challenge shows $20 explainer", (b2 || "").includes("$20 Draft Challenge — each player builds"));
  check("preset: Challenge Mode highlighted", (await page.getByRole("button", { name: "Challenge Mode" }).getAttribute("aria-pressed")) === "true");

  // Multiverse Draft preset
  await page.getByRole("button", { name: "Multiverse Draft" }).click();
  await page.waitForTimeout(300);
  let b3 = await page.textContent("body");
  check("preset: Multiverse sets mode draft", (await page.locator("#game-mode").inputValue()) === "draft");
  check("preset: Multiverse sets team size 3", (await page.locator("#team-size").inputValue()) === "3");
  check("preset: Multiverse sets player limit 8", (await page.locator("#player-limit").inputValue()) === "8" && (b3 || "").includes("Player limit: 8"));
  check("preset: Multiverse Draft highlighted", (await page.getByRole("button", { name: "Multiverse Draft" }).getAttribute("aria-pressed")) === "true");

  // Back to Standard, then create with a named room
  await page.getByRole("button", { name: "Standard Draft" }).click();
  await page.waitForTimeout(300);
  check("preset: Standard restores 3 rounds / 2 players", (await page.locator("#team-size").inputValue()) === "3" && (await page.locator("#player-limit").inputValue()) === "2");
  await page.fill("#room-name", "Create E2E Room");
  await page.screenshot({ path: path.join(OUT, "01-create-desktop.png") });
  await page.getByRole("button", { name: "CREATE ROOM" }).click();
  await page.waitForURL("**/room/**", { timeout: 8000 });
  const roomCode = page.url().split("/room/")[1];
  check("desktop: create lands on /room/<code> lobby", /^[A-Z0-9]{6}$/.test(roomCode), roomCode);
  const stored = await page.evaluate((code) => {
    const rooms = JSON.parse(localStorage.getItem("sdx_rooms") || "[]");
    return rooms.find((r) => r.code === code) || null;
  }, roomCode);
  check("desktop: stored room name is the typed name", stored !== null && stored.name === "Create E2E Room", stored ? stored.name : "room not found");
  check("desktop: stored room is Standard Draft settings", stored !== null && stored.mode === "draft" && stored.teamSize === 3 && stored.playerLimit === 2 && stored.timerSec === 60 && stored.isPublic === true, stored ? JSON.stringify({ mode: stored.mode, teamSize: stored.teamSize, playerLimit: stored.playerLimit, timerSec: stored.timerSec, isPublic: stored.isPublic }) : "room not found");

  // Blank name defaults to "<username>'s Battle"; Browse Public Rooms -> /join
  await page.goto(`${BASE}/create`, { waitUntil: "networkidle" });
  check("desktop: no error banner in the create form", (await page.locator("form [role='alert']").count()) === 0);
  check("desktop: Browse Public Rooms links to /join", (await page.getByRole("link", { name: /Browse Public Rooms/ }).getAttribute("href")) === "/join");
  await page.fill("#room-name", "");
  await page.getByRole("button", { name: "CREATE ROOM" }).click();
  await page.waitForURL("**/room/**", { timeout: 8000 });
  const code2 = page.url().split("/room/")[1];
  const stored2 = await page.evaluate((code) => {
    const rooms = JSON.parse(localStorage.getItem("sdx_rooms") || "[]");
    return rooms.find((r) => r.code === code) || null;
  }, code2);
  check("desktop: blank name defaults to username's Battle", stored2 !== null && stored2.name === "CreateTester's Battle", stored2 ? stored2.name : "room not found");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("desktop: no horizontal overflow on room page", overflow === 0, `overflow=${overflow}px`);
  check("desktop: 0 console/page errors", errors.length === 0, errors.join(" | ").slice(0, 200));
  await ctx.close();
}

async function runMobile() {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await signup(page, "CreateMobile", "createmobile@sdx.gg");
  await page.goto(`${BASE}/create`, { waitUntil: "networkidle" });
  const body = await page.textContent("body");
  check("mobile: title + pills present", (body || "").includes("BATTLE ROOM") && (body || "").includes("Live Room"));
  check("mobile: flank portraits hidden", await page.locator('img[src*="sasuke-rinnegan"]').isHidden() && await page.locator('img[src*="naruto-kcm"]').isHidden());
  // Form first: the form card's top is above the presets panel's top.
  const formTop = await page.locator("form").evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  const presetsTop = await page.getByText("Quick Presets").evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  check("mobile: form renders before Quick Presets", formTop < presetsTop, `form=${Math.round(formTop)} presets=${Math.round(presetsTop)}`);
  await page.screenshot({ path: path.join(OUT, "02-create-mobile.png") });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("mobile: no horizontal overflow on create page", overflow === 0, `overflow=${overflow}px`);
  check("mobile: 0 console/page errors", errors.length === 0, errors.join(" | ").slice(0, 200));
  await ctx.close();
}

await runDesktop();
await runMobile();
await browser.close();
const fail = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - fail}/${results.length} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
