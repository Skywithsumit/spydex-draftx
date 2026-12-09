// E2E for SPYDEX DRAFTX defect 4 in SUPABASE mode — against the mock
// Supabase in scripts/mock-supabase-defect4.mjs (no live SQL, no live
// writes). Run against a Supabase-mode production build pointed at the
// mock (NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321):
//   node scripts/mock-supabase-defect4.mjs                  (one shell)
//   npm start -- -p 3106   (mock-mode build, another shell)
//   node scripts/e2e-defect-fixes-solo-supabase.mjs        (this script)
//   SDX_BASE=http://localhost:3107 node scripts/e2e-defect-fixes-solo-supabase.mjs
//
// Defect (docs/live-tests.md, Test 2, 2026-12-08): on the live site the
// solo award landed (XP 50 -> 125, Level 1 -> Level 2) but no level-up
// modal appeared. The page trusted a second fetchPlayerXp read for the
// "after" total, and a stale/null read silently made after === before.
// The mock reproduces that stale read: after a successful award RPC, the
// NEXT player_statistics read returns the pre-award value once.
//
// Legs (desktop 1440, 0px horizontal overflow, 0 console errors
// excluding the known sandbox-only Supabase wss tunnel error):
//   A. Stale read (staleBudget=1), logged-in user at 75 XP, High-score
//      draft (+25 -> 100): modal "Level 2 reached" MUST appear — this
//      FAILS on the unfixed code (after === before === 75) and PASSES
//      with the fix (after = max(stale 75, before + 25) = 100).
//   B. Fresh read (staleBudget=0), same setup: modal MUST appear — the
//      fix must not change the normal fresh-read path.
//   C. Guest (anonymous) plays a full draft: NO modal, no "+XP earned",
//      guest copy; the mock also rejects the RPC for guests.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3106";
const MOCK = process.env.MOCK_SB_URL || "http://localhost:54321";
const OUT = path.resolve("docs/live-preview/defect-fixes");
fs.mkdirSync(OUT, { recursive: true });

const USER_ID = "11111111-1111-4111-8111-111111111111";
const GUEST_ID = "22222222-2222-4222-8222-222222222222";

function sessionSeed(userId, token, username, isAnonymous) {
  const user = {
    id: userId, email: isAnonymous ? "" : "mockdrafter@sdx.gg", aud: "authenticated",
    role: "authenticated", created_at: "2026-12-01T10:00:00.000Z",
    user_metadata: { username }, app_metadata: { provider: isAnonymous ? "anonymous" : "email", providers: [isAnonymous ? "anonymous" : "email"] },
    ...(isAnonymous ? { is_anonymous: true } : {}),
  };
  const session = {
    access_token: token, refresh_token: token, token_type: "bearer",
    expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400, user,
  };
  // supabase-js storage key: sb-<hostname-first-label>-auth-token.
  return `(() => { localStorage.setItem("sb-localhost-auth-token", JSON.stringify(${JSON.stringify(session)})); })();`;
}
const seedLoggedIn = sessionSeed(USER_ID, "mock-logged-in-token", "MockDrafter", false);
const seedGuest = sessionSeed(GUEST_ID, "mock-guest-token", "Guest-mock", true);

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
    if (/wss:\/\//.test(m.text()) || /WebSocket.*supabase/i.test(m.text())) { wssTunnel.push(`${tag}: ${m.text()}`); return; }
    errors.push(`${tag} console error: ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`${tag} pageerror: ${e.message}`));
}
async function overflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}
async function resetMock(xp, staleBudget) {
  const r = await fetch(`${MOCK}/__mock__/reset`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ xp, staleBudget }),
  });
  if (!r.ok) throw new Error(`mock reset failed: ${r.status}`);
}
async function mockState() {
  return (await fetch(`${MOCK}/__mock__/state`)).json();
}
async function playFullDraft(page) {
  await page.getByRole("button", { name: "Start game" }).click();
  await page.getByText("Role 1 of 6").waitFor({ timeout: 10000 });
  for (let i = 0; i < 6; i++) {
    await page.locator('button[aria-label^="Pick "]').first().click();
    if (i < 5) await page.getByText(`Role ${i + 2} of 6`).waitFor({ timeout: 10000 });
  }
}

const browser = await chromium.launch({ executablePath: exe });

// ---------- Leg A: stale after-read, logged-in, 75 -> 100 XP ----------
{
  await resetMock(75, 1);
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedLoggedIn);
  const page = await ctx.newPage();
  watch(page, "sb-stale");
  await page.goto(`${BASE}/solo-role-draft?theme=anti-heroes`, { waitUntil: "networkidle" });
  check("sb-stale: app is in Supabase mode (● Live badge)", await page.getByText("● Live").count() > 0);
  await page.getByText("MockDrafter").first().waitFor({ timeout: 10000 }).catch(() => {});
  check("sb-stale: logged-in user recognised (MockDrafter in navbar)", await page.getByText("MockDrafter").count() > 0);
  await playFullDraft(page);
  await page.getByText("YOUR SCORE").waitFor({ timeout: 10000 });
  check("sb-stale: High-score result shows YOUR SCORE", true);
  // The award is async (fetch + RPC + fetch round trips) — wait for the
  // "+25 XP earned" confirmation instead of racing it.
  await page.getByText("+25 XP earned").waitFor({ timeout: 10000 }).catch(() => {});
  check("sb-stale: +25 XP earned message shows (RPC succeeded)", await page.getByText("+25 XP earned").count() > 0);
  const modal = page.getByRole("dialog", { name: "Level 2 reached" });
  await modal.waitFor({ timeout: 10000 }).catch(() => {});
  check("sb-stale: level-up modal appears DESPITE the stale after-read (75 -> 100 XP)", (await modal.count()) > 0);
  if ((await modal.count()) > 0) {
    check("sb-stale: modal says LEVEL UP! Level 2", (await page.getByText("LEVEL UP!").count()) > 0 && (await page.getByText("Level 2", { exact: true }).count()) > 0);
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT, "solo-levelup-modal-supabase-desktop.png") });
    check("sb-stale: no horizontal overflow with modal open", (await overflow(page)) === 0, `${await overflow(page)}px`);
    await page.getByRole("button", { name: "Keep playing" }).click();
    await modal.waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
    check("sb-stale: closing the modal dismisses it", (await page.getByRole("dialog").count()) === 0);
  }
  check("sb-stale: result UI preserved after modal close", await page.getByText("YOUR SCORE").count() > 0);
  const state = await mockState();
  check("sb-stale: mock recorded the award (XP 75 -> 100)", state.xpByUser[USER_ID] === 100, `xp=${state.xpByUser[USER_ID]}`);
  await ctx.close();
}

// ---------- Leg B: fresh after-read, logged-in, 75 -> 100 XP ----------
{
  await resetMock(75, 0);
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedLoggedIn);
  const page = await ctx.newPage();
  watch(page, "sb-fresh");
  await page.goto(`${BASE}/solo-role-draft?theme=anti-heroes`, { waitUntil: "networkidle" });
  await page.getByText("MockDrafter").first().waitFor({ timeout: 10000 }).catch(() => {});
  await playFullDraft(page);
  await page.getByText("YOUR SCORE").waitFor({ timeout: 10000 });
  await page.getByText("+25 XP earned").waitFor({ timeout: 10000 }).catch(() => {});
  check("sb-fresh: +25 XP earned message shows", await page.getByText("+25 XP earned").count() > 0);
  const modal = page.getByRole("dialog", { name: "Level 2 reached" });
  await modal.waitFor({ timeout: 10000 }).catch(() => {});
  check("sb-fresh: level-up modal appears on a fresh after-read (75 -> 100 XP)", (await modal.count()) > 0);
  if ((await modal.count()) > 0) {
    await page.getByRole("button", { name: "Keep playing" }).click();
    await modal.waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
  }
  check("sb-fresh: no horizontal overflow on result", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await ctx.close();
}

// ---------- Leg C: guest in Supabase mode — no modal, no XP ----------
{
  await resetMock(75, 1);
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedGuest);
  const page = await ctx.newPage();
  watch(page, "sb-guest");
  await page.goto(`${BASE}/solo-role-draft?theme=anti-heroes`, { waitUntil: "networkidle" });
  await playFullDraft(page);
  await page.getByText("YOUR SCORE").waitFor({ timeout: 10000 });
  check("sb-guest: result shows for guest", true);
  await page.waitForTimeout(2500);
  check("sb-guest: no level-up modal for guests", (await page.getByRole("dialog").count()) === 0);
  check("sb-guest: no '+XP earned' message for guests", (await page.getByText(/XP earned/).count()) === 0);
  check("sb-guest: guest copy explains no saved XP", await page.getByText(/guests play for fun only/).count() > 0);
  const state = await mockState();
  check("sb-guest: mock recorded no award for the guest", state.awardedDrafts.length === 0);
  await ctx.close();
}

await browser.close();
const fails = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`\n${results.length - fails} passed, ${fails} failed`);
if (wssTunnel.length) console.log("known sandbox-only Supabase wss tunnel noise (excluded):\n" + wssTunnel.join("\n"));
if (errors.length) console.log("console/page errors:\n" + errors.join("\n"));
process.exit(fails || errors.length ? 1 : 0);
