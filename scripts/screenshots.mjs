// Screenshot capture for SPYDEX DRAFTX — run against the production build:
//   npm run build && npm start -- -p 3100   (in one shell)
//   node scripts/screenshots.mjs             (in another)
// Uses playwright-core + the headless Chromium shell downloaded by
// `npx playwright install chromium`. Seeds demo localStorage data so the
// room/battle/dashboard/leaderboard pages show real stored state.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3100";
const OUT = path.resolve("docs/screenshots");
fs.mkdirSync(OUT, { recursive: true });

const user = { id: "demo-user", username: "DemoDrafter", email: "demo@sdx.gg", password: "demo123", avatarColor: "#8B5CF6", createdAt: "2026-12-01T10:00:00.000Z" };
const bot1 = { id: "bot-1", name: "KiraBot", isBot: true };
const room = {
  code: "DEMO01", name: "Demo Draft Room", hostId: "demo-user", hostName: "DemoDrafter",
  mode: "draft", universe: "all", teamSize: 3, rounds: 3, timerSec: 60, playerLimit: 4,
  isPublic: true, status: "drafting",
  players: [{ id: "demo-user", name: "DemoDrafter" }, bot1],
  draft: {
    players: ["demo-user", "bot-1"], turnOrder: ["demo-user", "bot-1"],
    picks: { "demo-user": ["goku-ui"], "bot-1": ["saitama"] },
    pickedCharacterIds: ["goku-ui", "saitama"],
    currentTurnIndex: 0, round: 2, totalRounds: 3, paused: false, status: "drafting",
  },
  createdAt: "2026-12-06T10:00:00.000Z",
};
const mkBattle = (id, winner, aPts, bPts, bName, bIds, bChars, createdAt) => ({
  id, roomCode: "DEMO01", mode: "draft", createdAt,
  teamA: { name: "DemoDrafter", playerIds: ["demo-user"], characterIds: ["goku-ui", "gojo", "naruto-kcm"] },
  teamB: { name: bName, playerIds: bIds, characterIds: bChars },
  winner, aPoints: aPts, bPoints: bPts, mvp: "Goku", seed: `sdx-${id}`,
  rounds: [
    { round: 1, text: "Round 1 — Goku overwhelms Saitama with a devastating exchange (95.2 vs 88.1)." },
    { round: 2, text: "Round 2 — Gojo reads Sukuna's movement and lands the decisive blow (92.4 vs 90.0)." },
    { round: 3, text: "Round 3 — Naruto's Kurama Chakra Mode breaks through Luffy's defence (91.0 vs 89.5)." },
    { round: 4, text: "Round 4 — Goku's Ultra Instinct breaks through Saitama's defence (96.1 vs 87.3)." },
    { round: 5, text: "Round 5 — Sukuna counters Gojo with a crushing response (93.2 vs 90.8)." },
    { round: 6, text: "Round 6 — Naruto overwhelms Luffy with a sharp exchange (90.5 vs 88.9)." },
  ],
  explanation: "Team A won 4–2. Superior team power (282.4) and synergy (8/10) held up across the rounds, with Goku named MVP for the highest contribution.",
});
const battles = [
  mkBattle("battle-demo", "A", 4, 2, "KiraBot", ["bot-1"], ["saitama", "sukuna", "luffy-gear5"], "2026-12-06T12:00:00.000Z"),
  mkBattle("battle-demo2", "B", 2, 4, "NovaAI", ["bot-2"], ["madara", "aizen", "jinwoo"], "2026-12-05T12:00:00.000Z"),
  mkBattle("battle-demo3", "A", 5, 1, "KiraBot", ["bot-1"], ["vegeta-ue", "kaido", "muzan"], "2026-12-04T12:00:00.000Z"),
];
const seed = `(() => {
  localStorage.setItem("sdx_users", JSON.stringify([${JSON.stringify(user)}]));
  localStorage.setItem("sdx_session", JSON.stringify(${JSON.stringify(user)}));
  localStorage.setItem("sdx_rooms", JSON.stringify([${JSON.stringify(room)}]));
  localStorage.setItem("sdx_battles", JSON.stringify(${JSON.stringify(battles)}));
  localStorage.setItem("sdx_votes", "[]");
})();`;

const pages = [
  { path: "/", name: "home", waitMs: 1200 },
  { path: "/characters", name: "characters", waitMs: 1200 },
  { path: "/room/DEMO01", name: "room", waitMs: 3500 },
  { path: "/battle/battle-demo", name: "battle", waitMs: 8000 },
  { path: "/dashboard", name: "dashboard", waitMs: 1200 },
  { path: "/leaderboard", name: "leaderboard", waitMs: 1200 },
];

const exe = process.env.CHROMIUM_EXE || `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;
const log = [];
const browser = await chromium.launch({ executablePath: exe });
for (const vp of [{ width: 1280, height: 800, tag: "desktop" }, { width: 375, height: 667, tag: "mobile" }]) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
  await ctx.addInitScript(seed);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`${vp.tag} console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`${vp.tag} pageerror: ${e.message}`));
  for (const p of pages) {
    const res = await page.goto(`${BASE}${p.path}`, { waitUntil: "networkidle" });
    await page.waitForTimeout(p.waitMs);
    const file = path.join(OUT, `${p.name}-${vp.tag}.png`);
    await page.screenshot({ path: file, fullPage: true });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    log.push(`${vp.tag} ${p.path} -> HTTP ${res?.status()} ${file} horizontal-overflow=${overflow}px`);
    console.log(log[log.length - 1]);
  }
  await ctx.close();
}
await browser.close();
fs.writeFileSync("docs/screenshot-log.txt", log.join("\n") + "\n");
console.log("done");
