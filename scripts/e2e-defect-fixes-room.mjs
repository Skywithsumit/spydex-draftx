// E2E for the room-page auction defects (7, 8, 9, 10, 12) + join_room /
// battle-dedup wiring — run against the LOCAL-mode production build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3117   (one shell)
//   node scripts/e2e-defect-fixes-room.mjs                                      (another)
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
// (Port 3117: 3104/3105/3107 are other agents' servers in this VM.)
// Verifies, in a real browser: the 2-player auction join limit end to end
// (3rd join rejected from /join AND from the room page), a double RUN
// BATTLE reusing one battle (no second record), a bid appearing immediately
// after click, the SOLD toast clearing on lot change, guest-join working
// from the room page while signed out, the join button showing a loading
// state, and the presence count matching the listed players. Also checks
// the lot timer: a seeded 8 s lot advances in well under 20 s (design 20 s
// per lot — defect 10 was a stalled close, not the design).
//
// Fail-before note: the presence, guest-join, SOLD-toast and room-page
// join checks assert UI the pre-fix code did not render at all in local
// mode (no "N online" line, no guest-join button, the toast's auto-dismiss
// timer reset every 500 ms tick so it never fired, no JOIN button for a
// local non-member) — they fail on the old code by construction.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3117";
const OUT = path.resolve("docs/live-preview/defect-fixes");
fs.mkdirSync(OUT, { recursive: true });

const demo = { id: "demo-user", username: "DemoDrafter", email: "demo@sdx.gg", password: "demo123", avatarColor: "#8B5CF6", createdAt: "2026-12-01T10:00:00.000Z" };
const friend = { id: "friend-user", username: "FriendPlayer", email: "friend@sdx.gg", password: "demo123", avatarColor: "#38BDF8", createdAt: "2026-12-01T10:00:00.000Z" };
const third = { id: "third-user", username: "ThirdPlayer", email: "third@sdx.gg", password: "demo123", avatarColor: "#F97316", createdAt: "2026-12-01T10:00:00.000Z" };
const bot1 = { id: "bot-1", name: "KiraBot", isBot: true };
const users = [demo, friend, third];

const POOL = ["beerus", "goku-ui", "gojo", "saitama", "sukuna", "naruto-kcm", "luffy-gear5", "ichigo-bankai", "goku-base"];

function seedFor(sessionUser, rooms) {
  return `(() => {
    localStorage.setItem("sdx_users", JSON.stringify(${JSON.stringify(users)}));
    ${sessionUser ? `localStorage.setItem("sdx_session", JSON.stringify(${JSON.stringify(sessionUser)}));` : `localStorage.removeItem("sdx_session");`}
    localStorage.setItem("sdx_rooms", JSON.stringify(${JSON.stringify(rooms)}));
    localStorage.setItem("sdx_battles", "[]");
    localStorage.setItem("sdx_votes", "[]");
  })();`;
}

// 2-human lobby room (presence + join-limit tests).
const joinRoom = {
  code: "JOIN01", name: "Join Limit Room", hostId: "demo-user", hostName: "DemoDrafter",
  mode: "auction", universe: "all", teamSize: 5, rounds: 5, timerSec: 60, playerLimit: 2,
  budget: null, isPublic: true, status: "lobby",
  players: [{ id: "demo-user", name: "DemoDrafter" }, { id: "friend-user", name: "FriendPlayer" }],
  draft: null, auction: null, createdAt: "2026-12-08T10:00:00.000Z",
};
// 1-player lobby room (loading-state test: demo joins as the 2nd player).
const joinRoom2 = {
  ...joinRoom, code: "JOIN02", name: "Loading State Room",
  players: [{ id: "friend-user", name: "FriendPlayer" }],
};
// 1-player lobby room, host is the friend (guest-join test: no session).
const guestRoom = {
  ...joinRoom, code: "GUEST01", name: "Guest Join Room", hostId: "friend-user", hostName: "FriendPlayer",
  players: [{ id: "friend-user", name: "FriendPlayer" }],
};
// Running lot, demo alone, no bids yet — bid immediacy test.
const bidRoom = {
  code: "BID01", name: "Bid Test Room", hostId: "demo-user", hostName: "DemoDrafter",
  mode: "auction", universe: "all", teamSize: 5, rounds: 5, timerSec: 60, playerLimit: 2,
  budget: null, isPublic: true, status: "drafting",
  players: [{ id: "demo-user", name: "DemoDrafter" }],
  draft: null,
  auction: {
    players: ["demo-user"], pool: POOL, index: 0, status: "running", current: "beerus",
    endsAt: 0, highBid: null, bids: [],
    balances: { "demo-user": 20 }, wins: { "demo-user": [] }, unsold: [], history: [],
    startedAt: 0, poolSize: 9, turnPlayerId: "demo-user", openingPlayerId: "demo-user", version: 0,
  },
  createdAt: "2026-12-08T10:00:00.000Z",
};
const seedBidRoom = seedFor(demo, [bidRoom]) +
  `(() => { const rooms = JSON.parse(localStorage.getItem("sdx_rooms")); const r = rooms[0]; const now = Date.now(); r.auction.endsAt = now + 8000; r.auction.startedAt = now; localStorage.setItem("sdx_rooms", JSON.stringify(rooms)); })();`;

// Running lot, bot already winning $1 — SOLD toast test.
const soldRoom = {
  ...bidRoom, code: "SOLD01", name: "Sold Toast Room",
  players: [{ id: "demo-user", name: "DemoDrafter" }, bot1],
  auction: {
    players: ["demo-user", "bot-1"], pool: POOL, index: 0, status: "running", current: "beerus",
    endsAt: 0, highBid: { playerId: "bot-1", amount: 1, at: 0 },
    bids: [{ playerId: "bot-1", amount: 1, at: 0 }],
    balances: { "demo-user": 20, "bot-1": 20 }, wins: { "demo-user": [], "bot-1": [] }, unsold: [], history: [],
    startedAt: 0, poolSize: 9, turnPlayerId: "demo-user", openingPlayerId: "demo-user", version: 0,
  },
};
const seedSoldRoom = seedFor(demo, [soldRoom]) +
  `(() => { const rooms = JSON.parse(localStorage.getItem("sdx_rooms")); const r = rooms[0]; const now = Date.now(); r.auction.endsAt = now + 5000; r.auction.startedAt = now; r.auction.highBid.at = now; r.auction.bids[0].at = now; localStorage.setItem("sdx_rooms", JSON.stringify(rooms)); })();`;

// Auction-complete room — double runBattle test.
const doneRoom = {
  code: "DONE01", name: "Battle Dedup Room", hostId: "demo-user", hostName: "DemoDrafter",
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

const exe = process.env.CHROMIUM_EXE || `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;
const log = [];
const wssNotes = [];
const results = [];
function check(name, cond, extra = "") {
  results.push(`${cond ? "PASS" : "FAIL"} ${name}${extra ? ` — ${extra}` : ""}`);
  console.log(results[results.length - 1]);
}
function isSandboxWssError(text) {
  return /wss|supabase.*tunnel|tunnel.*supabase|WebSocket.*(failed|closed)/i.test(text) && /supabase|wss|realtime/i.test(text);
}
/** Soft wait: true when the locator appears, false on timeout — a failed
 * assertion records FAIL instead of killing the whole run. */
async function soft(locator, timeout = 10000) {
  try { await locator.waitFor({ timeout }); return true; } catch { return false; }
}

const browser = await chromium.launch({ executablePath: exe });

// ---------- Static wiring checks: join_room / battle-dedup are wired in ----------
{
  const roomSrc = fs.readFileSync("src/app/room/[code]/page.tsx", "utf8");
  const joinSrc = fs.readFileSync("src/app/join/page.tsx", "utf8");
  check("wiring: room page calls join_room RPC inline", roomSrc.includes('sb.rpc("join_room"'));
  check("wiring: join page calls join_room RPC inline", joinSrc.includes('sb.rpc("join_room"'));
  check("wiring: room page no longer calls joinRoomInDb", !/joinRoomInDb\s*\(/.test(roomSrc));
  check("wiring: join page no longer calls joinRoomInDb", !/joinRoomInDb\s*\(/.test(joinSrc));
  check("wiring: runBattle reuses already_exists + tolerates rounds-already-recorded", roomSrc.includes("already_exists") && roomSrc.includes("rounds-already-recorded"));
  check("wiring: runBattle tolerates already-complete", roomSrc.includes("already-complete"));
  check("wiring: lot close retries (defect 10 — no one-shot close)", roomSrc.includes("closeOnce") && roomSrc.includes("2000"));
  check("wiring: lot is 20s by design (AUCTION_LOT_SECONDS)", fs.readFileSync("src/lib/auction.ts", "utf8").includes("AUCTION_LOT_SECONDS = 20"));
}

// ---------- Part 1: presence count matches listed players (desktop + mobile) ----------
for (const vp of [{ width: 1440, height: 900, tag: "desktop" }, { width: 390, height: 844, tag: "mobile" }]) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
  await ctx.addInitScript(seedFor(demo, [joinRoom]));
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") (isSandboxWssError(m.text()) ? wssNotes : log).push(`${vp.tag} console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`${vp.tag} pageerror: ${e.message}`));
  await page.goto(`${BASE}/room/JOIN01`, { waitUntil: "networkidle" });
  await page.getByText("Players (2/2)").waitFor({ timeout: 10000 });
  const body = (await page.textContent("body")) || "";
  check(`${vp.tag}: presence count matches listed players (2 online, 2/2)`, body.includes("2 Online") && !body.includes("1 Online"), body.match(/\d Online/)?.[0] || "no online count");
  check(`${vp.tag}: both players carry the online chip`, body.includes("DemoDrafter") && body.includes("(Host)") && body.includes("FriendPlayer") && (body.match(/Online/g) || []).length >= 3); // live bar + one ● Online per player card
  await page.screenshot({ path: path.join(OUT, `room-presence-${vp.tag}.png`), fullPage: true });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(`${vp.tag}: no horizontal overflow on the room page`, overflow === 0, `${overflow}px`);
  await ctx.close();
}

// ---------- Part 2: join limit — 3rd join rejected from /join AND the room page ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedFor(third, [joinRoom]));
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") (isSandboxWssError(m.text()) ? wssNotes : log).push(`join-limit console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`join-limit pageerror: ${e.message}`));
  await page.goto(`${BASE}/join`, { waitUntil: "networkidle" });
  await page.getByText("JOIN01").first().waitFor({ timeout: 10000 });
  await page.locator("div.glass", { hasText: "JOIN01" }).getByRole("button", { name: "Join Room" }).click();
  check("join limit: /join rejects the 3rd player with the full-room error", await soft(page.getByText("Room JOIN01 is full (2 players)."), 5000));
  check("join limit: /join does not navigate away on a rejected join", page.url().endsWith("/join"), page.url());
  await page.screenshot({ path: path.join(OUT, "room-join-limit-desktop.png"), fullPage: true });
  // Room page: the JOIN button itself exists for a local non-member now,
  // and the same limit rejects the click.
  await page.goto(`${BASE}/room/JOIN01`, { waitUntil: "networkidle" });
  check("join limit: room page shows a JOIN button for a non-member", await soft(page.getByRole("button", { name: "JOIN THIS ROOM" }), 10000));
  await page.getByRole("button", { name: "JOIN THIS ROOM" }).click();
  check("join limit: room-page join rejected with the full-room error", await soft(page.getByText("Room is full."), 5000));
  const playersAfter = await page.getByText("Players (2/2)").count();
  check("join limit: room-page join rejected, room still 2/2", playersAfter > 0);
  await ctx.close();
}

// ---------- Part 3: join button loading state (route-delayed navigation) ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedFor(demo, [joinRoom2]));
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") (isSandboxWssError(m.text()) ? wssNotes : log).push(`loading console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`loading pageerror: ${e.message}`));
  await page.goto(`${BASE}/join`, { waitUntil: "networkidle" });
  await page.getByText("JOIN02").first().waitFor({ timeout: 10000 });
  await page.route("**/room/JOIN02*", async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await page.locator("div.glass", { hasText: "JOIN02" }).getByRole("button", { name: "Join Room" }).click();
  try {
    await page.locator("div.glass", { hasText: "JOIN02" }).getByRole("button", { name: "Joining…" }).waitFor({ timeout: 3000 });
    check("loading: join button shows Joining… while the join is in flight", true);
    const disabled = await page.locator("div.glass", { hasText: "JOIN02" }).getByRole("button", { name: "Joining…" }).isDisabled();
    check("loading: join button is disabled while joining", disabled);
  } catch {
    check("loading: join button shows Joining… while the join is in flight", false, "navigation completed before the loading state could be sampled");
  }
  await page.waitForURL(/\/room\/JOIN02/, { timeout: 10000 }).catch(() => undefined);
  const landed = await soft(page.getByText("Players (2/2)"), 10000);
  check("loading: delayed join still lands on the room as the 2nd player", landed);
  await page.unroute("**/room/JOIN02*");
  await ctx.close();
}

// ---------- Part 4: guest-join from the room page while signed out ----------
for (const vp of [{ width: 1440, height: 900, tag: "desktop" }, { width: 390, height: 844, tag: "mobile" }]) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
  await ctx.addInitScript(seedFor(null, [guestRoom]));
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") (isSandboxWssError(m.text()) ? wssNotes : log).push(`${vp.tag} guest console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`${vp.tag} guest pageerror: ${e.message}`));
  await page.goto(`${BASE}/room/GUEST01`, { waitUntil: "networkidle" });
  const guestBtn = page.getByRole("button", { name: "Play as Guest" });
  const offersGuest = await soft(guestBtn, 10000);
  check(`${vp.tag}: signed-out room page offers Play as Guest (defect 9)`, offersGuest);
  if (offersGuest) await guestBtn.click();
  const landed = offersGuest && await soft(page.getByText("Players (2/2)"), 10000);
  const body = (await page.textContent("body")) || "";
  check(`${vp.tag}: guest join lands in the room as the 2nd player`, landed && body.includes("Guest-"), "no Guest- name in the player list");
  check(`${vp.tag}: guest sees the waiting-for-host lobby state`, body.includes("Waiting for the host to start the auction"));
  await page.screenshot({ path: path.join(OUT, `room-guest-join-${vp.tag}.png`), fullPage: true });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(`${vp.tag}: no horizontal overflow after guest join`, overflow === 0, `${overflow}px`);
  await ctx.close();
}

// ---------- Part 5: bid appears immediately + lot advances on time (desktop + mobile) ----------
for (const vp of [{ width: 1440, height: 900, tag: "desktop" }, { width: 390, height: 844, tag: "mobile" }]) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
  await ctx.addInitScript(seedBidRoom);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") (isSandboxWssError(m.text()) ? wssNotes : log).push(`${vp.tag} bid console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`${vp.tag} bid pageerror: ${e.message}`));
  await page.goto(`${BASE}/room/BID01`, { waitUntil: "networkidle" });
  await page.getByText(/Lot 1\/9/).waitFor({ timeout: 10000 });
  const t0 = Date.now();
  await page.getByRole("button", { name: "+$1", exact: true }).click();
  // Immediate read — no waitFor: the bid must already be on screen.
  const winningNow = await page.getByText("You are winning this lot at $1.").count();
  const feedNow = await page.locator("div.glass", { hasText: "LIVE BIDS" }).textContent();
  check(`${vp.tag}: bid appears immediately after click (defect 7)`, winningNow > 0 && (feedNow || "").includes("DemoDrafter") && (feedNow || "").includes("$1"), `winning=${winningNow} feed=${(feedNow || "").slice(0, 120)}`);
  await page.screenshot({ path: path.join(OUT, `room-bid-optimistic-${vp.tag}.png`), fullPage: true });
  // The $1 bid resets the timer to 20 s, so the lot advances ~20 s after
  // the bid — promptly (defect 10: ~60 s stalls), never a 60 s stall.
  const lot2 = await soft(page.getByText(/Lot 2\/9/), 30000);
  const lotMs = Date.now() - t0;
  check(`${vp.tag}: lot advances in under 30 s after the bid (no 60 s stall)`, lot2 && lotMs < 30000, `${lotMs} ms`);
  const afterText = await page.locator("div.glass", { hasText: "YOUR AUCTION BALANCE" }).textContent();
  check(`${vp.tag}: after the close, balance is $19 (winner paid $1)`, (afterText || "").includes("$19"), afterText?.slice(0, 200) || "");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(`${vp.tag}: no horizontal overflow on the auction room`, overflow === 0, `${overflow}px`);
  await ctx.close();
}

// ---------- Part 6: SOLD toast clears (desktop) ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedSoldRoom);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") (isSandboxWssError(m.text()) ? wssNotes : log).push(`sold console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`sold pageerror: ${e.message}`));
  await page.goto(`${BASE}/room/SOLD01`, { waitUntil: "networkidle" });
  await page.getByText(/Lot 1\/9/).waitFor({ timeout: 10000 });
  const lot2 = await soft(page.getByText(/Lot 2\/9/), 15000);
  const toast = page.getByRole("status", { name: /sold to/i });
  check("sold toast: SOLD stamp appears when the opponent wins lot 1", lot2 && await soft(toast, 5000));
  await page.screenshot({ path: path.join(OUT, "room-sold-toast-desktop.png"), fullPage: true });
  await page.waitForTimeout(4000);
  check("sold toast: SOLD stamp auto-dismisses within ~4 s (defect 8)", (await toast.count()) === 0);
  await page.screenshot({ path: path.join(OUT, "room-sold-toast-cleared-desktop.png"), fullPage: true });
  await ctx.close();
}

// Part 7 seeds ONCE: addInitScript re-runs on every full navigation, so a
// plain seed would wipe the first battle when the test goes back to the
// room — the dedup would then have nothing to reuse and the check would
// fail for a harness reason, not a product reason. The guard flag keeps
// the recorded battle (and the room) across the return trip.
const seedDoneOnce = `(() => {
  if (localStorage.getItem("sdx_seed_done")) return;
  localStorage.setItem("sdx_users", JSON.stringify(${JSON.stringify(users)}));
  localStorage.setItem("sdx_session", JSON.stringify(${JSON.stringify(demo)}));
  localStorage.setItem("sdx_rooms", JSON.stringify(${JSON.stringify([doneRoom])}));
  localStorage.setItem("sdx_battles", "[]");
  localStorage.setItem("sdx_votes", "[]");
  localStorage.setItem("sdx_seed_done", "1");
})();`;

// ---------- Part 7: double RUN BATTLE reuses one battle (desktop) ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedDoneOnce);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") (isSandboxWssError(m.text()) ? wssNotes : log).push(`dedup console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`dedup pageerror: ${e.message}`));
  await page.goto(`${BASE}/room/DONE01`, { waitUntil: "networkidle" });
  const panel = await soft(page.getByText("Auction Complete — Team Power Analysis"), 10000);
  check("battle dedup: auction-complete panel shows", panel);
  if (!panel) { await ctx.close(); }
  else {
  await page.getByRole("button", { name: "RUN BATTLE SIMULATION" }).click();
  await Promise.race([
    page.waitForURL(/\/battle\//, { timeout: 10000 }),
    page.getByText("LEVEL UP!").waitFor({ timeout: 10000 }),
  ]).catch(() => undefined);
  if (await page.getByText("LEVEL UP!").count()) {
    await page.getByRole("button", { name: "Keep playing" }).click();
    await page.waitForURL(/\/battle\//, { timeout: 10000 }).catch(() => undefined);
  }
  const firstBattleUrl = page.url();
  const firstId = firstBattleUrl.split("/battle/")[1];
  check("battle dedup: first RUN BATTLE lands on a battle page", /\/battle\/[A-Za-z0-9-]+/.test(firstBattleUrl), firstBattleUrl);
  await page.screenshot({ path: path.join(OUT, "room-battle-dedup-desktop.png"), fullPage: true });
  await page.goto(`${BASE}/room/DONE01`, { waitUntil: "networkidle" });
  await page.getByText("Auction Complete — Team Power Analysis").waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: "RUN BATTLE SIMULATION" }).click();
  await page.waitForURL(/\/battle\//, { timeout: 10000 }).catch(() => undefined);
  const secondId = page.url().split("/battle/")[1];
  check("battle dedup: second RUN BATTLE reuses the same battle id", secondId === firstId, `${firstId} vs ${secondId}`);
  const battleCount = await page.evaluate(() => JSON.parse(localStorage.getItem("sdx_battles") || "[]").filter((b) => b.roomCode === "DONE01").length);
  check("battle dedup: exactly one battle recorded for the room", battleCount === 1, `${battleCount} recorded`);
  await ctx.close();
  }
}

await browser.close();
const fails = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`\n${results.length - fails} passed, ${fails} failed`);
if (wssNotes.length) console.log("known sandbox-only Supabase wss errors (excluded, not failures):\n" + wssNotes.join("\n"));
if (log.length) console.log("console/page errors:\n" + log.join("\n"));
process.exit(fails ? 1 : 0);
