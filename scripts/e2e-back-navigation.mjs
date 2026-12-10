// E2E for defect #11 (back navigation) — run against the LOCAL-mode production build:
//   SDX_BASE=http://localhost:3100 node scripts/e2e-back-navigation.mjs
// Verifies, in a real browser, that browser Back and the in-app Back
// controls work smoothly everywhere:
//   - auth-guard redirects (/create, /dashboard) use replace, so Back
//     from /login goes to the page before the guarded one — never a
//     bounce loop that leaves the user stuck on /login;
//   - the sign-in modal pushes a same-URL history entry, so browser Back
//     closes the modal and stays on the page behind it; the modal's own
//     Back / X / backdrop / Escape unwind that entry, so a later Back
//     goes to the previous page;
//   - sign-in / sign-up / guest landings use replace, so Back from home
//     after signing in goes to the previous page, never to a /login or
//     /signup page that bounces straight back home;
//   - room -> battle -> Back lands on the room, dashboard -> settings ->
//     Back and games -> role-draft -> Back land where they came from.
// The modal still opens ONLY on PLAY / menu PLAY / Log in, never
// automatically, and closes onto the home page behind it.
import { chromium } from "playwright-core";

const BASE = process.env.SDX_BASE || "http://localhost:3100";
const SHELL = `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;

const user = { id: "demo-user", username: "DemoDrafter", email: "demo@sdx.gg", password: "demo123", avatarColor: "#8B5CF6", createdAt: "2026-12-01T10:00:00.000Z" };
const seedGuest = `(() => { localStorage.clear(); })();`;
const seedUser = `(() => {
  localStorage.setItem("sdx_users", JSON.stringify([${JSON.stringify(user)}]));
  localStorage.setItem("sdx_session", JSON.stringify(${JSON.stringify(user)}));
  localStorage.setItem("sdx_rooms", "[]");
  localStorage.setItem("sdx_battles", "[]");
  localStorage.setItem("sdx_votes", "[]");
})();`;
// Account exists, no session — /login shows the sign-in form.
const seedUserNoSession = `(() => {
  localStorage.setItem("sdx_users", JSON.stringify([${JSON.stringify(user)}]));
  localStorage.setItem("sdx_rooms", "[]");
  localStorage.setItem("sdx_battles", "[]");
  localStorage.setItem("sdx_votes", "[]");
})();`;
const room = {
  code: "BACK01", name: "Back Test Room", hostId: "demo-user", hostName: "DemoDrafter",
  mode: "draft", universe: "all", teamSize: 1, rounds: 1, timerSec: 60, playerLimit: 2,
  budget: null, isPublic: true, status: "lobby",
  players: [{ id: "demo-user", name: "DemoDrafter" }], draft: null, auction: null,
  createdAt: "2026-12-08T10:00:00.000Z",
};
const battle = {
  id: "back-battle-1", roomCode: "BACK01", mode: "draft", createdAt: "2026-12-08T10:00:00.000Z",
  teamA: { name: "DemoDrafter", playerIds: ["demo-user"], characterIds: ["goku-ui"] },
  teamB: { name: "Rival", playerIds: ["bot-1"], characterIds: ["saitama"] },
  winner: "A", aPoints: 3, bPoints: 1, mvp: "goku-ui", seed: "back1",
  rounds: [{ round: 1, text: "Goku wins the round." }], explanation: "Test battle.",
};
const seedRoomBattle = seedUser.replace(`localStorage.setItem("sdx_rooms", "[]");`,
  `localStorage.setItem("sdx_rooms", JSON.stringify([${JSON.stringify(room)}]));`)
  .replace(`localStorage.setItem("sdx_battles", "[]");`,
  `localStorage.setItem("sdx_battles", JSON.stringify([${JSON.stringify(battle)}]));`);

const browser = await chromium.launch({ executablePath: SHELL, headless: true });
const results = [];
const rec = (flow, ok, detail) => { results.push({ flow, ok, detail }); console.log(`${ok ? "PASS" : "FAIL"}  ${flow} — ${detail}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function modalVisible(page) {
  return page.locator('[role="dialog"][aria-label="Sign in or sign up"]').isVisible().catch(() => false);
}
async function bodyHas(page, text) {
  return (await page.locator("body").innerText()).includes(text);
}
async function openModal(page) {
  await page.getByTestId("nav-login").click();
  await sleep(600);
  return modalVisible(page);
}

// B1: guest home -> Draft (/create guard) -> /login -> browser Back -> home, not stuck on /login
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.addInitScript(seedGuest);
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.getByRole("link", { name: /^Draft$/ }).first().click();
  await page.waitForURL("**/login", { timeout: 8000 }).catch(() => {});
  await page.goBack();
  await sleep(1200);
  const ok = page.url().endsWith("/") && !(await bodyHas(page, "SIGN IN OR SIGN UP"));
  rec("B1 guest create->login->back lands home", ok, `after back: ${page.url()}`);
  await ctx.close();
}
// B2: guest home -> Dashboard (guard) -> /login -> browser Back -> home, not stuck on /login
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.addInitScript(seedGuest);
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" });
  await sleep(1200);
  const atLogin = page.url().includes("/login");
  await page.goBack();
  await sleep(1200);
  const ok = atLogin && page.url().endsWith("/") && !(await bodyHas(page, "SIGN IN OR SIGN UP"));
  rec("B2 guest dashboard->login->back lands home", ok, `after back: ${page.url()} (was at /login: ${atLogin})`);
  await ctx.close();
}
// B3: sign-in modal open -> browser Back closes the modal, stays on home
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.addInitScript(seedGuest);
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.goto(`${BASE}/characters`, { waitUntil: "networkidle" });
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  const opened = await openModal(page);
  await page.goBack();
  await sleep(900);
  const ok = opened && page.url().endsWith("/") && !(await modalVisible(page)) && (await bodyHas(page, "Choose Your Battle"));
  rec("B3 modal open -> browser back closes modal, stays home", ok, `after back: ${page.url()} modalOpen=${await modalVisible(page)}`);
  await ctx.close();
}
// B4: modal "Back" button closes it AND unwinds its history entry — a later browser Back goes to the previous page
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.addInitScript(seedGuest);
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.goto(`${BASE}/characters`, { waitUntil: "networkidle" });
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  const opened = await openModal(page);
  await page.locator('[role="dialog"] button[aria-label="Back to home"]').click();
  await sleep(900);
  const closedOnHome = page.url().endsWith("/") && !(await modalVisible(page));
  await page.goBack();
  await sleep(900);
  const ok = opened && closedOnHome && page.url().includes("/characters");
  rec("B4 modal Back button unwinds entry; next back goes to previous page", ok, `after modal Back: home=${closedOnHome}; after browser back: ${page.url()}`);
  await ctx.close();
}
// B5: modal Escape closes it AND unwinds its history entry
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.addInitScript(seedGuest);
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.goto(`${BASE}/characters`, { waitUntil: "networkidle" });
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  const opened = await openModal(page);
  await page.keyboard.press("Escape");
  await sleep(900);
  const closedOnHome = page.url().endsWith("/") && !(await modalVisible(page));
  await page.goBack();
  await sleep(900);
  const ok = opened && closedOnHome && page.url().includes("/characters");
  rec("B5 modal Escape unwinds entry; next back goes to previous page", ok, `after browser back: ${page.url()}`);
  await ctx.close();
}
// B6: PLAY tile -> modal -> Continue as Guest -> home -> browser Back goes to the previous page
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.addInitScript(seedGuest);
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.goto(`${BASE}/characters`, { waitUntil: "networkidle" });
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.locator('[data-mode-tile="play-online"]').click();
  await sleep(600);
  const opened = await modalVisible(page);
  await page.getByRole("button", { name: "Continue as Guest" }).click();
  await sleep(1200);
  const landedHome = page.url().endsWith("/") && !(await modalVisible(page));
  await page.goBack();
  await sleep(1200);
  const ok = opened && landedHome && page.url().includes("/characters");
  rec("B6 PLAY modal guest sign-in -> home -> back goes to previous page", ok, `after back: ${page.url()} (landed home: ${landedHome})`);
  await ctx.close();
}
// B7: /login email sign-in -> home -> browser Back goes to the previous page
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.addInitScript(seedUserNoSession);
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.goto(`${BASE}/characters`, { waitUntil: "networkidle" });
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await sleep(800);
  await page.getByPlaceholder("you@example.com").fill("demo@sdx.gg");
  await page.getByPlaceholder("Your password").fill("demo123");
  await page.getByRole("button", { name: /^LOG IN$/ }).click();
  await page.waitForURL(BASE + "/", { timeout: 8000 }).catch(() => {});
  await sleep(500);
  const landedHome = page.url().endsWith("/");
  await page.goBack();
  await sleep(1200);
  const ok = landedHome && page.url().includes("/characters");
  rec("B7 login-page sign-in -> home -> back goes to previous page", ok, `after back: ${page.url()} (landed home: ${landedHome})`);
  await ctx.close();
}
// B8: /signup sign-up -> home -> browser Back goes to the previous page
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.addInitScript(seedGuest);
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.goto(`${BASE}/characters`, { waitUntil: "networkidle" });
  await page.goto(`${BASE}/signup`, { waitUntil: "networkidle" });
  await sleep(800);
  await page.getByPlaceholder("e.g. ShadowDrafter").fill("BackTester");
  await page.getByPlaceholder("you@example.com").fill("backtest@sdx.gg");
  await page.getByPlaceholder("At least 6 characters").fill("backtest123");
  await page.getByRole("button", { name: /^SIGN UP$/ }).click();
  await page.waitForURL(BASE + "/", { timeout: 8000 }).catch(() => {});
  await sleep(500);
  const landedHome = page.url().endsWith("/");
  await page.goBack();
  await sleep(1200);
  const ok = landedHome && page.url().includes("/characters");
  rec("B8 signup -> home -> back goes to previous page", ok, `after back: ${page.url()} (landed home: ${landedHome})`);
  await ctx.close();
}
// B9: room -> battle -> browser Back lands on the room, rendering
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.addInitScript(seedRoomBattle);
  await page.goto(`${BASE}/room/BACK01`, { waitUntil: "networkidle" });
  await sleep(800);
  const roomOk = await bodyHas(page, "Back Test Room");
  await page.goto(`${BASE}/battle/back-battle-1`, { waitUntil: "networkidle" });
  await sleep(1500);
  await page.goBack();
  await sleep(1200);
  const ok = roomOk && page.url().includes("/room/BACK01") && (await bodyHas(page, "Back Test Room"));
  rec("B9 room->battle->back lands on room", ok, `after back: ${page.url()} (room rendered before: ${roomOk})`);
  await ctx.close();
}
// B10: signed-in dashboard -> settings -> browser Back lands on dashboard
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.addInitScript(seedUser);
  await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" });
  await sleep(800);
  await page.goto(`${BASE}/settings`, { waitUntil: "networkidle" });
  await sleep(500);
  await page.goBack();
  await sleep(800);
  rec("B10 dashboard->settings->back", page.url().includes("/dashboard"), `after back: ${page.url()}`);
  await ctx.close();
}
// B11: games -> role-draft -> browser Back lands on games
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.addInitScript(seedUser);
  await page.goto(`${BASE}/games`, { waitUntil: "networkidle" });
  await page.goto(`${BASE}/games/role-draft`, { waitUntil: "networkidle" });
  await sleep(500);
  await page.goBack();
  await sleep(800);
  rec("B11 games->role-draft->back", page.url().endsWith("/games"), `after back: ${page.url()}`);
  await ctx.close();
}
// B12: fresh tab on /login -> "Back to home" link lands on home (works with no history entry)
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.addInitScript(seedGuest);
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await sleep(500);
  await page.getByRole("link", { name: "Back to home" }).click();
  await page.waitForURL(BASE + "/", { timeout: 8000 }).catch(() => {});
  await sleep(400);
  rec("B12 fresh-tab login Back-to-home link lands on home", page.url().endsWith("/") && (await bodyHas(page, "Choose Your Battle")), `after click: ${page.url()}`);
  await ctx.close();
}
await browser.close();
const fails = results.filter((r) => !r.ok);
console.log(`\nBack navigation: ${results.length - fails.length}/${results.length} pass`);
process.exit(fails.length ? 1 : 0);
