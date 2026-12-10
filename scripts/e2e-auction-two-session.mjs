// §36 two-session verification for the Anime Auction complete game (Worker 4,
// 2026-12-10) — run against the LOCAL-mode production build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3100
//   SDX_BASE=http://localhost:3100 node scripts/e2e-auction-two-session.mjs
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
//
// Two SEPARATE authenticated browser contexts (Alice = host, Bob = guest-turned-
// player) play one complete 9-lot Classic match. Local mode has no shared
// server: each context owns its own localStorage, so this script mirrors the
// shared room row (sdx_rooms) between contexts after every action — the same
// role Realtime + the auction_states row play live. That mirror is the honest
// limit of this test: it proves the client engine + UI sync (turns, $1 bids,
// $0 rule, PASS, timer, refresh-restore, victory/defeat, rematch) with two
// distinct identities, but it does NOT prove the server-side RPC validation
// in migration 0029 (turn/budget/version enforcement, pool secrecy, XP-once
// server-side) — those need the live DB with 0029/0030 applied.
// Battles/XP are deliberately NOT mirrored: each side records its own battle
// (local-mode behaviour), so the "history saved once / XP once" checks are
// per-side, exactly as the dedup suites test them.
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
const trackErrors = (page, tag) => {
  page.on("pageerror", (e) => errors.push(`${tag} pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errors.push(`${tag} console error: ${m.text()}`); });
};
const overflow = async (page) => {
  const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  return r.sw <= r.iw;
};

const ALICE = { id: "alice-1", username: "AliceVerif", email: "alice@sdx.gg", password: "alice123", avatarColor: "#8B5CF6", createdAt: "2026-12-01T10:00:00.000Z" };
const BOB = { id: "bob-1", username: "BobVerif", email: "bob@sdx.gg", password: "bob123", avatarColor: "#38BDF8", createdAt: "2026-12-01T10:00:00.000Z" };

const seedFor = (me, rooms) => `(() => {
  localStorage.setItem("sdx_users", JSON.stringify([${JSON.stringify(ALICE)}, ${JSON.stringify(BOB)}]));
  localStorage.setItem("sdx_session", JSON.stringify(${JSON.stringify(me)}));
  localStorage.setItem("sdx_rooms", JSON.stringify(${JSON.stringify(rooms)}));
  localStorage.setItem("sdx_battles", "[]");
  localStorage.setItem("sdx_votes", "[]");
})();`;

const lobbyRoom = (code) => ({
  code, name: "Auction Verification Room", hostId: "alice-1", hostName: "AliceVerif",
  mode: "auction", universe: "all", teamSize: 5, rounds: 5, timerSec: 60, playerLimit: 2,
  budget: null, isPublic: true, status: "lobby",
  players: [{ id: "alice-1", name: "AliceVerif" }], draft: null, auction: null,
  auctionMode: "classic", auctionConfig: null,
  createdAt: "2026-12-08T10:00:00.000Z",
});

// ---------- shared-state mirror (stands in for Realtime + auction_states) ----------
const lastSeen = new Map(); // page -> rooms JSON string
const readRooms = (page) => page.evaluate(() => localStorage.getItem("sdx_rooms") || "[]");
const writeRooms = (page, json) => page.evaluate((j) => { localStorage.setItem("sdx_rooms", j); }, json);
const roomOf = (json, code) => { try { return JSON.parse(json).find((r) => r.code === code) || null; } catch { return null; } };
async function sync(pages, code) {
  const raws = [];
  for (const p of pages) raws.push(await readRooms(p));
  const changed = raws.map((j, i) => (lastSeen.has(pages[i]) && j !== lastSeen.get(pages[i]) ? i : -1)).filter((i) => i >= 0);
  if (changed.length === 0) {
    // No known change: bring any page that has never synced yet up to date
    // with the consensus (page 0) instead of letting its stale seed win.
    for (let i = 0; i < pages.length; i++) {
      if (!lastSeen.has(pages[i])) { await writeRooms(pages[i], raws[0]); lastSeen.set(pages[i], raws[0]); }
    }
    return;
  }
  // Winner: the changed copy with the highest auction version (bids/passes/
  // closes all bump version; identical settles from two clients tie and are
  // the same content). Tie-break: first changed page.
  let best = changed[0];
  for (const i of changed) {
    const a = roomOf(raws[i], code)?.auction?.version ?? -1;
    const b = roomOf(raws[best], code)?.auction?.version ?? -1;
    if (a > b) best = i;
  }
  const winner = raws[best];
  for (let i = 0; i < pages.length; i++) {
    if (raws[i] !== winner) await writeRooms(pages[i], winner);
    lastSeen.set(pages[i], winner);
  }
}
const stateOf = async (page, code) => roomOf(await readRooms(page), code);
const waitFor = async (fn, timeout = 12000, step = 250) => {
  const t0 = Date.now();
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > timeout) return null; await new Promise((r) => setTimeout(r, step)); }
};
const waitAuction = async (page, code, pred, timeout = 15000) =>
  waitFor(async () => { const r = await stateOf(page, code); return r?.auction && pred(r.auction, r) ? r.auction : null; }, timeout);

const charName = (page) => page.evaluate(() => document.querySelector(".sdx-auc-char h3")?.textContent?.trim() || "");
const balanceShown = (page) => page.evaluate(() => {
  const m = (document.body.textContent || "").match(/YOUR AUCTION BALANCEBUDGET\$(\d+)/);
  return m ? Number(m[1]) : null;
});
const shot = (page, name) => page.screenshot({ path: path.join(OUT, name), fullPage: false });
const readXp = async (page, userId) => {
  await page.goto(`${BASE}/profile/${userId}`, { waitUntil: "networkidle" });
  // The stats cards render in a client effect after load — wait for the XP
  // label to exist before reading, otherwise the read races hydration.
  await page.getByText("XP", { exact: true }).first().waitFor({ timeout: 10000 }).catch(() => {});
  const xp = await page.evaluate(() => {
    const label = [...document.querySelectorAll("div")].find((d) => d.textContent.trim() === "XP" && d.children.length === 0);
    if (!label || !label.parentElement) return null;
    const num = label.parentElement.querySelector(".font-black");
    return num ? Number(num.textContent.replace(/,/g, "")) : null;
  });
  return xp;
};
const runBattleToResult = async (page) => {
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
  // Guarded: the button unmounts the moment the round finishes, so a
  // click racing the reveal can detach mid-action — swallow it, the
  // battle already advanced to victory on its own.
  if (await skip.count()) { try { await skip.click({ timeout: 3000 }); } catch { /* already at victory */ } }
  await page.getByTestId("battle-victory").waitFor({ timeout: 15000 });
  const heading = await page.locator('[data-testid="victory-heading"]').textContent();
  return { url: page.url(), heading: (heading || "").trim() };
};

const browser = await chromium.launch({ executablePath: exe });
const CODE = "VRF01";
let alice, bob, mobile; // pages
let poolMatch1 = [];
const lotChars = []; // { lot, id, nameA, nameB }

// ================= Part 1: setup, join, start =================
{
  const ctxA = await browser.newContext({ viewport: { width: 1280, height: 800 }, recordVideo: { dir: path.join(OUT, "video"), size: { width: 1280, height: 800 } } });
  const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 }, recordVideo: { dir: path.join(OUT, "video"), size: { width: 1280, height: 800 } } });
  const ctxM = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, recordVideo: { dir: path.join(OUT, "video"), size: { width: 390, height: 844 } } });
  alice = await ctxA.newPage(); bob = await ctxB.newPage();
  trackErrors(alice, "alice"); trackErrors(bob, "bob");
  // Seed via evaluate (NOT addInitScript: init scripts re-run on reload and
  // would reset the match mid-test — the reload checks below depend on that).
  await alice.goto(BASE, { waitUntil: "domcontentloaded" });
  await alice.evaluate(seedFor(ALICE, [lobbyRoom(CODE)]));
  await bob.goto(BASE, { waitUntil: "domcontentloaded" });
  await bob.evaluate(seedFor(BOB, [lobbyRoom(CODE)]));
  const pages = () => [alice, bob, ...(mobile ? [mobile] : [])];

  // XP baseline for both players (profile page, local mode).
  const xpAliceBefore = await readXp(alice, "alice-1");
  const xpBobBefore = await readXp(bob, "bob-1");
  console.log(`  XP before: Alice=${xpAliceBefore} Bob=${xpBobBefore}`);
  check("xp baseline readable for both players", xpAliceBefore === 0 && xpBobBefore === 0, `A=${xpAliceBefore} B=${xpBobBefore}`);

  await alice.goto(`${BASE}/room/${CODE}`, { waitUntil: "networkidle" });
  await bob.goto(`${BASE}/room/${CODE}`, { waitUntil: "networkidle" });
  lastSeen.set(alice, await readRooms(alice)); lastSeen.set(bob, await readRooms(bob));
  await shot(alice, "01-lobby-alice.png"); await shot(bob, "01-lobby-bob.png");

  // Bob joins through the real UI.
  await bob.getByRole("button", { name: "JOIN THIS ROOM" }).first().click();
  await waitFor(async () => (await stateOf(bob, CODE))?.players?.length === 2, 8000);
  await sync(pages(), CODE);
  await new Promise((r) => setTimeout(r, 2000)); // Alice's 1.5 s poll
  const aliceSees = await stateOf(alice, CODE);
  check("join: Bob joins via UI, Alice sees 2 players", aliceSees?.players?.length === 2 && aliceSees.players.some((p) => p.id === "bob-1"), JSON.stringify(aliceSees?.players));

  // Mobile observer (Bob's identity, read-only) joins the mirror now.
  mobile = await ctxM.newPage();
  trackErrors(mobile, "mobile");
  await mobile.goto(BASE, { waitUntil: "domcontentloaded" });
  const roomsNow = JSON.parse(await readRooms(alice)); // both players joined
  await mobile.evaluate(seedFor(BOB, roomsNow));
  await mobile.goto(`${BASE}/room/${CODE}`, { waitUntil: "networkidle" });
  await sync(pages(), CODE);
  await new Promise((r) => setTimeout(r, 2000));

  // Alice (host) starts the auction.
  await alice.getByRole("button", { name: "START AUCTION" }).first().click();
  await waitFor(async () => (await stateOf(alice, CODE))?.auction?.status === "running", 8000);
  const startedState = await stateOf(alice, CODE);
  check("start: auction is running after START AUCTION", startedState?.auction?.status === "running", `status=${startedState?.auction?.status} players=${startedState?.players?.length}`);
  if (!startedState?.auction) throw new Error("auction did not start — aborting two-session test");
  await sync(pages(), CODE);
  await new Promise((r) => setTimeout(r, 2500));
  const a0 = await stateOf(alice, CODE); const b0 = await stateOf(bob, CODE);
  poolMatch1 = a0.auction.pool.slice();
  check("start: both start with $20", a0.auction.balances["alice-1"] === 20 && a0.auction.balances["bob-1"] === 20 && b0.auction.balances["alice-1"] === 20, JSON.stringify(a0.auction.balances));
  check("start: 9 lots", a0.auction.poolSize === 9 && a0.auction.pool.length === 9, `pool=${a0.auction.pool.length}`);
  check("start: lot 1/9 on both screens", (await alice.getByText(/Lot 1\/9/).count()) > 0 && (await bob.getByText(/Lot 1\/9/).count()) > 0);
  const nameA0 = await charName(alice), nameB0 = await charName(bob);
  check("start: both see the same character (lot 1)", nameA0 !== "" && nameA0 === nameB0, `A=${nameA0} B=${nameB0}`);
  lotChars.push({ lot: 1, id: a0.auction.current, nameA: nameA0, nameB: nameB0 });
  check("start: opener is Alice (turn alternation starts with player 1)", a0.auction.turnPlayerId === "alice-1" && a0.auction.openingPlayerId === "alice-1", `turn=${a0.auction.turnPlayerId}`);
  // Defect-6 fix: the LOT N reveal locks the controls for ~1.4s after
  // the auction starts — poll until Alice's button is enabled.
  let aliceCanBid = false;
  for (let i = 0; i < 12; i++) { if (await alice.locator(".sdx-auc-raise").first().isEnabled()) { aliceCanBid = true; break; } await new Promise((r) => setTimeout(r, 250)); }
  check("start: Alice can bid, Bob cannot (not his turn)", aliceCanBid && !(await bob.locator(".sdx-auc-raise").first().isEnabled()));
  check("start: balances shown $20 on both screens", (await balanceShown(alice)) === 20 && (await balanceShown(bob)) === 20, `A=${await balanceShown(alice)} B=${await balanceShown(bob)}`);
  check("start: abilities disabled in Classic (Steal / +5 Cash present but disabled)", await alice.evaluate(() => {
    const btns = [...document.querySelectorAll("button")].filter((b) => /Steal|\+5 Cash/i.test(b.textContent || ""));
    return btns.length > 0 && btns.every((b) => b.disabled);
  }), "see abilities check");
  check("start: mobile no overflow", await overflow(mobile));
  await shot(alice, "02-lot1-alice.png"); await shot(bob, "02-lot1-bob.png"); await shot(mobile, "02-lot1-mobile.png");

  // Helpers for the lots below.
  const bid = async (page, who) => {
    const before = await stateOf(page, CODE);
    const endsBefore = before.auction.endsAt;
    await page.locator(".sdx-auc-raise").first().click();
    await waitFor(async () => { const r = await stateOf(page, CODE); return r?.auction?.highBid?.playerId === who && r.auction.version > before.auction.version; }, 8000);
    await sync(pages(), CODE);
    await new Promise((r) => setTimeout(r, 2200));
    const after = await stateOf(page, CODE);
    return { before, after, endsBefore };
  };
  const pass = async (page, who) => {
    const before = await stateOf(page, CODE);
    await page.locator(".sdx-auc-pass").first().click();
    await waitFor(async () => { const r = await stateOf(page, CODE); return r?.auction?.index === before.auction.index + 1 || r?.auction?.status === "done"; }, 8000);
    await sync(pages(), CODE);
    await new Promise((r) => setTimeout(r, 2200));
    return { before, after: await stateOf(page, CODE) };
  };
  const expectLot = async (n) => {
    const a = await waitAuction(alice, CODE, (au) => au.index === n - 1 && au.status === "running", 15000);
    await sync(pages(), CODE);
    await new Promise((r) => setTimeout(r, 2000));
    const b = await stateOf(bob, CODE);
    const nameA = await charName(alice), nameB = await charName(bob);
    if (a) lotChars.push({ lot: n, id: a.current, nameA, nameB });
    check(`lot ${n}: both see the same character`, nameA !== "" && nameA === nameB, `A=${nameA} B=${nameB}`);
    check(`lot ${n}: opener alternates (lot ${n} opener ${n % 2 === 1 ? "Alice" : "Bob"})`, a?.turnPlayerId === (n % 2 === 1 ? "alice-1" : "bob-1") && a?.openingPlayerId === (n % 2 === 1 ? "alice-1" : "bob-1"), `turn=${a?.turnPlayerId}`);
    return a;
  };

  // ================= Lot 1: Alice $1, Bob $1, Alice $1, Bob PASS -> Alice wins $3 =================
  let r = await bid(alice, "alice-1");
  check("lot 1: bid 1 is exactly +$1 ($1)", r.after.auction.highBid.amount === 1, `$${r.after.auction.highBid?.amount}`);
  check("lot 1: timer resets to a full 20 s lot after a bid", r.after.auction.endsAt - Date.now() > 17000 && r.after.auction.endsAt > r.endsBefore, `endsAt-now=${Math.round((r.after.auction.endsAt - Date.now()) / 1000)}s`);
  check("lot 1: turn passes to Bob after Alice's bid", r.after.auction.turnPlayerId === "bob-1");
  check("lot 1: Bob sees the $1 bid + Alice leading", (await bob.getByText(/\$1/).count()) > 0 && (await stateOf(bob, CODE)).auction.highBid.amount === 1);
  r = await bid(bob, "bob-1");
  check("lot 1: bid 2 is exactly +$1 ($2)", r.after.auction.highBid.amount === 2);
  check("lot 1: turn passes back to Alice", r.after.auction.turnPlayerId === "alice-1");
  r = await bid(alice, "alice-1");
  check("lot 1: bid 3 is exactly +$1 ($3)", r.after.auction.highBid.amount === 3);
  check("lot 1: no money leaves until settlement (balances still $20/$20)", r.after.auction.balances["alice-1"] === 20 && r.after.auction.balances["bob-1"] === 20, JSON.stringify(r.after.auction.balances));
  r = await pass(bob, "bob-1");
  check("lot 1: PASS settles at once (lot 2 opens)", r.after.auction.index === 1, `index=${r.after.auction.index}`);
  check("lot 1: only the winner pays (Alice $20->$17, Bob stays $20)", r.after.auction.balances["alice-1"] === 17 && r.after.auction.balances["bob-1"] === 20, JSON.stringify(r.after.auction.balances));
  check("lot 1: Alice owns the lot-1 character on both screens", r.after.auction.wins["alice-1"].length === 1 && r.after.auction.wins["alice-1"][0] === poolMatch1[0] && (await stateOf(bob, CODE)).auction.wins["alice-1"][0] === poolMatch1[0]);
  check("lot 1: history records the $3 win (via pass)", r.after.auction.history.length === 1 && r.after.auction.history[0].amount === 3 && r.after.auction.history[0].via === "pass");
  await shot(alice, "03-lot2-alice.png");

  // ================= Lot 2: Bob $1, Alice $1, Bob PASS -> Alice wins $2 =================
  await expectLot(2);
  r = await bid(bob, "bob-1");
  check("lot 2: Bob opens with $1", r.after.auction.highBid.amount === 1);
  r = await bid(alice, "alice-1");
  check("lot 2: Alice raises to exactly $2", r.after.auction.highBid.amount === 2);
  r = await pass(bob, "bob-1");
  check("lot 2: Alice wins $2 (balance $17->$15), Bob still $20", r.after.auction.balances["alice-1"] === 15 && r.after.auction.balances["bob-1"] === 20, JSON.stringify(r.after.auction.balances));

  // ================= Lot 3: $0 rule — Alice PASSes with no bids -> Bob wins $0 =================
  await expectLot(3);
  r = await pass(alice, "alice-1");
  check("lot 3: $0 purchase works (Bob wins, pays $0, balance stays $20)", r.after.auction.balances["bob-1"] === 20 && r.after.auction.wins["bob-1"].includes(poolMatch1[2]), JSON.stringify(r.after.auction.balances));
  check("lot 3: the passer never receives the character", !r.after.auction.wins["alice-1"].includes(poolMatch1[2]));
  check("lot 3: history records $0 (via pass)", r.after.auction.history[2].amount === 0 && r.after.auction.history[2].winnerId === "bob-1");

  // ================= Lot 4: timer expiry -> automatic PASS -> Alice wins $0 =================
  await expectLot(4);
  const lot4 = await stateOf(alice, CODE);
  const secsLeft = Math.round((lot4.auction.endsAt - Date.now()) / 1000);
  console.log(`  lot 4: waiting out the timer (~${secsLeft}s, no action)`);
  await shot(alice, "04-lot4-before-timeout.png");
  const settled = await waitAuction(alice, CODE, (au) => au.index === 4 || au.status === "done", 40000);
  await sync(pages(), CODE);
  await new Promise((r2) => setTimeout(r2, 2500));
  const after4 = await stateOf(alice, CODE);
  check("lot 4: timer expiry settles the lot automatically (no click)", !!settled && after4.auction.index === 4, `index=${after4.auction.index}`);
  check("lot 4: timeout is an automatic PASS (history via=timeout, passer=Bob)", after4.auction.history[3].via === "timeout" && after4.auction.history[3].settledBy === "bob-1", JSON.stringify(after4.auction.history[3]));
  check("lot 4: opponent of the passer wins for $0 (Alice, balance still $15)", after4.auction.history[3].winnerId === "alice-1" && after4.auction.history[3].amount === 0 && after4.auction.balances["alice-1"] === 15, JSON.stringify(after4.auction.history[3]));
  await shot(bob, "05-lot5-after-timeout-bob.png");

  // ================= Lot 5: refresh-restore — Alice $1, Bob reloads, Bob $1, Alice PASS =================
  await expectLot(5);
  r = await bid(alice, "alice-1");
  check("lot 5: Alice bids $1", r.after.auction.highBid.amount === 1);
  // Bob reloads mid-lot: lot, budget, team, bid, timer, turn must restore.
  const bobBeforeReload = await stateOf(bob, CODE);
  await bob.reload({ waitUntil: "networkidle" });
  await sync(pages(), CODE);
  await new Promise((r2) => setTimeout(r2, 2500));
  const bobAfterReload = await stateOf(bob, CODE);
  check("refresh: lot restores (still lot 5)", bobAfterReload.auction.index === 4 && (await bob.getByText(/Lot 5\/9/).count()) > 0, `index=${bobAfterReload.auction.index}`);
  check("refresh: budgets restore (Alice $15, Bob $20)", bobAfterReload.auction.balances["alice-1"] === 15 && bobAfterReload.auction.balances["bob-1"] === 20, JSON.stringify(bobAfterReload.auction.balances));
  check("refresh: teams restore (Alice 3 chars, Bob 1 char)", bobAfterReload.auction.wins["alice-1"].length === 3 && bobAfterReload.auction.wins["bob-1"].length === 1, JSON.stringify(bobAfterReload.auction.wins));
  check("refresh: current bid + leader restore ($1, Alice)", bobAfterReload.auction.highBid.amount === 1 && bobAfterReload.auction.highBid.playerId === "alice-1");
  // Defect-6 fix: the reload re-fires the LOT N reveal lock — poll until
  // Bob's button is enabled.
  let bobCanBidAfterReload = false;
  for (let i = 0; i < 12; i++) { if (await bob.locator(".sdx-auc-raise").first().isEnabled()) { bobCanBidAfterReload = true; break; } await new Promise((r) => setTimeout(r, 250)); }
  check("refresh: turn restores (Bob to act)", bobAfterReload.auction.turnPlayerId === "bob-1" && bobCanBidAfterReload);
  check("refresh: timer restores (endsAt unchanged by reload)", bobAfterReload.auction.endsAt === bobBeforeReload.auction.endsAt, `endsAt ${bobAfterReload.auction.endsAt} vs ${bobBeforeReload.auction.endsAt}`);
  check("refresh: same character after reload", (await charName(bob)) === lotChars[4].nameB);
  await shot(bob, "06-lot5-bob-after-reload.png"); await shot(mobile, "06-lot5-mobile.png");
  const stickyVisible = await mobile.evaluate(async () => {
    const bar = document.querySelector(".sdx-auc-stickybar .sdx-auc-raise");
    if (!bar) return "no-stickybar";
    // The page uses smooth scrolling: use instant scrolls and wait for the
    // scroll position to settle, otherwise the rect is sampled mid-animation.
    const settle = async () => { for (let i = 0; i < 12; i++) { const y = window.scrollY; await new Promise((r) => setTimeout(r, 150)); if (window.scrollY === y) return; } };
    document.querySelector(".sdx-auc-center")?.scrollIntoView({ block: "start", behavior: "instant" });
    await settle();
    const r1 = bar.getBoundingClientRect();
    const inView1 = r1.top >= 0 && r1.bottom <= window.innerHeight;
    window.scrollBy({ top: 700, behavior: "instant" });
    await settle();
    const r2 = bar.getBoundingClientRect();
    const inView2 = r2.top >= 0 && r2.bottom <= window.innerHeight;
    return inView1 && inView2 ? "sticks" : `not-stuck (r1 top=${Math.round(r1.top)} bottom=${Math.round(r1.bottom)} r2 top=${Math.round(r2.top)} bottom=${Math.round(r2.bottom)} vh=${window.innerHeight})`;
  });
  check("mobile: sticky bid controls stick to the viewport while scrolling the lot (lot 5)", stickyVisible === "sticks", String(stickyVisible));
  await shot(mobile, "06-lot5-mobile-sticky.png");
  check("mobile: no overflow mid-match", await overflow(mobile));
  r = await bid(bob, "bob-1");
  check("lot 5: Bob raises to exactly $2 after his reload", r.after.auction.highBid.amount === 2);
  r = await pass(alice, "alice-1");
  check("lot 5: Bob wins $2 (balance $20->$18), Alice stays $15", r.after.auction.balances["bob-1"] === 18 && r.after.auction.balances["alice-1"] === 15, JSON.stringify(r.after.auction.balances));

  // ================= Lot 6: Bob $1, Alice reloads, Alice $1, Bob PASS -> Alice wins $2 =================
  await expectLot(6);
  r = await bid(bob, "bob-1");
  check("lot 6: Bob opens with $1", r.after.auction.highBid.amount === 1);
  const aliceBeforeReload = await stateOf(alice, CODE);
  await alice.reload({ waitUntil: "networkidle" });
  await sync(pages(), CODE);
  await new Promise((r2) => setTimeout(r2, 2500));
  const aliceAfterReload = await stateOf(alice, CODE);
  check("refresh: Alice reload also restores (lot 6, bid $1, Bob leading, Alice to act)", aliceAfterReload.auction.index === 5 && aliceAfterReload.auction.highBid.amount === 1 && aliceAfterReload.auction.turnPlayerId === "alice-1" && aliceAfterReload.auction.endsAt === aliceBeforeReload.auction.endsAt);
  r = await bid(alice, "alice-1");
  check("lot 6: Alice raises to exactly $2", r.after.auction.highBid.amount === 2);
  r = await pass(bob, "bob-1");
  check("lot 6: Alice wins $2 (balance $15->$13), Bob stays $18", r.after.auction.balances["alice-1"] === 13 && r.after.auction.balances["bob-1"] === 18, JSON.stringify(r.after.auction.balances));

  // ================= Lots 7-9: quick play-through =================
  await expectLot(7);
  r = await pass(alice, "alice-1");
  check("lot 7: Alice PASSes, Bob wins $0 (balance stays $18)", r.after.auction.balances["bob-1"] === 18 && r.after.auction.wins["bob-1"].includes(poolMatch1[6]));
  await expectLot(8);
  r = await pass(bob, "bob-1");
  check("lot 8: Bob PASSes, Alice wins $0 (balance stays $13)", r.after.auction.balances["alice-1"] === 13 && r.after.auction.wins["alice-1"].includes(poolMatch1[7]));
  await expectLot(9);
  r = await bid(alice, "alice-1");
  check("lot 9: Alice bids $1", r.after.auction.highBid.amount === 1);
  r = await bid(bob, "bob-1");
  check("lot 9: Bob raises to exactly $2", r.after.auction.highBid.amount === 2);
  r = await pass(alice, "alice-1");
  check("lot 9: last lot settles, auction done", r.after.auction.status === "done" && r.after.auction.index === 9, `status=${r.after.auction.status} index=${r.after.auction.index}`);
  check("lot 9: Bob wins $2 (balance $18->$16)", r.after.auction.balances["bob-1"] === 16, JSON.stringify(r.after.auction.balances));
  check("match: all 9 lots settled, 9 history entries", r.after.auction.history.length === 9, `history=${r.after.auction.history.length}`);
  check("match: all 9 pool characters awarded (no unsold)", r.after.auction.wins["alice-1"].length + r.after.auction.wins["bob-1"].length === 9 && r.after.auction.unsold.length === 0, JSON.stringify(r.after.auction.wins));
  check("match: every lot's character was distinct and seen identically on both screens", lotChars.length === 9 && new Set(lotChars.map((l) => l.id)).size === 9 && lotChars.every((l) => l.nameA === l.nameB), JSON.stringify(lotChars.map((l) => `${l.lot}:${l.nameA}`)));
  check("match: balances never negative, nobody overspent (Alice $13 + Bob $16 = $29 of $40; spent $11)", r.after.auction.balances["alice-1"] === 13 && r.after.auction.balances["bob-1"] === 16 && r.after.auction.history.reduce((s, h) => s + (h.amount || 0), 0) === 11, `spent=${r.after.auction.history.reduce((s, h) => s + (h.amount || 0), 0)}`);
  console.log(`  pool (match 1): ${poolMatch1.join(", ")}`);
  console.log(`  lots: ${lotChars.map((l) => `${l.lot}:${l.nameA}`).join(" | ")}`);

  // ================= Result: Team Power Analysis -> RUN BATTLE both sides =================
  await alice.getByText("Auction Complete — Team Power Analysis").waitFor({ timeout: 15000 });
  await bob.getByText("Auction Complete — Team Power Analysis").waitFor({ timeout: 15000 });
  const panelText = await alice.evaluate(() => document.body.textContent || "");
  const scoreM = panelText.match(/Team A\s*([\d.]+)\s*(?:vs|—|-)\s*Team B\s*([\d.]+)/) || panelText.match(/([\d.]+)\s*vs\s*([\d.]+)/);
  console.log(`  analysis panel score match: ${JSON.stringify(scoreM)}`);
  await shot(alice, "07-analysis-alice.png"); await shot(bob, "07-analysis-bob.png"); await shot(mobile, "07-analysis-mobile.png");
  check("result: analysis panel renders on both screens", (await alice.getByText("Auction Complete — Team Power Analysis").count()) > 0 && (await bob.getByText("Auction Complete — Team Power Analysis").count()) > 0);
  check("result: mobile no overflow on analysis", await overflow(mobile));

  const resA = await runBattleToResult(alice);
  const battlesA = await alice.evaluate((code) => JSON.parse(localStorage.getItem("sdx_battles") || "[]").filter((b) => b.roomCode === code), CODE);
  check("result: exactly ONE battle recorded for the room (Alice side)", battlesA.length === 1, `count=${battlesA.length}`);
  await shot(alice, "08-result-alice.png");
  const resB = await runBattleToResult(bob);
  const battlesB = await bob.evaluate((code) => JSON.parse(localStorage.getItem("sdx_battles") || "[]").filter((b) => b.roomCode === code), CODE);
  check("result: exactly ONE battle recorded for the room (Bob side)", battlesB.length === 1, `count=${battlesB.length}`);
  await shot(bob, "08-result-bob.png");
  console.log(`  Alice sees: ${resA.heading} (${resA.url})`);
  console.log(`  Bob sees: ${resB.heading} (${resB.url})`);
  const aWon = /VICTORY/.test(resA.heading), bWon = /VICTORY/.test(resB.heading);
  const aDraw = /DRAW/.test(resA.heading), bDraw = /DRAW/.test(resB.heading);
  check("result: winner sees VICTORY, loser sees DEFEAT (or both DRAW)", (aWon && !bWon && /DEFEAT/.test(resB.heading)) || (!aWon && bWon && /DEFEAT/.test(resA.heading)) || (aDraw && bDraw), `A=${resA.heading} B=${resB.heading}`);
  check("result: both sides recorded the SAME battle outcome", (battlesA[0]?.winner || "?") === (battlesB[0]?.winner || "!"), `A=${battlesA[0]?.winner} B=${battlesB[0]?.winner}`);
  const expectedXp = aDraw ? 50 : aWon ? 100 : 25;
  const expectedXpBob = bDraw ? 50 : bWon ? 100 : 25;

  // XP exactly once: second RUN BATTLE reuses the same battle (no new record).
  await alice.goto(`${BASE}/room/${CODE}`, { waitUntil: "networkidle" });
  await sync(pages(), CODE);
  await new Promise((r2) => setTimeout(r2, 2000));
  await alice.getByRole("button", { name: "RUN BATTLE SIMULATION" }).click();
  await Promise.race([alice.waitForURL(/\/battle\//, { timeout: 15000 }), alice.getByText("LEVEL UP!").waitFor({ timeout: 15000 })]);
  if (await alice.getByText("LEVEL UP!").count()) { await alice.getByRole("button", { name: "Keep playing" }).click(); await alice.waitForURL(/\/battle\//, { timeout: 15000 }); }
  const battlesA2 = await alice.evaluate((code) => JSON.parse(localStorage.getItem("sdx_battles") || "[]").filter((b) => b.roomCode === code), CODE);
  check("xp-once: second RUN BATTLE reuses the same battle (no duplicate)", battlesA2.length === 1 && battlesA2[0].id === battlesA[0].id, `${battlesA2[0]?.id} vs ${battlesA[0]?.id}`);
  const xpAliceAfter = await readXp(alice, "alice-1");
  const xpBobAfter = await readXp(bob, "bob-1");
  console.log(`  XP after: Alice=${xpAliceAfter} (expect +${expectedXp}) Bob=${xpBobAfter} (expect +${expectedXpBob})`);
  check("xp-once: Alice XP awarded exactly once (+100 win / +25 loss / +50 draw)", xpAliceAfter === xpAliceBefore + expectedXp, `A ${xpAliceBefore}->${xpAliceAfter} expect +${expectedXp}`);
  check("xp-once: Bob XP awarded exactly once (+100 win / +25 loss / +50 draw)", xpBobAfter === xpBobBefore + expectedXpBob, `B ${xpBobBefore}->${xpBobAfter} expect +${expectedXpBob}`);

  // ================= Rematch =================
  await alice.goto(`${BASE}/room/${CODE}`, { waitUntil: "networkidle" });
  await bob.goto(`${BASE}/room/${CODE}`, { waitUntil: "networkidle" });
  if (mobile) await mobile.goto(`${BASE}/room/${CODE}`, { waitUntil: "networkidle" });
  await sync(pages(), CODE);
  await new Promise((r2) => setTimeout(r2, 2000));
  const poolBefore = (await stateOf(alice, CODE)).auction.pool.slice();
  await alice.getByRole("button", { name: "REMATCH" }).click();
  await waitFor(async () => { const r3 = await stateOf(alice, CODE); return r3?.auction?.status === "running" && r3.auction.index === 0; }, 10000);
  await sync(pages(), CODE);
  await new Promise((r2) => setTimeout(r2, 2500));
  const remA = await stateOf(alice, CODE); const remB = await stateOf(bob, CODE);
  check("rematch: fresh match starts on lot 1 of 9 (both screens)", remA.auction.index === 0 && remB.auction.index === 0 && (await alice.getByText(/Lot 1\/9/).count()) > 0 && (await bob.getByText(/Lot 1\/9/).count()) > 0);
  check("rematch: budgets reset to $20/$20", remA.auction.balances["alice-1"] === 20 && remA.auction.balances["bob-1"] === 20, JSON.stringify(remA.auction.balances));
  check("rematch: teams reset (empty)", remA.auction.wins["alice-1"].length === 0 && remA.auction.wins["bob-1"].length === 0);
  check("rematch: history empty, fresh timer running", remA.auction.history.length === 0 && remA.auction.endsAt > Date.now());
  check("rematch: fresh pool sequence drawn", JSON.stringify(remA.auction.pool) !== JSON.stringify(poolBefore), `new pool: ${remA.auction.pool.join(",")}`);
  check("rematch: previous battle record preserved (not deleted)", (await alice.evaluate((code) => JSON.parse(localStorage.getItem("sdx_battles") || "[]").filter((b) => b.roomCode === code).length, CODE)) === 1);
  await shot(alice, "09-rematch-alice.png"); await shot(bob, "09-rematch-bob.png");
  check("final: no overflow on desktop (Alice/Bob) or mobile", (await overflow(alice)) && (await overflow(bob)) && (await overflow(mobile)));
  await ctxA.close(); await ctxB.close(); await ctxM.close();
}

// ================= Part 2: edge spot-checks (single-player seeds) =================
const CLASSIC_CFG = { mode: "classic", label: "Classic Auction", budget: 20, lots: 9, lotSeconds: 20, abilitiesEnabled: false, interactionsEnabled: false, poolKind: "balanced", singleUniverse: null, resultMethod: "power-scaling", ranked: false, practice: false };
const POOL9 = ["beerus", "goku-ui", "gojo", "saitama", "sukuna", "naruto-kcm", "luffy-gear5", "ichigo-bankai", "goku-base"];
const runningRoom = (code, balances, turn, extra = {}) => ({
  code, name: "Edge Check Room", hostId: "alice-1", hostName: "AliceVerif",
  mode: "auction", universe: "all", teamSize: 5, rounds: 5, timerSec: 60, playerLimit: 2,
  budget: null, isPublic: true, status: "drafting",
  players: [{ id: "alice-1", name: "AliceVerif" }, { id: "bob-1", name: "BobVerif" }], draft: null,
  auctionMode: "classic", auctionConfig: CLASSIC_CFG,
  auction: {
    players: ["alice-1", "bob-1"], pool: POOL9, poolSize: 9, index: 0, status: "running", current: "beerus",
    endsAt: Date.now() + 60000, highBid: null, bids: [],
    balances, wins: { "alice-1": [], "bob-1": [] }, unsold: [], history: [],
    startedAt: Date.now(), turnPlayerId: turn, openingPlayerId: "alice-1", version: 0,
    mode: "classic", config: CLASSIC_CFG, lotSeconds: 20, ...extra,
  },
  createdAt: "2026-12-08T10:00:00.000Z",
});

// --- 2a. Insufficient cash: Bob has $1, min bid becomes $2 -> +$1 grey + warning, PASS still works ---
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(seedFor(ALICE, [runningRoom("EDGE1", { "alice-1": 19, "bob-1": 1 }, "alice-1")]));
  const page = await ctx.newPage(); trackErrors(page, "edge-cash");
  await page.goto(`${BASE}/room/EDGE1`, { waitUntil: "networkidle" });
  await page.getByText(/Lot 1\/9/).waitFor({ timeout: 10000 });
  await page.locator(".sdx-auc-raise").first().click(); // Alice bids $1 (min now $2)
  await waitFor(async () => (await stateOf(page, "EDGE1"))?.auction?.highBid?.amount === 1, 8000);
  // Bob's view: same room, Bob's session.
  const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctxB.addInitScript(seedFor(BOB, [runningRoom("EDGE1", { "alice-1": 19, "bob-1": 1 }, "alice-1")]));
  const pageB = await ctxB.newPage(); trackErrors(pageB, "edge-cash-bob");
  await pageB.goto(`${BASE}/room/EDGE1`, { waitUntil: "networkidle" });
  await pageB.evaluate((rooms) => { localStorage.setItem("sdx_rooms", rooms); }, await readRooms(page));
  await new Promise((r) => setTimeout(r, 2500));
  const bobState = await stateOf(pageB, "EDGE1");
  check("cash: Bob's turn with $1 balance, min bid $2", bobState.auction.turnPlayerId === "bob-1" && bobState.auction.highBid.amount === 1);
  check("cash: +$1 button grey/disabled for Bob", !(await pageB.locator(".sdx-auc-raise").first().isEnabled()));
  // Defect-6 fix: the LOT N reveal shows "starting…" for ~1.4s first —
  // wait for the cash warning (which only shows after the lock clears).
  await pageB.getByText("Not enough cash to raise — you can only pass.").first().waitFor({ timeout: 5000 });
  check("cash: verbatim warning shown — 'Not enough cash to raise — you can only pass.'", (await pageB.getByText("Not enough cash to raise — you can only pass.").count()) > 0);
  let cashPassEnabled = false;
  for (let i = 0; i < 12; i++) { if (await pageB.locator(".sdx-auc-pass").first().isEnabled()) { cashPassEnabled = true; break; } await new Promise((r) => setTimeout(r, 250)); }
  check("cash: PASS stays enabled (the only move)", cashPassEnabled);
  await pageB.locator(".sdx-auc-pass").first().click();
  await waitFor(async () => (await stateOf(pageB, "EDGE1"))?.auction?.index === 1, 8000);
  const afterCash = await stateOf(pageB, "EDGE1");
  check("cash: Bob's PASS settles — Alice wins $1, Bob's $1 untouched", afterCash.auction.wins["alice-1"].includes("beerus") && afterCash.auction.balances["bob-1"] === 1 && afterCash.auction.balances["alice-1"] === 18, JSON.stringify(afterCash.auction.balances));
  await shot(pageB, "10-insufficient-cash-bob.png");
  await ctx.close(); await ctxB.close();
}

// --- 2b. $0-balance player still receives free characters ---
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(seedFor(ALICE, [runningRoom("EDGE2", { "alice-1": 20, "bob-1": 0 }, "alice-1")]));
  const page = await ctx.newPage(); trackErrors(page, "edge-zero");
  await page.goto(`${BASE}/room/EDGE2`, { waitUntil: "networkidle" });
  await page.getByText(/Lot 1\/9/).waitFor({ timeout: 10000 });
  await page.locator(".sdx-auc-pass").first().click(); // Alice passes, no bids -> Bob gets Beerus for $0
  await waitFor(async () => (await stateOf(page, "EDGE2"))?.auction?.index === 1, 8000);
  const st = await stateOf(page, "EDGE2");
  check("zero-balance: $0 player receives the free character (Bob wins Beerus for $0)", st.auction.wins["bob-1"].includes("beerus") && st.auction.history[0].amount === 0, JSON.stringify(st.auction.history[0]));
  check("zero-balance: balance stays $0 (never negative)", st.auction.balances["bob-1"] === 0);
  await shot(page, "11-zero-balance.png");
  await ctx.close();
}

// --- 2c. Draw: §20 equal scores (A 87.9 vs B 87.9) -> DRAW on the battle page ---
{
  const PRICES = { beerus: 0, "goku-ui": 5, gojo: 4, saitama: 3, sukuna: 2, "naruto-kcm": 4, "luffy-gear5": 3, "ichigo-bankai": 2, "goku-base": 2 };
  const drawRoom = {
    code: "DRAW1", name: "Draw Check Room", hostId: "alice-1", hostName: "AliceVerif",
    mode: "auction", universe: "all", teamSize: 5, rounds: 5, timerSec: 60, playerLimit: 2,
    budget: null, isPublic: true, status: "lobby",
    players: [{ id: "alice-1", name: "AliceVerif" }, { id: "bob-1", name: "BobVerif" }], draft: null,
    auctionMode: "classic", auctionConfig: CLASSIC_CFG,
    auction: {
      players: ["alice-1", "bob-1"], pool: POOL9, poolSize: 9, index: 9, status: "done", current: null,
      endsAt: 0, highBid: null, bids: [],
      balances: { "alice-1": 6, "bob-1": 9 },
      wins: { "alice-1": ["goku-ui", "saitama", "sukuna", "naruto-kcm"], "bob-1": ["beerus", "gojo", "luffy-gear5", "ichigo-bankai", "goku-base"] },
      unsold: [],
      history: POOL9.map((id) => ({ characterId: id, winnerId: ["goku-ui", "saitama", "sukuna", "naruto-kcm"].includes(id) ? "alice-1" : "bob-1", amount: PRICES[id] })),
      startedAt: 0, turnPlayerId: null, openingPlayerId: "alice-1", version: 9,
      mode: "classic", config: CLASSIC_CFG, lotSeconds: 20,
    },
    createdAt: "2026-12-08T10:00:00.000Z",
  };
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage(); trackErrors(page, "edge-draw");
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate(seedFor(ALICE, [drawRoom]));
  await page.goto(`${BASE}/room/DRAW1`, { waitUntil: "networkidle" });
  check("draw: room panel reports DRAW — equal scores", (await page.getByText(/DRAW — equal scores/).count()) > 0);
  const res = await runBattleToResult(page);
  check("draw: battle page shows DRAW (not VICTORY/DEFEAT)", /DRAW/.test(res.heading) && !/VICTORY/.test(res.heading) && !/DEFEAT/.test(res.heading), res.heading);
  check("draw: pill is DRAW", (await page.getByText(/DRAW/).count()) > 0);
  await shot(page, "12-draw-result.png");
  const xpAfterDraw = await readXp(page, "alice-1");
  check("draw: +50 XP for a draw (exactly once)", xpAfterDraw === 50, `xp=${xpAfterDraw}`);
  await ctx.close();
}

// --- 2d. Practice bot is clearly labelled BOT (header banner + opponent panel) ---
{
  const PRACTICE_CFG = { ...CLASSIC_CFG, mode: "practice", label: "Practice Auction", practice: true };
  const pracRoom = runningRoom("PRAC1", { "alice-1": 20, "bot-1": 20 }, "alice-1");
  pracRoom.players = [{ id: "alice-1", name: "AliceVerif" }, { id: "bot-1", name: "KiraBot", isBot: true }];
  pracRoom.auction.players = ["alice-1", "bot-1"];
  pracRoom.auctionMode = "practice"; pracRoom.auctionConfig = PRACTICE_CFG;
  pracRoom.auction.mode = "practice"; pracRoom.auction.config = PRACTICE_CFG; pracRoom.auction.isPractice = true;
  pracRoom.isPractice = true;
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(seedFor(ALICE, [pracRoom]));
  const page = await ctx.newPage(); trackErrors(page, "edge-practice");
  await page.goto(`${BASE}/room/PRAC1`, { waitUntil: "networkidle" });
  await page.getByText(/Lot 1\/9/).waitFor({ timeout: 10000 });
  const body = await page.evaluate(() => document.body.textContent || "");
  check("practice: opponent is labelled BOT on the gameplay screen", /BOT/.test(body), body.match(/KiraBot[^.]{0,40}/)?.[0] || "");
  await shot(page, "13-practice-bot.png");
  await ctx.close();
}

await browser.close();
const fails = results.filter((r) => !r.ok);
console.log(`\n${results.length - fails.length} passed, ${fails.length} failed`);
if (errors.length) { console.log(`CONSOLE/PAGE ERRORS (${errors.length}):`); errors.forEach((e) => console.log(`  !! ${e}`)); }
else console.log("0 console/page errors across all sessions");
process.exit(fails.length || errors.length ? 1 : 0);
