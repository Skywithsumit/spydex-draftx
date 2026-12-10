// E2E for Anime Auction MODES + Chaos abilities + Practice (Worker 3) — run
// against the LOCAL-mode production build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3100   (one shell)
//   node scripts/e2e-auction-modes.mjs                                       (another)
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
// Verifies, in a real browser:
//  - create page: every auction variant's summary line (Classic $20/9/20s,
//    Chaos $20/9/20s, Speed 5s, Mega $50/15 lots, Legendary 90+, Single
//    Anime series size, Custom host settings applied, Ranked, Practice).
//  - Chaos: +5 Draft Cash grants $5 once ($20 -> $25, then disabled),
//    Tomato is cosmetic-only (indicator appears, balances/timer untouched,
//    auto-removes after ~4s), Steal transfers the bot's character with the
//    original purchase kept in history and no cash moving, then is consumed.
//  - Classic + Ranked: all six ability buttons disabled.
//  - Speed: a bid resets the lot timer to 5s (not 20s).
//  - Mega: $50 balance, Lot 1/15.
//  - Legendary (create flow): the generated pool is all overall >= 90.
//  - Single Anime (create flow, Dragon Ball): Lot 1/8, pool = the 8 DB chars.
//  - Custom (create flow): $50 / 15 lots / 10s / Host Judging + abilities on.
//  - Practice: bot labelled BOT everywhere (header banner, opponent panel),
//    RUN BATTLE shows the practice result panel, no battle record, no XP.
//  - Mobile: chaos room has no horizontal overflow, abilities usable.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3100";
const OUT = path.resolve("docs/live-preview/auction-modes");
fs.mkdirSync(OUT, { recursive: true });

const user = { id: "demo-user", username: "DemoDrafter", email: "demo@sdx.gg", password: "demo123", avatarColor: "#8B5CF6", createdAt: "2026-12-01T10:00:00.000Z" };
const bot1 = { id: "bot-1", name: "KiraBot", isBot: true };
const seedUser = `(() => {
  localStorage.setItem("sdx_users", JSON.stringify([${JSON.stringify(user)}]));
  localStorage.setItem("sdx_session", JSON.stringify(${JSON.stringify(user)}));
  localStorage.setItem("sdx_rooms", "[]");
  localStorage.setItem("sdx_battles", "[]");
  localStorage.setItem("sdx_votes", "[]");
})();`;

const POOL = ["beerus", "goku-ui", "gojo", "saitama", "sukuna", "naruto-kcm", "luffy-gear5", "ichigo-bankai", "goku-base"];
// Overall >= 90 (computed from src/lib/data.ts ratingOf — independent list).
const LEGENDARY_IDS = new Set(["naruto-kcm", "sasuke-rinnegan", "madara", "jiraiya", "goku-ui", "vegeta-ue", "frieza", "luffy-gear5", "shanks", "kaido", "ichigo-final", "aizen", "gojo", "sukuna", "muzan", "saitama", "garou", "all-might", "shigaraki", "hisoka", "netero", "jinwoo", "makima", "mewtwo", "koro-sensei", "guts", "griffith", "jotaro-kujo", "dio-brando", "itachi", "beerus", "sinbad", "featherine", "artoria", "chrollo", "ichibe", "ainz", "mob"]);
const DB_IDS = new Set(["goku-base", "goku-ui", "vegeta-base", "vegeta-ue", "frieza", "broly", "beerus", "krillin"]);

const exe = process.env.CHROMIUM_EXE || `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;
const results = [];
const log = [];
function check(name, cond, extra = "") {
  results.push(`${cond ? "PASS" : "FAIL"} ${name}${cond || !extra ? "" : " — " + extra}`);
  console.log(results[results.length - 1]);
}

const chaosCfg = { mode: "chaos", label: "Chaos Auction", budget: 20, lots: 9, lotSeconds: 20, abilitiesEnabled: true, interactionsEnabled: true, poolKind: "random", singleUniverse: null, resultMethod: "power-scaling", ranked: false, practice: false };
const classicCfg = { ...chaosCfg, mode: "classic", label: "Classic Auction", abilitiesEnabled: false, interactionsEnabled: false };
const rankedCfg = { ...classicCfg, mode: "ranked", label: "Ranked Auction", ranked: true };
const speedCfg = { ...classicCfg, mode: "speed", label: "Speed Auction", lotSeconds: 5 };
const megaCfg = { ...classicCfg, mode: "mega", label: "Mega Auction", budget: 50, lots: 15 };
const practiceCfg = { ...classicCfg, mode: "practice", label: "Practice Auction", practice: true };

function mkRoom(code, mode, cfg, auction, isPractice = false) {
  return {
    code, name: `Modes Test ${code}`, hostId: "demo-user", hostName: "DemoDrafter",
    mode: "auction", universe: "all", teamSize: 5, rounds: 5, timerSec: 60, playerLimit: 2,
    budget: null, isPublic: true, status: "drafting",
    players: [{ id: "demo-user", name: "DemoDrafter" }, bot1],
    draft: null, auctionMode: mode, auctionConfig: cfg, isPractice,
    auction, createdAt: "2026-12-08T10:00:00.000Z",
  };
}
function mkAuction(pool, poolSize, index, current, balances, wins, status = "running") {
  return {
    players: ["demo-user", "bot-1"], pool, poolSize, index, status, current,
    endsAt: 0, highBid: null, bids: [],
    balances, wins, unsold: [], history: [],
    startedAt: 0, turnPlayerId: "demo-user", openingPlayerId: "demo-user", version: 0,
  };
}
function seedFor(room, seconds) {
  return seedUser.replace(`localStorage.setItem("sdx_rooms", "[]");`, `localStorage.setItem("sdx_rooms", JSON.stringify([${JSON.stringify(room)}]));`) +
    `(() => { const rooms = JSON.parse(localStorage.getItem("sdx_rooms")); const r = rooms[0]; const now = Date.now(); r.auction.endsAt = now + ${seconds * 1000}; r.auction.startedAt = now; localStorage.setItem("sdx_rooms", JSON.stringify(rooms)); })();`;
}
const readRoom = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("sdx_rooms") || "[]")[0]);
const abilityBtn = (page, label) => page.getByRole("button", { name: new RegExp(label.replace(/[+]/g, "\\+")) });

const browser = await chromium.launch({ executablePath: exe });

// ---------- Part 1: create page — every variant's summary line ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(seedUser);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`create console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`create pageerror: ${e.message}`));
  await page.goto(`${BASE}/create`, { waitUntil: "networkidle" });
  await page.locator("#game-mode").selectOption("auction");
  const variant = page.locator("#auction-variant");
  check("create: auction variant selector lists all 9 modes", (await variant.locator("option").count()) === 9, String(await variant.locator("option").count()));
  const summary = () => page.getByText(/Starting balance per player: \$/).first().textContent();
  await variant.selectOption("classic");
  check("create: Classic summary $20 · 9 lots · 20s", (await summary() || "").includes("$20 · 9 lots · 20s per lot"), await summary() || "");
  await variant.selectOption("chaos");
  check("create: Chaos summary $20 · 9 lots · 20s + Steal description", (await summary() || "").includes("$20 · 9 lots · 20s per lot") && (await page.textContent("body") || "").includes("Steal (1 per match)"));
  await variant.selectOption("speed");
  check("create: Speed summary $20 · 9 lots · 5s", (await summary() || "").includes("$20 · 9 lots · 5s per lot"), await summary() || "");
  await variant.selectOption("mega");
  check("create: Mega summary $50 · 15 lots · 20s", (await summary() || "").includes("$50 · 15 lots · 20s per lot"), await summary() || "");
  await variant.selectOption("legendary");
  check("create: Legendary summary $20 · 9 lots · 20s + 90+ pool text", (await summary() || "").includes("$20 · 9 lots · 20s per lot") && (await page.textContent("body") || "").includes("overall rating 90+"));
  await variant.selectOption("single");
  await page.locator("#single-universe").selectOption("dragon-ball");
  check("create: Single Anime Dragon Ball shows 8 lots", (await summary() || "").includes("8 lots"), await summary() || "");
  await variant.selectOption("custom");
  check("create: Custom defaults to Classic ($20 · 9 lots · 20s)", (await summary() || "").includes("$20 · 9 lots · 20s per lot"), await summary() || "");
  await page.locator("#custom-budget").selectOption("50");
  await page.locator("#custom-lots").selectOption("15");
  await page.locator("#custom-timer").selectOption("10");
  check("create: Custom host settings applied ($50 · 15 lots · 10s)", (await summary() || "").includes("$50 · 15 lots · 10s per lot"), await summary() || "");
  await variant.selectOption("ranked");
  check("create: Ranked summary $20 · 9 lots · 20s + no abilities text", (await summary() || "").includes("$20 · 9 lots · 20s per lot") && (await page.textContent("body") || "").includes("no abilities"));
  await variant.selectOption("practice");
  check("create: Practice description says no XP, never ranked", (await page.textContent("body") || "").includes("no XP and never count as ranked matches"));
  await page.screenshot({ path: `${OUT}/01-create-variants.png` });
  await ctx.close();
}

// ---------- Part 2: Chaos — +5 Cash, Tomato, Steal ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const chaosRoom = mkRoom("CHAO01", "chaos", chaosCfg, mkAuction(POOL, 9, 0, "beerus", { "demo-user": 20, "bot-1": 20 }, { "demo-user": [], "bot-1": [] }));
  chaosRoom.auction.mode = "chaos"; chaosRoom.auction.config = chaosCfg; chaosRoom.auction.lotSeconds = 20;
  chaosRoom.auction.abilities = { usesLeft: { "demo-user": { steal: 1, plus5: 1 }, "bot-1": { steal: 1, plus5: 1 } }, bonusCash: { "demo-user": 0, "bot-1": 0 }, steals: [] };
  chaosRoom.auction.interactions = { uses: {}, active: [] };
  await ctx.addInitScript(seedFor(chaosRoom, 60));
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`chaos console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`chaos pageerror: ${e.message}`));
  await page.goto(`${BASE}/room/CHAO01`, { waitUntil: "networkidle" });
  await page.getByText(/Lot 1\/9/).waitFor({ timeout: 10000 });
  check("chaos: +5 Draft Cash button is enabled", await abilityBtn(page, "+5 Draft Cash").isEnabled());
  await abilityBtn(page, "+5 Draft Cash").click();
  await page.getByText("$25").first().waitFor({ timeout: 5000 });
  const afterPlus = await readRoom(page);
  check("chaos: +5 Cash grants $5 ($20 -> $25) in state", afterPlus.auction.balances["demo-user"] === 25, String(afterPlus.auction.balances["demo-user"]));
  check("chaos: +5 Cash is consumed after one use (button disabled)", (await abilityBtn(page, "+5 Draft Cash").getAttribute("aria-label") || "").includes("disabled"));
  check("chaos: +5 Cash does not touch the opponent's balance", afterPlus.auction.balances["bot-1"] === 20, String(afterPlus.auction.balances["bot-1"]));
  await abilityBtn(page, "Tomato").click();
  await page.locator('[data-interaction="tomato"]').waitFor({ timeout: 5000 });
  check("chaos: Tomato shows its effect indicator", (await page.locator('[data-interaction="tomato"]').textContent() || "").includes("Tomato splat!"));
  const afterTomato = await readRoom(page);
  check("chaos: Tomato is cosmetic-only (balances untouched, still Lot 1/9)", afterTomato.auction.balances["demo-user"] === 25 && afterTomato.auction.index === 0, JSON.stringify(afterTomato.auction.balances));
  await page.waitForTimeout(5000);
  check("chaos: Tomato effect auto-removes after ~4s", (await page.locator('[data-interaction="tomato"]').count()) === 0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("chaos: no horizontal overflow (desktop)", overflow === 0, `${overflow}px`);
  await page.screenshot({ path: `${OUT}/02-chaos-abilities.png` });
  await ctx.close();
}
{
  // Steal: bot already won Beerus on lot 0; human steals it on lot 1.
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const stealRoom = mkRoom("CHAO02", "chaos", chaosCfg, mkAuction(POOL, 9, 1, "goku-ui", { "demo-user": 20, "bot-1": 19 }, { "demo-user": [], "bot-1": ["beerus"] }));
  stealRoom.auction.mode = "chaos"; stealRoom.auction.config = chaosCfg; stealRoom.auction.lotSeconds = 20;
  stealRoom.auction.abilities = { usesLeft: { "demo-user": { steal: 1, plus5: 1 }, "bot-1": { steal: 1, plus5: 1 } }, bonusCash: { "demo-user": 0, "bot-1": 0 }, steals: [] };
  stealRoom.auction.interactions = { uses: {}, active: [] };
  stealRoom.auction.history = [{ lotIndex: 0, characterId: "beerus", winnerId: "bot-1", amount: 1, at: Date.now() - 30000 }];
  await ctx.addInitScript(seedFor(stealRoom, 60));
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`steal console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`steal pageerror: ${e.message}`));
  await page.goto(`${BASE}/room/CHAO02`, { waitUntil: "networkidle" });
  await page.getByText(/Lot 2\/9/).waitFor({ timeout: 10000 });
  await abilityBtn(page, "Steal").click();
  await page.locator('[data-testid="steal-picker"]').waitFor({ timeout: 5000 });
  check("steal: picker lists the bot's Beerus", (await page.locator('[data-testid="steal-picker"]').textContent() || "").includes("Beerus"));
  await page.getByRole("button", { name: "Beerus", exact: true }).click();
  await page.getByRole("button", { name: "Confirm steal" }).click();
  await page.waitForTimeout(800);
  const after = await readRoom(page);
  check("steal: Beerus moves to the human's wins", (after.auction.wins["demo-user"] || []).includes("beerus") && !(after.auction.wins["bot-1"] || []).includes("beerus"), JSON.stringify(after.auction.wins));
  check("steal: no cash moves (balances $20 / $19)", after.auction.balances["demo-user"] === 20 && after.auction.balances["bot-1"] === 19, JSON.stringify(after.auction.balances));
  check("steal: original purchase stays recorded in history", (after.auction.history || []).some((h) => h.characterId === "beerus" && h.winnerId === "bot-1" && h.amount === 1), JSON.stringify(after.auction.history));
  check("steal: Steal is consumed after one use (button disabled)", (await abilityBtn(page, "Steal").getAttribute("aria-label") || "").includes("disabled"));
  await page.screenshot({ path: `${OUT}/03-chaos-steal.png` });
  await ctx.close();
}

// ---------- Part 3: Classic + Ranked — abilities disabled ----------
for (const [code, mode, cfg] of [["CLAS01", "classic", classicCfg], ["RANK01", "ranked", rankedCfg]]) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const room = mkRoom(code, mode, cfg, mkAuction(POOL, 9, 0, "beerus", { "demo-user": 20, "bot-1": 20 }, { "demo-user": [], "bot-1": [] }));
  room.auction.mode = mode; room.auction.config = cfg; room.auction.lotSeconds = 20;
  room.auction.abilities = { usesLeft: { "demo-user": { steal: 0, plus5: 0 }, "bot-1": { steal: 0, plus5: 0 } }, bonusCash: { "demo-user": 0, "bot-1": 0 }, steals: [] };
  room.auction.interactions = { uses: {}, active: [] };
  await ctx.addInitScript(seedFor(room, 60));
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`${mode} console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`${mode} pageerror: ${e.message}`));
  await page.goto(`${BASE}/room/${code}`, { waitUntil: "networkidle" });
  await page.getByText(/Lot 1\/9/).waitFor({ timeout: 10000 });
  let allDisabled = true;
  for (const label of ["Steal", "+5 Draft Cash", "Flashbang", "Tomato", "Fat Seal", "Filter"]) {
    const aria = await abilityBtn(page, label).getAttribute("aria-label") || "";
    if (!aria.includes("disabled")) allDisabled = false;
  }
  check(`${mode}: all six ability buttons are disabled`, allDisabled);
  await ctx.close();
}

// ---------- Part 4: Speed — bid resets the timer to 5s ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const room = mkRoom("SPEE01", "speed", speedCfg, mkAuction(POOL, 9, 0, "beerus", { "demo-user": 20, "bot-1": 20 }, { "demo-user": [], "bot-1": [] }));
  room.auction.mode = "speed"; room.auction.config = speedCfg; room.auction.lotSeconds = 5;
  room.auction.abilities = { usesLeft: { "demo-user": { steal: 0, plus5: 0 }, "bot-1": { steal: 0, plus5: 0 } }, bonusCash: { "demo-user": 0, "bot-1": 0 }, steals: [] };
  room.auction.interactions = { uses: {}, active: [] };
  await ctx.addInitScript(seedFor(room, 30));
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`speed console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`speed pageerror: ${e.message}`));
  await page.goto(`${BASE}/room/SPEE01`, { waitUntil: "networkidle" });
  await page.getByText(/Lot 1\/9/).waitFor({ timeout: 10000 });
  const raiseBtn = page.getByRole("button", { name: "+$1", exact: true });
  await raiseBtn.click();
  await page.getByText("You are winning this lot at $1.").waitFor({ timeout: 5000 });
  const timer = await page.locator(".sdx-auc-timer").textContent();
  const secs = timer ? Number(timer.split(":")[1]) + Number(timer.split(":")[0]) * 60 : -1;
  check("speed: timer resets to 5s after a bid (not 20s)", secs >= 4 && secs <= 5, timer || "");
  await ctx.close();
}

// ---------- Part 5: Mega — $50, 15 lots ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const megaPool = [...POOL, "vegeta-ue", "frieza", "madara", "gojo", "sukuna", "aizen"];
  const room = mkRoom("MEGA01", "mega", megaCfg, mkAuction(megaPool, 15, 0, "beerus", { "demo-user": 50, "bot-1": 50 }, { "demo-user": [], "bot-1": [] }));
  room.auction.mode = "mega"; room.auction.config = megaCfg; room.auction.lotSeconds = 20;
  room.auction.abilities = { usesLeft: { "demo-user": { steal: 0, plus5: 0 }, "bot-1": { steal: 0, plus5: 0 } }, bonusCash: { "demo-user": 0, "bot-1": 0 }, steals: [] };
  room.auction.interactions = { uses: {}, active: [] };
  await ctx.addInitScript(seedFor(room, 60));
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`mega console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`mega pageerror: ${e.message}`));
  await page.goto(`${BASE}/room/MEGA01`, { waitUntil: "networkidle" });
  await page.getByText(/Lot 1\/15/).waitFor({ timeout: 10000 });
  check("mega: Lot 1/15 shown", true);
  check("mega: balance is $50", (await page.locator("div.glass", { hasText: "YOUR AUCTION BALANCE" }).textContent() || "").includes("$50"));
  await page.screenshot({ path: `${OUT}/04-mega.png` });
  await ctx.close();
}

// ---------- Part 6: Legendary via create flow — pool is all >= 90 ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(seedUser);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`legendary console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`legendary pageerror: ${e.message}`));
  await page.goto(`${BASE}/create`, { waitUntil: "networkidle" });
  await page.locator("#game-mode").selectOption("auction");
  await page.locator("#auction-variant").selectOption("legendary");
  await page.getByRole("button", { name: "CREATE ROOM" }).click();
  await page.getByRole("button", { name: /Add AI opponent/ }).first().click();
  await page.getByRole("button", { name: "START AUCTION" }).click();
  await page.getByText(/Lot 1\/9/).waitFor({ timeout: 15000 });
  const room = await readRoom(page);
  const pool = room.auction?.pool || [];
  check("legendary: 9-lot pool generated", pool.length === 9, `${pool.length}: ${pool.join(",")}`);
  check("legendary: every pool character is overall >= 90", pool.length === 9 && pool.every((id) => LEGENDARY_IDS.has(id)), pool.join(","));
  check("legendary: pool has no duplicates", new Set(pool).size === pool.length);
  await page.screenshot({ path: `${OUT}/05-legendary.png` });
  await ctx.close();
}

// ---------- Part 7: Single Anime via create flow — Dragon Ball, 8 lots ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(seedUser);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`single console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`single pageerror: ${e.message}`));
  await page.goto(`${BASE}/create`, { waitUntil: "networkidle" });
  await page.locator("#game-mode").selectOption("auction");
  await page.locator("#auction-variant").selectOption("single");
  await page.locator("#single-universe").selectOption("dragon-ball");
  await page.getByRole("button", { name: "CREATE ROOM" }).click();
  await page.getByRole("button", { name: /Add AI opponent/ }).first().click();
  await page.getByRole("button", { name: "START AUCTION" }).click();
  await page.getByText(/Lot 1\/8/).waitFor({ timeout: 15000 });
  const room = await readRoom(page);
  const pool = room.auction?.pool || [];
  check("single: Dragon Ball auctions all 8 series characters (Lot 1/8)", pool.length === 8, `${pool.length}: ${pool.join(",")}`);
  check("single: pool is exactly the Dragon Ball roster", pool.length === 8 && pool.every((id) => DB_IDS.has(id)) && new Set(pool).size === 8, pool.join(","));
  await page.screenshot({ path: `${OUT}/06-single-anime.png` });
  await ctx.close();
}

// ---------- Part 8: Custom via create flow — $50 / 15 lots / 10s / Host Judging ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(seedUser);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`custom console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`custom pageerror: ${e.message}`));
  await page.goto(`${BASE}/create`, { waitUntil: "networkidle" });
  await page.locator("#game-mode").selectOption("auction");
  await page.locator("#auction-variant").selectOption("custom");
  await page.locator("#custom-budget").selectOption("50");
  await page.locator("#custom-lots").selectOption("15");
  await page.locator("#custom-timer").selectOption("10");
  await page.locator("#custom-result").selectOption("host-judging");
  await page.locator("#custom-abilities").check();
  await page.getByRole("button", { name: "CREATE ROOM" }).click();
  await page.getByRole("button", { name: /Add AI opponent/ }).first().click();
  await page.getByRole("button", { name: "START AUCTION" }).click();
  await page.getByText(/Lot 1\/15/).waitFor({ timeout: 15000 });
  check("custom: host settings applied — Lot 1/15", true);
  check("custom: host settings applied — $50 balance", (await page.locator("div.glass", { hasText: "YOUR AUCTION BALANCE" }).textContent() || "").includes("$50"));
  check("custom: abilities on — +5 Draft Cash enabled", await abilityBtn(page, "+5 Draft Cash").isEnabled());
  const raiseBtn = page.getByRole("button", { name: "+$1", exact: true });
  await raiseBtn.click();
  await page.getByText("You are winning this lot at $1.").waitFor({ timeout: 5000 });
  const timer = await page.locator(".sdx-auc-timer").textContent();
  const secs = timer ? Number(timer.split(":")[1]) + Number(timer.split(":")[0]) * 60 : -1;
  check("custom: timer resets to 10s after a bid", secs >= 9 && secs <= 10, timer || "");
  await page.screenshot({ path: `${OUT}/07-custom.png` });
  await ctx.close();
}

// ---------- Part 9: Practice — bot labelled, no battle record, no XP ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const doneRoom = mkRoom("PRAC01", "practice", practiceCfg, mkAuction(POOL, 9, 9, null, { "demo-user": 5, "bot-1": 9 }, { "demo-user": ["beerus", "goku-ui", "gojo", "saitama", "sukuna"], "bot-1": ["naruto-kcm", "luffy-gear5", "ichigo-bankai", "goku-base"] }, "done"), true);
  doneRoom.status = "lobby";
  doneRoom.auction.mode = "practice"; doneRoom.auction.config = practiceCfg; doneRoom.auction.lotSeconds = 20;
  doneRoom.auction.abilities = { usesLeft: { "demo-user": { steal: 0, plus5: 0 }, "bot-1": { steal: 0, plus5: 0 } }, bonusCash: { "demo-user": 0, "bot-1": 0 }, steals: [] };
  doneRoom.auction.interactions = { uses: {}, active: [] };
  // History matches the wins (human $15, bot $11) so the complete header
  // counts 9 of 9 awarded.
  doneRoom.auction.history = [
    { lotIndex: 0, characterId: "beerus", winnerId: "demo-user", amount: 3, at: 1 },
    { lotIndex: 1, characterId: "naruto-kcm", winnerId: "bot-1", amount: 3, at: 2 },
    { lotIndex: 2, characterId: "goku-ui", winnerId: "demo-user", amount: 4, at: 3 },
    { lotIndex: 3, characterId: "luffy-gear5", winnerId: "bot-1", amount: 3, at: 4 },
    { lotIndex: 4, characterId: "gojo", winnerId: "demo-user", amount: 3, at: 5 },
    { lotIndex: 5, characterId: "ichigo-bankai", winnerId: "bot-1", amount: 2, at: 6 },
    { lotIndex: 6, characterId: "saitama", winnerId: "demo-user", amount: 2, at: 7 },
    { lotIndex: 7, characterId: "goku-base", winnerId: "bot-1", amount: 3, at: 8 },
    { lotIndex: 8, characterId: "sukuna", winnerId: "demo-user", amount: 3, at: 9 },
  ];
  await ctx.addInitScript(seedFor(doneRoom, 60));
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`practice console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`practice pageerror: ${e.message}`));
  await page.goto(`${BASE}/room/PRAC01`, { waitUntil: "networkidle" });
  await page.getByText("Auction Complete").waitFor({ timeout: 10000 });
  check("practice: result names the bot opponent (Team B — KiraBot)", (await page.textContent("body") || "").includes("Team B — KiraBot"));
  await page.getByRole("button", { name: "RUN BATTLE SIMULATION" }).click();
  await page.getByText("🤖 Practice Result").waitFor({ timeout: 10000 });
  check("practice: practice result panel shown after RUN BATTLE", true);
  check("practice: panel says no battle was recorded and no XP was awarded", (await page.textContent("body") || "").includes("no battle was recorded and no XP was awarded"));
  const battles = await page.evaluate(() => JSON.parse(localStorage.getItem("sdx_battles") || "[]").length);
  check("practice: no battle record created", battles === 0, String(battles));
  await page.screenshot({ path: `${OUT}/08-practice-result.png` });
  await ctx.close();
}
{
  // Practice mid-auction: the header banner labels the bot.
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const room = mkRoom("PRAC02", "practice", practiceCfg, mkAuction(POOL, 9, 0, "beerus", { "demo-user": 20, "bot-1": 20 }, { "demo-user": [], "bot-1": [] }), true);
  room.auction.mode = "practice"; room.auction.config = practiceCfg; room.auction.lotSeconds = 20;
  room.auction.abilities = { usesLeft: { "demo-user": { steal: 0, plus5: 0 }, "bot-1": { steal: 0, plus5: 0 } }, bonusCash: { "demo-user": 0, "bot-1": 0 }, steals: [] };
  room.auction.interactions = { uses: {}, active: [] };
  await ctx.addInitScript(seedFor(room, 60));
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`practice2 console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`practice2 pageerror: ${e.message}`));
  await page.goto(`${BASE}/room/PRAC02`, { waitUntil: "networkidle" });
  await page.getByText(/Lot 1\/9/).waitFor({ timeout: 10000 });
  check("practice: header banner says BOT OPPONENT — Practice match · No XP · Never ranked", (await page.locator(".sdx-auc-practice").textContent() || "").includes("BOT OPPONENT — Practice match · No XP · Never ranked"));
  check("practice: opponent panel shows the 🤖 BOT badge mid-auction", (await page.textContent("body") || "").includes("🤖 BOT"));
  await page.screenshot({ path: `${OUT}/09-practice-banner.png` });
  await ctx.close();
}

// ---------- Part 10: mobile chaos room — no overflow ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const room = mkRoom("CHAO03", "chaos", chaosCfg, mkAuction(POOL, 9, 0, "beerus", { "demo-user": 20, "bot-1": 20 }, { "demo-user": [], "bot-1": [] }));
  room.auction.mode = "chaos"; room.auction.config = chaosCfg; room.auction.lotSeconds = 20;
  room.auction.abilities = { usesLeft: { "demo-user": { steal: 1, plus5: 1 }, "bot-1": { steal: 1, plus5: 1 } }, bonusCash: { "demo-user": 0, "bot-1": 0 }, steals: [] };
  room.auction.interactions = { uses: {}, active: [] };
  await ctx.addInitScript(seedFor(room, 60));
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`mobile console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`mobile pageerror: ${e.message}`));
  await page.goto(`${BASE}/room/CHAO03`, { waitUntil: "networkidle" });
  await page.getByText(/Lot 1\/9/).waitFor({ timeout: 10000 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("mobile chaos: no horizontal overflow", overflow === 0, `${overflow}px`);
  check("mobile chaos: abilities section visible", (await page.getByText("SPECIAL ABILITIES & ITEMS").count()) > 0);
  await abilityBtn(page, "Tomato").click();
  await page.locator('[data-interaction="tomato"]').waitFor({ timeout: 5000 });
  check("mobile chaos: Tomato works on mobile", true);
  await page.screenshot({ path: `${OUT}/10-mobile-chaos.png` });
  await ctx.close();
}

await browser.close();
const fails = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`\n${results.length - fails} passed, ${fails} failed`);
if (log.length) console.log("console/page errors:\n" + log.join("\n"));
process.exit(fails ? 1 : 0);
