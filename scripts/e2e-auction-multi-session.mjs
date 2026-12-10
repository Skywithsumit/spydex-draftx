// PHASE 2 multi-session verification for the Anime Auction (Worker C,
// 2026-12-10) — run against the LOCAL-mode production build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3100
//   SDX_BASE=http://localhost:3100 node scripts/e2e-auction-multi-session.mjs
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
//
// Same driver-mirror pattern as e2e-auction-two-session.mjs: N separate
// authenticated browser contexts share one room row (sdx_rooms) mirrored
// between them after every action — the role Realtime + auction_states play
// live. That mirror is the honest limit of this test: it proves the client
// engine + UI sync (seat order, interleaved teams, turn/opener rotation,
// $0 rule incl. wrap, timeout auto-PASS, start gate, reload, solo bots,
// Steal picker) with distinct identities, but it does NOT prove the
// server-side RPCs in migration 0032 (turn/budget/version enforcement,
// Steal parity check, XP-once server-side) — those need the live DB with
// 0032 applied on real Postgres (pg-mem cannot execute the PL/pgSQL bodies).
//
// Parts: A = 4p (2v2) full match via UI-created room + UI joins (start gate,
// turn/opener rotation, $0 incl. wrap, timeout, reload, result + XP-once);
// B = 6p (3v3) full match (rotation across all 6 seats, $0 wrap from seat
// 6, 6-seat bidding war, result); C = 4p edge spot-checks (insufficient
// budget, $0-balance receives); D = solo 2p/4p/6p (bot delay, no battle
// record, no XP, in-room result); E = Steal in a 4p Chaos match, one seat
// at a time (picker target per seat).
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3100";
const OUT = path.resolve("docs/live-preview/auction-phase2");
fs.mkdirSync(OUT, { recursive: true });

const exe = process.env.CHROMIUM_EXE || `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;
const results = [];
const errors = [];
function check(name, cond, extra = "") {
  results.push({ name, ok: !!cond, extra });
  console.log(`  ${cond ? "PASS" : "FAIL"} ${name} ${extra}`);
}
const trackErrors = (page, tag) => {
  page.on("pageerror", (e) => errors.push(`${tag} pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errors.push(`${tag} console error: ${m.text()}`); });
};
const overflow = async (page) => {
  const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  return r.sw <= r.iw;
};

const USERS = [
  { id: "alice-1", username: "AliceVerif", email: "alice@sdx.gg", password: "alice123", avatarColor: "#8B5CF6", createdAt: "2026-12-01T10:00:00.000Z" },
  { id: "bob-1", username: "BobVerif", email: "bob@sdx.gg", password: "bob123", avatarColor: "#38BDF8", createdAt: "2026-12-01T10:00:00.000Z" },
  { id: "carol-1", username: "CarolVerif", email: "carol@sdx.gg", password: "carol123", avatarColor: "#F472B6", createdAt: "2026-12-01T10:00:00.000Z" },
  { id: "dave-1", username: "DaveVerif", email: "dave@sdx.gg", password: "dave123", avatarColor: "#00E89D", createdAt: "2026-12-01T10:00:00.000Z" },
  { id: "erin-1", username: "ErinVerif", email: "erin@sdx.gg", password: "erin123", avatarColor: "#F59E0B", createdAt: "2026-12-01T10:00:00.000Z" },
  { id: "frank-1", username: "FrankVerif", email: "frank@sdx.gg", password: "frank123", avatarColor: "#A78BFA", createdAt: "2026-12-01T10:00:00.000Z" },
];
const byId = Object.fromEntries(USERS.map((u) => [u.id, u]));
const seedFor = (me, rooms) => `(() => {
  localStorage.setItem("sdx_users", JSON.stringify(${JSON.stringify(USERS)}));
  localStorage.setItem("sdx_session", JSON.stringify(${JSON.stringify(me)}));
  localStorage.setItem("sdx_rooms", JSON.stringify(${JSON.stringify(rooms)}));
  localStorage.setItem("sdx_battles", "[]");
  localStorage.setItem("sdx_votes", "[]");
})();`;

// ---------- shared-state mirror (stands in for Realtime + auction_states) ----------
const lastSeen = new Map();
// Every CDP evaluate races a hard timeout: a renderer that stops
// answering (seen twice at the 6p 4th join — once as "Target crashed",
// once as a silent hang with no timers pending) must surface as an
// error the revive path can handle, never as an endless wait.
const evalTimeout = (promise, ms, what) => Promise.race([promise, new Promise((_, rej) => setTimeout(() => rej(new Error(what + " timed out after " + ms + "ms")), ms))]);
const readRooms = (page) => evalTimeout(page.evaluate(() => localStorage.getItem("sdx_rooms") || "[]"), 15000, "readRooms");
const writeRooms = (page, json) => evalTimeout(page.evaluate((j) => { localStorage.setItem("sdx_rooms", j); }, json), 15000, "writeRooms");
const roomOf = (json, code) => { try { return JSON.parse(json).find((r) => r.code === code) || null; } catch { return null; } };
const livePage = (p) => { const u = pageUser.get(p); return (u && pagesById[u]) || p; };
// If a renderer target crashes mid-match (seen once at 4p lot 8), revive
// that page in its own context from the consensus rooms and swap it into
// the pages array in place, so the match can continue.
async function revivePage(pages, idx, code) {
  const old = pages[idx];
  const userId = pageUser.get(old);
  if (!userId) return false;
  let consensus = "[]", battles = "[]", votes = "[]";
  for (const p of pages) {
    if (p === old) continue;
    try {
      consensus = await readRooms(p);
      battles = await p.evaluate(() => localStorage.getItem("sdx_battles") || "[]");
      votes = await p.evaluate(() => localStorage.getItem("sdx_votes") || "[]");
      break;
    } catch { /* keep trying */ }
  }
  try {
    const ctx = old.context();
    const page = await ctx.newPage();
    trackErrors(page, `${byId[userId].username}-revived`);
    await page.goto(BASE, { waitUntil: "domcontentloaded" });
    await page.evaluate(seedFor(byId[userId], JSON.parse(consensus)));
    // seedFor resets battles/votes to [] — restore them so a revive after
    // a battle was recorded does not wipe the record (XP-once checks).
    await page.evaluate(([b, v]) => { localStorage.setItem("sdx_battles", b); localStorage.setItem("sdx_votes", v); }, [battles, votes]);
    await page.goto(`${BASE}/room/${code}`, { waitUntil: "networkidle" });
    lastSeen.delete(old);
    pages[idx] = page;
    pageUser.set(page, userId);
    pagesById[userId] = page;
    try { await old.close(); } catch { /* already dead */ }
    console.log(`  !! revived ${byId[userId].username}'s page from consensus rooms`);
    return true;
  } catch (e2) { console.log(`  !! revive failed: ${String(e2.message).split("\n")[0]}`); return false; }
}
// Revive ONE page (no array): rebuild it in its own context from the
// consensus rooms/battles of the other live pages, register it, return it.
async function reviveSingle(page) {
  const userId = pageUser.get(page);
  if (!userId) return null;
  let consensus = null, battles = "[]", votes = "[]";
  for (const [id, q] of Object.entries(pagesById)) {
    if (id === userId || q === page) continue;
    try {
      consensus = await readRooms(q);
      battles = await q.evaluate(() => localStorage.getItem("sdx_battles") || "[]");
      votes = await q.evaluate(() => localStorage.getItem("sdx_votes") || "[]");
      break;
    } catch { /* keep trying */ }
  }
  if (consensus === null) return null;
  try {
    const ctx = page.context();
    const np = await ctx.newPage();
    trackErrors(np, `${byId[userId].username}-revived`);
    await np.goto(BASE, { waitUntil: "domcontentloaded" });
    await np.evaluate(seedFor(byId[userId], JSON.parse(consensus)));
    await np.evaluate(([b, v]) => { localStorage.setItem("sdx_battles", b); localStorage.setItem("sdx_votes", v); }, [battles, votes]);
    pageUser.set(np, userId);
    pagesById[userId] = np;
    console.log(`  !! revived ${byId[userId].username}'s page from consensus rooms (single)`);
    return np;
  } catch (e2) { console.log(`  !! revive failed: ${String(e2.message).split("\n")[0]}`); return null; }
}
// Navigate a page (back) to the room, reviving it up to 3 times if its
// renderer target crashes mid-navigation.
async function gotoRoom(pages, idx, code) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try { await livePage(pages[idx]).goto(`${BASE}/room/${code}`, { waitUntil: "networkidle" }); return; }
    catch (e) {
      console.log(`  !! goto room failed for page ${idx} (${String(e.message).split("\n")[0]}), reviving…`);
      if (!(await revivePage(pages, idx, code))) throw e;
    }
  }
  throw new Error("goto room failed 3 times for page " + idx);
}
async function sync(pages, code) {
  // Re-point array entries at revived pages first (stateOf may have
  // registered a replacement in pagesById since the last sync).
  for (let i = 0; i < pages.length; i++) pages[i] = livePage(pages[i]);
  const raws = [];
  for (let i = 0; i < pages.length; i++) {
    try { raws.push(await readRooms(pages[i])); }
    catch (e) {
      console.log(`  !! readRooms failed on page ${i} (${String(e.message).split("\n")[0]}), attempting revive…`);
      if (!(await revivePage(pages, i, code))) throw e;
      raws.push(await readRooms(pages[i]));
    }
  }
  const changed = raws.map((j, i) => (lastSeen.has(pages[i]) && j !== lastSeen.get(pages[i]) ? i : -1)).filter((i) => i >= 0);
  if (changed.length === 0) {
    for (let i = 0; i < pages.length; i++) {
      if (!lastSeen.has(pages[i])) { await writeRooms(pages[i], raws[0]); lastSeen.set(pages[i], raws[0]); }
    }
    return;
  }
  let best = changed[0];
  for (const i of changed) {
    const a = roomOf(raws[i], code)?.auction?.version ?? -1;
    const b = roomOf(raws[best], code)?.auction?.version ?? -1;
    if (a > b) best = i;
  }
  const winner = raws[best];
  for (let i = 0; i < pages.length; i++) {
    if (raws[i] !== winner) {
      try { await writeRooms(pages[i], winner); }
      catch (e) {
        console.log(`  !! writeRooms failed on page ${i} (${String(e.message).split("\n")[0]}), reviving…`);
        if (await revivePage(pages, i, code)) { try { await writeRooms(pages[i], winner); } catch { /* revived page already seeded with consensus */ } }
        else throw e;
      }
    }
    lastSeen.set(pages[i], winner);
  }
}
const stateOf = async (page, code) => {
  try { return roomOf(await readRooms(page), code); }
  catch (e) {
    // A renderer target crashed under this page: revive it in its own
    // context from the consensus rooms of the other live pages, register
    // the new page, and return the consensus room (sync() re-points the
    // pages array at the revived page on its next call).
    if (!/Target crashed|closed|crash|timed out/i.test(String(e.message))) throw e;
    const userId = pageUser.get(page);
    if (!userId) throw e;
    let consensus = null;
    for (const [id, p] of Object.entries(pagesById)) {
      if (id === userId || p === page) continue;
      try { consensus = await readRooms(p); break; } catch { /* keep trying */ }
    }
    if (consensus === null) throw e;
    const ctx = page.context();
    const np = await ctx.newPage();
    trackErrors(np, `${byId[userId].username}-revived`);
    await np.goto(BASE, { waitUntil: "domcontentloaded" });
    await np.evaluate(seedFor(byId[userId], JSON.parse(consensus)));
    await np.goto(`${BASE}/room/${code}`, { waitUntil: "networkidle" });
    pageUser.set(np, userId);
    pagesById[userId] = np;
    console.log(`  !! revived ${byId[userId].username}'s page from consensus rooms (stateOf)`);
    return roomOf(consensus, code);
  }
};
const waitFor = async (fn, timeout = 12000, step = 250) => {
  const t0 = Date.now();
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > timeout) return null; await new Promise((r) => setTimeout(r, step)); }
};
const waitAuction = async (page, code, pred, timeout = 15000) =>
  waitFor(async () => { const r = await stateOf(page, code); return r?.auction && pred(r.auction, r) ? r.auction : null; }, timeout);
const charName = (page) => page.evaluate(() => document.querySelector(".sdx-auc-char h3")?.textContent?.trim() || "");
const shot = async (page, name) => { try { await livePage(page).screenshot({ path: path.join(OUT, name), fullPage: false }); } catch (e) { console.log(`  !! screenshot ${name} failed (${String(e.message).split("\n")[0]})`); } };
const readXp = async (page, userId) => {
  page = livePage(page);
  for (let attempt = 0; attempt < 2; attempt++) {
    try { await page.goto(`${BASE}/profile/${userId}`, { waitUntil: "networkidle" }); break; }
    catch (e) {
      if (attempt === 1) throw e;
      const np = await reviveSingle(page);
      if (!np) throw e;
      page = np;
    }
  }
  await page.getByText("XP", { exact: true }).first().waitFor({ timeout: 10000 }).catch(() => {});
  return page.evaluate(() => {
    const label = [...document.querySelectorAll("div")].find((d) => d.textContent.trim() === "XP" && d.children.length === 0);
    if (!label || !label.parentElement) return null;
    const num = label.parentElement.querySelector(".font-black");
    return num ? Number(num.textContent.replace(/,/g, "")) : null;
  });
};
const waitEnabled = async (page, sel, tries = 16) => {
  for (let i = 0; i < tries; i++) { if (await page.locator(sel).first().isEnabled().catch(() => false)) return true; await new Promise((r) => setTimeout(r, 250)); }
  return false;
};

// Per-match driver: bid/pass on the page whose turn it is, then mirror.
function makeDriver(pages, code) {
  const bid = async (page, who) => {
    page = livePage(page);
    const before = await stateOf(page, code);
    await waitEnabled(page, ".sdx-auc-raise");
    await page.locator(".sdx-auc-raise").first().click();
    await waitFor(async () => { const r = await stateOf(page, code); return r?.auction?.highBid?.playerId === who && r.auction.version > before.auction.version; }, 8000);
    await sync(pages, code);
    await new Promise((r) => setTimeout(r, 2200));
    return { before, after: await stateOf(page, code) };
  };
  const pass = async (page) => {
    page = livePage(page);
    const before = await stateOf(page, code);
    await waitEnabled(page, ".sdx-auc-pass");
    await page.locator(".sdx-auc-pass").first().click();
    await waitFor(async () => { const r = await stateOf(page, code); return r?.auction?.index === before.auction.index + 1 || r?.auction?.status === "done"; }, 8000);
    await sync(pages, code);
    await new Promise((r) => setTimeout(r, 2200));
    return { before, after: await stateOf(page, code) };
  };
  return { bid, pass };
}

// PARTS env selects which parts run (default all) — split invocations
// keep each browser process short-lived under this cell's memory ceiling.
const ONLY = new Set((process.env.PARTS || "A,B,C,D,E").split(",").map((s) => s.trim()));
// SDX_SMALL=1: smaller viewports + no images — the 6-context match
// otherwise OOM-crashes renderers in this cell (~1.2 GB available).
// State/text checks are unaffected; screenshots just lack character art.
const SMALL = process.env.SDX_SMALL === "1";
const VP = SMALL ? { width: 960, height: 640 } : { width: 1280, height: 800 };
const browser = await chromium.launch({ executablePath: exe, args: ["--disable-gpu", "--disable-software-rasterizer", ...(SMALL ? ["--blink-settings=imagesEnabled=false"] : [])] });
const pagesById = {}; // userId -> page (current part's pages)
const pageUser = new Map(); // page -> userId (for crash revival)

// Open N contexts (one per user id in `ids`), seed each with `rooms`, go to the room page.
async function openPlayers(ids, code, rooms) {
  const pages = [];
  for (const id of ids) {
    const ctx = await browser.newContext({ viewport: VP });
    const page = await ctx.newPage();
    trackErrors(page, byId[id].username);
    pageUser.set(page, id);
    await page.goto(BASE, { waitUntil: "domcontentloaded" });
    await page.evaluate(seedFor(byId[id], rooms));
    pages.push(page);
    pagesById[id] = page;
    lastSeen.delete(page);
  }
  return pages;
}
async function closePages(pages) {
  for (const p of pages) { try { await p.context().close(); } catch {} lastSeen.delete(p); }
}

// ================= Part A: 4p (2v2) full match — UI create + UI joins =================
const CODE4 = "P4V01";
let pool4 = [];
if (ONLY.has("A")) {
  console.log("\n== Part A: 4p (2v2) full match ==");
  // Alice creates a 4-player auction room through the real create UI.
  const ctxA = await browser.newContext({ viewport: VP });
  const alice = await ctxA.newPage();
  trackErrors(alice, "alice-4p");
  pageUser.set(alice, "alice-1");
  await alice.goto(BASE, { waitUntil: "domcontentloaded" });
  await alice.evaluate(seedFor(byId["alice-1"], []));
  await alice.goto(`${BASE}/create`, { waitUntil: "networkidle" });
  await alice.locator("#game-mode").selectOption("auction");
  await alice.getByRole("button", { name: "4 players (2v2)" }).click();
  check("create: 4-player selector shows Team A vs Team B copy", (await alice.getByText(/2, 4 or 6 players in auction mode — Team A vs Team B/).count()) > 0);
  check("create: footer copy says 4 players (2v2)", (await alice.getByText(/Character Auction — 4 players \(2v2 — Team A vs Team B/).count()) > 0);
  await alice.getByLabel("CREATE ROOM").click();
  await alice.waitForURL(/\/room\//, { timeout: 15000 });
  const code4 = alice.url().split("/room/")[1].split(/[?#]/)[0];
  console.log(`  4p room code: ${code4}`);
  const room4 = await stateOf(alice, code4);
  check("create: room created with playerLimit 4", room4?.playerLimit === 4 && room4?.mode === "auction", `limit=${room4?.playerLimit} mode=${room4?.mode}`);
  check("create: host is the only player (seat 1, Team A)", room4?.players?.length === 1 && room4.players[0].id === "alice-1");
  await shot(alice, "a01-lobby-1p.png");

  // Bob, Carol, Dave join via the real UI, one at a time; the start gate
  // is checked after each join.
  const others = await openPlayers(["bob-1", "carol-1", "dave-1"], code4, [room4]);
  const [bob, carol, dave] = others;
  const all4 = [alice, bob, carol, dave];
  const pages4 = () => all4;
  for (const p of others) { await p.goto(`${BASE}/room/${code4}`, { waitUntil: "networkidle" }); }
  await sync(pages4(), code4);
  lastSeen.set(alice, await readRooms(alice));
  for (const p of others) lastSeen.set(p, await readRooms(p));

  // Start must be DISABLED with 1 player, with the waiting line.
  check("gate: START AUCTION disabled with 1/4 players", !(await alice.getByRole("button", { name: "START AUCTION" }).first().isEnabled()));
  check("gate: 'Waiting for 3 more players' line shown (host)", (await alice.getByText(/Waiting for 3 more players — Team A vs Team B needs 4/).count()) > 0);

  await bob.getByRole("button", { name: "JOIN THIS ROOM" }).first().click();
  await waitFor(async () => (await stateOf(bob, code4))?.players?.length === 2, 8000);
  await sync(pages4(), code4); await new Promise((r) => setTimeout(r, 2000));
  check("join: Bob joins (seat 2, Team B) — Alice sees 2 players", (await stateOf(alice, code4))?.players?.length === 2);
  check("gate: START still disabled with 2/4 players", !(await alice.getByRole("button", { name: "START AUCTION" }).first().isEnabled()));
  check("gate: 'Waiting for 2 more players' line shown", (await alice.getByText(/Waiting for 2 more players — Team A vs Team B needs 4/).count()) > 0);
  check("lobby: Team badges shown (Alice Team A, Bob Team B)", (await alice.getByText(/Team A/).count()) > 0 && (await alice.getByText(/Team B/).count()) > 0);
  check("lobby: empty-seat placeholders name the next teams", (await alice.getByText(/Team A seat/).count()) > 0 && (await alice.getByText(/Team B seat/).count()) > 0);

  await carol.getByRole("button", { name: "JOIN THIS ROOM" }).first().click();
  await waitFor(async () => (await stateOf(carol, code4))?.players?.length === 3, 8000);
  await sync(pages4(), code4); await new Promise((r) => setTimeout(r, 2000));
  check("join: Carol joins (seat 3, Team A) — 3 players", (await stateOf(alice, code4))?.players?.length === 3);
  check("gate: START still disabled with 3/4 players", !(await alice.getByRole("button", { name: "START AUCTION" }).first().isEnabled()));
  check("gate: 'Waiting for 1 more player' line shown", (await alice.getByText(/Waiting for 1 more player — Team A vs Team B needs 4/).count()) > 0);

  await dave.getByRole("button", { name: "JOIN THIS ROOM" }).first().click();
  await waitFor(async () => (await stateOf(dave, code4))?.players?.length === 4, 8000);
  await sync(pages4(), code4); await new Promise((r) => setTimeout(r, 2000));
  const lobby4 = await stateOf(alice, code4);
  check("join: Dave joins (seat 4, Team B) — room full at 4", lobby4?.players?.length === 4 && lobby4.players.map((p) => p.id).join(",") === "alice-1,bob-1,carol-1,dave-1", JSON.stringify(lobby4?.players?.map((p) => p.id)));
  check("gate: START enabled once the room is full", await alice.getByRole("button", { name: "START AUCTION" }).first().isEnabled());
  check("gate: waiting line gone at full count", (await alice.getByText(/Waiting for .* more player/).count()) === 0);
  await shot(alice, "a02-lobby-full.png");

  // XP baselines.
  const xpBefore = {};
  for (const [id, p] of [["alice-1", alice], ["bob-1", bob], ["carol-1", carol], ["dave-1", dave]]) xpBefore[id] = await readXp(p, id);
  console.log(`  XP before (4p): ${JSON.stringify(xpBefore)}`);
  check("xp baseline: all four at 0", Object.values(xpBefore).every((x) => x === 0), JSON.stringify(xpBefore));
  for (let i = 0; i < all4.length; i++) await gotoRoom(all4, i, code4);
  await sync(pages4(), code4); await new Promise((r) => setTimeout(r, 2000));

  // Host starts.
  await livePage(alice).getByRole("button", { name: "START AUCTION" }).first().click();
  await waitFor(async () => (await stateOf(alice, code4))?.auction?.status === "running", 8000);
  const started4 = await stateOf(alice, code4);
  check("start: auction running, 4 players, all $20", started4?.auction?.status === "running" && started4.auction.players.length === 4 && Object.values(started4.auction.balances).every((b) => b === 20), JSON.stringify(started4?.auction?.balances));
  // Lots by player count (Sumit 2026-12-10 13:04 IST: 4p = 12 lots).
  check("start: 12 lots (4-player rule)", started4?.auction?.poolSize === 12 && started4.auction.pool.length === 12);
  check("start: opener is Alice (seat 1)", started4?.auction?.turnPlayerId === "alice-1" && started4?.auction?.openingPlayerId === "alice-1");
  await sync(pages4(), code4); await new Promise((r) => setTimeout(r, 2500));
  pool4 = started4.auction.pool.slice();
  const { bid, pass } = makeDriver(pages4(), code4);
  const lotChars4 = [{ lot: 1, id: started4.auction.current, name: await charName(alice) }];
  const expectLot4 = async (n) => {
    const want = ["alice-1", "bob-1", "carol-1", "dave-1"][(n - 1) % 4];
    const a = await waitAuction(livePage(alice), code4, (au) => au.index === n - 1 && au.status === "running", 15000);
    await sync(pages4(), code4); await new Promise((r) => setTimeout(r, 2000));
    const nameA = await charName(livePage(alice)), nameB = await charName(livePage(bob));
    if (a) lotChars4.push({ lot: n, id: a.current, name: nameA });
    check(`4p lot ${n}: opener rotates to seat ${((n - 1) % 4) + 1} (${byId[want].username})`, a?.turnPlayerId === want && a?.openingPlayerId === want, `turn=${a?.turnPlayerId}`);
    check(`4p lot ${n}: all four see the same character`, nameA !== "" && nameA === nameB, `A=${nameA} B=${nameB}`);
    return a;
  };
  // Turn indicator names the active player AND their team.
  const turnLabel = await alice.evaluate(() => document.body.textContent || "");
  check("turn indicator: names the active player with team", /AliceVerif \(Team A\) is deciding|YOUR TURN/.test(turnLabel), (turnLabel.match(/AliceVerif \(Team A\) is deciding|YOUR TURN/) || [""])[0]);
  check("turn indicator: a WAITING player sees 'AliceVerif (Team A) is deciding…' in the lot status line", (await bob.evaluate(() => document.body.textContent || "")).includes("AliceVerif (Team A) is deciding"));

  // Lot 1: Alice $1, Bob $1, Carol $1, Dave PASS -> Carol wins $3 (turn walks all 4 seats).
  let r = await bid(alice, "alice-1");
  check("4p lot 1: Alice $1, turn -> Bob (seat 2)", r.after.auction.highBid.amount === 1 && r.after.auction.turnPlayerId === "bob-1");
  r = await bid(bob, "bob-1");
  check("4p lot 1: Bob $2, turn -> Carol (seat 3)", r.after.auction.highBid.amount === 2 && r.after.auction.turnPlayerId === "carol-1");
  r = await bid(carol, "carol-1");
  check("4p lot 1: Carol $3, turn -> Dave (seat 4)", r.after.auction.highBid.amount === 3 && r.after.auction.turnPlayerId === "dave-1");
  check("4p lot 1: Dave's banner is YOUR TURN (he holds the turn)", (await dave.evaluate(() => document.body.textContent || "")).includes("YOUR TURN — decide now! +$1 or PASS"));
  check("4p lot 1: waiting players see 'DaveVerif is deciding' (turn banner names the active player)", (await alice.evaluate(() => document.body.textContent || "")).includes("DaveVerif is deciding"));
  r = await pass(dave);
  check("4p lot 1: Dave PASS settles — Carol wins $3 (balance $20->$17)", r.after.auction.balances["carol-1"] === 17 && r.after.auction.wins["carol-1"].includes(pool4[0]), JSON.stringify(r.after.auction.balances));

  // Lot 2: Bob (opener) PASSes with no bids -> Carol (next in seat order, opposing team) wins $0.
  await expectLot4(2);
  r = await pass(bob);
  check("4p lot 2: $0 rule — Bob passes, Carol (next seat, Team A) wins $0", r.after.auction.wins["carol-1"].includes(pool4[1]) && r.after.auction.history[1].amount === 0 && r.after.auction.history[1].winnerId === "carol-1" && r.after.auction.balances["carol-1"] === 17, JSON.stringify(r.after.auction.history[1]));

  // Lot 3: Carol $1, Dave $1, Alice $1, Bob PASS -> Alice wins $3.
  await expectLot4(3);
  r = await bid(carol, "carol-1");
  check("4p lot 3: Carol $1, turn -> Dave", r.after.auction.highBid.amount === 1 && r.after.auction.turnPlayerId === "dave-1");
  r = await bid(dave, "dave-1");
  check("4p lot 3: Dave $2, turn -> Alice (wrap)", r.after.auction.highBid.amount === 2 && r.after.auction.turnPlayerId === "alice-1");
  r = await bid(alice, "alice-1");
  check("4p lot 3: Alice $3, turn -> Bob", r.after.auction.highBid.amount === 3 && r.after.auction.turnPlayerId === "bob-1");
  r = await pass(bob);
  check("4p lot 3: Bob PASS settles — Alice wins $3 (balance $20->$17)", r.after.auction.balances["alice-1"] === 17 && r.after.auction.wins["alice-1"].includes(pool4[2]), JSON.stringify(r.after.auction.balances));

  // Lot 4: opener Dave, nobody acts — timer expiry auto-PASSes Dave, Alice (next seat, wraps) wins $0.
  await expectLot4(4);
  console.log("  4p lot 4: waiting out the 20s timer (Dave to time out)…");
  const settled4 = await waitAuction(alice, code4, (au) => au.index === 4 || au.status === "done", 40000);
  await sync(pages4(), code4); await new Promise((r2) => setTimeout(r2, 2500));
  const after4 = await stateOf(alice, code4);
  check("4p lot 4: timeout settles automatically (no click)", !!settled4 && after4.auction.index === 4, `index=${after4.auction.index}`);
  check("4p lot 4: timeout is an auto-PASS by Dave (via=timeout, settledBy Dave)", after4.auction.history[3].via === "timeout" && after4.auction.history[3].settledBy === "dave-1", JSON.stringify(after4.auction.history[3]));
  check("4p lot 4: $0 WRAPS from seat 4 to seat 1 — Alice (Team A) wins $0", after4.auction.history[3].winnerId === "alice-1" && after4.auction.history[3].amount === 0 && after4.auction.wins["alice-1"].includes(pool4[3]), JSON.stringify(after4.auction.history[3]));
  await shot(bob, "a03-lot5-after-timeout.png");

  // Lot 5: Alice $1, Bob reloads mid-lot, Bob $1, Carol PASS -> Bob wins $2.
  await expectLot4(5);
  r = await bid(alice, "alice-1");
  check("4p lot 5: Alice bids $1", r.after.auction.highBid.amount === 1);
  const bobBeforeReload = await stateOf(bob, code4);
  await bob.reload({ waitUntil: "networkidle" });
  await sync(pages4(), code4); await new Promise((r2) => setTimeout(r2, 2500));
  const bobAfterReload = await stateOf(bob, code4);
  check("4p reload: lot restores (still lot 5)", bobAfterReload.auction.index === 4 && (await bob.getByText(/Lot 5\/12/).count()) > 0, `index=${bobAfterReload.auction.index}`);
  check("4p reload: balances restore (Alice $17, Bob $20, Carol $17, Dave $20)", bobAfterReload.auction.balances["alice-1"] === 17 && bobAfterReload.auction.balances["bob-1"] === 20 && bobAfterReload.auction.balances["carol-1"] === 17 && bobAfterReload.auction.balances["dave-1"] === 20, JSON.stringify(bobAfterReload.auction.balances));
  check("4p reload: wins restore (Alice 2, Bob 0, Carol 2, Dave 0)", bobAfterReload.auction.wins["alice-1"].length === 2 && bobAfterReload.auction.wins["bob-1"].length === 0 && bobAfterReload.auction.wins["carol-1"].length === 2 && bobAfterReload.auction.wins["dave-1"].length === 0, JSON.stringify(bobAfterReload.auction.wins));
  check("4p reload: bid + leader restore ($1, Alice)", bobAfterReload.auction.highBid.amount === 1 && bobAfterReload.auction.highBid.playerId === "alice-1");
  check("4p reload: turn restores (Bob to act) + timer unchanged", bobAfterReload.auction.turnPlayerId === "bob-1" && bobAfterReload.auction.endsAt === bobBeforeReload.auction.endsAt);
  check("4p reload: same character after reload", (await charName(bob)) === lotChars4[4].name);
  r = await bid(bob, "bob-1");
  check("4p lot 5: Bob raises to $2 after reload", r.after.auction.highBid.amount === 2);
  check("4p lot 5: turn -> Carol (seat 3)", r.after.auction.turnPlayerId === "carol-1");
  r = await pass(carol);
  check("4p lot 5: Carol PASS settles — Bob wins $2 (balance $20->$18)", r.after.auction.balances["bob-1"] === 18 && r.after.auction.wins["bob-1"].includes(pool4[4]), JSON.stringify(r.after.auction.balances));

  // Lot 6: Bob $1, Carol $1, Dave $1, Alice PASS -> Dave wins $3.
  await expectLot4(6);
  r = await bid(bob, "bob-1");
  check("4p lot 6: Bob $1, turn -> Carol", r.after.auction.highBid.amount === 1 && r.after.auction.turnPlayerId === "carol-1");
  r = await bid(carol, "carol-1");
  check("4p lot 6: Carol $2, turn -> Dave", r.after.auction.highBid.amount === 2 && r.after.auction.turnPlayerId === "dave-1");
  r = await bid(dave, "dave-1");
  check("4p lot 6: Dave $3, turn -> Alice (wrap)", r.after.auction.highBid.amount === 3 && r.after.auction.turnPlayerId === "alice-1");
  r = await pass(alice);
  check("4p lot 6: Alice PASS settles — Dave wins $3 (balance $20->$17)", r.after.auction.balances["dave-1"] === 17 && r.after.auction.wins["dave-1"].includes(pool4[5]), JSON.stringify(r.after.auction.balances));

  // Lots 7-12: quick play-through (12-lot match — lot 9 is mid-match now).
  await expectLot4(7);
  r = await pass(carol);
  check("4p lot 7: Carol PASSes, Dave (next seat) wins $0", r.after.auction.wins["dave-1"].includes(pool4[6]) && r.after.auction.history[6].amount === 0);
  await expectLot4(8);
  r = await pass(dave);
  check("4p lot 8: Dave PASSes, Alice (wrap) wins $0", r.after.auction.wins["alice-1"].includes(pool4[7]) && r.after.auction.history[7].amount === 0);
  await expectLot4(9);
  r = await bid(alice, "alice-1");
  check("4p lot 9: Alice bids $1", r.after.auction.highBid.amount === 1);
  r = await bid(bob, "bob-1");
  check("4p lot 9: Bob raises to $2", r.after.auction.highBid.amount === 2);
  r = await pass(carol);
  check("4p lot 9: Carol PASS settles — Bob wins $2 (balance $18->$16), match continues", r.after.auction.status === "running" && r.after.auction.index === 9 && r.after.auction.balances["bob-1"] === 16, `status=${r.after.auction.status} index=${r.after.auction.index}`);
  // Lot 10: Bob $1, Carol $1, Dave $1, Alice PASS -> Dave wins $3.
  await expectLot4(10);
  r = await bid(bob, "bob-1");
  check("4p lot 10: Bob $1, turn -> Carol", r.after.auction.highBid.amount === 1 && r.after.auction.turnPlayerId === "carol-1");
  r = await bid(carol, "carol-1");
  check("4p lot 10: Carol $2, turn -> Dave", r.after.auction.highBid.amount === 2 && r.after.auction.turnPlayerId === "dave-1");
  r = await bid(dave, "dave-1");
  check("4p lot 10: Dave $3, turn -> Alice (wrap)", r.after.auction.highBid.amount === 3 && r.after.auction.turnPlayerId === "alice-1");
  r = await pass(alice);
  check("4p lot 10: Alice PASS settles — Dave wins $3 (balance $17->$14)", r.after.auction.balances["dave-1"] === 14 && r.after.auction.wins["dave-1"].includes(pool4[9]), JSON.stringify(r.after.auction.balances));
  // Lot 11: Carol (opener) PASSes with no bids -> Dave (next seat) wins $0.
  await expectLot4(11);
  r = await pass(carol);
  check("4p lot 11: Carol PASSes, Dave (next seat) wins $0", r.after.auction.wins["dave-1"].includes(pool4[10]) && r.after.auction.history[10].amount === 0);
  // Lot 12 (final): Dave $1, Alice $1, Bob PASS -> Alice wins $2.
  await expectLot4(12);
  r = await bid(dave, "dave-1");
  check("4p lot 12: Dave bids $1", r.after.auction.highBid.amount === 1);
  r = await bid(alice, "alice-1");
  check("4p lot 12: Alice raises to $2", r.after.auction.highBid.amount === 2);
  r = await pass(bob);
  check("4p lot 12: Bob PASS settles the final lot — Alice wins $2 (balance $17->$15)", r.after.auction.status === "done" && r.after.auction.index === 12 && r.after.auction.balances["alice-1"] === 15, `status=${r.after.auction.status} index=${r.after.auction.index}`);
  check("4p match: all 12 lots settled, 12 history entries", r.after.auction.history.length === 12, `history=${r.after.auction.history.length}`);
  check("4p match: all 12 pool characters awarded across 4 players", r.after.auction.wins["alice-1"].length + r.after.auction.wins["bob-1"].length + r.after.auction.wins["carol-1"].length + r.after.auction.wins["dave-1"].length === 12, JSON.stringify(r.after.auction.wins));
  check("4p match: every lot distinct + seen identically (Alice/Bob)", lotChars4.length === 12 && new Set(lotChars4.map((l) => l.id)).size === 12, JSON.stringify(lotChars4.map((l) => `${l.lot}:${l.name}`)));
  console.log(`  4p pool: ${pool4.join(", ")}`);
  console.log(`  4p lots: ${lotChars4.map((l) => `${l.lot}:${l.name}`).join(" | ")}`);
  console.log(`  4p final balances: ${JSON.stringify(r.after.auction.balances)} wins: ${JSON.stringify(r.after.auction.wins)}`);

  // Result: analysis panel, team grouping, RUN BATTLE, XP-once.
  await alice.getByText("Auction Complete — Team Power Analysis").waitFor({ timeout: 15000 });
  await bob.getByText("Auction Complete — Team Power Analysis").waitFor({ timeout: 15000 });
  const panel4 = await alice.evaluate(() => document.body.textContent || "");
  check("4p result: analysis panel renders on both screens", (await alice.getByText("Auction Complete — Team Power Analysis").count()) > 0 && (await bob.getByText("Auction Complete — Team Power Analysis").count()) > 0);
  check("4p result: drafted lists grouped by team with winner + price", /· \$/.test(panel4), (panel4.match(/· \$\d+/g) || []).slice(0, 3).join(" "));
  await shot(alice, "a04-analysis.png");
  const runBattleToResult = async (page, expectMc = null) => {
    page = livePage(page);
    await page.getByText("Auction Complete — Team Power Analysis").waitFor({ timeout: 15000 });
    await page.getByRole("button", { name: "RUN BATTLE SIMULATION" }).click();
    await Promise.race([
      page.waitForURL(/\/battle\//, { timeout: 15000 }),
      page.getByText("LEVEL UP!").waitFor({ timeout: 15000 }),
    ]);
    if (await page.getByText("LEVEL UP!").count()) {
      await page.getByRole("button", { name: "Keep playing" }).click();
      await page.waitForURL(/\/battle\//, { timeout: 15000 });
    }
    await page.getByRole("heading", { name: "Match Record" }).waitFor({ timeout: 15000 });
    const skip = page.getByRole("button", { name: "Skip to result" });
    if (await skip.count()) { try { await skip.click({ timeout: 3000 }); } catch { /* already at victory */ } }
    await page.getByTestId("battle-victory").waitFor({ timeout: 15000 });
    const bodyText = await page.evaluate(() => document.body.textContent || "");
    const mc = (bodyText.match(/Match Completed\s*(\d+\/\d+)/) || [])[1] || null;
    const ps = (bodyText.match(/Power Scaling score\s*([\d.]+)\s*[–-]\s*([\d.]+)/) || []).slice(1).join(" – ") || null;
    console.log(`  battle page: Match Completed ${mc || "?"} · Power Scaling ${ps || "?"}`);
    if (expectMc) check(`battle page: shows "Match Completed ${expectMc}"`, mc === expectMc, `got ${mc}`);
    return (await page.locator('[data-testid="victory-heading"]').textContent() || "").trim();
  };
  const headA4 = await runBattleToResult(alice, "12/12");
  const battlesA4 = await alice.evaluate((code) => JSON.parse(localStorage.getItem("sdx_battles") || "[]").filter((b) => b.roomCode === code), code4);
  check("4p result: exactly ONE battle recorded (Alice side)", battlesA4.length === 1, `count=${battlesA4.length}`);
  await shot(alice, "a05-result-alice.png");
  const headB4 = await runBattleToResult(bob, "12/12");
  const battlesB4 = await bob.evaluate((code) => JSON.parse(localStorage.getItem("sdx_battles") || "[]").filter((b) => b.roomCode === code), code4);
  check("4p result: exactly ONE battle recorded (Bob side)", battlesB4.length === 1, `count=${battlesB4.length}`);
  console.log(`  4p Alice sees: ${headA4} | Bob sees: ${headB4}`);
  const aWon4 = /VICTORY/.test(headA4), bWon4 = /VICTORY/.test(headB4);
  const draw4 = /DRAW/.test(headA4) && /DRAW/.test(headB4);
  check("4p result: winner VICTORY / loser DEFEAT (or both DRAW)", (aWon4 && !bWon4 && /DEFEAT/.test(headB4)) || (!aWon4 && bWon4 && /DEFEAT/.test(headA4)) || draw4, `A=${headA4} B=${headB4}`);
  check("4p result: both sides recorded the SAME battle outcome", (battlesA4[0]?.winner || "?") === (battlesB4[0]?.winner || "!"), `A=${battlesA4[0]?.winner} B=${battlesB4[0]?.winner}`);
  const expA4 = draw4 ? 50 : aWon4 ? 100 : 25;
  const expB4 = draw4 ? 50 : bWon4 ? 100 : 25;
  await alice.goto(`${BASE}/room/${code4}`, { waitUntil: "networkidle" });
  await sync(pages4(), code4); await new Promise((r2) => setTimeout(r2, 2000));
  await alice.getByRole("button", { name: "RUN BATTLE SIMULATION" }).click();
  await Promise.race([alice.waitForURL(/\/battle\//, { timeout: 15000 }), alice.getByText("LEVEL UP!").waitFor({ timeout: 15000 })]);
  if (await alice.getByText("LEVEL UP!").count()) { await alice.getByRole("button", { name: "Keep playing" }).click(); await alice.waitForURL(/\/battle\//, { timeout: 15000 }); }
  const battlesA4b = await alice.evaluate((code) => JSON.parse(localStorage.getItem("sdx_battles") || "[]").filter((b) => b.roomCode === code), code4);
  check("4p xp-once: second RUN BATTLE reuses the same battle (no duplicate)", battlesA4b.length === 1 && battlesA4b[0].id === battlesA4[0].id, `${battlesA4b[0]?.id} vs ${battlesA4[0]?.id}`);
  const xpAfter4 = {};
  for (const [id, p] of [["alice-1", alice], ["bob-1", bob], ["carol-1", carol], ["dave-1", dave]]) xpAfter4[id] = await readXp(p, id);
  console.log(`  XP after (4p): ${JSON.stringify(xpAfter4)} (Alice expect +${expA4}, Bob +${expB4})`);
  check("4p xp-once: Alice XP awarded exactly once", xpAfter4["alice-1"] === xpBefore["alice-1"] + expA4, `A ${xpBefore["alice-1"]}->${xpAfter4["alice-1"]} expect +${expA4}`);
  check("4p xp-once: Bob XP awarded exactly once", xpAfter4["bob-1"] === xpBefore["bob-1"] + expB4, `B ${xpBefore["bob-1"]}->${xpAfter4["bob-1"]} expect +${expB4}`);
  check("4p: no overflow on desktop mid-match", (await overflow(alice)) && (await overflow(bob)));
  await closePages(all4);
}

// ================= Part B: 6p (3v3) full match — UI create + UI joins =================
if (ONLY.has("B")) {
  console.log("\n== Part B: 6p (3v3) full match ==");
  const ctxA = await browser.newContext({ viewport: VP });
  const alice = await ctxA.newPage();
  trackErrors(alice, "alice-6p");
  pageUser.set(alice, "alice-1");
  await alice.goto(BASE, { waitUntil: "domcontentloaded" });
  await alice.evaluate(seedFor(byId["alice-1"], []));
  await alice.goto(`${BASE}/create`, { waitUntil: "networkidle" });
  await alice.locator("#game-mode").selectOption("auction");
  await alice.getByRole("button", { name: "6 players (3v3)" }).click();
  check("create: 6-player selector shows Team A vs Team B copy", (await alice.getByText(/2, 4 or 6 players in auction mode — Team A vs Team B/).count()) > 0);
  await alice.getByLabel("CREATE ROOM").click();
  await alice.waitForURL(/\/room\//, { timeout: 15000 });
  const code6 = alice.url().split("/room/")[1].split(/[?#]/)[0];
  console.log(`  6p room code: ${code6}`);
  const room6 = await stateOf(alice, code6);
  check("create: room created with playerLimit 6", room6?.playerLimit === 6 && room6?.mode === "auction", `limit=${room6?.playerLimit}`);
  const others = await openPlayers(["bob-1", "carol-1", "dave-1", "erin-1", "frank-1"], code6, [room6]);
  const [bob, carol, dave, erin, frank] = others;
  const all6 = [alice, bob, carol, dave, erin, frank];
  const pages6 = () => all6;
  for (const p of others) { await p.goto(`${BASE}/room/${code6}`, { waitUntil: "networkidle" }); }
  await sync(pages6(), code6);
  lastSeen.set(alice, await readRooms(alice));
  for (const p of others) lastSeen.set(p, await readRooms(p));
  check("gate: START disabled with 1/6 players", !(await alice.getByRole("button", { name: "START AUCTION" }).first().isEnabled()));
  check("gate: 'Waiting for 5 more players' line shown", (await alice.getByText(/Waiting for 5 more players — Team A vs Team B needs 6/).count()) > 0);
  // Join 2..5, checking the waiting count decrements; the 6th (Frank) completes the room.
  // Retries: if a renderer target crashes mid-join, stateOf revives the
  // page from consensus and the JOIN click is re-issued on the live page.
  const joinOrder = [[bob, 2], [carol, 3], [dave, 4], [erin, 5], [frank, 6]];
  for (const [p0, n] of joinOrder) {
    let joined = false;
    for (let attempt = 0; attempt < 3 && !joined; attempt++) {
      const p = livePage(p0);
      const btn = p.getByRole("button", { name: "JOIN THIS ROOM" }).first();
      if (await btn.count()) { try { if (await btn.isEnabled()) await btn.click(); } catch { /* target may have crashed; stateOf revives below */ } }
      joined = !!(await waitFor(async () => (await stateOf(livePage(p0), code6))?.players?.length === n, 10000).catch(() => null));
      await sync(pages6(), code6);
    }
    await new Promise((r) => setTimeout(r, 1500));
    const who = pageUser.get(p0);
    check(`join: ${byId[who].username} joins (seat ${n}) — ${n} players`, (await stateOf(livePage(alice), code6))?.players?.length === n);
    if (n < 6) check(`gate: START still disabled with ${n}/6 players`, !(await livePage(alice).getByRole("button", { name: "START AUCTION" }).first().isEnabled()));
  }
  const lobby6 = await stateOf(livePage(alice), code6);
  check("join: seat order is join order (Alice..Frank)", lobby6?.players?.map((p) => p.id).join(",") === "alice-1,bob-1,carol-1,dave-1,erin-1,frank-1", JSON.stringify(lobby6?.players?.map((p) => p.id)));
  check("gate: START enabled at 6/6", await livePage(alice).getByRole("button", { name: "START AUCTION" }).first().isEnabled());
  const lobbyText6 = await livePage(alice).evaluate(() => document.body.textContent || "");
  check("lobby: Team A badges on seats 1/3/5, Team B on 2/4/6", (lobbyText6.match(/Team A/g) || []).length >= 3 && (lobbyText6.match(/Team B/g) || []).length >= 3, `A=${(lobbyText6.match(/Team A/g) || []).length} B=${(lobbyText6.match(/Team B/g) || []).length}`);
  await shot(alice, "b01-lobby-full.png");

  const xpBefore6 = await readXp(alice, "alice-1");
  check("xp baseline: Alice at 0 (6p)", xpBefore6 === 0, `xp=${xpBefore6}`);
  const xpBefore6F = await readXp(frank, "frank-1");
  check("xp baseline: Frank at 0 (6p)", xpBefore6F === 0, `xp=${xpBefore6F}`);
  console.log(`  XP before (6p): Alice=${xpBefore6} Frank=${xpBefore6F}`);
  for (let i = 0; i < all6.length; i++) await gotoRoom(all6, i, code6);
  await sync(pages6(), code6); await new Promise((r) => setTimeout(r, 2000));

  await livePage(alice).getByRole("button", { name: "START AUCTION" }).first().click();
  await waitFor(async () => (await stateOf(alice, code6))?.auction?.status === "running", 8000);
  const started6 = await stateOf(alice, code6);
  check("start: auction running, 6 players, all $20", started6?.auction?.status === "running" && started6.auction.players.length === 6 && Object.values(started6.auction.balances).every((b) => b === 20), JSON.stringify(started6?.auction?.balances));
  // Lots by player count (Sumit 2026-12-10 13:04 IST: 6p = 18 lots).
  check("start: 18 lots, opener Alice (seat 1)", started6?.auction?.poolSize === 18 && started6.auction.turnPlayerId === "alice-1");
  await sync(pages6(), code6); await new Promise((r) => setTimeout(r, 2500));
  const pool6 = started6.auction.pool.slice();
  const { bid, pass } = makeDriver(pages6(), code6);
  const seats6 = [alice, bob, carol, dave, erin, frank];
  const ids6 = ["alice-1", "bob-1", "carol-1", "dave-1", "erin-1", "frank-1"];
  const lotChars6 = [{ lot: 1, id: started6.auction.current, name: await charName(alice) }];
  const expectLot6 = async (n) => {
    const want = ids6[(n - 1) % 6];
    const a = await waitAuction(livePage(alice), code6, (au) => au.index === n - 1 && au.status === "running", 15000);
    await sync(pages6(), code6); await new Promise((r) => setTimeout(r, 2000));
    const nameA = await charName(livePage(alice)), nameF = await charName(livePage(frank));
    if (a) lotChars6.push({ lot: n, id: a.current, name: nameA });
    check(`6p lot ${n}: opener rotates to seat ${((n - 1) % 6) + 1} (${byId[want].username})`, a?.turnPlayerId === want && a?.openingPlayerId === want, `turn=${a?.turnPlayerId}`);
    check(`6p lot ${n}: first + last seats see the same character`, nameA !== "" && nameA === nameF, `A=${nameA} F=${nameF}`);
    return a;
  };
  // Lot 1: Alice $1, Bob PASS -> Alice wins $1 (turn A->B, settle on pass).
  let r = await bid(alice, "alice-1");
  check("6p lot 1: Alice $1, turn -> Bob (seat 2)", r.after.auction.highBid.amount === 1 && r.after.auction.turnPlayerId === "bob-1");
  r = await pass(bob);
  check("6p lot 1: Bob PASS settles — Alice wins $1 (balance $20->$19)", r.after.auction.balances["alice-1"] === 19 && r.after.auction.wins["alice-1"].includes(pool6[0]));
  // Lot 2: Bob $1, Carol PASS -> Bob wins $1.
  await expectLot6(2);
  r = await bid(bob, "bob-1");
  check("6p lot 2: Bob $1, turn -> Carol (seat 3)", r.after.auction.highBid.amount === 1 && r.after.auction.turnPlayerId === "carol-1");
  r = await pass(carol);
  check("6p lot 2: Carol PASS settles — Bob wins $1 (balance $20->$19)", r.after.auction.balances["bob-1"] === 19 && r.after.auction.wins["bob-1"].includes(pool6[1]));
  // Lot 3: Carol PASSes with no bids -> Dave (next seat, Team B) wins $0.
  await expectLot6(3);
  r = await pass(carol);
  check("6p lot 3: $0 rule — Carol passes, Dave (next seat, Team B) wins $0", r.after.auction.wins["dave-1"].includes(pool6[2]) && r.after.auction.history[2].amount === 0 && r.after.auction.history[2].winnerId === "dave-1");
  // Lot 4: Dave $1, Erin $1, Frank $1, Alice PASS -> Frank wins $3 (turn walks seats 4-5-6-1).
  await expectLot6(4);
  r = await bid(dave, "dave-1");
  check("6p lot 4: Dave $1, turn -> Erin (seat 5)", r.after.auction.highBid.amount === 1 && r.after.auction.turnPlayerId === "erin-1");
  r = await bid(erin, "erin-1");
  check("6p lot 4: Erin $2, turn -> Frank (seat 6)", r.after.auction.highBid.amount === 2 && r.after.auction.turnPlayerId === "frank-1");
  r = await bid(frank, "frank-1");
  check("6p lot 4: Frank $3, turn -> Alice (wrap to seat 1)", r.after.auction.highBid.amount === 3 && r.after.auction.turnPlayerId === "alice-1");
  r = await pass(alice);
  check("6p lot 4: Alice PASS settles — Frank wins $3 (balance $20->$17)", r.after.auction.balances["frank-1"] === 17 && r.after.auction.wins["frank-1"].includes(pool6[3]));
  // Lot 5: Erin (opener) PASSes with no bids -> Frank (next seat) wins $0.
  await expectLot6(5);
  r = await pass(erin);
  check("6p lot 5: $0 rule — Erin passes, Frank (next seat, Team B) wins $0", r.after.auction.wins["frank-1"].includes(pool6[4]) && r.after.auction.history[4].amount === 0);
  // Lot 6: Frank (opener, seat 6) PASSes with no bids -> Alice (WRAP to seat 1, Team A) wins $0.
  await expectLot6(6);
  r = await pass(frank);
  check("6p lot 6: $0 WRAPS from seat 6 to seat 1 — Alice (Team A) wins $0", r.after.auction.wins["alice-1"].includes(pool6[5]) && r.after.auction.history[5].amount === 0 && r.after.auction.history[5].winnerId === "alice-1", JSON.stringify(r.after.auction.history[5]));
  // Lot 7: Alice $1, Bob PASS -> Alice wins $1.
  await expectLot6(7);
  r = await bid(alice, "alice-1");
  check("6p lot 7: Alice $1, turn -> Bob", r.after.auction.highBid.amount === 1 && r.after.auction.turnPlayerId === "bob-1");
  r = await pass(bob);
  check("6p lot 7: Bob PASS settles — Alice wins $1 (balance $19->$18)", r.after.auction.balances["alice-1"] === 18 && r.after.auction.wins["alice-1"].includes(pool6[6]));
  // Lot 8: Bob $1, Carol $1, Dave PASS -> Carol wins $2.
  await expectLot6(8);
  r = await bid(bob, "bob-1");
  check("6p lot 8: Bob $1, turn -> Carol", r.after.auction.highBid.amount === 1 && r.after.auction.turnPlayerId === "carol-1");
  r = await bid(carol, "carol-1");
  check("6p lot 8: Carol $2, turn -> Dave", r.after.auction.highBid.amount === 2 && r.after.auction.turnPlayerId === "dave-1");
  r = await pass(dave);
  check("6p lot 8: Dave PASS settles — Carol wins $2 (balance $20->$18)", r.after.auction.balances["carol-1"] === 18 && r.after.auction.wins["carol-1"].includes(pool6[7]));
  // Lot 9: SIX-SEAT BIDDING WAR — Carol $1, Dave $2, Erin $3, Frank $4, Alice $5, Bob $6, Carol PASS -> Bob wins $6.
  await expectLot6(9);
  const war = [[carol, "carol-1", 1], [dave, "dave-1", 2], [erin, "erin-1", 3], [frank, "frank-1", 4], [alice, "alice-1", 5], [bob, "bob-1", 6]];
  for (let i = 0; i < war.length; i++) {
    const [p, who, amt] = war[i];
    r = await bid(p, who);
    const nextSeat = ids6[(ids6.indexOf(who) + 1) % 6];
    check(`6p lot 9: war bid $${amt} by ${byId[who].username}, turn -> ${byId[nextSeat].username}`, r.after.auction.highBid.amount === amt && r.after.auction.turnPlayerId === nextSeat, `turn=${r.after.auction.turnPlayerId}`);
  }
  r = await pass(carol);
  check("6p lot 9: Carol PASS settles the war — Bob wins $6 (balance $19->$13), match continues", r.after.auction.status === "running" && r.after.auction.index === 9 && r.after.auction.balances["bob-1"] === 13, JSON.stringify(r.after.auction.balances));
  // Lots 10-18: quick play-through (18-lot match — lot 9 is mid-match now).
  // Lot 10: Dave (opener) PASSes with no bids -> Erin (next seat) wins $0.
  await expectLot6(10);
  r = await pass(dave);
  check("6p lot 10: Dave PASSes, Erin (next seat) wins $0", r.after.auction.wins["erin-1"].includes(pool6[9]) && r.after.auction.history[9].amount === 0);
  // Lot 11: Erin $1, Frank PASS -> Erin wins $1.
  await expectLot6(11);
  r = await bid(erin, "erin-1");
  check("6p lot 11: Erin $1, turn -> Frank (seat 6)", r.after.auction.highBid.amount === 1 && r.after.auction.turnPlayerId === "frank-1");
  r = await pass(frank);
  check("6p lot 11: Frank PASS settles — Erin wins $1 (balance $20->$19)", r.after.auction.balances["erin-1"] === 19 && r.after.auction.wins["erin-1"].includes(pool6[10]));
  // Lot 12: Frank (opener) PASSes with no bids -> Alice (WRAP to seat 1) wins $0.
  await expectLot6(12);
  r = await pass(frank);
  check("6p lot 12: Frank PASSes, Alice (wrap) wins $0", r.after.auction.wins["alice-1"].includes(pool6[11]) && r.after.auction.history[11].amount === 0 && r.after.auction.history[11].winnerId === "alice-1");
  // Lot 13: Alice (opener) PASSes with no bids -> Bob (next seat) wins $0.
  await expectLot6(13);
  r = await pass(alice);
  check("6p lot 13: Alice PASSes, Bob (next seat) wins $0", r.after.auction.wins["bob-1"].includes(pool6[12]) && r.after.auction.history[12].amount === 0);
  // Lot 14: Bob (opener) PASSes with no bids -> Carol (next seat) wins $0.
  await expectLot6(14);
  r = await pass(bob);
  check("6p lot 14: Bob PASSes, Carol (next seat) wins $0", r.after.auction.wins["carol-1"].includes(pool6[13]) && r.after.auction.history[13].amount === 0);
  // Lot 15: Carol $1, Dave $1, Erin PASS -> Dave wins $2.
  await expectLot6(15);
  r = await bid(carol, "carol-1");
  check("6p lot 15: Carol $1, turn -> Dave", r.after.auction.highBid.amount === 1 && r.after.auction.turnPlayerId === "dave-1");
  r = await bid(dave, "dave-1");
  check("6p lot 15: Dave $2, turn -> Erin", r.after.auction.highBid.amount === 2 && r.after.auction.turnPlayerId === "erin-1");
  r = await pass(erin);
  check("6p lot 15: Erin PASS settles — Dave wins $2 (balance $20->$18)", r.after.auction.balances["dave-1"] === 18 && r.after.auction.wins["dave-1"].includes(pool6[14]));
  // Lot 16: Dave (opener) PASSes with no bids -> Erin (next seat) wins $0.
  await expectLot6(16);
  r = await pass(dave);
  check("6p lot 16: Dave PASSes, Erin (next seat) wins $0", r.after.auction.wins["erin-1"].includes(pool6[15]) && r.after.auction.history[15].amount === 0);
  // Lot 17: Erin (opener) PASSes with no bids -> Frank (next seat) wins $0.
  await expectLot6(17);
  r = await pass(erin);
  check("6p lot 17: Erin PASSes, Frank (next seat) wins $0", r.after.auction.wins["frank-1"].includes(pool6[16]) && r.after.auction.history[16].amount === 0);
  // Lot 18 (final): SIX-SEAT BIDDING WAR #2 — Frank $1, Alice $2, Bob $3, Carol $4, Dave $5, Erin $6, Frank PASS -> Erin wins $6.
  await expectLot6(18);
  const war2 = [[frank, "frank-1", 1], [alice, "alice-1", 2], [bob, "bob-1", 3], [carol, "carol-1", 4], [dave, "dave-1", 5], [erin, "erin-1", 6]];
  for (let i = 0; i < war2.length; i++) {
    const [p, who, amt] = war2[i];
    r = await bid(p, who);
    const nextSeat = ids6[(ids6.indexOf(who) + 1) % 6];
    check(`6p lot 18: war bid $${amt} by ${byId[who].username}, turn -> ${byId[nextSeat].username}`, r.after.auction.highBid.amount === amt && r.after.auction.turnPlayerId === nextSeat, `turn=${r.after.auction.turnPlayerId}`);
  }
  r = await pass(frank);
  check("6p lot 18: Frank PASS settles the final war — Erin wins $6 (balance $19->$13)", r.after.auction.status === "done" && r.after.auction.index === 18 && r.after.auction.balances["erin-1"] === 13, `status=${r.after.auction.status} index=${r.after.auction.index}`);
  check("6p match: all 18 lots awarded across 6 players", ids6.reduce((s, id) => s + r.after.auction.wins[id].length, 0) === 18, JSON.stringify(r.after.auction.wins));
  check("6p match: every lot distinct + seen identically (Alice/Frank)", lotChars6.length === 18 && new Set(lotChars6.map((l) => l.id)).size === 18, JSON.stringify(lotChars6.map((l) => `${l.lot}:${l.name}`)));
  console.log(`  6p pool: ${pool6.join(", ")}`);
  console.log(`  6p lots: ${lotChars6.map((l) => `${l.lot}:${l.name}`).join(" | ")}`);
  console.log(`  6p final balances: ${JSON.stringify(r.after.auction.balances)} wins: ${JSON.stringify(r.after.auction.wins)}`);
  await alice.getByText("Auction Complete — Team Power Analysis").waitFor({ timeout: 15000 });
  await frank.getByText("Auction Complete — Team Power Analysis").waitFor({ timeout: 15000 });
  check("6p result: analysis panel renders (Alice + Frank)", (await alice.getByText("Auction Complete — Team Power Analysis").count()) > 0 && (await frank.getByText("Auction Complete — Team Power Analysis").count()) > 0);
  await shot(alice, "b02-analysis.png");
  // RUN BATTLE on Alice only; XP-once for Alice.
  await alice.getByRole("button", { name: "RUN BATTLE SIMULATION" }).click();
  await Promise.race([alice.waitForURL(/\/battle\//, { timeout: 15000 }), alice.getByText("LEVEL UP!").waitFor({ timeout: 15000 })]);
  if (await alice.getByText("LEVEL UP!").count()) { await alice.getByRole("button", { name: "Keep playing" }).click(); await alice.waitForURL(/\/battle\//, { timeout: 15000 }); }
  await alice.getByRole("heading", { name: "Match Record" }).waitFor({ timeout: 15000 });
  const skip6 = alice.getByRole("button", { name: "Skip to result" });
  if (await skip6.count()) { try { await skip6.click({ timeout: 3000 }); } catch { /* already at victory */ } }
  await alice.getByTestId("battle-victory").waitFor({ timeout: 15000 });
  const head6 = (await alice.locator('[data-testid="victory-heading"]').textContent() || "").trim();
  const battles6 = await alice.evaluate((code) => JSON.parse(localStorage.getItem("sdx_battles") || "[]").filter((b) => b.roomCode === code), code6);
  check("6p result: exactly ONE battle recorded (Alice side)", battles6.length === 1, `count=${battles6.length}`);
  const body6 = await alice.evaluate(() => document.body.textContent || "");
  const mc6 = (body6.match(/Match Completed\s*(\d+\/\d+)/) || [])[1] || null;
  const ps6 = (body6.match(/Power Scaling score\s*([\d.]+)\s*[–-]\s*([\d.]+)/) || []).slice(1).join(" – ") || null;
  console.log(`  6p battle page: Match Completed ${mc6 || "?"} · Power Scaling ${ps6 || "?"}`);
  check("6p battle page: shows \"Match Completed 18/18\" (Alice side)", mc6 === "18/18", `got ${mc6}`);
  console.log(`  6p Alice sees: ${head6} (battle winner=${battles6[0]?.winner})`);
  await shot(alice, "b03-result-alice.png");
  // RUN BATTLE on Frank's side too (Team B) — both sides must work.
  await livePage(frank).getByText("Auction Complete — Team Power Analysis").waitFor({ timeout: 15000 });
  await livePage(frank).getByRole("button", { name: "RUN BATTLE SIMULATION" }).click();
  await Promise.race([livePage(frank).waitForURL(/\/battle\//, { timeout: 15000 }), livePage(frank).getByText("LEVEL UP!").waitFor({ timeout: 15000 })]);
  if (await livePage(frank).getByText("LEVEL UP!").count()) { await livePage(frank).getByRole("button", { name: "Keep playing" }).click(); await livePage(frank).waitForURL(/\/battle\//, { timeout: 15000 }); }
  await livePage(frank).getByRole("heading", { name: "Match Record" }).waitFor({ timeout: 15000 });
  const skip6f = livePage(frank).getByRole("button", { name: "Skip to result" });
  if (await skip6f.count()) { try { await skip6f.click({ timeout: 3000 }); } catch { /* already at victory */ } }
  await livePage(frank).getByTestId("battle-victory").waitFor({ timeout: 15000 });
  const head6f = (await livePage(frank).locator('[data-testid="victory-heading"]').textContent() || "").trim();
  const battles6f = await livePage(frank).evaluate((code) => JSON.parse(localStorage.getItem("sdx_battles") || "[]").filter((b) => b.roomCode === code), code6);
  check("6p result: exactly ONE battle recorded (Frank side)", battles6f.length === 1, `count=${battles6f.length}`);
  const body6f = await livePage(frank).evaluate(() => document.body.textContent || "");
  const mc6f = (body6f.match(/Match Completed\s*(\d+\/\d+)/) || [])[1] || null;
  const ps6f = (body6f.match(/Power Scaling score\s*([\d.]+)\s*[–-]\s*([\d.]+)/) || []).slice(1).join(" – ") || null;
  console.log(`  6p battle page (Frank): Match Completed ${mc6f || "?"} · Power Scaling ${ps6f || "?"}`);
  check("6p battle page: shows \"Match Completed 18/18\" (Frank side)", mc6f === "18/18", `got ${mc6f}`);
  console.log(`  6p Frank sees: ${head6f} (battle winner=${battles6f[0]?.winner})`);
  await shot(frank, "b04-result-frank.png");
  const aWon6 = /VICTORY/.test(head6), fWon6 = /VICTORY/.test(head6f);
  const draw6 = /DRAW/.test(head6) && /DRAW/.test(head6f);
  check("6p result: winner VICTORY / loser DEFEAT (or both DRAW)", (aWon6 && !fWon6 && /DEFEAT/.test(head6f)) || (!aWon6 && fWon6 && /DEFEAT/.test(head6)) || draw6, `A=${head6} F=${head6f}`);
  check("6p result: both sides recorded the SAME battle outcome", (battles6[0]?.winner || "?") === (battles6f[0]?.winner || "!"), `A=${battles6[0]?.winner} F=${battles6f[0]?.winner}`);
  await alice.goto(`${BASE}/room/${code6}`, { waitUntil: "networkidle" });
  await sync(pages6(), code6); await new Promise((r2) => setTimeout(r2, 2000));
  await alice.getByRole("button", { name: "RUN BATTLE SIMULATION" }).click();
  await Promise.race([alice.waitForURL(/\/battle\//, { timeout: 15000 }), alice.getByText("LEVEL UP!").waitFor({ timeout: 15000 })]);
  if (await alice.getByText("LEVEL UP!").count()) { await alice.getByRole("button", { name: "Keep playing" }).click(); await alice.waitForURL(/\/battle\//, { timeout: 15000 }); }
  const battles6b = await alice.evaluate((code) => JSON.parse(localStorage.getItem("sdx_battles") || "[]").filter((b) => b.roomCode === code), code6);
  check("6p xp-once: second RUN BATTLE reuses the same battle (no duplicate)", battles6b.length === 1 && battles6b[0].id === battles6[0].id);
  const xpAfter6 = await readXp(alice, "alice-1");
  const exp6 = /DRAW/.test(head6) ? 50 : /VICTORY/.test(head6) ? 100 : 25;
  check("6p xp-once: Alice XP awarded exactly once", xpAfter6 === xpBefore6 + exp6, `A ${xpBefore6}->${xpAfter6} expect +${exp6}`);
  const xpAfter6F = await readXp(frank, "frank-1");
  const exp6F = draw6 ? 50 : fWon6 ? 100 : 25;
  console.log(`  XP after (6p): Alice ${xpBefore6}->${xpAfter6} (expect +${exp6}), Frank ${xpBefore6F}->${xpAfter6F} (expect +${exp6F})`);
  check("6p xp-once: Frank XP awarded exactly once", xpAfter6F === xpBefore6F + exp6F, `F ${xpBefore6F}->${xpAfter6F} expect +${exp6F}`);
  check("6p: no overflow on desktop", (await overflow(alice)) && (await overflow(frank)));
  await closePages(all6);
}

// ================= Part C: 4p edge spot-checks (single-seed rooms) =================
const CLASSIC_CFG = { mode: "classic", label: "Classic Auction", budget: 20, lots: 9, lotSeconds: 20, abilitiesEnabled: false, interactionsEnabled: false, poolKind: "balanced", singleUniverse: null, resultMethod: "power-scaling", ranked: false, practice: false };
const POOL9 = ["beerus", "goku-ui", "gojo", "saitama", "sukuna", "naruto-kcm", "luffy-gear5", "ichigo-bankai", "goku-base"];
const runningRoom4 = (code, balances, turn, highBid = null, extra = {}) => ({
  code, name: "Edge Check Room", hostId: "alice-1", hostName: "AliceVerif",
  mode: "auction", universe: "all", teamSize: 5, rounds: 5, timerSec: 60, playerLimit: 4,
  budget: null, isPublic: true, status: "drafting",
  players: [{ id: "alice-1", name: "AliceVerif" }, { id: "bob-1", name: "BobVerif" }, { id: "carol-1", name: "CarolVerif" }, { id: "dave-1", name: "DaveVerif" }], draft: null,
  auctionMode: "classic", auctionConfig: CLASSIC_CFG,
  auction: {
    players: ["alice-1", "bob-1", "carol-1", "dave-1"], pool: POOL9, poolSize: 9, index: 0, status: "running", current: "beerus",
    endsAt: Date.now() + 60000, highBid, bids: highBid ? [{ playerId: highBid.playerId, amount: highBid.amount, at: Date.now() }] : [],
    balances, wins: { "alice-1": [], "bob-1": [], "carol-1": [], "dave-1": [] }, unsold: [], history: [],
    startedAt: Date.now(), turnPlayerId: turn, openingPlayerId: "alice-1", version: 0,
    mode: "classic", config: CLASSIC_CFG, lotSeconds: 20, ...extra,
  },
  createdAt: "2026-12-08T10:00:00.000Z",
});
if (ONLY.has("C")) {
  console.log("\n== Part C: 4p edge spot-checks ==");
  // C1. Insufficient cash: Dave has $1, Carol leads $1 (min bid $2) -> +$1 grey + warning, PASS still works.
  const ctxD = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const dave = await ctxD.newPage(); trackErrors(dave, "edge-cash-dave");
  await dave.goto(BASE, { waitUntil: "domcontentloaded" });
  await dave.evaluate(seedFor(byId["dave-1"], [runningRoom4("EDGE4A", { "alice-1": 19, "bob-1": 20, "carol-1": 20, "dave-1": 1 }, "dave-1", { playerId: "carol-1", amount: 1 })]));
  await dave.goto(`${BASE}/room/EDGE4A`, { waitUntil: "networkidle" });
  await dave.getByText(/Lot 1\/9/).waitFor({ timeout: 10000 });
  await waitEnabled(dave, ".sdx-auc-pass");
  check("4p cash: Dave's turn with $1 balance, min bid $2 (Carol leads $1)", (await stateOf(dave, "EDGE4A")).auction.turnPlayerId === "dave-1" && (await stateOf(dave, "EDGE4A")).auction.highBid.amount === 1);
  check("4p cash: +$1 button grey/disabled for Dave", !(await dave.locator(".sdx-auc-raise").first().isEnabled()));
  await dave.getByText("Not enough cash to raise — you can only pass.").first().waitFor({ timeout: 5000 });
  check("4p cash: verbatim warning shown", (await dave.getByText("Not enough cash to raise — you can only pass.").count()) > 0);
  check("4p cash: PASS stays enabled (the only move)", await dave.locator(".sdx-auc-pass").first().isEnabled());
  await dave.locator(".sdx-auc-pass").first().click();
  await waitFor(async () => (await stateOf(dave, "EDGE4A"))?.auction?.index === 1, 8000);
  const afterCash = await stateOf(dave, "EDGE4A");
  check("4p cash: Dave's PASS settles — Carol wins $1, Dave's $1 untouched", afterCash.auction.wins["carol-1"].includes("beerus") && afterCash.auction.balances["dave-1"] === 1 && afterCash.auction.balances["carol-1"] === 19, JSON.stringify(afterCash.auction.balances));
  await shot(dave, "c01-insufficient-cash-dave.png");
  await ctxD.close();

  // C2. $0-balance player still receives free characters (Dave $0, Carol passes -> Dave wins $0).
  const ctxC = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const carol = await ctxC.newPage(); trackErrors(carol, "edge-zero-carol");
  await carol.goto(BASE, { waitUntil: "domcontentloaded" });
  await carol.evaluate(seedFor(byId["carol-1"], [runningRoom4("EDGE4B", { "alice-1": 20, "bob-1": 20, "carol-1": 20, "dave-1": 0 }, "carol-1")]));
  await carol.goto(`${BASE}/room/EDGE4B`, { waitUntil: "networkidle" });
  await carol.getByText(/Lot 1\/9/).waitFor({ timeout: 10000 });
  await waitEnabled(carol, ".sdx-auc-pass");
  await carol.locator(".sdx-auc-pass").first().click();
  await waitFor(async () => (await stateOf(carol, "EDGE4B"))?.auction?.index === 1, 8000);
  const st = await stateOf(carol, "EDGE4B");
  check("4p zero-balance: $0 player receives the free character (Dave wins Beerus for $0)", st.auction.wins["dave-1"].includes("beerus") && st.auction.history[0].amount === 0 && st.auction.history[0].winnerId === "dave-1", JSON.stringify(st.auction.history[0]));
  check("4p zero-balance: balance stays $0 (never negative)", st.auction.balances["dave-1"] === 0);
  await shot(carol, "c02-zero-balance.png");
  await ctxC.close();
}

// ================= Part D: solo practice 2p / 4p / 6p (human + bots) =================
const PRACTICE_CFG = { ...CLASSIC_CFG, mode: "practice", label: "Practice Auction", practice: true };
const BOT_NAMES = ["KiraBot", "NovaAI", "RinBot", "ZedAI", "MikaBot"];
const practiceRoom = (code, n) => {
  const players = [{ id: "alice-1", name: "AliceVerif" }];
  for (let i = 1; i < n; i++) players.push({ id: `bot-${Date.now()}-${i}`, name: BOT_NAMES[i - 1], isBot: true });
  return {
    code, name: `Solo Practice ${n}p`, hostId: "alice-1", hostName: "AliceVerif",
    mode: "auction", universe: "all", teamSize: 5, rounds: 5, timerSec: 60, playerLimit: n,
    budget: null, auctionBalance: 20, isPublic: false, status: "lobby",
    players, draft: null, auctionMode: "practice", auctionConfig: PRACTICE_CFG, isPractice: true,
    createdAt: "2026-12-08T10:00:00.000Z",
  };
};
async function runSolo(n) {
  console.log(`\n== Part D: solo ${n}p (human + ${n - 1} bot${n === 2 ? "" : "s"}) ==`);
  const code = `SOLO${n}`;
  const ctx = await browser.newContext({ viewport: VP });
  const page = await ctx.newPage(); trackErrors(page, `solo-${n}p`);
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate(seedFor(byId["alice-1"], [practiceRoom(code, n)]));
  await page.goto(`${BASE}/room/${code}`, { waitUntil: "networkidle" });
  const lobby = await stateOf(page, code);
  check(`solo ${n}p: room has human + ${n - 1} bots (playerLimit ${n})`, lobby?.players?.length === n && lobby.players.filter((p) => p.isBot).length === n - 1 && lobby.playerLimit === n, JSON.stringify(lobby?.players?.map((p) => `${p.name}${p.isBot ? "(bot)" : ""}`)));
  const lobbyText = await page.evaluate(() => document.body.textContent || "");
  check(`solo ${n}p: lobby shows Team A/B badges + BOT labels`, /Team A/.test(lobbyText) && /Team B/.test(lobbyText) && /BOT/.test(lobbyText));
  check(`solo ${n}p: human is seat 1 (Team A), bots fill seats 2..${n}`, lobby.players[0].id === "alice-1");
  await page.getByRole("button", { name: "START AUCTION" }).click();
  await waitFor(async () => (await stateOf(page, code))?.auction?.status === "running", 8000);
  const started = await stateOf(page, code);
  check(`solo ${n}p: auction starts, all ${n} players $20`, started?.auction?.status === "running" && Object.keys(started.auction.balances).length === n && Object.values(started.auction.balances).every((b) => b === 20), JSON.stringify(started?.auction?.balances));
  check(`solo ${n}p: human opens lot 1 (seat 1)`, started?.auction?.turnPlayerId === "alice-1");
  await shot(page, `d0${n}-lot1.png`);

  // Drive the match: act on human turns (bid on even lots, pass on odd),
  // measure bot delays on bot turns. No mirror — single context.
  const botDelays = [];
  const botTurnsSeen = new Set();
  let humanActs = 0, lastVersion = started.auction.version, lastIndex = 0, lastTurn = "alice-1";
  let botTurnSince = null;
  const t0 = Date.now();
  let done = false;
  while (Date.now() - t0 < 300000) {
    const st = await stateOf(page, code);
    const au = st?.auction;
    if (!au) { await new Promise((r) => setTimeout(r, 500)); continue; }
    if (au.status === "done") { done = true; break; }
    if (au.version !== lastVersion || au.index !== lastIndex) {
      if (botTurnSince !== null && au.turnPlayerId !== lastTurn) {
        botDelays.push(Math.round((Date.now() - botTurnSince) / 100) / 10);
        botTurnSince = null;
      }
      lastVersion = au.version; lastIndex = au.index;
    }
    if (au.turnPlayerId && au.turnPlayerId !== "alice-1") {
      if (botTurnSince === null) { botTurnSince = Date.now(); botTurnsSeen.add(au.turnPlayerId); }
      lastTurn = au.turnPlayerId;
      await new Promise((r) => setTimeout(r, 150));
      continue;
    }
    if (au.turnPlayerId === "alice-1") {
      lastTurn = "alice-1";
      const minBid = au.highBid ? au.highBid.amount + 1 : 1;
      const balance = au.balances["alice-1"];
      const canBid = minBid <= balance;
      const wantBid = au.index % 2 === 0 && canBid;
      if (wantBid) {
        if (await waitEnabled(page, ".sdx-auc-raise", 8)) {
          await page.locator(".sdx-auc-raise").first().click();
          humanActs++;
        }
      } else {
        if (await waitEnabled(page, ".sdx-auc-pass", 8)) {
          await page.locator(".sdx-auc-pass").first().click();
          humanActs++;
        }
      }
      await new Promise((r) => setTimeout(r, 150));
      continue;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  const fin = await stateOf(page, code);
  // Lots by player count (Sumit 2026-12-10 13:04 IST): solo follows the
  // same 9/12/18 rule as multiplayer.
  const expectedLots = n === 2 ? 9 : n === 4 ? 12 : 18;
  check(`solo ${n}p: match completes ${expectedLots} lots`, done && fin?.auction?.status === "done" && fin.auction.index === expectedLots, `done=${done} status=${fin?.auction?.status} index=${fin?.auction?.index}`);
  check(`solo ${n}p: all ${expectedLots} lots awarded across ${n} players`, fin && Object.values(fin.auction.wins).reduce((s, w) => s + w.length, 0) === expectedLots, JSON.stringify(fin?.auction?.wins));
  check(`solo ${n}p: every bot took at least one turn`, botTurnsSeen.size === n - 1, `bots seen: ${[...botTurnsSeen].join(",")}`);
  // Code delay is 1.5-4s per scheduling, but the 1.5s room poll can
  // re-run the bot effect and restart its timer once, so observed
  // delays run up to ~7s. The bar is: never instant, always well
  // inside the 20s lot window (no bot ever times out its own turn).
  const delaysOk = botDelays.length > 0 && botDelays.every((d) => d >= 0.8 && d <= 8.0);
  check(`solo ${n}p: bot turns fire with a human-like delay (not instant)`, delaysOk, `delays(s): ${botDelays.join(", ")} (min ${Math.min(...botDelays)} max ${Math.max(...botDelays)})`);
  check(`solo ${n}p: human acted ${humanActs} times (bids + passes)`, humanActs > 0, `acts=${humanActs}`);
  const midText = await page.evaluate(() => document.body.textContent || "");
  check(`solo ${n}p: other-players panel lists bots with team badges`, BOT_NAMES.slice(0, n - 1).every((b) => midText.includes(b)) && /Team [AB]/.test(midText));
  console.log(`  solo ${n}p final balances: ${JSON.stringify(fin?.auction?.balances)} wins: ${JSON.stringify(fin?.auction?.wins)}`);

  // In-room result, no battle record, no XP.
  await page.getByText("Auction Complete — Team Power Analysis").waitFor({ timeout: 15000 });
  check(`solo ${n}p: analysis panel renders`, (await page.getByText("Auction Complete — Team Power Analysis").count()) > 0);
  const runBtn = page.getByRole("button", { name: "RUN BATTLE SIMULATION" });
  check(`solo ${n}p: RUN BATTLE SIMULATION offered`, (await runBtn.count()) > 0);
  await runBtn.click();
  await page.getByText(/Practice Result/).waitFor({ timeout: 15000 });
  check(`solo ${n}p: in-room Practice Result shown (no navigation)`, /Practice Result/.test(await page.evaluate(() => document.body.textContent || "")) && !/\/battle\//.test(page.url()), page.url());
  const battles = await page.evaluate((c) => JSON.parse(localStorage.getItem("sdx_battles") || "[]").filter((b) => b.roomCode === c), code);
  check(`solo ${n}p: NO battle record created`, battles.length === 0, `count=${battles.length}`);
  const xp = await readXp(page, "alice-1");
  check(`solo ${n}p: NO XP awarded (still 0)`, xp === 0, `xp=${xp}`);
  await shot(page, `d0${n}-practice-result.png`);
  await ctx.close();
}
if (ONLY.has("D")) await runSolo(2);
if (ONLY.has("D")) await runSolo(4);
if (ONLY.has("D")) await runSolo(6);

// ================= Part E: Steal in a 4p Chaos match, one seat at a time =================
const CHAOS_CFG = { ...CLASSIC_CFG, mode: "chaos", label: "Chaos Auction", abilitiesEnabled: true, interactionsEnabled: true };
const chaosRoom = () => ({
  code: "STEAL4", name: "Steal Check Room", hostId: "alice-1", hostName: "AliceVerif",
  mode: "auction", universe: "all", teamSize: 5, rounds: 5, timerSec: 60, playerLimit: 4,
  budget: null, isPublic: true, status: "drafting",
  players: [{ id: "alice-1", name: "AliceVerif" }, { id: "bob-1", name: "BobVerif" }, { id: "carol-1", name: "CarolVerif" }, { id: "dave-1", name: "DaveVerif" }], draft: null,
  auctionMode: "chaos", auctionConfig: CHAOS_CFG,
  auction: {
    players: ["alice-1", "bob-1", "carol-1", "dave-1"], pool: POOL9, poolSize: 9, index: 0, status: "running", current: "beerus",
    endsAt: Date.now() + 60000, highBid: null, bids: [],
    balances: { "alice-1": 20, "bob-1": 20, "carol-1": 20, "dave-1": 20 },
    wins: { "alice-1": ["goku-ui"], "bob-1": ["gojo"], "carol-1": ["saitama"], "dave-1": ["sukuna"] },
    unsold: [],
    history: [
      { characterId: "goku-ui", winnerId: "alice-1", amount: 5, settledBy: "bob-1", via: "pass" },
      { characterId: "gojo", winnerId: "bob-1", amount: 4, settledBy: "alice-1", via: "pass" },
      { characterId: "saitama", winnerId: "carol-1", amount: 3, settledBy: "dave-1", via: "pass" },
      { characterId: "sukuna", winnerId: "dave-1", amount: 2, settledBy: "carol-1", via: "pass" },
    ],
    startedAt: Date.now(), turnPlayerId: "alice-1", openingPlayerId: "alice-1", version: 0,
    mode: "chaos", config: CHAOS_CFG, lotSeconds: 20,
    abilities: {
      usesLeft: Object.fromEntries(["alice-1", "bob-1", "carol-1", "dave-1"].map((id) => [id, { steal: 1, plus5: 1, flashbang: 3, tomato: 3, "fat-seal": 3, filter: 3 }])),
      bonusCash: { "alice-1": 0, "bob-1": 0, "carol-1": 0, "dave-1": 0 },
      steals: [],
    },
  },
  createdAt: "2026-12-08T10:00:00.000Z",
});
if (ONLY.has("E")) {
  console.log("\n== Part E: Steal in 4p Chaos, per seat ==");
  // Seat map: 1 Alice (A), 2 Bob (B), 3 Carol (A), 4 Dave (B).
  // Earliest-other-player per seat: Alice->Bob (opp), Bob->Alice (opp),
  // Carol->Alice (TEAMMATE), Dave->Alice (opp). Each seat gets a FRESH
  // identically-seeded context so steals don't interfere with each other.
  const charNameOf = { "goku-ui": "Goku", gojo: "Gojo", saitama: "Saitama", sukuna: "Sukuna" };
  for (const [seatId, seatNo, team] of [["alice-1", 1, "A"], ["bob-1", 2, "B"], ["carol-1", 3, "A"], ["dave-1", 4, "B"]]) {
    const ctx = await browser.newContext({ viewport: VP });
    const page = await ctx.newPage(); trackErrors(page, `steal-seat${seatNo}`);
    await page.goto(BASE, { waitUntil: "domcontentloaded" });
    await page.evaluate(seedFor(byId[seatId], [chaosRoom()]));
    await page.goto(`${BASE}/room/STEAL4`, { waitUntil: "networkidle" });
    await page.getByText(/Lot 1\/9/).waitFor({ timeout: 10000 });
    const stealBtn = page.locator('button[data-ability="steal"]');
    check(`steal seat ${seatNo} (${byId[seatId].username}, Team ${team}): Steal button enabled in Chaos`, await stealBtn.isEnabled());
    await stealBtn.click();
    await page.getByTestId("steal-picker").waitFor({ timeout: 8000 });
    const pickerText = await page.getByTestId("steal-picker").textContent();
    const offeredMatch = pickerText?.match(/Steal one character from (\w+)'s team/);
    const offeredName = offeredMatch ? offeredMatch[1] : "?";
    const offeredChars = (await page.getByTestId("steal-picker").locator("button").allTextContents()).filter((t) => !/Close|Confirm steal/.test(t));
    console.log(`  seat ${seatNo} (${byId[seatId].username}, Team ${team}): picker targets ${offeredName}, offers [${offeredChars.join(", ")}]`);
    const targetOwner = Object.entries({ "alice-1": "AliceVerif", "bob-1": "BobVerif", "carol-1": "CarolVerif", "dave-1": "DaveVerif" }).find(([, n]) => n === offeredName)?.[0];
    const targetTeam = targetOwner ? (["alice-1", "carol-1"].includes(targetOwner) ? "A" : "B") : "?";
    check(`steal seat ${seatNo}: picker target is ${targetTeam === team ? "a TEAMMATE (wrong)" : "an OPPONENT (right)"}`, targetTeam !== team, `picker offers ${offeredName} (Team ${targetTeam}), stealer is Team ${team}`);
    // Attempt the steal of the first offered character.
    if (offeredChars.length > 0) {
      await page.getByTestId("steal-picker").locator("button", { hasText: offeredChars[0] }).first().click();
      await page.getByRole("button", { name: "Confirm steal" }).click();
      await new Promise((r) => setTimeout(r, 2500));
      const st = await stateOf(page, "STEAL4");
      const offeredId = Object.keys(charNameOf).find((id) => offeredChars[0].includes(charNameOf[id]));
      const stealerWins = st?.auction?.wins[seatId] || [];
      const ownerWins = targetOwner ? st?.auction?.wins[targetOwner] || [] : [];
      const errText = await page.evaluate(() => document.body.textContent || "");
      const succeeded = offeredId ? stealerWins.includes(offeredId) : false;
      console.log(`  seat ${seatNo}: steal ${succeeded ? "SUCCEEDED" : "FAILED"} — stealer wins now [${stealerWins.join(", ")}], ${offeredName} wins now [${ownerWins.join(", ")}], usesLeft.steal=${st?.auction?.abilities?.usesLeft?.[seatId]?.steal}`);
      if (targetTeam === team) {
        check(`steal seat ${seatNo}: stealing from a TEAMMATE must FAIL — but it ${succeeded ? "SUCCEEDED (wrong player!)" : "failed"}`, !succeeded, `stealer wins [${stealerWins.join(", ")}]`);
      } else {
        check(`steal seat ${seatNo}: stealing from an opponent succeeds`, succeeded, `stealer wins [${stealerWins.join(", ")}]`);
      }
      if (/Invalid target|invalid-target/i.test(errText)) console.log(`  seat ${seatNo}: page shows an invalid-target error`);
    } else {
      check(`steal seat ${seatNo}: picker offers at least one character`, false, "picker offered nothing");
    }
    await shot(page, `e0${seatNo}-steal-seat${seatNo}.png`);
    await ctx.close();
  }
  // Picker coverage: which opponents' characters can each seat even SEE?
  // (FIX 1, Phase 2: the picker now offers EVERY opposing-team player's
  // characters, grouped by owner — no seat is limited to the
  // earliest-other player any more, and no teammate is ever offered.)
}

await browser.close();
const fails = results.filter((r) => !r.ok);
console.log(`\n${results.length - fails.length} passed, ${fails.length} failed`);
if (fails.length) { console.log("FAILURES:"); fails.forEach((f) => console.log(`  !! FAIL ${f.name} ${f.extra}`)); }
if (errors.length) { console.log(`CONSOLE/PAGE ERRORS (${errors.length}):`); errors.forEach((e) => console.log(`  !! ${e}`)); }
else console.log("0 console/page errors across all sessions");
process.exit(fails.length || errors.length ? 1 : 0);
