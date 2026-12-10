// E2E for the animated auction + battle + sounds — run against the
// LOCAL-mode production build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3102   (one shell)
//   node scripts/e2e-animated-auction.mjs                                     (another)
//   kill the server by PID; mv .env.local.keep .env.local && npm run build (restore Supabase mode)
// Verifies, in a real browser: the $0 starting price ($1 first bid) +
// fixed $20 balance (no picker), the lot pop animation, a human $1 bid
// winning a lot and the
// "YOU GOT!" celebration (desktop + mobile), the bot outbidding the human
// ("Outbid!" banner) and then winning the lot ("SOLD" stamp), the sound
// toggle in Settings + the mute button in the auction room, and the battle
// page (VS clash intro, the single §20 summary round, skip to result,
// winner celebration). Desktop 1440 + mobile 390, 0 overflow, 0 app console/page
// errors. Screenshots + a screen recording land in
// docs/live-preview/animated-auction/.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3102";
const OUT = path.resolve("docs/live-preview/animated-auction");
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(path.join(OUT, "video"), { recursive: true });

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

const mkRoom = (code, extra) => ({
  code, name: "Animated Auction Test", hostId: "demo-user", hostName: "DemoDrafter",
  mode: "auction", universe: "all", teamSize: 5, rounds: 5, timerSec: 60, playerLimit: 2,
  budget: null, auctionBalance: 20, isPublic: true, status: "drafting",
  players: [{ id: "demo-user", name: "DemoDrafter" }],
  draft: null, createdAt: "2026-12-08T10:00:00.000Z", ...extra,
});

// Solo room (no bot): lot 1 Beerus, ends ~12s after load — the human's $1
// bid wins it outright.
const soloRoom = mkRoom("ANIM01", {
  auction: {
    players: ["demo-user"], pool: POOL, index: 0, status: "running", current: "beerus",
    endsAt: 0, highBid: null, bids: [],
    balances: { "demo-user": 20 }, wins: { "demo-user": [] }, unsold: [], history: [],
    startedAt: 0, poolSize: 9, turnPlayerId: "demo-user", openingPlayerId: "demo-user", version: 0,
  },
});
const seedSolo = seedUser.replace(`localStorage.setItem("sdx_rooms", "[]");`, `localStorage.setItem("sdx_rooms", JSON.stringify([${JSON.stringify(soloRoom)}]));`) +
  `(() => { const rooms = JSON.parse(localStorage.getItem("sdx_rooms")); const r = rooms[0]; const now = Date.now(); r.auction.endsAt = now + 12000; r.auction.startedAt = now; localStorage.setItem("sdx_rooms", JSON.stringify(rooms)); })();`;

// Bot room: lot 1 Beerus, ends ~20s after load. The human bids $1 fast,
// the bot counters $2 (outbid), the human stays out and the bot wins (SOLD).
const botRoom = mkRoom("ANIM02", {
  players: [{ id: "demo-user", name: "DemoDrafter" }, bot1],
  auction: {
    players: ["demo-user", "bot-1"], pool: POOL, index: 0, status: "running", current: "beerus",
    endsAt: 0, highBid: null, bids: [],
    balances: { "demo-user": 20, "bot-1": 20 }, wins: { "demo-user": [], "bot-1": [] }, unsold: [], history: [],
    startedAt: 0, poolSize: 9, turnPlayerId: "demo-user", openingPlayerId: "demo-user", version: 0,
  },
});
const seedBot = seedUser.replace(`localStorage.setItem("sdx_rooms", "[]");`, `localStorage.setItem("sdx_rooms", JSON.stringify([${JSON.stringify(botRoom)}]));`) +
  `(() => { const rooms = JSON.parse(localStorage.getItem("sdx_rooms")); const r = rooms[0]; const now = Date.now(); r.auction.endsAt = now + 20000; r.auction.startedAt = now; localStorage.setItem("sdx_rooms", JSON.stringify(rooms)); })();`;

// Auction-complete room: 9 lots, 5 wins user / 4 wins bot, ready to battle.
const doneRoom = mkRoom("ANIM03", {
  status: "lobby",
  players: [{ id: "demo-user", name: "DemoDrafter" }, bot1],
  auction: {
    players: ["demo-user", "bot-1"], pool: POOL, poolSize: 9, index: 9, status: "done", current: null,
    endsAt: 0, highBid: null, bids: [],
    balances: { "demo-user": 5, "bot-1": 9 },
    wins: { "demo-user": ["beerus", "goku-ui", "gojo", "saitama", "sukuna"], "bot-1": ["naruto-kcm", "luffy-gear5", "ichigo-bankai", "goku-base"] },
    unsold: [],
    history: POOL.map((id, i) => ({ characterId: id, winnerId: i < 5 ? "demo-user" : "bot-1", amount: i < 5 ? [5, 4, 3, 2, 1][i] : [4, 3, 2, 2][i - 5] })),
    startedAt: 0, turnPlayerId: null, openingPlayerId: "demo-user", version: 9,
  },
});
const seedDone = seedUser.replace(`localStorage.setItem("sdx_rooms", "[]");`, `localStorage.setItem("sdx_rooms", JSON.stringify([${JSON.stringify(doneRoom)}]));`);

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

const browser = await chromium.launch({ executablePath: exe });

// ---------- Part 1: Settings sound toggle (desktop) ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedUser);
  const page = await ctx.newPage();
  trackErrors(page, "settings");
  await page.goto(`${BASE}/settings`, { waitUntil: "networkidle" });
  const toggle = page.getByRole("switch", { name: "Sound effects" });
  await toggle.waitFor({ timeout: 10000 });
  check("settings: Sound effects toggle exists in EFFECTS", true);
  check("settings: sound defaults ON", (await page.evaluate(() => localStorage.getItem("sdx-sound"))) === null);
  await toggle.click();
  check("settings: toggling off persists sdx-sound=false", (await page.evaluate(() => localStorage.getItem("sdx-sound"))) === "false");
  await toggle.click();
  check("settings: toggling on persists sdx-sound=true", (await page.evaluate(() => localStorage.getItem("sdx-sound"))) === "true");
  check("settings: no horizontal overflow", await overflow(page));
  await ctx.close();
}

// ---------- Part 2: YOU GOT! (desktop, video recorded) + mute button ----------
{
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    recordVideo: { dir: path.join(OUT, "video"), size: { width: 1440, height: 900 } },
  });
  await ctx.addInitScript(seedSolo);
  const page = await ctx.newPage();
  trackErrors(page, "yougot-desktop");
  await page.goto(`${BASE}/room/ANIM01`, { waitUntil: "networkidle" });
  await page.getByText(/Lot 1\/9/).waitFor({ timeout: 10000 });
  check("yougot: lot 1 shows Beerus", (await page.getByText("Beerus").first().count()) > 0);
  const balanceText = await page.locator("div.glass", { hasText: "YOUR AUCTION BALANCE" }).textContent();
  check("yougot: balance is the fixed $20", (balanceText || "").includes("$20"), balanceText?.slice(0, 160) || "");
  // The Starting-bid chip was REMOVED (Worker 2, 2026-12-10 — the bid pill
  // already says UP FOR AUCTION $0, so the chip was redundant): assert the
  // removal, not the old chip.
  check("yougot: no Starting-bid badge (auction starts at $0)", (await page.getByText("Starting bid").count()) === 0 && ((await page.locator(".sdx-auc-bidpill").textContent()) || "").includes("$0"));
  check("yougot: no bid-amount input (bids are exactly +$1)", (await page.locator('input[type="number"]').count()) === 0);
  // Room mute button: off then on again (ends ON, so the win fanfare path runs).
  const mute = page.getByRole("button", { name: "Mute sound effects" });
  await mute.waitFor({ timeout: 5000 });
  await mute.click();
  check("yougot: room mute button turns sound off", (await page.evaluate(() => localStorage.getItem("sdx-sound"))) === "false");
  await page.getByRole("button", { name: "Unmute sound effects" }).click();
  check("yougot: room mute button turns sound back on", (await page.evaluate(() => localStorage.getItem("sdx-sound"))) === "true");
  await page.getByRole("button", { name: "+$1", exact: true }).click();
  await page.getByText("You are winning this lot at $1.").waitFor({ timeout: 5000 });
  check("yougot: human $1 bid accepted, winning at $1", true);
  // The $1 bid reset the timer to 20s, so the lot closes ~20s after the
  // bid; the winner pays $1 and the celebration fires.
  await page.getByText("YOU GOT!").waitFor({ timeout: 30000 });
  check("yougot: YOU GOT! celebration appears on a local win", true);
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(OUT, "01-you-got-desktop.png") });
  check("yougot: celebration shows the character + $1 paid", (await page.textContent("body") || "").includes("won for"));
  await page.getByRole("button", { name: "Next lot →" }).click();
  await page.getByText(/Lot 2\/9/).waitFor({ timeout: 10000 });
  check("yougot: next lot starts after dismissing", true);
  await page.waitForTimeout(900); // let the balance count-down animation finish
  const afterText = await page.locator("div.glass", { hasText: "YOUR AUCTION BALANCE" }).textContent();
  check("yougot: balance counted down to $19 after the win", (afterText || "").includes("$19"), afterText?.slice(0, 160) || "");
  check("yougot: no horizontal overflow (desktop)", await overflow(page));
  await ctx.close();
}

// ---------- Part 3: YOU GOT! (mobile 390) ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(seedSolo);
  const page = await ctx.newPage();
  trackErrors(page, "yougot-mobile");
  await page.goto(`${BASE}/room/ANIM01`, { waitUntil: "networkidle" });
  await page.getByText(/Lot 1\/9/).waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: "+$1", exact: true }).click();
  await page.getByText("You are winning this lot at $1.").waitFor({ timeout: 5000 });
  await page.getByText("YOU GOT!").waitFor({ timeout: 30000 });
  check("yougot-mobile: YOU GOT! celebration appears", true);
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(OUT, "02-you-got-mobile.png") });
  check("yougot-mobile: no horizontal overflow", await overflow(page));
  await ctx.close();
}

// ---------- Part 4: Outbid banner + SOLD stamp (desktop) ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedBot);
  const page = await ctx.newPage();
  trackErrors(page, "outbid");
  await page.goto(`${BASE}/room/ANIM02`, { waitUntil: "networkidle" });
  await page.getByText(/Lot 1\/9/).waitFor({ timeout: 10000 });
  // Bid $1 fast, before the bot's 1.5–4s counter-bid.
  await page.getByRole("button", { name: "+$1", exact: true }).click();
  await page.getByText("You are winning this lot at $1.").waitFor({ timeout: 5000 });
  check("outbid: human $1 bid accepted first", true);
  // The bot counters at $2 — the human must notice it.
  await page.getByText("Outbid!").waitFor({ timeout: 10000 });
  check("outbid: Outbid! banner appears when the bot counters", true);
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, "03-outbid-desktop.png") });
  // Human stays out; the lot closes with the bot winning → SOLD stamp.
  await page.getByText("SOLD").waitFor({ timeout: 25000 });
  check("sold: SOLD stamp appears when the opponent wins the lot", true);
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, "04-sold-desktop.png") });
  check("sold: no horizontal overflow (desktop)", await overflow(page));
  await ctx.close();
}

// ---------- Part 5: Battle reveal (desktop) ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedDone);
  const page = await ctx.newPage();
  trackErrors(page, "battle");
  await page.goto(`${BASE}/room/ANIM03`, { waitUntil: "networkidle" });
  await page.getByText("Auction Complete — Team Power Analysis").waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: "RUN BATTLE SIMULATION" }).click();
  // The battle may level the demo user up — the LevelUpModal then shows
  // first and the battle page opens on dismiss (profile-XP wiring).
  await Promise.race([
    page.waitForURL(/\/battle\//, { timeout: 10000 }),
    page.getByText("LEVEL UP!").waitFor({ timeout: 10000 }),
  ]);
  if (await page.getByText("LEVEL UP!").count()) {
    check("battle: level-up modal fires before the battle page (XP wiring)", true);
    await page.getByRole("button", { name: "Keep playing" }).click();
    await page.waitForURL(/\/battle\//, { timeout: 10000 });
  }
  check("battle: battle page loads from the auction teams", /\/battle\//.test(page.url()), page.url());
  await page.getByRole("heading", { name: "Match Record" }).waitFor({ timeout: 10000 });
  check("battle: VS clash intro shows both teams", (await page.textContent("body") || "").includes("VS"));
  check("battle: Skip to result button is offered while rounds reveal", (await page.getByRole("button", { name: "Skip to result" }).count()) === 1);
  // Auction battles record ONE §20 summary round (not the simulator's
  // 6 rounds), so the rounds phase lasts ~1.7–3s: the single round must
  // reveal on its own, and Skip may already be gone by the time the
  // screenshot lands — click it only if it is still there, otherwise the
  // battle advanced to victory on its own (both paths end at "Wins —").
  await page.locator(".glass.rounded-xl").first().waitFor({ timeout: 15000 });
  const revealedBefore = await page.locator(".glass.rounded-xl").count();
  check("battle: the §20 summary round reveals (Power Scaling result)", revealedBefore >= 1 && ((await page.textContent("body")) || "").includes("Power Scaling"), String(revealedBefore));
  await page.screenshot({ path: path.join(OUT, "05-battle-reveal-desktop.png") });
  const skip = page.getByRole("button", { name: "Skip to result" });
  // The button unmounts the moment the round finishes (done → the
  // "complete" text replaces it), so a click racing the reveal can
  // detach mid-action — a short timeout + swallow is the intended
  // path here: the battle already advanced to victory on its own.
  if (await skip.count()) { try { await skip.click({ timeout: 3000 }); } catch { /* already at victory */ } }
  await page.getByText(/Wins —/).waitFor({ timeout: 5000 });
  check("battle: winner celebration appears after the single-round result", true);
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(OUT, "06-battle-winner-desktop.png") });
  check("battle: no horizontal overflow (desktop)", await overflow(page));
  await ctx.close();
}

await browser.close();
const fails = results.filter((r) => !r.ok).length;
const appErrors = errors.filter((e) => !/ERR_TUNNEL_CONNECTION_FAILED|WebSocket|wss:\/\//.test(e));
console.log(`\n${results.length - fails} passed, ${fails} failed`);
if (appErrors.length) { console.log("app console/page errors:\n" + appErrors.join("\n")); process.exit(1); }
if (errors.length) console.log(`(ignored non-app errors: ${errors.length})`);
process.exit(fails ? 1 : 0);
