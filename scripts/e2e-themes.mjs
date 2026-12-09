// E2E for the premium theme system — run against the LOCAL-mode
// production build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3105   (one shell)
//   node scripts/e2e-themes.mjs                                        (another)
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
// Verifies, in a real browser: the default theme (draftparty, applied
// before first paint — no flash), all 16 theme cards in Settings LOOK
// with filters, instant switching + persistence + reset, the per-theme
// background effect (petals / canvas particles / CSS layers / none),
// the petals + reduce-effects gates, homepage/dashboard/leaderboard
// under a non-default theme, the pink/green lobby island intact under
// a non-default theme, and 0 overflow + 0 console/page errors on
// desktop 1440 + mobile 390. Screenshots land in docs/live-preview/themes/.
// Expected colours/effects come from src/lib/themes.ts (the logic tests
// assert the token math); this suite asserts what the browser shows.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3105";
const OUT = path.resolve("docs/live-preview/themes");
fs.mkdirSync(OUT, { recursive: true });

const exe = process.env.CHROMIUM_EXE || `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;
const results = [];
function check(name, cond, extra = "") {
  results.push(`${cond ? "PASS" : "FAIL"} ${name}${extra ? ` — ${extra}` : ""}`);
  console.log(results[results.length - 1]);
}
const errors = [];
function trackErrors(page) {
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
}
const appErrors = () => errors.filter((e) => !/ERR_TUNNEL_CONNECTION_FAILED|WebSocket|wss:\/\//.test(e));
async function overflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}
const bodyBg = (page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const htmlTheme = (page) => page.evaluate(() => document.documentElement.getAttribute("data-theme"));

// id -> expected computed body background + effect assertion.
const THEMES_E2E = [
  { id: "draftparty", bg: "rgb(63, 90, 68)", fx: "petals-pink" },
  { id: "film", bg: "rgb(13, 13, 13)", fx: "css:grain" },
  { id: "night", bg: "rgb(9, 9, 11)", fx: "none" },
  { id: "sunny", bg: "rgb(255, 246, 206)", fx: "css:sunlight" },
  { id: "matcha", bg: "rgb(229, 235, 223)", fx: "css:sunlight+branches" },
  { id: "sakura-pop", bg: "rgb(255, 248, 252)", fx: "petals-pink+branches" },
  { id: "midnight-purple", bg: "rgb(19, 13, 34)", fx: "canvas:stars" },
  { id: "cyberpunk", bg: "rgb(12, 23, 32)", fx: "css:grid" },
  { id: "ocean-breeze", bg: "rgb(227, 245, 250)", fx: "css:waves" },
  { id: "crimson-moon", bg: "rgb(36, 14, 22)", fx: "css:moon+canvas:red" },
  { id: "lavender-dream", bg: "rgb(241, 232, 255)", fx: "css:clouds" },
  { id: "golden-royal", bg: "rgb(25, 23, 17)", fx: "canvas:gold" },
  { id: "arctic-frost", bg: "rgb(237, 247, 255)", fx: "canvas:snow" },
  { id: "ember", bg: "rgb(38, 21, 15)", fx: "canvas:embers" },
  { id: "forest-spirit", bg: "rgb(21, 41, 31)", fx: "css:mist+canvas:fireflies" },
  { id: "peach-blossom", bg: "rgb(255, 240, 229)", fx: "petals-peach+branches" },
];

const user = { id: "demo-user", username: "DemoDrafter", email: "demo@sdx.gg", password: "demo123", avatarColor: "#8B5CF6", createdAt: "2026-12-01T10:00:00.000Z" };
const room = {
  name: "Theme Test Room's Battle", hostName: "DemoDrafter", code: "THEME1",
  mode: "draft", universe: "all", teamSize: 3, rounds: 3, timerSec: 60, playerLimit: 4,
  budget: null, isPublic: true, status: "lobby", draft: null, auction: null,
  createdAt: "2026-12-08T10:00:00.000Z", hostId: "demo-user",
  players: [{ id: "demo-user", name: "DemoDrafter" }],
};
const seedJs = `(() => {
  localStorage.setItem("sdx_users", JSON.stringify([${JSON.stringify(user)}]));
  localStorage.setItem("sdx_session", JSON.stringify(${JSON.stringify(user)}));
  localStorage.setItem("sdx_rooms", JSON.stringify([${JSON.stringify(room)}]));
  localStorage.setItem("sdx_battles", "[]");
  localStorage.setItem("sdx_votes", "[]");
})();`;

// Effect state on the current page: what the browser actually renders.
async function effectState(page) {
  return page.evaluate(() => {
    const fx = document.querySelector('[data-testid="theme-effects"]');
    const sakura = document.querySelector('[data-testid="sakura-rain-canvas"]');
    const branches = document.querySelectorAll('[data-testid="sakura-branch"]').length;
    const canvas = document.querySelector('[data-testid="theme-effects-canvas"]');
    const css = fx ? [...fx.querySelectorAll(".sdx-fx")].map((el) => [...el.classList].find((c) => c.startsWith("fx-"))) : [];
    return {
      fxAttr: fx ? fx.getAttribute("data-theme-effect") : null,
      css,
      sakuraTint: sakura ? sakura.getAttribute("data-petal-tint") : null,
      branches,
      particleEffect: canvas ? canvas.getAttribute("data-particle-effect") : null,
      particleCount: canvas ? Number(canvas.getAttribute("data-particle-count")) : 0,
    };
  });
}

function fxMatches(fx, st) {
  if (fx === "none") return st.fxAttr === null && st.sakuraTint === null && st.branches === 0;
  if (fx === "petals-pink") return st.sakuraTint === "pink" && st.fxAttr === null;
  if (fx === "petals-peach+branches") return st.sakuraTint === "peach" && st.branches === 2;
  if (fx === "petals-pink+branches") return st.sakuraTint === "pink" && st.branches === 2;
  if (fx === "css:sunlight+branches") return st.css.includes("fx-sunlight") && st.branches === 2;
  if (fx.startsWith("css:") && fx.includes("+canvas:")) {
    const [cssPart, canvasPart] = fx.split("+");
    return st.css.includes(`fx-${cssPart.slice(4)}`) && st.particleEffect === canvasPart.slice(7);
  }
  if (fx.startsWith("css:")) return st.css.includes(`fx-${fx.slice(4)}`);
  if (fx.startsWith("canvas:")) return st.particleEffect === fx.slice(7) && st.particleCount >= 12;
  return false;
}

const browser = await chromium.launch({ executablePath: exe });
const ctxD = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctxD.addInitScript(seedJs);
const page = await ctxD.newPage();
trackErrors(page);

// 1. Default: no stored theme -> draftparty, correct background.
await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
check("default: html data-theme is draftparty", (await htmlTheme(page)) === "draftparty");
check("default: body background is #3f5a44", (await bodyBg(page)) === "rgb(63, 90, 68)", await bodyBg(page));
check("default: sakura petals canvas present", (await effectState(page)).sakuraTint === "pink");
check("desktop 0 overflow on homepage", (await overflow(page)) === 0);

// 2. No-flash: stored cyberpunk is applied before first paint.
{
  const ctxFlash = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctxFlash.addInitScript(`localStorage.setItem("sdx-theme", "cyberpunk");`);
  const flash = await ctxFlash.newPage();
  await flash.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
  check("no-flash: data-theme is cyberpunk at domcontentloaded", (await flash.evaluate(() => document.documentElement.getAttribute("data-theme"))) === "cyberpunk");
  await ctxFlash.close();
}

// 3. Settings LOOK: 16 cards, filters, counts.
await page.goto(`${BASE}/settings`, { waitUntil: "networkidle" });
await page.waitForSelector('[data-theme-id="draftparty"]', { timeout: 10000 });
const cardCount = await page.locator('[data-theme-id]').count();
check("LOOK: 16 theme cards", cardCount === 16, String(cardCount));
for (const [filter, expected] of [["Light", 7], ["Dark", 9], ["Animated", 15]]) {
  await page.click(`button:has-text("${filter}")`);
  await page.waitForTimeout(200);
  check(`filter ${filter} shows ${expected} cards`, (await page.locator('[data-theme-id]').count()) === expected, String(await page.locator('[data-theme-id]').count()));
}
await page.click('button:has-text("All")');
await page.waitForTimeout(200);
check("filter All restores 16 cards", (await page.locator('[data-theme-id]').count()) === 16);
await page.screenshot({ path: `${OUT}/01-look-desktop.png` });

// 4. Switch every theme: data-theme + stored + body bg + effect layer.
for (const t of THEMES_E2E) {
  await page.click(`[data-theme-id="${t.id}"]`);
  await page.waitForTimeout(700); // .45s theme transition
  const stored = await page.evaluate(() => localStorage.getItem("sdx-theme"));
  const bg = await bodyBg(page);
  const st = await effectState(page);
  check(`${t.id}: stored + html data-theme`, stored === t.id && (await htmlTheme(page)) === t.id, `${stored}/${await htmlTheme(page)}`);
  check(`${t.id}: body background ${t.bg}`, bg === t.bg, bg);
  check(`${t.id}: effect ${t.fx}`, fxMatches(t.fx, st), JSON.stringify(st));
  check(`${t.id}: 0 overflow on settings`, (await overflow(page)) === 0);
}

// 5. Screenshots: homepage in 5 distinct themes.
for (const [id, shot] of [["sunny", "03-home-sunny"], ["film", "04-home-film"], ["cyberpunk", "05-home-cyberpunk"], ["sakura-pop", "06-home-sakura-pop"], ["midnight-purple", "07-home-midnight-purple"]]) {
  await page.goto(`${BASE}/settings`, { waitUntil: "networkidle" });
  await page.click(`[data-theme-id="${id}"]`);
  await page.waitForTimeout(700);
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200); // hero entrance settles
  check(`homepage renders under ${id}`, (await bodyBg(page)) === THEMES_E2E.find((t) => t.id === id).bg);
  await page.screenshot({ path: `${OUT}/${shot}.png` });
}

// 6. Persistence across reload + reset to default.
await page.goto(`${BASE}/settings`, { waitUntil: "networkidle" });
await page.click('[data-theme-id="ember"]');
await page.waitForTimeout(700);
await page.reload({ waitUntil: "networkidle" });
check("ember persists after reload", (await htmlTheme(page)) === "ember" && (await page.evaluate(() => localStorage.getItem("sdx-theme"))) === "ember");
await page.click('button:has-text("Reset to default")');
await page.waitForTimeout(700);
check("reset returns to draftparty", (await htmlTheme(page)) === "draftparty" && (await page.evaluate(() => localStorage.getItem("sdx-theme"))) === "draftparty");

// 7. Petals toggle OFF hides every decorative layer; ON restores.
await page.click('[data-theme-id="cyberpunk"]');
await page.waitForTimeout(700);
const petalsToggle = page.locator('button[aria-label="Sakura petals"]');
await petalsToggle.click();
await page.waitForTimeout(300);
await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
{
  const st = await effectState(page);
  check("petals off: no theme-effects layer, no sakura canvas", st.fxAttr === null && st.sakuraTint === null, JSON.stringify(st));
}
await page.goto(`${BASE}/settings`, { waitUntil: "networkidle" });
await page.locator('button[aria-label="Sakura petals"]').click();
await page.waitForTimeout(300);
await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
{
  const st = await effectState(page);
  check("petals on: cyberpunk grid layer returns", st.css.includes("fx-grid"), JSON.stringify(st));
}

// 8. Reduce effects (explicit) hides decorative layers.
await page.goto(`${BASE}/settings`, { waitUntil: "networkidle" });
const reduceToggle = page.locator('button[aria-label="Reduce effects"]');
await reduceToggle.click();
await page.waitForTimeout(300);
check("reduce-effects sets html attribute", (await page.evaluate(() => document.documentElement.getAttribute("data-reduce-effects"))) === "true");
await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
{
  const st = await effectState(page);
  check("reduce on: no decorative layers", st.fxAttr === null && st.sakuraTint === null, JSON.stringify(st));
}
await page.goto(`${BASE}/settings`, { waitUntil: "networkidle" });
await page.locator('button[aria-label="Reduce effects"]').click();
await page.waitForTimeout(300);
check("reduce-effects clears html attribute", (await page.evaluate(() => document.documentElement.getAttribute("data-reduce-effects"))) === null);

// 9. Other pages under a non-default theme (cyberpunk).
await page.click('[data-theme-id="cyberpunk"]');
await page.waitForTimeout(700);
for (const [route, label] of [["/dashboard", "dashboard"], ["/leaderboard", "leaderboard"]]) {
  await page.goto(`${BASE}${route}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(400);
  check(`${label} renders under cyberpunk`, (await bodyBg(page)) === "rgb(12, 23, 32)", await bodyBg(page));
  check(`${label} 0 overflow under cyberpunk`, (await overflow(page)) === 0);
  if (route === "/dashboard") await page.screenshot({ path: `${OUT}/09-dashboard-cyberpunk.png` });
}

// 10. Lobby island intact under cyberpunk (pink/green lobby keeps its look).
await page.goto(`${BASE}/room/THEME1`, { waitUntil: "networkidle" });
await page.waitForTimeout(600);
check("lobby renders under cyberpunk", await page.locator(".sdx-lobby-pg").count() >= 1);
check("lobby START DRAFT present under cyberpunk", await page.locator('button:has-text("START DRAFT")').isVisible().catch(() => false));
check("lobby room code visible under cyberpunk", (await page.textContent("body") || "").includes("THEME1"));
check("lobby 0 overflow under cyberpunk", (await overflow(page)) === 0);
await page.screenshot({ path: `${OUT}/10-lobby-cyberpunk.png` });

// 11. Mobile 390: LOOK grid is 2 columns, theme switch + homepage shot.
const ctxM = await browser.newContext({ viewport: { width: 390, height: 844 } });
await ctxM.addInitScript(seedJs);
const mob = await ctxM.newPage();
trackErrors(mob);
await mob.goto(`${BASE}/settings`, { waitUntil: "networkidle" });
await mob.waitForSelector('[data-theme-id="draftparty"]', { timeout: 10000 });
const cols = await mob.evaluate(() => getComputedStyle(document.querySelector('[data-theme-id]')?.parentElement).gridTemplateColumns.split(" ").length);
check("mobile LOOK grid is 2 columns", cols === 2, String(cols));
await mob.click('[data-theme-id="cyberpunk"]');
await mob.waitForTimeout(700);
check("mobile theme switch applies", (await htmlTheme(mob)) === "cyberpunk");
await mob.goto(`${BASE}/`, { waitUntil: "networkidle" });
await mob.waitForTimeout(1200);
check("mobile homepage 0 overflow under cyberpunk", (await overflow(mob)) === 0);
await mob.goto(`${BASE}/settings`, { waitUntil: "networkidle" });
await mob.screenshot({ path: `${OUT}/02-look-mobile.png` });
await mob.goto(`${BASE}/`, { waitUntil: "networkidle" });
await mob.waitForTimeout(1200);
await mob.screenshot({ path: `${OUT}/08-home-cyberpunk-mobile.png` });

// 12. No console/page errors anywhere.
const errs = appErrors();
check("0 console/page errors", errs.length === 0, errs.slice(0, 3).join(" | "));

await browser.close();
const failed = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`\n${results.length - failed}/${results.length} checks passed (${failed} failed)`);
if (failed > 0) process.exit(1);
