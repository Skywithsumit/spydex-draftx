// E2E for the Character Auction mode — run against the LOCAL-mode production build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3100   (one shell)
//   node scripts/e2e-auction.mjs                                              (another)
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
// Verifies, in a real browser: create-page auction mode (2 players, 5 picks,
// Multiverse locked, balance picker $20/$30/$60/$100 + custom max $100),
// a live auction lot (timer, balance, bid controls), a human bid winning a
// lot and the next lot starting, the bot bidding and a too-low bid being
// rejected, and an auction-complete room running a battle.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3100";
const OUT = path.resolve("docs/live-preview/auction");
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

const POOL = ["beerus", "goku-ui", "gojo", "saitama", "sukuna", "naruto-kcm", "luffy-gear5", "ichigo-bankai", "goku-base", "light-yagami"];

// Seeded mid-auction room (no bot — deterministic): lot 1 is Beerus,
// ends ~8s after page load, nobody has bid yet.
const auctionRoom = {
  code: "AUCT01", name: "Auction Test Room", hostId: "demo-user", hostName: "DemoDrafter",
  mode: "auction", universe: "all", teamSize: 5, rounds: 5, timerSec: 60, playerLimit: 2,
  budget: null, isPublic: true, status: "drafting",
  players: [{ id: "demo-user", name: "DemoDrafter" }],
  draft: null,
  auction: {
    players: ["demo-user"], pool: POOL, index: 0, status: "running", current: "beerus",
    endsAt: 0, highBid: null, bids: [],
    balances: { "demo-user": 100 }, wins: { "demo-user": [] }, unsold: [], history: [],
    startedAt: 0,
  },
  createdAt: "2026-12-08T10:00:00.000Z",
};
const seedAuctionRoom = seedUser.replace(`localStorage.setItem("sdx_rooms", "[]");`, `localStorage.setItem("sdx_rooms", JSON.stringify([${JSON.stringify(auctionRoom)}]));`) +
  `(() => { const rooms = JSON.parse(localStorage.getItem("sdx_rooms")); const r = rooms[0]; const now = Date.now(); r.auction.endsAt = now + 8000; r.auction.startedAt = now; localStorage.setItem("sdx_rooms", JSON.stringify(rooms)); })();`;

// Seeded room WITH a bot: lot 1 is Beerus, ends ~16s after page load, so the
// bot (1.5–4s delay) bids first and the human can try a too-low bid.
const auctionBotRoom = {
  ...auctionRoom, code: "AUCT02", name: "Auction Bot Test Room",
  players: [{ id: "demo-user", name: "DemoDrafter" }, bot1],
  auction: {
    players: ["demo-user", "bot-1"], pool: POOL, index: 0, status: "running", current: "beerus",
    endsAt: 0, highBid: null, bids: [],
    balances: { "demo-user": 100, "bot-1": 100 }, wins: { "demo-user": [], "bot-1": [] }, unsold: [], history: [],
    startedAt: 0,
  },
};
const seedAuctionBotRoom = seedUser.replace(`localStorage.setItem("sdx_rooms", "[]");`, `localStorage.setItem("sdx_rooms", JSON.stringify([${JSON.stringify(auctionBotRoom)}]));`) +
  `(() => { const rooms = JSON.parse(localStorage.getItem("sdx_rooms")); const r = rooms[0]; const now = Date.now(); r.auction.endsAt = now + 16000; r.auction.startedAt = now; localStorage.setItem("sdx_rooms", JSON.stringify(rooms)); })();`;

// Seeded auction-COMPLETE room: 5 wins each, $45/$40 spent, ready to battle.
const auctionDoneRoom = {
  code: "AUCT03", name: "Auction Done Test Room", hostId: "demo-user", hostName: "DemoDrafter",
  mode: "auction", universe: "all", teamSize: 5, rounds: 5, timerSec: 60, playerLimit: 2,
  budget: null, isPublic: true, status: "lobby",
  players: [{ id: "demo-user", name: "DemoDrafter" }, bot1],
  draft: null,
  auction: {
    players: ["demo-user", "bot-1"], pool: POOL, index: 10, status: "done", current: null,
    endsAt: 0, highBid: null, bids: [],
    balances: { "demo-user": 55, "bot-1": 60 },
    wins: { "demo-user": ["beerus", "goku-ui", "gojo", "saitama", "sukuna"], "bot-1": ["naruto-kcm", "luffy-gear5", "ichigo-bankai", "goku-base", "light-yagami"] },
    unsold: [],
    history: POOL.map((id, i) => ({ characterId: id, winnerId: i < 5 ? "demo-user" : "bot-1", amount: i < 5 ? 9 : 8 })),
    startedAt: 0,
  },
  createdAt: "2026-12-08T10:00:00.000Z",
};
const seedAuctionDoneRoom = seedUser.replace(`localStorage.setItem("sdx_rooms", "[]");`, `localStorage.setItem("sdx_rooms", JSON.stringify([${JSON.stringify(auctionDoneRoom)}]));`);

const exe = process.env.CHROMIUM_EXE || `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;
const log = [];
const results = [];
function check(name, cond, extra = "") {
  results.push(`${cond ? "PASS" : "FAIL"} ${name}${extra ? ` — ${extra}` : ""}`);
  console.log(results[results.length - 1]);
}

const browser = await chromium.launch({ executablePath: exe });

// ---------- Part 1: create flow + live lot (desktop) ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(seedUser);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`pageerror: ${e.message}`));
  await page.goto(`${BASE}/create`, { waitUntil: "networkidle" });
  const modeSelect = page.locator('select:has(option[value="auction"])');
  await modeSelect.selectOption("auction");
  check("create: Character Auction option exists", await modeSelect.inputValue() === "auction");
  check("create: team size locks to 5 in auction mode", await page.getByText("Team size (draft rounds): 5").count() > 0);
  const universeSelect = page.locator('select:has(option[value="naruto"])');
  check("create: universe locks to Multiverse in auction mode", await universeSelect.isDisabled());
  check("create: player limit shows 2 in auction mode", await page.getByText("Player limit: 2 (2 players only in auction mode)").count() > 0);
  check("create: balance picker shows default $100", await page.getByText("Starting balance per player: $100").count() > 0);
  check("create: balance presets $20/$30/$60/$100 + custom input", (await page.getByRole("button", { name: "$20", exact: true }).count()) === 1 && (await page.getByRole("button", { name: "$60", exact: true }).count()) === 1 && (await page.getByLabel("Custom starting balance").count()) === 1);
  // Pick the $30 preset — the room should start with $30 per player.
  await page.getByRole("button", { name: "$30", exact: true }).click();
  check("create: $30 preset selected", await page.getByText("Starting balance per player: $30").count() > 0);
  check("create: auction explainer updates to $30 each", await page.getByText("Character Auction — 2 players, $30 each").count() > 0);
  await page.getByRole("button", { name: "CREATE ROOM" }).click();
  await page.waitForURL(/\/room\/[A-Z0-9]{6}/, { timeout: 10000 });
  const roomUrl = page.url();
  check("create: auction room created, landed on room page", /\/room\/[A-Z0-9]{6}/.test(roomUrl), roomUrl);
  check("lobby: starting balance $30 per player shown in the auction lobby", await page.getByText("Starting balance $30 per player").count() > 0);
  await page.getByRole("button", { name: "Add AI opponent" }).click();
  await page.getByRole("button", { name: "START AUCTION" }).click();
  await page.getByText(/Lot 1\/10/).waitFor({ timeout: 10000 });
  check("auction: lot 1 appears after start", await page.getByText(/Lot 1\/10/).count() > 0);
  const balanceText = await page.locator("div.glass", { hasText: "YOUR AUCTION BALANCE" }).textContent();
  check("auction: balance panel shows $30 (chosen at creation)", (balanceText || "").includes("$30"), balanceText?.slice(0, 200) || "");
  check("auction: minimum bid shown", (balanceText || "").includes("Minimum bid"));
  await page.screenshot({ path: path.join(OUT, "10-auction-lot.png"), fullPage: true });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("auction: no horizontal overflow (desktop)", overflow === 0, `${overflow}px`);
  await ctx.close();
}

// ---------- Part 2: seeded lot — human bids, wins, next lot starts ----------
for (const vp of [{ width: 1280, height: 800, tag: "desktop" }, { width: 390, height: 844, tag: "mobile" }]) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
  await ctx.addInitScript(seedAuctionRoom);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`${vp.tag} console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`${vp.tag} pageerror: ${e.message}`));
  await page.goto(`${BASE}/room/AUCT01`, { waitUntil: "networkidle" });
  await page.getByText(/Lot 1\/10/).waitFor({ timeout: 10000 });
  check(`${vp.tag}: seeded lot shows Beerus as lot 1`, await page.getByText("Beerus").first().count() > 0);
  const bidInput = page.locator('input[type="number"]');
  check(`${vp.tag}: bid input defaults to the $9 starting price`, (await bidInput.inputValue()) === "9", await bidInput.inputValue());
  await page.getByRole("button", { name: "BID", exact: true }).click();
  await page.getByText("You are winning this lot at $9.").waitFor({ timeout: 5000 });
  check(`${vp.tag}: human bid accepted, winning at $9`, true);
  const feed = await page.locator("div.glass", { hasText: "LIVE BIDS" }).textContent();
  check(`${vp.tag}: live bid feed shows the human $9 bid`, (feed || "").includes("DemoDrafter") && (feed || "").includes("$9"), feed?.slice(0, 200) || "");
  // The lot closes ~8s after load; the winner pays $9 and lot 2 starts.
  await page.getByText(/Lot 2\/10/).waitFor({ timeout: 15000 });
  const afterText = await page.locator("div.glass", { hasText: "YOUR AUCTION BALANCE" }).textContent();
  check(`${vp.tag}: after the close, balance is $91 (winner paid $9)`, (afterText || "").includes("$91"), afterText?.slice(0, 200) || "");
  check(`${vp.tag}: after the close, team is 1/5`, (afterText || "").includes("1/5"));
  const historyText = await page.locator("div.glass", { hasText: "Auction history" }).textContent();
  check(`${vp.tag}: history shows Beerus sold to DemoDrafter for $9`, (historyText || "").includes("Beerus") && (historyText || "").includes("$9"), historyText?.slice(0, 200) || "");
  await page.screenshot({ path: path.join(OUT, `11-auction-seeded-${vp.tag}.png`), fullPage: true });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(`${vp.tag}: no horizontal overflow on auction room`, overflow === 0, `${overflow}px`);
  await ctx.close();
}

// ---------- Part 3: bot bids first, too-low bid rejected, human outbids ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(seedAuctionBotRoom);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`bot console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`bot pageerror: ${e.message}`));
  await page.goto(`${BASE}/room/AUCT02`, { waitUntil: "networkidle" });
  await page.getByText(/Lot 1\/10/).waitFor({ timeout: 10000 });
  // The bot bids the $9 minimum within ~4s.
  await page.locator("div.glass", { hasText: "LIVE BIDS" }).getByText("KiraBot", { exact: true }).waitFor({ timeout: 10000 });
  check("bot: bot bids first on the lot (KiraBot in the live feed)", true);
  const balanceText = await page.locator("div.glass", { hasText: "YOUR AUCTION BALANCE" }).textContent();
  check("bot: minimum bid is now $10 after the bot's $9", (balanceText || "").includes("$10"), balanceText?.slice(0, 200) || "");
  // The input still holds $9 (it only resets on a new lot) — bidding it now
  // must be rejected as too low.
  await page.getByRole("button", { name: "BID", exact: true }).click();
  await page.getByText("below the minimum").waitFor({ timeout: 5000 });
  check("bot: $9 bid rejected as too low after the bot's $9", true);
  // Outbid with the minimum ($10) via the quick chip.
  await page.getByRole("button", { name: "Min $10" }).click();
  await page.getByRole("button", { name: "BID", exact: true }).click();
  await page.getByText("You are winning this lot at $10.").waitFor({ timeout: 5000 });
  check("bot: human outbids at $10 and is winning", true);
  // The close + payment + next lot are already proven in Part 2; the bot
  // would keep counter-bidding here, so Part 3 ends with the human winning.
  await ctx.close();
}

// ---------- Part 4: auction-complete room runs a battle ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(seedAuctionDoneRoom);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`done console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`done pageerror: ${e.message}`));
  await page.goto(`${BASE}/room/AUCT03`, { waitUntil: "networkidle" });
  await page.getByText("Auction Complete — Team Power Analysis").waitFor({ timeout: 10000 });
  check("done: auction-complete panel shows", true);
  check("done: both teams show their spend ($45 / $40)", (await page.textContent("body") || "").includes("$45") && (await page.textContent("body") || "").includes("$40"));
  await page.screenshot({ path: path.join(OUT, "12-auction-complete.png"), fullPage: true });
  await page.getByRole("button", { name: "RUN BATTLE SIMULATION" }).click();
  await page.waitForURL(/\/battle\//, { timeout: 10000 });
  check("done: battle runs from the auction teams and lands on the battle page", /\/battle\//.test(page.url()), page.url());
  await page.getByText("Team A").waitFor({ timeout: 10000 });
  await page.screenshot({ path: path.join(OUT, "13-auction-battle.png"), fullPage: true });
  await ctx.close();
}

await browser.close();
const fails = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`\n${results.length - fails} passed, ${fails} failed`);
if (log.length) console.log("console/page errors:\n" + log.join("\n"));
process.exit(fails ? 1 : 0);
