// E2E for SPYDEX DRAFTX defect 4 — the solo-path level-up modal.
// Run against the LOCAL-mode production build:
//   mv .env.local .env.local.keep-solo && npm run build && npm start -- -p 3106   (one shell)
//   node scripts/e2e-defect-fixes-solo.mjs                                          (another)
//   mv .env.local.keep-solo .env.local && npm run build   (restore Supabase mode)
//   (kill the prod server by PID before rebuilding — never pkill -f "next start")
//
// Defect (docs/live-tests.md, 2026-12-08 22:00-22:35 IST, Test 2): Solo Role
// Draft XP works (+25/draft, Boss win +75, Level 1 -> Level 2) but NO
// level-up modal ever appeared on the solo path, while the modal DOES fire
// after auction battles. This script reproduces the live-test sequence in
// local mode and asserts the modal appears with the correct new level.
//
// Legs (desktop 1440 + mobile 390, 0px horizontal overflow, 0 console
// errors excluding the known sandbox-only Supabase wss tunnel error):
//   1. Logged-in user at 75 XP plays a High-score draft (+25 -> 100):
//      modal "Level 2 reached" must appear over the preserved result UI;
//      closing it keeps the result (TOTAL SCORE / team) visible.
//   2. Same user plays again (+25 -> 125, no boundary crossed): NO modal
//      (negative control — the modal fires only on a level crossing).
//   3. Logged-in user at 75 XP plays Beat the Boss (+25 or +75 -> Level 2):
//      modal must appear with Level 2 either way.
//   4. Guest plays a full draft: NO modal, no "+XP earned", guest copy.
//   5. Mobile: logged-in user at 75 XP plays a draft -> modal appears.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3106";
const OUT = path.resolve("docs/live-preview/defect-fixes");
fs.mkdirSync(OUT, { recursive: true });

const USER_ID = "defect4-user";
const user = { id: USER_ID, username: "Defect4Drafter", email: "defect4@sdx.gg", password: "demo123", avatarColor: "#8B5CF6", createdAt: "2026-12-01T10:00:00.000Z" };
// 75 XP from three real +25 solo attempts (ids distinct from any new draft).
const attempts75 = [1, 2, 3].map((n) => ({
  draftId: `seed-rd-${n}`, userId: USER_ID, xp: 25, won: false, score: 500 + n,
  at: "2026-12-08T10:00:00.000Z",
}));
const seedLoggedIn75 = `(() => {
  localStorage.setItem("sdx_users", JSON.stringify([${JSON.stringify(user)}]));
  localStorage.setItem("sdx_session", JSON.stringify(${JSON.stringify(user)}));
  localStorage.setItem("sdx_role_drafts", JSON.stringify(${JSON.stringify(attempts75)}));
  localStorage.setItem("sdx_rooms", "[]");
  localStorage.setItem("sdx_battles", "[]");
  localStorage.setItem("sdx_votes", "[]");
})();`;

const guest = { id: "guest-defect4", username: "Guest-4242", email: "", password: "", avatarColor: "#8B5CF6", createdAt: "2026-12-01T10:00:00.000Z", isGuest: true };
const seedGuest = `(() => {
  localStorage.setItem("sdx_users", JSON.stringify([${JSON.stringify(guest)}]));
  localStorage.setItem("sdx_session", JSON.stringify(${JSON.stringify(guest)}));
  localStorage.setItem("sdx_role_drafts", "[]");
  localStorage.setItem("sdx_rooms", "[]");
  localStorage.setItem("sdx_battles", "[]");
  localStorage.setItem("sdx_votes", "[]");
})();`;

const exe = process.env.CHROMIUM_EXE || `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;
const results = [];
const errors = [];
const wssTunnel = [];
function check(name, cond, extra = "") {
  results.push(`${cond ? "PASS" : "FAIL"} ${name}${extra ? ` — ${extra}` : ""}`);
  console.log(results[results.length - 1]);
}
function watch(page, tag) {
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    // Known sandbox-only noise: the sandbox blocks the Supabase Realtime
    // wss tunnel. Not an app error — recorded separately, not a failure.
    if (/wss:\/\//.test(m.text()) || /WebSocket.*supabase/i.test(m.text())) { wssTunnel.push(`${tag}: ${m.text()}`); return; }
    errors.push(`${tag} console error: ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`${tag} pageerror: ${e.message}`));
}
async function overflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}
async function playFullDraft(page) {
  // On Step 4 (?theme=anti-heroes lands there): start and pick all 6 roles.
  await page.getByRole("button", { name: "Start game" }).click();
  await page.getByText("Role 1 of 6").waitFor({ timeout: 10000 });
  for (let i = 0; i < 6; i++) {
    await page.locator('button[aria-label^="Pick "]').first().click();
    if (i < 5) await page.getByText(`Role ${i + 2} of 6`).waitFor({ timeout: 10000 });
  }
}
async function noModal(page) {
  await page.waitForTimeout(2500);
  return (await page.getByRole("dialog").count()) === 0;
}

const browser = await chromium.launch({ executablePath: exe });

// ---------- Leg 1+2: desktop, High-score draft to Level 2, then a no-crossing draft ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedLoggedIn75);
  const page = await ctx.newPage();
  watch(page, "desktop");
  await page.goto(`${BASE}/solo-role-draft?theme=anti-heroes`, { waitUntil: "networkidle" });
  check("desktop: Step 4 loads (?theme=anti-heroes)", await page.getByText("Step 4 — Ready?").count() > 0);
  await playFullDraft(page);
  await page.getByText("YOUR SCORE").waitFor({ timeout: 10000 });
  check("desktop L1: High-score result shows YOUR SCORE", true);
  await page.getByText("+25 XP earned").waitFor({ timeout: 10000 }).catch(() => {});
  check("desktop L1: +25 XP earned message shows", await page.getByText("+25 XP earned").count() > 0);
  const modal = page.getByRole("dialog", { name: "Level 2 reached" });
  await modal.waitFor({ timeout: 10000 }).catch(() => {});
  check("desktop L1: level-up modal appears on crossing 75 -> 100 XP", (await modal.count()) > 0);
  if ((await modal.count()) > 0) {
    check("desktop L1: modal says LEVEL UP! Level 2", (await page.getByText("LEVEL UP!").count()) > 0 && (await page.getByText("Level 2", { exact: true }).count()) > 0);
    await page.waitForTimeout(600); // let the spring entrance settle
    await page.screenshot({ path: path.join(OUT, "solo-levelup-modal-desktop.png") });
    check("desktop L1: no horizontal overflow with modal open", (await overflow(page)) === 0, `${await overflow(page)}px`);
    await page.getByRole("button", { name: "Keep playing" }).click();
    await modal.waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
    check("desktop L1: closing the modal dismisses it", (await page.getByRole("dialog").count()) === 0);
  }
  check("desktop L1: result UI preserved after modal close (YOUR SCORE + team)", await page.getByText("YOUR SCORE").count() > 0 && await page.getByText(/Team score:|Role 1 ×3/).count() > 0);
  check("desktop L1: no horizontal overflow on result", (await overflow(page)) === 0, `${await overflow(page)}px`);

  // Negative control: Draft again (+25 -> 125, no boundary) must NOT show a modal.
  await page.getByRole("button", { name: "Draft again" }).click();
  await page.getByText("Role 1 of 6").waitFor({ timeout: 10000 });
  for (let i = 0; i < 6; i++) {
    await page.locator('button[aria-label^="Pick "]').first().click();
    if (i < 5) await page.getByText(`Role ${i + 2} of 6`).waitFor({ timeout: 10000 });
  }
  await page.getByText("YOUR SCORE").waitFor({ timeout: 10000 });
  check("desktop L2: second draft result shows", true);
  check("desktop L2: no modal when no level is crossed (100 -> 125 XP)", await noModal(page));
  await page.getByText("+25 XP earned").waitFor({ timeout: 10000 }).catch(() => {});
  check("desktop L2: +25 XP earned message shows on second draft", await page.getByText("+25 XP earned").count() > 0);
  await ctx.close();
}

// ---------- Leg 3: desktop, Beat the Boss from 75 XP -> Level 2 either way ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedLoggedIn75);
  const page = await ctx.newPage();
  watch(page, "desktop-boss");
  await page.goto(`${BASE}/solo-role-draft?theme=anti-heroes`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Beat the Boss/ }).click();
  check("desktop L3: Beat the Boss goal selectable (boss line shows)", await page.getByText(/Boss: /).count() > 0);
  await playFullDraft(page);
  await page.getByText(/YOU BEAT THE BOSS|THE BOSS WON/).waitFor({ timeout: 10000 });
  const bossWon = (await page.getByText("YOU BEAT THE BOSS").count()) > 0;
  check(`desktop L3: boss result shows (${bossWon ? "boss beaten, +75 XP" : "boss won, +25 XP"})`, true);
  await page.getByText(bossWon ? "+75 XP earned" : "+25 XP earned").waitFor({ timeout: 10000 }).catch(() => {});
  check(`desktop L3: ${bossWon ? "+75" : "+25"} XP earned message shows`, await page.getByText(bossWon ? "+75 XP earned" : "+25 XP earned").count() > 0);
  const modal = page.getByRole("dialog", { name: "Level 2 reached" });
  await modal.waitFor({ timeout: 10000 }).catch(() => {});
  check("desktop L3: level-up modal appears on boss draft crossing (75 -> 100/150 XP)", (await modal.count()) > 0);
  if ((await modal.count()) > 0) {
    check("desktop L3: modal shows the correct new level (Level 2)", (await page.getByText("Level 2", { exact: true }).count()) > 0);
    await page.getByRole("button", { name: "Keep playing" }).click();
    await modal.waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
  }
  check("desktop L3: no horizontal overflow on boss result", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await ctx.close();
}

// ---------- Leg 4: guest plays a full draft — no modal, no XP ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedGuest);
  const page = await ctx.newPage();
  watch(page, "guest");
  await page.goto(`${BASE}/solo-role-draft?theme=anti-heroes`, { waitUntil: "networkidle" });
  await playFullDraft(page);
  await page.getByText("YOUR SCORE").waitFor({ timeout: 10000 });
  check("guest: result shows for guest", true);
  check("guest: no level-up modal for guests", await noModal(page));
  check("guest: no '+XP earned' message for guests", (await page.getByText(/XP earned/).count()) === 0);
  check("guest: guest copy explains no saved XP", await page.getByText(/guests play for fun only/).count() > 0);
  check("guest: no horizontal overflow on result", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await ctx.close();
}

// ---------- Leg 5: mobile, High-score draft to Level 2 ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(seedLoggedIn75);
  const page = await ctx.newPage();
  watch(page, "mobile");
  await page.goto(`${BASE}/solo-role-draft?theme=anti-heroes`, { waitUntil: "networkidle" });
  check("mobile: Step 4 loads", await page.getByText("Step 4 — Ready?").count() > 0);
  check("mobile: no horizontal overflow on Step 4", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await playFullDraft(page);
  await page.getByText("YOUR SCORE").waitFor({ timeout: 10000 });
  const modal = page.getByRole("dialog", { name: "Level 2 reached" });
  await modal.waitFor({ timeout: 10000 }).catch(() => {});
  check("mobile: level-up modal appears on crossing 75 -> 100 XP", (await modal.count()) > 0);
  if ((await modal.count()) > 0) {
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT, "solo-levelup-modal-mobile.png") });
    await page.getByRole("button", { name: "Keep playing" }).click();
    await modal.waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
    check("mobile: closing the modal dismisses it", (await page.getByRole("dialog").count()) === 0);
  }
  check("mobile: no horizontal overflow on result", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await ctx.close();
}

await browser.close();
const fails = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`\n${results.length - fails} passed, ${fails} failed`);
if (wssTunnel.length) console.log("known sandbox-only Supabase wss tunnel noise (excluded):\n" + wssTunnel.join("\n"));
if (errors.length) console.log("console/page errors:\n" + errors.join("\n"));
process.exit(fails || errors.length ? 1 : 0);
