// E2E for the Anime Auction redesign (sakura reference layout) — run
// against the LOCAL-mode production build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3100   (one shell)
//   SDX_BASE=http://localhost:3100 node scripts/e2e-auction-redesign.mjs      (another)
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
// Verifies, in a real browser: the redesigned live-lot screen (season pill,
// ANIME AUCTION title, lot pill + mm:ss timer, 3-column desktop / stacked
// mobile, video-verified status texts, +$1 bidding the minimum, PASS
// settling the lot at once ($0 rule), insufficient-cash warning,
// settlement-only budgets, purchase messages, opponent-leads border,
// SOLD + HA taunt), the $0 display path (a $0 win renders as a win, never
// as unsold), and the redesigned victory screen (real totals, MVP strip,
// XP, Match Completed, all four links) from a seeded auction-complete room.
// Classic rules (Sumit-approved 2026-12-10): 9 lots, $0 start, exactly
// +$1 per bid, alternating turns, no team cap.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3100";
const OUT = path.resolve("docs/live-preview/auction-redesign");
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

const exe = process.env.CHROMIUM_EXE || `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;
const results = [];
const errors = [];
function check(name, cond, extra = "") {
  results.push({ name, ok: !!cond, extra });
  console.log(`  ${cond ? "PASS" : "FAIL"} ${name} ${extra}`);
}
const overflow = async (page) => {
  const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  return r.sw <= r.iw;
};
const trackErrors = (page, tag) => {
  page.on("pageerror", (e) => errors.push(`${tag} pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errors.push(`${tag} console error: ${m.text()}`); });
};
const seedRoom = (room, extra = "") => seedUser.replace(`localStorage.setItem("sdx_rooms", "[]");`, `localStorage.setItem("sdx_rooms", JSON.stringify([${JSON.stringify(room)}]));`) + extra;
const withEndsAt = (ms) => `(() => { const rooms = JSON.parse(localStorage.getItem("sdx_rooms")); const r = rooms[0]; const now = Date.now(); r.auction.endsAt = now + ${ms}; r.auction.startedAt = now; localStorage.setItem("sdx_rooms", JSON.stringify(rooms)); })();`;

const browser = await chromium.launch({ executablePath: exe });

// ---------- Part 1: live lot — layout, status texts, +$1, settlement-only, PASS, re-enable ----------
{
  const room = {
    code: "RD01", name: "Redesign Live Room", hostId: "demo-user", hostName: "DemoDrafter",
    mode: "auction", universe: "all", teamSize: 5, rounds: 5, timerSec: 60, playerLimit: 2,
    budget: null, isPublic: true, status: "drafting",
    players: [{ id: "demo-user", name: "DemoDrafter" }], draft: null,
    auction: {
      players: ["demo-user"], pool: POOL, index: 0, status: "running", current: "beerus",
      endsAt: 0, highBid: null, bids: [],
      balances: { "demo-user": 20 }, wins: { "demo-user": [] }, unsold: [], history: [], startedAt: 0,
      poolSize: 9, turnPlayerId: "demo-user", openingPlayerId: "demo-user", version: 0,
    },
    createdAt: "2026-12-08T10:00:00.000Z",
  };
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedRoom(room, withEndsAt(25000)));
  const page = await ctx.newPage();
  trackErrors(page, "live-desktop");
  await page.goto(`${BASE}/room/RD01`, { waitUntil: "networkidle" });
  await page.getByText(/Lot 1\/9/).waitFor({ timeout: 10000 });
  check("live: season pill shown", await page.getByText("SAKURA SEASON IN THE MULTIVERSE").count() > 0);
  check("live: ANIME AUCTION title + POWER SCALING subtitle", (await page.getByText("ANIME AUCTION").count()) > 0 && (await page.getByText("— POWER SCALING —").count()) > 0);
  check("live: lot pill shows Lot 1/9", await page.getByText(/Lot 1\/9 • POWER SCALING/).count() > 0);
  const timerText = await page.locator(".sdx-auc-timer").first().textContent();
  check("live: timer in mm:ss format", /^\d{2}:\d{2}$/.test(timerText || ""), timerText || "");
  // 3-column desktop layout: YOU left, lot center, OPPONENT right.
  const boxes = await page.evaluate(() => {
    const panels = [...document.querySelectorAll(".sdx-auc-panel")].map((el) => el.getBoundingClientRect());
    const center = document.querySelector(".sdx-auc-center")?.getBoundingClientRect();
    return { you: panels[0], center, opp: panels[1] };
  });
  check("live: 3-column layout on desktop (YOU | lot | OPPONENT)", !!boxes.you && !!boxes.center && !!boxes.opp && boxes.you.x < boxes.center.x && boxes.center.x < boxes.opp.x, JSON.stringify({ youX: boxes.you?.x, centerX: boxes.center?.x, oppX: boxes.opp?.x }));
  check("live: starburst reveal element on the lot card", await page.locator(".sdx-auc-starburst").count() === 1);
  // Defect-6 fix: the LOT N reveal shows "starting…" for ~1.4s first —
  // wait for the turn text before asserting it.
  await page.getByText("NO BIDS — Opening bid, your call").first().waitFor({ timeout: 5000 });
  check("live: status is NO BIDS — Opening bid, your call", await page.getByText("NO BIDS — Opening bid, your call").count() > 0);
  // Phase 2: RD01 seeds a 1-player room, so the right panel renders only
  // "No opponent in the room yet" instead of the full opponent skeleton —
  // only the YOU panel shows the drafted empty state now.
  check("live: YOU panel shows the drafted empty state; right panel says no opponent yet", (await page.getByText("No fighters drafted yet. Start winning bids!").count()) === 1 && (await page.getByText("No opponent in the room yet").count()) === 1);
    await page.locator(".sdx-auction").scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
await page.screenshot({ path: path.join(OUT, "01-gameplay-desktop.png") });
  // +$1 bids the minimum ($1) in one click.
  await page.getByRole("button", { name: "+$1", exact: true }).click();
  await page.getByText("You are winning this lot at $1.").waitFor({ timeout: 5000 });
  check("live: +$1 places the $1 minimum bid", true);
  // Phase 2: the status line names the deciding player (activeAuctionLabel:
  // name + team), not the generic "Opponent". RD01 seeds a 1-player room,
  // so after my bid the turn wraps back to me — "DemoDrafter (Team A)".
  // (In a 2-player room with KiraBot it reads "KiraBot (Team B)".)
  check("live: status becomes DemoDrafter (Team A) is deciding... while I lead", await page.getByText("DemoDrafter (Team A) is deciding...").count() > 0);
  check("live: bid pill shows YOUR BID $1", await page.getByText("YOUR BID").count() > 0);
  // Settlement-only: leading a bid must NOT move the budget ($20 still).
  const balanceWhileLeading = await page.locator("div.glass", { hasText: "YOUR AUCTION BALANCE" }).textContent();
  check("live: budget stays $20 while merely leading (settlement-only)", (balanceWhileLeading || "").includes("$20"), balanceWhileLeading?.slice(0, 120) || "");
  // The $1 bid reset the timer to 20s, so lot 1 closes ~20s after the bid:
  // I win, pay $1, lot 2 starts.
  await page.getByText(/Lot 2\/9/).waitFor({ timeout: 30000 });
  check("live: purchase message You bought it for $1! shown after the win", await page.getByText("You bought it for $1!").count() > 0);
  const balanceAfter = await page.locator("div.glass", { hasText: "YOUR AUCTION BALANCE" }).textContent();
  check("live: budget drops to $19 only at settlement", (balanceAfter || "").includes("$19"), balanceAfter?.slice(0, 120) || "");
  // PASS settles the lot AT ONCE (Classic — no sit-out any more): with no
  // bids on lot 2, the human takes goku-ui for $0 and lot 3 starts at once.
  await page.getByRole("button", { name: "PASS", exact: true }).click();
  await page.getByText(/Lot 3\/9/).waitFor({ timeout: 10000 });
  check("live: PASS settles lot 2 at once and lot 3 starts immediately", true);
  check("live: purchase message You bought it for $0! shown after the $0 win", await page.getByText("You bought it for $0!").count() > 0);
  // Defect-6 fix: lot 3 just started, so the reveal lock is up for
  // ~1.4s — poll until +$1 is enabled and the turn text shows.
  let lot3Enabled = false;
  for (let i = 0; i < 12; i++) { if (!(await page.getByRole("button", { name: "+$1", exact: true }).isDisabled())) { lot3Enabled = true; break; } await page.waitForTimeout(250); }
  check("live: +$1 is enabled on the new lot (my turn again)", lot3Enabled);
  await page.getByText("NO BIDS — Opening bid, your call").first().waitFor({ timeout: 5000 });
  check("live: status is NO BIDS — Opening bid, your call on lot 3", await page.getByText("NO BIDS — Opening bid, your call").count() > 0);
  check("live: no 'Passed this lot' state any more (PASS settles, not sits out)", (await page.getByText("Passed this lot").count()) === 0);
    await page.locator(".sdx-auction").scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
await page.screenshot({ path: path.join(OUT, "02-gameplay-passed-desktop.png") });
  check("live: no horizontal overflow (desktop)", await overflow(page));
  await ctx.close();
}

// ---------- Part 2: opponent leads — status, red border, SOLD + HA + purchase message ----------
{
  const room = {
    code: "RD02", name: "Redesign Bot Room", hostId: "demo-user", hostName: "DemoDrafter",
    mode: "auction", universe: "all", teamSize: 5, rounds: 5, timerSec: 60, playerLimit: 2,
    budget: null, isPublic: true, status: "drafting",
    players: [{ id: "demo-user", name: "DemoDrafter" }, bot1], draft: null,
    auction: {
      players: ["demo-user", "bot-1"], pool: POOL, index: 0, status: "running", current: "beerus",
      endsAt: 0, highBid: null, bids: [],
      balances: { "demo-user": 20, "bot-1": 20 }, wins: { "demo-user": [], "bot-1": [] }, unsold: [], history: [], startedAt: 0,
      poolSize: 9, turnPlayerId: "demo-user", openingPlayerId: "demo-user", version: 0,
    },
    createdAt: "2026-12-08T10:00:00.000Z",
  };
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedRoom(room, withEndsAt(16000)));
  const page = await ctx.newPage();
  trackErrors(page, "opp-leads");
  await page.goto(`${BASE}/room/RD02`, { waitUntil: "networkidle" });
  await page.getByText(/Lot 1\/9/).waitFor({ timeout: 10000 });
  // Turns: the human opens lot 1, so the bot cannot bid first — the human
  // bids $1, the turn passes, and the bot counters at $2 within ~4s.
  await page.getByRole("button", { name: "+$1", exact: true }).click();
  await page.getByText("You are winning this lot at $1.").waitFor({ timeout: 5000 });
  await page.locator("div.glass", { hasText: "LIVE BIDS" }).getByText("KiraBot", { exact: true }).waitFor({ timeout: 10000 });
  // Phase 2: the bid pill names the leading player (upper-cased), not the
  // generic "OPPONENT" — KiraBot leads here.
  check("opp: bot counters at $2 on its turn, pill shows KIRABOT LEADS $2", await page.getByText("KIRABOT LEADS").count() > 0);
  check("opp: status is Price is $3 — your call", await page.getByText("Price is $3 — your call").count() > 0);
  check("opp: lot card has the red opponent-leads border", await page.locator(".sdx-auc-char-opp").count() === 1);
    await page.locator(".sdx-auction").scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
await page.screenshot({ path: path.join(OUT, "03-opponent-leads-desktop.png") });
  // Outbid at $3 with +$1, then stay out — the bot counters at $4 and the
  // lot expires with the bot winning (timer expiry = auto-pass by the human).
  await page.getByRole("button", { name: "+$1", exact: true }).click();
  await page.getByText("You are winning this lot at $3.").waitFor({ timeout: 5000 });
  check("opp: +$1 outbids at $3", true);
  await page.getByText("SOLD").waitFor({ timeout: 30000 });
  check("opp: SOLD stamp appears when the opponent wins the lot", true);
  check("opp: HA taunt shows near the opponent panel with the SOLD celebration", await page.locator(".sdx-auc-ha").count() === 1);
  const settlement = await page.locator(".sdx-auc-settlement").textContent();
  check("opp: purchase message names the opponent winner", /KiraBot bought it for \$\d+/.test(settlement || ""), settlement || "");
    await page.locator(".sdx-auction").scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
await page.screenshot({ path: path.join(OUT, "04-sold-ha-desktop.png") });
  check("opp: no horizontal overflow (desktop)", await overflow(page));
  await ctx.close();
}

// ---------- Part 3: insufficient cash — verbatim warning, +$1 grey/disabled, PASS open ----------
{
  const room = {
    code: "RD03", name: "Redesign Poor Room", hostId: "demo-user", hostName: "DemoDrafter",
    mode: "auction", universe: "all", teamSize: 5, rounds: 5, timerSec: 60, playerLimit: 2,
    budget: null, isPublic: true, status: "drafting",
    players: [{ id: "demo-user", name: "DemoDrafter" }, bot1], draft: null,
    auction: {
      // Reachable state: $1 left, opponent leads at $5, minimum raise $6.
      players: ["demo-user", "bot-1"], pool: POOL, index: 0, status: "running", current: "beerus",
      endsAt: 0, highBid: { playerId: "bot-1", amount: 5, at: 0 },
      bids: [{ playerId: "bot-1", amount: 5, at: 0 }],
      balances: { "demo-user": 1, "bot-1": 20 }, wins: { "demo-user": [], "bot-1": [] }, unsold: [], history: [], startedAt: 0,
      poolSize: 9, turnPlayerId: "demo-user", openingPlayerId: "demo-user", version: 0,
    },
    createdAt: "2026-12-08T10:00:00.000Z",
  };
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedRoom(room, withEndsAt(25000)));
  const page = await ctx.newPage();
  trackErrors(page, "insufficient");
  await page.goto(`${BASE}/room/RD03`, { waitUntil: "networkidle" });
  await page.getByText(/Lot 1\/9/).waitFor({ timeout: 10000 });
  // Defect-6 fix: the LOT N reveal shows "starting…" for ~1.4s first —
  // wait for the cash warning before asserting it.
  await page.getByText("Not enough cash to raise — you can only pass.").first().waitFor({ timeout: 5000 });
  check("poor: verbatim warning shown when minBid exceeds balance", await page.getByText("Not enough cash to raise — you can only pass.").count() > 0);
  check("poor: +$1 is grey/disabled", await page.getByRole("button", { name: "+$1", exact: true }).isDisabled());
  check("poor: no bid-amount input (only +$1 and PASS exist)", (await page.locator('input[type="number"]').count()) === 0);
  // Defect-6 fix: PASS is locked for ~1.4s by the lot reveal — poll
  // until it is available (insufficient cash still leaves PASS open).
  let passAvailable = false;
  for (let i = 0; i < 12; i++) { if (!(await page.getByRole("button", { name: "PASS", exact: true }).isDisabled())) { passAvailable = true; break; } await page.waitForTimeout(250); }
  check("poor: PASS stays available", passAvailable);
  check("poor: budget shows the real $1", (await page.locator("div.glass", { hasText: "YOUR AUCTION BALANCE" }).textContent() || "").includes("$1"));
    await page.locator(".sdx-auction").scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
await page.screenshot({ path: path.join(OUT, "05-insufficient-desktop.png") });
  check("poor: no horizontal overflow (desktop)", await overflow(page));
  await ctx.close();
}

// ---------- Part 4: victory screen — real totals, $0 win, MVP strip, links (desktop) ----------
const doneRoom = {
  code: "RD04", name: "Redesign Done Room", hostId: "demo-user", hostName: "DemoDrafter",
  mode: "auction", universe: "all", teamSize: 5, rounds: 5, timerSec: 60, playerLimit: 2,
  budget: null, isPublic: true, status: "lobby",
  players: [{ id: "demo-user", name: "DemoDrafter" }, bot1], draft: null,
  auction: {
    players: ["demo-user", "bot-1"], pool: POOL, poolSize: 9, index: 9, status: "done", current: null,
    endsAt: 0, highBid: null, bids: [],
    // $0 rule display path — now REAL (every lot awards a character):
    // Beerus won for $0 on an opening pass.
    balances: { "demo-user": 6, "bot-1": 9 },
    wins: { "demo-user": ["beerus", "goku-ui", "gojo", "saitama", "sukuna"], "bot-1": ["naruto-kcm", "luffy-gear5", "ichigo-bankai", "goku-base"] },
    unsold: [],
    history: [
      { characterId: "beerus", winnerId: "demo-user", amount: 0 },
      { characterId: "goku-ui", winnerId: "demo-user", amount: 5 },
      { characterId: "gojo", winnerId: "demo-user", amount: 4 },
      { characterId: "saitama", winnerId: "demo-user", amount: 3 },
      { characterId: "sukuna", winnerId: "demo-user", amount: 2 },
      { characterId: "naruto-kcm", winnerId: "bot-1", amount: 4 },
      { characterId: "luffy-gear5", winnerId: "bot-1", amount: 3 },
      { characterId: "ichigo-bankai", winnerId: "bot-1", amount: 2 },
      { characterId: "goku-base", winnerId: "bot-1", amount: 2 },
    ],
    startedAt: 0, turnPlayerId: null, openingPlayerId: "demo-user", version: 9,
  },
  createdAt: "2026-12-08T10:00:00.000Z",
};
const runBattleToVictory = async (page) => {
  await page.getByText("Auction Complete — Team Power Analysis").waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: "RUN BATTLE SIMULATION" }).click();
  await Promise.race([
    page.waitForURL(/\/battle\//, { timeout: 10000 }),
    page.getByText("LEVEL UP!").waitFor({ timeout: 10000 }),
  ]);
  if (await page.getByText("LEVEL UP!").count()) {
    await page.getByRole("button", { name: "Keep playing" }).click();
    await page.waitForURL(/\/battle\//, { timeout: 10000 });
  }
  await page.getByRole("heading", { name: "Match Record" }).waitFor({ timeout: 10000 });
  // Skip the round reveal straight to the result.
  const skip = page.getByRole("button", { name: "Skip to result" });
  // Guarded: the button unmounts the moment the round finishes, so a
  // click racing the reveal can detach mid-action — swallow it, the
  // battle already advanced to victory on its own.
  if (await skip.count()) { try { await skip.click({ timeout: 3000 }); } catch { /* already at victory */ } }
  await page.getByTestId("battle-victory").waitFor({ timeout: 10000 });
};
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedRoom(doneRoom));
  const page = await ctx.newPage();
  trackErrors(page, "victory-desktop");
  await page.goto(`${BASE}/room/RD04`, { waitUntil: "networkidle" });
  await runBattleToVictory(page);
  const victory = page.getByTestId("battle-victory");
  const vText = (await victory.textContent()) || "";
  check("victory: VICTORY or DEFEAT title for the viewer", /VICTORY|DEFEAT/.test(vText), vText.slice(0, 120));
  check("victory: winner pill ❀ NAME WINS ❀", /❀ .* WINS ❀/.test(vText));
  check("victory: Team X Wins — line kept", /Wins —/.test(vText));
  check("victory: both teams drafted with real prices incl. the $0 win", vText.includes("Beerus") && vText.includes("$0") && vText.includes("$5"));
  check("victory: TOTAL SPENT $14 / $11 from real prices", vText.includes("$14") && vText.includes("$11"));
  check("victory: REMAINING CASH $6 / $9", vText.includes("$6") && vText.includes("$9"));
  check("victory: MVP strip shows the §20 Power Scaling MVP", /MVP:/.test(vText));
  check("victory: Best Value from real rating-per-dollar", /Best Value:/.test(vText));
  check("victory: Highest Purchase shown", /Highest Purchase:/.test(vText));
  check("victory: XP strip shows the real +100/+25 rule for the viewer", /XP \+100|XP \+25/.test(vText));
  check("victory: Match Completed 9/9 from real lots closed", vText.includes("9/9"));
  check("victory: no Coins anywhere (SPYDEX has no coins)", !/Coins \+/.test(vText));
  check("victory: REMATCH link goes to /create", (await page.getByText("Rematch — New Room").getAttribute("href")) === "/create");
  check("victory: PLAY AGAIN link goes to /games", (await page.getByText("PLAY AGAIN").getAttribute("href")) === "/games");
  check("victory: RETURN TO LOBBY link goes to the room", (await page.getByText("RETURN TO LOBBY").getAttribute("href")) === "/room/RD04");
  check("victory: VIEW RESULTS & VOTE link kept", (await page.getByText("VIEW RESULTS & VOTE").getAttribute("href") || "").startsWith("/results/"));
  check("victory: Share Result button present", (await page.getByText("Share Result").count()) === 1);
  check("victory: Back to Home link goes to /", (await page.getByText("Back to Home").getAttribute("href")) === "/");
  await victory.scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  // Element screenshot: captures the whole panel (title → buttons) even
  // though the fixed navbar covers the panel top in a viewport shot.
  await victory.screenshot({ path: path.join(OUT, "06-victory-desktop.png") });
  check("victory: no horizontal overflow (desktop)", await overflow(page));
  await ctx.close();
}

// ---------- Part 5: mobile 390 — stacked layout + victory ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(seedRoom({
    code: "RD01", name: "Redesign Live Room", hostId: "demo-user", hostName: "DemoDrafter",
    mode: "auction", universe: "all", teamSize: 5, rounds: 5, timerSec: 60, playerLimit: 2,
    budget: null, isPublic: true, status: "drafting",
    players: [{ id: "demo-user", name: "DemoDrafter" }], draft: null,
    auction: {
      players: ["demo-user"], pool: POOL, index: 0, status: "running", current: "beerus",
      endsAt: 0, highBid: null, bids: [],
      balances: { "demo-user": 20 }, wins: { "demo-user": [] }, unsold: [], history: [], startedAt: 0,
      poolSize: 9, turnPlayerId: "demo-user", openingPlayerId: "demo-user", version: 0,
    },
    createdAt: "2026-12-08T10:00:00.000Z",
  }, withEndsAt(25000)));
  const page = await ctx.newPage();
  trackErrors(page, "live-mobile");
  await page.goto(`${BASE}/room/RD01`, { waitUntil: "networkidle" });
  await page.getByText(/Lot 1\/9/).waitFor({ timeout: 10000 });
  const mBoxes = await page.evaluate(() => {
    const panels = [...document.querySelectorAll(".sdx-auc-panel")].map((el) => el.getBoundingClientRect());
    const center = document.querySelector(".sdx-auc-center")?.getBoundingClientRect();
    return { you: panels[0], center, opp: panels[1], iw: window.innerWidth };
  });
  check("mobile: center lot first, panels stacked below", !!mBoxes.center && !!mBoxes.you && !!mBoxes.opp && mBoxes.center.y < mBoxes.you.y && mBoxes.you.y < mBoxes.opp.y, JSON.stringify({ centerY: mBoxes.center?.y, youY: mBoxes.you?.y, oppY: mBoxes.opp?.y }));
  check("mobile: panels span the full width", !!mBoxes.you && mBoxes.you.width >= mBoxes.iw - 40, String(mBoxes.you?.width));
  await page.locator(".sdx-auction").scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, "07-gameplay-mobile.png") });
  check("mobile: no horizontal overflow on the live lot", await overflow(page));
  await ctx.close();
}
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(seedRoom(doneRoom));
  const page = await ctx.newPage();
  trackErrors(page, "victory-mobile");
  await page.goto(`${BASE}/room/RD04`, { waitUntil: "networkidle" });
  await runBattleToVictory(page);
  await page.getByTestId("battle-victory").waitFor({ timeout: 10000 });
  await page.getByTestId("battle-victory").scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  await page.getByTestId("battle-victory").screenshot({ path: path.join(OUT, "08-victory-mobile.png") });
  check("mobile: victory renders with the MVP strip", ((await page.getByTestId("battle-victory").textContent()) || "").includes("MVP:"));
  check("mobile: no horizontal overflow on victory", await overflow(page));
  await ctx.close();
}

await browser.close();
const fails = results.filter((r) => !r.ok).length;
const appErrors = errors.filter((e) => !/ERR_TUNNEL_CONNECTION_FAILED|WebSocket|wss:\/\//.test(e));
console.log(`\n${results.length - fails} passed, ${fails} failed`);
if (appErrors.length) { console.log("app console/page errors:\n" + appErrors.join("\n")); process.exit(1); }
if (errors.length) console.log(`(ignored non-app errors: ${errors.length})`);
process.exit(fails ? 1 : 0);
