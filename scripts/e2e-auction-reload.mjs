// E2E: defect 1 (reload 0/0) + defect 2 (synergy) — fresh load of a
// COMPLETED auction room, run against the LOCAL-mode production build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3100
//   SDX_BASE=http://localhost:3100 node scripts/e2e-auction-reload.mjs
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
//
// Defect 1 (live, room S5T6NX): a fresh load of a completed room showed
// "Power Scaling — Team A 0 vs Team B 0 · DRAW" instead of the true
// scores, because the result was a stale useMemo fed by an auction state
// mapped with empty players. The fix recomputes inline every render and
// prefers the server-persisted result when present. This test loads a
// completed room in a FRESH browser context (never loaded before) and
// asserts the true scores — it would have failed on the old memo if the
// roster/state arrived late, and it guards the fix against regression.
// Defect 2: the Complete panel must show the §20 universe-only synergy
// (5/10–3/10 here), matching the battle page footer — not the keyword
//-boosted teamSynergy (6/10–4/10).
//
// Expected §20 values for the seeded teams, computed with tsx from
// src/lib/auction-result (computeAuctionResult): Team A 90.6 vs Team B
// 84.6, winner A, MVP Beerus, best value Sukuna; synergy 5 (Team A,
// maxSame 2: Dragon Ball x2 / Jujutsu Kaisen x2) and 3 (Team B,
// maxSame 1).
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3100";
const OUT = path.resolve("docs/live-preview/auction-verification");
fs.mkdirSync(OUT, { recursive: true });

const exe = process.env.CHROMIUM_EXE || `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;
const results = [];
const errors = [];
function check(name, cond, extra = "") {
  results.push({ name, ok: !!cond, extra });
  console.log(`  ${cond ? "PASS" : "FAIL"} ${name} ${extra}`);
}

const user = { id: "demo-user", username: "DemoDrafter", email: "demo@sdx.gg", password: "demo123", avatarColor: "#8B5CF6", createdAt: "2026-12-01T10:00:00.000Z" };
const bot1 = { id: "bot-1", name: "KiraBot", isBot: true };
const POOL = ["beerus", "goku-ui", "gojo", "saitama", "sukuna", "naruto-kcm", "luffy-gear5", "ichigo-bankai", "goku-base"];

// Seeded auction-COMPLETE room: 9 lots, 5 wins user ($15 spent, $5 left),
// 4 wins bot ($11 spent, $9 left), ready to battle. Same shape as
// e2e-auction.mjs Part 4 (AUCT03).
const doneRoom = {
  code: "AUCT03", name: "Auction Done Test Room", hostId: "demo-user", hostName: "DemoDrafter",
  mode: "auction", universe: "all", teamSize: 5, rounds: 5, timerSec: 60, playerLimit: 2,
  budget: null, isPublic: true, status: "lobby",
  players: [{ id: "demo-user", name: "DemoDrafter" }, bot1],
  draft: null,
  auction: {
    players: ["demo-user", "bot-1"], pool: POOL, poolSize: 9, index: 9, status: "done", current: null,
    endsAt: 0, highBid: null, bids: [],
    balances: { "demo-user": 5, "bot-1": 9 },
    wins: { "demo-user": ["beerus", "goku-ui", "gojo", "saitama", "sukuna"], "bot-1": ["naruto-kcm", "luffy-gear5", "ichigo-bankai", "goku-base"] },
    unsold: [],
    history: POOL.map((id, i) => ({ characterId: id, winnerId: i < 5 ? "demo-user" : "bot-1", amount: i < 5 ? [5, 4, 3, 2, 1][i] : [4, 3, 2, 2][i - 5] })),
    startedAt: 0, turnPlayerId: null, openingPlayerId: "demo-user", version: 9,
  },
  createdAt: "2026-12-08T10:00:00.000Z",
};
const seed = `(() => {
  localStorage.setItem("sdx_users", JSON.stringify([${JSON.stringify(user)}]));
  localStorage.setItem("sdx_session", JSON.stringify(${JSON.stringify(user)}));
  localStorage.setItem("sdx_rooms", JSON.stringify([${JSON.stringify(doneRoom)}]));
  localStorage.setItem("sdx_battles", "[]");
  localStorage.setItem("sdx_votes", "[]");
})();`;

const browser = await chromium.launch({ executablePath: exe });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await ctx.addInitScript(seed);
const page = await ctx.newPage();
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => { if (m.type() === "error") errors.push(`console error: ${m.text()}`); });

// Fresh load (this context has never opened the room): the Complete
// screen must show the TRUE §20 scores, not 0/0.
await page.goto(`${BASE}/room/AUCT03`, { waitUntil: "networkidle" });
await page.getByText("Auction Complete — Team Power Analysis").waitFor({ timeout: 10000 });
const body = await page.textContent("body") || "";
check("reload: fresh load shows the true Power Scaling scores (90.6 vs 84.6)", body.includes("Team A 90.6 vs Team B 84.6"), (body.match(/Power Scaling — Team A [0-9.]+ vs Team B [0-9.]+/) || ["no match"])[0]);
check("reload: no 0/0 DRAW on a fresh load", !body.includes("Team A 0 vs Team B 0") && !body.includes("DRAW — equal scores"));
check("reload: winner shown is Team A (not a draw)", body.includes("Team A wins"));
check("reload: Complete panel synergy is the §20 value (5/10 and 3/10)", body.includes("Synergy 5/10") && body.includes("Synergy 3/10"), "see panel");
check("reload: no keyword-boosted synergy (6/10, 4/10) on the Complete panel", !body.includes("Synergy 6/10") && !body.includes("Synergy 4/10"));
check("reload: both teams show their spend ($15 / $11)", body.includes("$15") && body.includes("$11"));

// A second fresh load (new context, same seed) must show the same scores.
const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await ctx2.addInitScript(seed);
const page2 = await ctx2.newPage();
await page2.goto(`${BASE}/room/AUCT03`, { waitUntil: "networkidle" });
await page2.getByText("Auction Complete — Team Power Analysis").waitFor({ timeout: 10000 });
const body2 = await page2.textContent("body") || "";
check("reload: second fresh load still shows 90.6 vs 84.6", body2.includes("Team A 90.6 vs Team B 84.6"));
await ctx2.close();

// RUN BATTLE SIMULATION after the fresh load must record the TRUE
// result (no result-mismatch) and land on the battle page.
await page.getByRole("button", { name: "RUN BATTLE SIMULATION" }).click();
await Promise.race([
  page.waitForURL(/\/battle\//, { timeout: 10000 }),
  page.getByText("LEVEL UP!").waitFor({ timeout: 10000 }),
]);
if (await page.getByText("LEVEL UP!").count()) {
  await page.getByRole("button", { name: "Keep playing" }).click();
  await page.waitForURL(/\/battle\//, { timeout: 10000 });
}
check("reload: RUN BATTLE after fresh load lands on the battle page (no result-mismatch)", /\/battle\//.test(page.url()), page.url());
await page.getByText("Team A").waitFor({ timeout: 10000 });
// The battle page opens with the cinematic record reveal — skip it to
// reach the verdict (defect 10's "Match Record" presentation).
const skipBtn = page.getByRole("button", { name: /Skip to result|Skip Intro|Skip Animation/ }).first();
if (await skipBtn.count()) { await skipBtn.click().catch(() => {}); }
await page.getByText("VICTORY").waitFor({ timeout: 15000 });
const battleBody = await page.textContent("body") || "";
check("reload: battle page shows VICTORY for the demo user (Team A won)", battleBody.includes("VICTORY"));
check("reload: battle page shows Match Completed 9/9", battleBody.includes("Match Completed 9/9"));
check("reload: battle page MVP is Beerus", battleBody.includes("MVP") && battleBody.includes("Beerus"));
check("reload: battle page Power Scaling score 90.6 – 84.6", battleBody.includes("90.6") && battleBody.includes("84.6"));
check("reload: battle page synergy footer is 5/10 – 3/10", battleBody.includes("Synergy 5/10 – 3/10"));
check("reload: no page errors or console errors", errors.length === 0, errors.join(" | ").slice(0, 300));

await page.screenshot({ path: path.join(OUT, "reload-complete.png"), fullPage: true });
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
if (failed.length > 0) { console.log("FAILURES:"); for (const f of failed) console.log(` - ${f.name} ${f.extra}`); }
process.exit(failed.length > 0 ? 1 : 0);
