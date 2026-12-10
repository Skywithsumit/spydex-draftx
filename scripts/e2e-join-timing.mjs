// Defect 12 — join/start timing probe (Worker E, 2026-12-10).
// Measures, on the LOCAL-mode production build, the exact path Sumit
// reported (2026-12-10 09:35 IST): "room bana kr match start kar raha hu
// tab bohot late se join ho raha ha player, us time me lag bhi ho raha ha."
//
//   SDX_BASE=http://localhost:3100 node scripts/e2e-join-timing.mjs
//
// Two separate browser contexts (Alice = host, Bob = joiner). Local mode
// has no shared server, so the script mirrors the shared room row
// (sdx_rooms) between contexts after each action — the same role Realtime
// + auction_states play live. The mirror write is timestamped separately,
// so the numbers below are APP-side latency after the server (mirror)
// delivers the new row: that is what this probe can prove locally.
// Server RPC latency (join_room / start_auction round trips) can only be
// proven live after deploy.
//
// Timings are measured IN THE PAGE (MutationObserver + performance.now(),
// not Playwright's click waits — the lobby re-renders every 1.5 s and its
// motion animations make Playwright's actionability checks wait 1–2.5 s,
// which is harness noise, not app latency):
//   T1 join-own      Bob JOIN click -> Bob's own page shows him in the room
//   T2 join-seen     mirror write -> Alice's lobby shows 2/2 players
//   T3 start-own-ui  Alice START click -> Alice sees Lot 1/9 + character
//   T4 start-own-ctl Alice START click -> Alice's +$1 control becomes usable
//   T5 start-seen    mirror write -> Bob sees Lot 1/9 + same character
//   T6 bob-joinable  Bob navigation start -> JOIN THIS ROOM clickable
// Plus: the button label observed DURING each click (a slow step must show
// progress — JOINING… / STARTING… — never look dead).
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3100";
const OUT = path.resolve("docs/live-preview/defect-fixes");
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// In-page event log: MutationObserver + 50 ms scan, timestamps are
// performance.now() relative to the last reset (the click / mirror write).
const installLog = (page) => page.evaluate(() => {
  window.__log = [];
  window.__t0 = performance.now();
  const mark = (name) => { if (!window.__log.some((e) => e.name === name)) window.__log.push({ name, ms: Math.round(performance.now() - window.__t0) }); };
  const scan = () => {
    const txt = document.body.textContent || "";
    if (/Players \(2\/2\)/.test(txt)) mark("roster-2/2");
    if (/Waiting for the host to start the auction/.test(txt)) mark("waiting-text");
    if (/Lot 1\/9/.test(txt)) mark("lot1-text");
    const ch = document.querySelector(".sdx-auc-char h3")?.textContent?.trim();
    if (ch) mark("lot1-char:" + ch);
    const raise = document.querySelector(".sdx-auc-raise");
    if (raise && !raise.disabled) mark("raise-enabled");
    if (/JOINING…/.test(txt)) mark("saw-joining");
    if (/STARTING…/.test(txt)) mark("saw-starting");
  };
  new MutationObserver(scan).observe(document.body, { childList: true, subtree: true, characterData: true });
  window.__scanTimer = setInterval(scan, 50);
  scan();
});
const getLog = (page) => page.evaluate(() => window.__log || []);
const logMs = (log, name) => log.find((e) => e.name === name)?.ms ?? log.find((e) => e.name.startsWith(name))?.ms ?? null;
// Click a button in-page (bypasses Playwright actionability waits) and
// reset the log clock to the click.
const clickInPage = (page, pattern) => page.evaluate((rxSrc) => {
  const rx = new RegExp(rxSrc);
  const b = [...document.querySelectorAll("button")].find((x) => rx.test(x.textContent || ""));
  if (!b || b.disabled) return "not-found-or-disabled";
  window.__t0 = performance.now();
  window.__log = [];
  const label = b.textContent.trim();
  b.click();
  return label;
}, pattern.source);
// Mirror the shared room row (the Realtime stand-in) and reset the
// receiving page's log clock to the write.
const mirrorAndMark = async (from, to) => {
  const json = await from.evaluate(() => localStorage.getItem("sdx_rooms") || "[]");
  await to.evaluate((j) => {
    window.__t0 = performance.now();
    window.__log = [];
    localStorage.setItem("sdx_rooms", j);
  }, json);
};
// Wait until the in-page log contains `name` (or timeout); returns its ms.
const waitLog = async (page, name, timeout = 15000) => {
  const t0 = Date.now();
  for (;;) {
    const log = await getLog(page);
    const ms = logMs(log, name);
    if (ms !== null && ms !== undefined) return { ms, log };
    if (Date.now() - t0 > timeout) return { ms: null, log };
    await sleep(100);
  }
};

const ALICE = { id: "alice-1", username: "AliceVerif", email: "alice@sdx.gg", password: "alice123", avatarColor: "#8B5CF6", createdAt: "2026-12-01T10:00:00.000Z" };
const BOB = { id: "bob-1", username: "BobVerif", email: "bob@sdx.gg", password: "bob123", avatarColor: "#38BDF8", createdAt: "2026-12-01T10:00:00.000Z" };
const CODE = "JT001";
const seedFor = (me, rooms) => `(() => {
  localStorage.setItem("sdx_users", JSON.stringify([${JSON.stringify(ALICE)}, ${JSON.stringify(BOB)}]));
  localStorage.setItem("sdx_session", JSON.stringify(${JSON.stringify(me)}));
  localStorage.setItem("sdx_rooms", JSON.stringify(${JSON.stringify(rooms)}));
  localStorage.setItem("sdx_battles", "[]");
  localStorage.setItem("sdx_votes", "[]");
})();`;
const lobbyRoom = (code) => ({
  code, name: "Join Timing Room", hostId: "alice-1", hostName: "AliceVerif",
  mode: "auction", universe: "all", teamSize: 5, rounds: 5, timerSec: 60, playerLimit: 2,
  budget: null, isPublic: true, status: "lobby",
  players: [{ id: "alice-1", name: "AliceVerif" }], draft: null, auction: null,
  auctionMode: "classic", auctionConfig: null,
  createdAt: "2026-12-08T10:00:00.000Z",
});

const browser = await chromium.launch({ executablePath: exe });
const ctxA = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const alice = await ctxA.newPage();
const bob = await ctxB.newPage();
trackErrors(alice, "alice"); trackErrors(bob, "bob");

await alice.goto(BASE, { waitUntil: "domcontentloaded" });
await alice.evaluate(seedFor(ALICE, [lobbyRoom(CODE)]));
await bob.goto(BASE, { waitUntil: "domcontentloaded" });
await bob.evaluate(seedFor(BOB, [lobbyRoom(CODE)]));

// T6: Bob navigation start -> JOIN THIS ROOM clickable. (Alice loads
// first, off the clock, so her page load cannot inflate Bob's number.)
await alice.goto(`${BASE}/room/${CODE}`, { waitUntil: "networkidle" });
const t6start = Date.now();
await bob.goto(`${BASE}/room/${CODE}`, { waitUntil: "domcontentloaded" });
let t6ms = null;
for (let i = 0; i < 50; i++) {
  const ok = await bob.evaluate(() => {
    const b = [...document.querySelectorAll("button")].find((x) => /JOIN THIS ROOM/.test(x.textContent || ""));
    return !!b && !b.disabled;
  });
  if (ok) { t6ms = Date.now() - t6start; break; }
  await sleep(100);
}
if (t6ms === null) t6ms = Date.now() - t6start;
console.log(`  T6 bob navigation -> JOIN clickable: ${t6ms}ms`);
check("T6: JOIN button clickable within 5s of page load", t6ms < 5000, `${t6ms}ms`);
await installLog(alice); await installLog(bob);

// T1: Bob JOIN click -> Bob's own page shows him in the room.
const joinLabel = await clickInPage(bob, /JOIN THIS ROOM/);
await waitLog(bob, "waiting-text", 10000);
const t1log = await getLog(bob);
const t1ms = logMs(t1log, "roster-2/2");
console.log(`  T1 bob JOIN click -> own member view (2/2): ${t1ms}ms (button was "${joinLabel}", saw JOINING…: ${t1log.some((e) => e.name === "saw-joining")})`);
check("T1: join shows on Bob's own page within 500ms", t1ms !== null && t1ms < 500, `${t1ms}ms`);
check("T1b: JOIN shows progress while the click resolves (JOINING…)", t1log.some((e) => e.name === "saw-joining"), `log=${JSON.stringify(t1log.map((e) => e.name))}`);

// T2: mirror (Realtime stand-in) -> Alice's lobby shows 2/2.
await mirrorAndMark(bob, alice);
const t2 = await waitLog(alice, "roster-2/2", 10000);
console.log(`  T2 mirror write -> Alice sees 2/2: ${t2.ms}ms`);
check("T2: host sees the join within 2.5s of the server delivering it", t2.ms !== null && t2.ms < 2500, `${t2.ms}ms`);

// T3/T4: Alice START AUCTION -> auction UI, then usable controls.
const startLabel = await clickInPage(alice, /START AUCTION/);
const t3 = await waitLog(alice, "lot1-text", 10000);
const t3log = await getLog(alice);
const t3char = (t3log.find((e) => e.name.startsWith("lot1-char:"))?.name || "").replace("lot1-char:", "");
console.log(`  T3 alice START click -> Lot 1/9 + character: ${t3.ms}ms (button was "${startLabel}", char=${t3char}, saw STARTING…: ${t3log.some((e) => e.name === "saw-starting")})`);
check("T3: auction UI (Lot 1/9 + character) within 1s of START", t3.ms !== null && t3.ms < 1000, `${t3.ms}ms char=${t3char}`);
const t4 = await waitLog(alice, "raise-enabled", 10000);
console.log(`  T4 alice START click -> +$1 control usable: ${t4.ms}ms (lot reveal lock)`);
check("T4: bid controls usable within 3s of START (reveal lock)", t4.ms !== null && t4.ms < 3000, `${t4.ms}ms`);
check("T4b: START shows progress while the match starts (STARTING…)", t3log.some((e) => e.name === "saw-starting"), `log=${JSON.stringify(t3log.map((e) => e.name))}`);

// T5: mirror -> Bob sees Lot 1/9 with the SAME character.
await mirrorAndMark(alice, bob);
const t5 = await waitLog(bob, "lot1-text", 10000);
const t5log = await getLog(bob);
const t5char = (t5log.find((e) => e.name.startsWith("lot1-char:"))?.name || "").replace("lot1-char:", "");
console.log(`  T5 mirror write -> Bob sees Lot 1/9: ${t5.ms}ms (char=${t5char})`);
check("T5: second player sees Lot 1/9 within 2.5s of the server delivering it", t5.ms !== null && t5.ms < 2500, `${t5.ms}ms`);
check("T5b: both players see the same lot-1 character", !!t5char && t5char === t3char, `A=${t3char} B=${t5char}`);

await alice.screenshot({ path: path.join(OUT, "join-timing-alice-lot1.png") });
await bob.screenshot({ path: path.join(OUT, "join-timing-bob-lot1.png") });
await ctxA.close(); await ctxB.close(); await browser.close();

const fails = results.filter((r) => !r.ok);
console.log(`\nTIMINGS: T1=${t1ms}ms T2=${t2.ms}ms T3=${t3.ms}ms T4=${t4.ms}ms T5=${t5.ms}ms T6=${t6ms}ms`);
console.log(`${results.length - fails.length} passed, ${fails.length} failed`);
if (errors.length) { console.log(`CONSOLE/PAGE ERRORS (${errors.length}):`); errors.forEach((e) => console.log(`  !! ${e}`)); }
else console.log("0 console/page errors");
process.exit(fails.length || errors.length ? 1 : 0);
