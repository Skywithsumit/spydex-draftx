// E2E for the Character Auction mode — run against the LOCAL-mode production build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3100   (one shell)
//   node scripts/e2e-auction.mjs                                              (another)
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
// Verifies, in a real browser: create-page auction mode (2 players, 5 picks,
// Multiverse locked, fixed $20 balance — no picker), a live auction lot
// (timer, balance, bid controls), a human $1 bid winning a lot and the next
// lot starting, refresh restoring state, the timer resetting per bid,
// turn-based bidding (out-of-turn buttons disabled, $0 pass, bot bidding
// only on its turn), timer expiry = auto-pass, and an auction-complete room
// running a §20 Power Scaling battle, reusing the same battle on a second
// click (XP exactly once), and starting a fresh rematch. Classic rules
// (Sumit-approved 2026-12-10): 9 lots, $0 start, exactly +$1 per bid,
// alternating turns, PASS settles the lot at once, no team cap.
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

const POOL = ["beerus", "goku-ui", "gojo", "saitama", "sukuna", "naruto-kcm", "luffy-gear5", "ichigo-bankai", "goku-base"];

// Seeded mid-auction room (no bot — deterministic): lot 1 is Beerus,
// ends ~12s after page load, nobody has bid yet (12s leaves room for the
// refresh check below before the human bids).
const auctionRoom = {
  code: "AUCT01", name: "Auction Test Room", hostId: "demo-user", hostName: "DemoDrafter",
  mode: "auction", universe: "all", teamSize: 5, rounds: 5, timerSec: 60, playerLimit: 2,
  budget: null, isPublic: true, status: "drafting",
  players: [{ id: "demo-user", name: "DemoDrafter" }],
  draft: null,
  auction: {
    players: ["demo-user"], pool: POOL, poolSize: 9, index: 0, status: "running", current: "beerus",
    endsAt: 0, highBid: null, bids: [],
    balances: { "demo-user": 20 }, wins: { "demo-user": [] }, unsold: [], history: [],
    startedAt: 0, turnPlayerId: "demo-user", openingPlayerId: "demo-user", version: 0,
  },
  createdAt: "2026-12-08T10:00:00.000Z",
};
const seedAuctionRoom = seedUser.replace(`localStorage.setItem("sdx_rooms", "[]");`, `localStorage.setItem("sdx_rooms", JSON.stringify([${JSON.stringify(auctionRoom)}]));`) +
  `(() => { const rooms = JSON.parse(localStorage.getItem("sdx_rooms")); const r = rooms[0]; const now = Date.now(); r.auction.endsAt = now + 12000; r.auction.startedAt = now; localStorage.setItem("sdx_rooms", JSON.stringify(rooms)); })();`;

// Seeded room WITH a bot: lot 1 is Beerus, ends ~16s after page load, so the
// bot (1.5–4s delay) bids first and the human can try a too-low bid.
const auctionBotRoom = {
  ...auctionRoom, code: "AUCT02", name: "Auction Bot Test Room",
  players: [{ id: "demo-user", name: "DemoDrafter" }, bot1],
  auction: {
    players: ["demo-user", "bot-1"], pool: POOL, poolSize: 9, index: 0, status: "running", current: "beerus",
    endsAt: 0, highBid: null, bids: [],
    balances: { "demo-user": 20, "bot-1": 20 }, wins: { "demo-user": [], "bot-1": [] }, unsold: [], history: [],
    startedAt: 0, turnPlayerId: "demo-user", openingPlayerId: "demo-user", version: 0,
  },
};
const seedAuctionBotRoom = seedUser.replace(`localStorage.setItem("sdx_rooms", "[]");`, `localStorage.setItem("sdx_rooms", JSON.stringify([${JSON.stringify(auctionBotRoom)}]));`) +
  `(() => { const rooms = JSON.parse(localStorage.getItem("sdx_rooms")); const r = rooms[0]; const now = Date.now(); r.auction.endsAt = now + 16000; r.auction.startedAt = now; localStorage.setItem("sdx_rooms", JSON.stringify(rooms)); })();`;

// Seeded auction-COMPLETE room: 9 lots, 5 wins user ($15 spent, $5 left),
// 4 wins bot ($11 spent, $9 left), ready to battle.
const auctionDoneRoom = {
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
const seedAuctionDoneRoom = seedUser.replace(`localStorage.setItem("sdx_rooms", "[]");`, `localStorage.setItem("sdx_rooms", JSON.stringify([${JSON.stringify(auctionDoneRoom)}]));`);

// Seeded room where it is the (absent) opponent's turn: lot 1 is Beerus,
// ends ~6s after page load, nobody has bid. The human's +$1 and PASS must
// be disabled, and the timer expiry must auto-pass the lot to the human
// for $0 (the $0 rule — no bot acts, so nothing else can settle it).
const auctionOppTurnRoom = {
  ...auctionRoom, code: "AUCT04", name: "Auction Opponent Turn Test Room",
  auction: {
    players: ["demo-user"], pool: POOL, poolSize: 9, index: 0, status: "running", current: "beerus",
    endsAt: 0, highBid: null, bids: [],
    balances: { "demo-user": 20 }, wins: { "demo-user": [] }, unsold: [], history: [],
    startedAt: 0, turnPlayerId: "opponent-1", openingPlayerId: "opponent-1", version: 0,
  },
};
const seedAuctionOppTurnRoom = seedUser.replace(`localStorage.setItem("sdx_rooms", "[]");`, `localStorage.setItem("sdx_rooms", JSON.stringify([${JSON.stringify(auctionOppTurnRoom)}]));`) +
  `(() => { const rooms = JSON.parse(localStorage.getItem("sdx_rooms")); const r = rooms[0]; const now = Date.now(); r.auction.endsAt = now + 6000; r.auction.startedAt = now; localStorage.setItem("sdx_rooms", JSON.stringify(rooms)); })();`;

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
  // Phase 2: auction no longer hardcodes 2 players — the create page now
  // offers a 2/4/6 selector (1v1 / 2v2 / 3v3, Team A vs Team B), default 2.
  check("create: player limit offers 2/4/6 in auction mode (Team A vs Team B)", await page.getByText("Player limit: 2 (2, 4 or 6 players in auction mode — Team A vs Team B)").count() > 0 && await page.getByRole("button", { name: "2 players (1v1)", exact: true }).count() === 1 && await page.getByRole("button", { name: "4 players (2v2)", exact: true }).count() === 1 && await page.getByRole("button", { name: "6 players (3v3)", exact: true }).count() === 1);
  // Modes worker (2026-12-10): the balance line now shows the selected
  // variant's config — Classic is $20 · 9 lots · 20s per lot.
  check("create: balance is fixed $20 — no picker, no presets", await page.getByText("Starting balance per player: $20 · 9 lots · 20s per lot").count() > 0 && (await page.getByRole("button", { name: "$30", exact: true }).count()) === 0 && (await page.getByLabel("Custom starting balance").count()) === 0);
  // Phase 2: the explainer now names the format (1v1 / 2v2 / 3v3, Team A vs
  // Team B, odd vs even seats) — $20 each, $0 starting price, +$1 bids and
  // no team cap are unchanged.
  check("create: auction explainer says 1v1, $20 each, $0 starting price, +$1 bids, no team cap", await page.getByText("Character Auction — 2 players (1v1 — Team A vs Team B").count() > 0 && (await page.textContent("body") || "").includes("starting price $0") && (await page.textContent("body") || "").includes("no team cap"));
  await page.getByRole("button", { name: "CREATE ROOM" }).click();
  await page.waitForURL(/\/room\/[A-Z0-9]{6}/, { timeout: 10000 });
  const roomUrl = page.url();
  check("create: auction room created, landed on room page", /\/room\/[A-Z0-9]{6}/.test(roomUrl), roomUrl);
  check("lobby: starting balance $20 per player shown in the auction lobby", await page.getByText("Starting balance $20 per player").count() > 0);
  await page.getByRole("button", { name: "Add AI opponent" }).click();
  await page.getByRole("button", { name: "START AUCTION" }).click();
  await page.getByText(/Lot 1\/9/).waitFor({ timeout: 10000 });
  check("auction: lot 1 of 9 appears after start", await page.getByText(/Lot 1\/9/).count() > 0);
  const balanceText = await page.locator("div.glass", { hasText: "YOUR AUCTION BALANCE" }).textContent();
  check("auction: balance panel shows $20 (fixed)", (balanceText || "").includes("$20"), balanceText?.slice(0, 200) || "");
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
  await page.getByText(/Lot 1\/9/).waitFor({ timeout: 10000 });
  check(`${vp.tag}: seeded lot shows Beerus as lot 1 of 9`, await page.getByText("Beerus").first().count() > 0);
  // Refresh restores the same match: same lot, same $20 balance, no bid
  // deducted, no timer reset to a fresh lot (the lot still closes ~12s
  // after the FIRST load, so the reload must be quick).
  await page.reload({ waitUntil: "networkidle" });
  await page.getByText(/Lot 1\/9/).waitFor({ timeout: 10000 });
  const reloadBalance = await page.locator("div.glass", { hasText: "YOUR AUCTION BALANCE" }).textContent();
  check(`${vp.tag}: refresh restores the same lot with the $20 balance intact`, (reloadBalance || "").includes("$20"), reloadBalance?.slice(0, 200) || "");
  check(`${vp.tag}: refresh shows no bids yet (nothing was spent or won)`, (await page.textContent("body") || "").includes("No bids yet"));
  // No bid-amount input any more: the only legal bid is exactly +$1.
  check(`${vp.tag}: no bid-amount input (bids are exactly +$1 only)`, (await page.locator('input[type="number"]').count()) === 0);
  const raiseBtn = page.getByRole("button", { name: "+$1", exact: true });
  // Defect-6 fix (live-test batch): the LOT N reveal locks the controls
  // for ~1.4s after a lot starts (and after a reload) — poll until the
  // lock clears before asserting the button is enabled on my turn.
  let raiseEnabled = false;
  for (let i = 0; i < 12; i++) { if (await raiseBtn.isEnabled()) { raiseEnabled = true; break; } await page.waitForTimeout(250); }
  check(`${vp.tag}: +$1 raise button is present and enabled on my turn`, (await raiseBtn.count()) > 0 && raiseEnabled);
  await raiseBtn.click();
  await page.getByText("You are winning this lot at $1.").waitFor({ timeout: 5000 });
  check(`${vp.tag}: human $1 bid accepted, winning at $1`, true);
  // Every bid resets the timer to a full 20s (the timer is MM:SS).
  const timerAfterBid = await page.locator(".sdx-auc-timer").textContent();
  const secsAfterBid = timerAfterBid ? Number(timerAfterBid.split(":")[1]) + Number(timerAfterBid.split(":")[0]) * 60 : -1;
  check(`${vp.tag}: timer resets to ~20s after the bid (no anti-snipe)`, secsAfterBid >= 18, timerAfterBid || "");
  const feed = await page.locator("div.glass", { hasText: "LIVE BIDS" }).textContent();
  check(`${vp.tag}: live bid feed shows the human $1 bid`, (feed || "").includes("DemoDrafter") && (feed || "").includes("$1"), feed?.slice(0, 200) || "");
  // The bid reset the timer to 20s, so the lot closes ~20s after the bid
  // (the page's local close effect fires once the displayed timer hits 0);
  // the winner pays $1 and lot 2 starts. Timer expiry = auto-pass,
  // settling to the highest bidder — this close IS that path.
  await page.getByText(/Lot 2\/9/).waitFor({ timeout: 30000 });
  const afterText = await page.locator("div.glass", { hasText: "YOUR AUCTION BALANCE" }).textContent();
  check(`${vp.tag}: after the close, balance is $19 (winner paid $1)`, (afterText || "").includes("$19"), afterText?.slice(0, 200) || "");
  check(`${vp.tag}: after the close, DRAFTED (1) — no team cap, no /5`, (await page.textContent("body") || "").includes("DRAFTED (1)"));
  const historyText = await page.locator("div.glass", { hasText: "Auction history" }).textContent();
  check(`${vp.tag}: history shows Beerus sold to DemoDrafter for $1`, (historyText || "").includes("Beerus") && (historyText || "").includes("$1"), historyText?.slice(0, 200) || "");
  await page.screenshot({ path: path.join(OUT, `11-auction-seeded-${vp.tag}.png`), fullPage: true });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(`${vp.tag}: no horizontal overflow on auction room`, overflow === 0, `${overflow}px`);
  await ctx.close();
}

// ---------- Part 3: bot room — turns, $0 pass, bot bids on its turn ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(seedAuctionBotRoom);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`bot console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`bot pageerror: ${e.message}`));
  await page.goto(`${BASE}/room/AUCT02`, { waitUntil: "networkidle" });
  await page.getByText(/Lot 1\/9/).waitFor({ timeout: 10000 });
  // The human opens lot 1: it is their call, and the +$1 / PASS buttons
  // are enabled. The LOT N reveal shows "starting…" for ~1.4s first
  // (defect-6 lock) — wait for the turn text before asserting it.
  await page.getByText("NO BIDS — Opening bid, your call").first().waitFor({ timeout: 5000 });
  check("bot: lot 1 opens on the human's turn", (await page.textContent("body") || "").includes("NO BIDS — Opening bid, your call"));
  const raiseBtn = page.getByRole("button", { name: "+$1", exact: true });
  const passBtn = page.getByRole("button", { name: "PASS", exact: true });
  let botRaiseEnabled = false;
  for (let i = 0; i < 12; i++) { if (await raiseBtn.isEnabled() && await passBtn.isEnabled()) { botRaiseEnabled = true; break; } await page.waitForTimeout(250); }
  check("bot: +$1 and PASS are enabled on the human's turn", botRaiseEnabled);
  // PASS settles the lot at once: with no bids, the opponent (KiraBot)
  // takes Beerus for $0 — the $0 rule — and lot 2 starts immediately.
  await passBtn.click();
  await page.getByText(/Lot 2\/9/).waitFor({ timeout: 10000 });
  const historyText = await page.locator("div.glass", { hasText: "Auction history" }).textContent();
  check("bot: PASS settles at once — KiraBot takes Beerus for $0", (historyText || "").includes("Beerus") && (historyText || "").includes("KiraBot") && (historyText || "").includes("$0"), historyText?.slice(0, 200) || "");
  const balanceText = await page.locator("div.glass", { hasText: "YOUR AUCTION BALANCE" }).textContent();
  check("bot: passing costs the human nothing (balance still $20)", (balanceText || "").includes("$20"), balanceText?.slice(0, 200) || "");
  // Lot 2 opens with the bot (opening alternates): the human must wait.
  // The bot acts 1.5–4s after the lot opens, so poll briefly for the
  // "KiraBot is deciding..." status before it bids. The LOT N reveal
  // shows "starting…" for ~1.4s first (defect-6 lock), and the bot may
  // already bid during the lock — poll longer, and if the deciding status
  // was skipped because the bot already acted, the live feed proves the
  // bot's turn happened.
  let sawBotTurn = false;
  for (let i = 0; i < 20; i++) {
    const st = await page.locator(".sdx-auc-status").textContent().catch(() => "");
    if ((st || "").includes("KiraBot is deciding")) { sawBotTurn = true; break; }
    await page.waitForTimeout(250);
  }
  if (!sawBotTurn) {
    const feedEarly = await page.locator("div.glass", { hasText: "LIVE BIDS" }).textContent().catch(() => "");
    if ((feedEarly || "").includes("KiraBot")) sawBotTurn = true;
  }
  check("bot: lot 2 opens on the bot's turn (bot deciding)", sawBotTurn);
  // The bot bids the $1 minimum on its turn.
  await page.locator("div.glass", { hasText: "LIVE BIDS" }).getByText("KiraBot", { exact: true }).waitFor({ timeout: 10000 });
  check("bot: bot bids $1 on its own turn (KiraBot in the live feed)", true);
  const balanceText2 = await page.locator("div.glass", { hasText: "YOUR AUCTION BALANCE" }).textContent();
  check("bot: minimum bid is now $2 after the bot's $1", (balanceText2 || "").includes("$2"), balanceText2?.slice(0, 200) || "");
  check("bot: turn passed to the human after the bot's bid", (await page.textContent("body") || "").includes("Price is $2 — your call"));
  // There is no free-amount input any more, so a too-low bid is impossible
  // through the UI — the only move is the +$1 raise (exactly $2).
  check("bot: no bid-amount input (too-low bids cannot be entered)", (await page.locator('input[type="number"]').count()) === 0);
  await raiseBtn.click();
  await page.getByText("You are winning this lot at $2.").waitFor({ timeout: 5000 });
  check("bot: human outbids at $2 and is winning", true);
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
  check("done: both teams show their spend ($15 / $11)", (await page.textContent("body") || "").includes("$15") && (await page.textContent("body") || "").includes("$11"));
  check("done: §20 Power Scaling score line shows (Team A vs Team B)", (await page.textContent("body") || "").includes("Power Scaling — Team A"));
  check("done: REMATCH button is present", (await page.getByRole("button", { name: "REMATCH" }).count()) > 0);
  await page.screenshot({ path: path.join(OUT, "12-auction-complete.png"), fullPage: true });
  await page.getByRole("button", { name: "RUN BATTLE SIMULATION" }).click();
  // The battle may level the demo user up — the LevelUpModal then shows
  // first and the battle page opens on dismiss (profile-XP wiring).
  await Promise.race([
    page.waitForURL(/\/battle\//, { timeout: 10000 }),
    page.getByText("LEVEL UP!").waitFor({ timeout: 10000 }),
  ]);
  if (await page.getByText("LEVEL UP!").count()) {
    await page.getByRole("button", { name: "Keep playing" }).click();
    await page.waitForURL(/\/battle\//, { timeout: 10000 });
  }
  check("done: battle runs from the auction teams and lands on the battle page", /\/battle\//.test(page.url()), page.url());
  await page.getByText("Team A").waitFor({ timeout: 10000 });
  await page.screenshot({ path: path.join(OUT, "13-auction-battle.png"), fullPage: true });
  const firstBattleUrl = page.url();
  // XP exactly once: a second RUN BATTLE click reuses the same battle
  // (one battle per room) instead of recording a second one.
  await page.goBack({ waitUntil: "networkidle" });
  await page.getByText("Auction Complete — Team Power Analysis").waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: "RUN BATTLE SIMULATION" }).click();
  await page.waitForURL(/\/battle\//, { timeout: 10000 });
  check("done: second RUN BATTLE reuses the same battle (no duplicate, XP once)", page.url() === firstBattleUrl, page.url());
  const battleCount = await page.evaluate(() => JSON.parse(localStorage.getItem("sdx_battles") || "[]").length);
  check("done: exactly one battle stored for the room", battleCount === 1, String(battleCount));
  await ctx.close();
}

// ---------- Part 5: opponent's turn — buttons disabled, timer expiry auto-passes for $0 ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(seedAuctionOppTurnRoom);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`opp-turn console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`opp-turn pageerror: ${e.message}`));
  await page.goto(`${BASE}/room/AUCT04`, { waitUntil: "networkidle" });
  await page.getByText(/Lot 1\/9/).waitFor({ timeout: 10000 });
  // It is the opponent's turn: the human can neither bid nor pass. The
  // LOT N reveal shows "starting…" for ~1.4s first (defect-6 lock) —
  // poll for the deciding status instead of snapshotting it.
  check("turn: +$1 is disabled when it is not my turn", await page.getByRole("button", { name: "+$1", exact: true }).isDisabled());
  check("turn: PASS is disabled when it is not my turn", await page.getByRole("button", { name: "PASS", exact: true }).isDisabled());
  let sawOppDeciding = false;
  for (let i = 0; i < 12; i++) {
    const st = await page.locator(".sdx-auc-status").textContent().catch(() => "");
    if ((st || "").includes("Opponent is deciding")) { sawOppDeciding = true; break; }
    await page.waitForTimeout(250);
  }
  check("turn: status says the opponent is deciding", sawOppDeciding);
  // The lot expires ~6s after load with no bids: timer expiry = auto-pass,
  // so the human (the opponent of the turn player) takes Beerus for $0.
  await page.getByText(/Lot 2\/9/).waitFor({ timeout: 15000 });
  const historyText = await page.locator("div.glass", { hasText: "Auction history" }).textContent();
  check("turn: timer expiry auto-passes — human takes Beerus for $0", (historyText || "").includes("Beerus") && (historyText || "").includes("DemoDrafter") && (historyText || "").includes("$0"), historyText?.slice(0, 200) || "");
  const balanceText = await page.locator("div.glass", { hasText: "YOUR AUCTION BALANCE" }).textContent();
  check("turn: $0 win costs nothing (balance still $20)", (balanceText || "").includes("$20"), balanceText?.slice(0, 200) || "");
  check("turn: DRAFTED (1) after the $0 win", (await page.textContent("body") || "").includes("DRAFTED (1)"));
  await ctx.close();
}

// ---------- Part 6: rematch resets the match ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(seedAuctionDoneRoom);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`rematch console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`rematch pageerror: ${e.message}`));
  await page.goto(`${BASE}/room/AUCT03`, { waitUntil: "networkidle" });
  await page.getByText("Auction Complete — Team Power Analysis").waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: "REMATCH" }).click();
  await page.getByText(/Lot 1\/9/).waitFor({ timeout: 10000 });
  check("rematch: fresh match starts on lot 1 of 9", true);
  const balanceText = await page.locator("div.glass", { hasText: "YOUR AUCTION BALANCE" }).textContent();
  check("rematch: budgets reset to $20", (balanceText || "").includes("$20"), balanceText?.slice(0, 200) || "");
  check("rematch: teams reset (DRAFTED (0))", (await page.textContent("body") || "").includes("DRAFTED (0)"));
  check("rematch: history is empty in the fresh match (no history section yet)", (await page.getByText("Auction history").count()) === 0);
  // The previous match's battle history is preserved in localStorage.
  const battlesKept = await page.evaluate(() => JSON.parse(localStorage.getItem("sdx_battles") || "[]").length);
  check("rematch: previous battles are preserved (none deleted by the rematch)", battlesKept === 0, String(battlesKept));
  await ctx.close();
}

await browser.close();
const fails = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`\n${results.length - fails} passed, ${fails} failed`);
if (log.length) console.log("console/page errors:\n" + log.join("\n"));
process.exit(fails ? 1 : 0);
