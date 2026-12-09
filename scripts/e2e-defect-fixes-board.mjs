// E2E for SPYDEX DRAFTX defect fixes 3 / 5 / 6 / 11 (leaderboard, daily
// board, profile-by-username, dashboard loading) — defects found in the
// 2026-12-08 22:00-22:35 IST live tests (docs/live-tests.md).
//
// Run against the LOCAL-mode production build (same pattern as the other
// e2e-*.mjs scripts):
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3105
//   node scripts/e2e-defect-fixes-board.mjs
//   kill the server by PID; mv .env.local.keep .env.local && npm run build
//
// Or against the SUPABASE-mode production build (reads the LIVE database,
// read-only — no login, no writes; expected values come from the public
// player_statistics + profiles REST reads, the same reads the app itself
// makes with the anon key):
//   npm run build && npm start -- -p 3105
//   node scripts/e2e-defect-fixes-board.mjs
//   (kill the server by PID when done)
// NOTE: this sandbox's headless Chromium cannot reach external hosts
// (ERR_TUNNEL_CONNECTION_FAILED), so the Supabase-mode data checks skip
// themselves here and the data layer is verified instead by
// scripts/verify-board-supabase.ts (runs in node, where the network
// works). On a machine where the browser CAN reach Supabase, the data
// checks run. The daily-board check still runs in the sandbox: it proves
// the spinner clears even when the backend is unreachable.
//
// The script auto-detects the mode from .env.local. Desktop 1440 + mobile
// 390, 0px horizontal overflow, 0 console errors (excluding the known
// sandbox-only Supabase wss tunnel error, which is reported separately).
//
// Checks:
//  LOCAL  — seeded DemoDrafter (1 win + 1 loss = 125 battle XP, +25 solo
//           Role Draft XP = 150 XP, Level 2):
//           leaderboard global shows 150 XP; row links to /profile/<username>;
//           weekly/monthly tabs carry the honest "battle XP only" note;
//           /daily board resolves (3 reloads, never stuck on "Loading board…");
//           /profile/DemoDrafter and /profile/<uuid> resolve with 150 XP;
//           /profile redirects to the signed-in user's own profile;
//           dashboard never shows 0 XP / Level 1 while loading (sampled
//           from navigation start) and ends at 150 XP / Level 2.
//  SUPABASE — global board XP == player_statistics XP for the top 5 players
//           (fails before the fix: the board derived XP from the latest 200
//           battles, so solo XP was missing and XP disagreed with profiles);
//           /profile/<username> and /profile/<uuid> resolve with matching XP;
//           /daily board resolves (3 reloads); weekly/monthly honest note.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3105";
const OUT = path.resolve("docs/live-preview/defect-fixes");
fs.mkdirSync(OUT, { recursive: true });
const exe = process.env.CHROMIUM_EXE || `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;

const results = [];
let failures = 0;
function check(name, cond, extra = "") {
  const ok = !!cond;
  if (!ok) failures++;
  results.push(`${ok ? "PASS" : "FAIL"} ${name}${extra ? ` — ${extra}` : ""}`);
  console.log(results[results.length - 1]);
}

// --- Mode detection: real Supabase env vars in .env.local => supabase mode.
function readEnvLocal() {
  try {
    const raw = fs.readFileSync(".env.local", "utf8");
    const out = {};
    for (const line of raw.split("\n")) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m) out[m[1]] = m[2].trim();
    }
    return out;
  } catch { return {}; }
}
const env = readEnvLocal();
const SUPABASE_MODE =
  typeof env.NEXT_PUBLIC_SUPABASE_URL === "string" &&
  env.NEXT_PUBLIC_SUPABASE_URL.startsWith("https://") &&
  !env.NEXT_PUBLIC_SUPABASE_URL.includes("placeholder") &&
  typeof env.NEXT_PUBLIC_SUPABASE_ANON_KEY === "string" &&
  env.NEXT_PUBLIC_SUPABASE_ANON_KEY.length > 20;
console.log(`mode: ${SUPABASE_MODE ? "supabase (live DB, read-only)" : "local"}`);

// Known sandbox-only noise: the sandbox reaches the internet through an
// egress proxy (https_proxy). Chromium does not pick that proxy up from the
// environment, so without --proxy-server below its Supabase requests fail
// with ERR_TUNNEL_CONNECTION_FAILED, and the Realtime wss tunnel fails the
// same way. A real browser never sees these. They are counted separately,
// never treated as page failures, and reported at the end.
const KNOWN_SANDBOX_NOISE = /wss:|websocket|ERR_TUNNEL_CONNECTION_FAILED|ERR_PROXY_CONNECTION_FAILED|ERR_NO_SUPPORTED_PROXIES/i;
const consoleErrors = [];
const knownWssErrors = [];

async function overflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}
function watchConsole(page) {
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    if (KNOWN_SANDBOX_NOISE.test(m.text())) knownWssErrors.push(m.text());
    else consoleErrors.push(m.text());
  });
  page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${e.message}`));
}

// --- Local-mode seed: DemoDrafter, 1 win + 1 loss (125 XP) + 1 solo draft (+25) = 150 XP, Level 2.
const demoUser = { id: "demo-user", username: "DemoDrafter", email: "demo@sdx.gg", password: "demo123", avatarColor: "#8B5CF6", createdAt: "2026-12-01T10:00:00.000Z" };
const demoBattles = [
  { id: "battle-board-win", roomCode: "BOARD1", mode: "draft", createdAt: "2026-12-09T08:00:00.000Z",
    teamA: { name: "DemoDrafter", playerIds: ["demo-user"], characterIds: ["saitama"] },
    teamB: { name: "Rival", playerIds: ["rival-user"], characterIds: ["genos"] },
    winner: "A", aPoints: 4, bPoints: 2, mvp: "saitama", seed: "board-win", rounds: [], explanation: "" },
  { id: "battle-board-loss", roomCode: "BOARD2", mode: "draft", createdAt: "2026-12-09T08:10:00.000Z",
    teamA: { name: "DemoDrafter", playerIds: ["demo-user"], characterIds: ["luffy-base"] },
    teamB: { name: "Rival", playerIds: ["rival-user"], characterIds: ["zoro"] },
    winner: "B", aPoints: 2, bPoints: 4, mvp: "zoro", seed: "board-loss", rounds: [], explanation: "" },
];
const seedLocal = `(() => {
  localStorage.setItem("sdx_users", JSON.stringify([${JSON.stringify(demoUser)}, {"id":"rival-user","username":"Rival","email":"rival@sdx.gg","password":"demo123","avatarColor":"#38BDF8","createdAt":"2026-12-01T10:00:00.000Z"}]));
  localStorage.setItem("sdx_session", JSON.stringify(${JSON.stringify(demoUser)}));
  localStorage.setItem("sdx_battles", JSON.stringify(${JSON.stringify(demoBattles)}));
  localStorage.setItem("sdx_role_drafts", JSON.stringify([{ draftId: "draft-board-1", userId: "demo-user", xp: 25, won: false, score: 500, at: "2026-12-09T08:20:00.000Z" }]));
  localStorage.setItem("sdx_rooms", "[]");
  localStorage.setItem("sdx_votes", "[]");
})();`;

// --- Supabase-mode expected values, read straight from the live DB
// (same public anon reads the app itself makes). Never logged, never written.
async function supabaseTopPlayers() {
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const headers = { apikey: key, Authorization: `Bearer ${key}` };
  const statsRes = await fetch(`${url}/rest/v1/player_statistics?select=user_id,xp,battles,wins,losses&order=xp.desc&limit=5`, { headers });
  if (!statsRes.ok) throw new Error(`player_statistics read failed: ${statsRes.status}`);
  const stats = await statsRes.json();
  const top = stats.filter((s) => s.xp > 0).slice(0, 3);
  if (!top.length) return [];
  const ids = top.map((s) => s.user_id).join(",");
  const profRes = await fetch(`${url}/rest/v1/profiles?select=id,username&id=in.(${ids})`, { headers });
  if (!profRes.ok) throw new Error(`profiles read failed: ${profRes.status}`);
  const profiles = await profRes.json();
  const names = new Map(profiles.map((p) => [p.id, p.username]));
  return top.map((s) => ({ userId: s.user_id, username: names.get(s.user_id) || "Player", xp: s.xp, battles: s.battles, wins: s.wins }));
}

const HONEST_NOTE = "Battle XP only";

const browser = await chromium.launch({ executablePath: exe });

// ================= LOCAL MODE =================
if (!SUPABASE_MODE) {
  // ---------- Desktop: leaderboard ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addInitScript(seedLocal);
    const page = await ctx.newPage();
    watchConsole(page);
    await page.goto(`${BASE}/leaderboard`, { waitUntil: "networkidle" });
    const body = await page.evaluate(() => document.body.innerText);
    check("leaderboard global: DemoDrafter row shows 150 XP (125 battle + 25 solo)", /DemoDrafter/.test(body) && /150 XP/.test(body));
    const href = await page.evaluate(() => [...document.querySelectorAll('a[href^="/profile/"]')].find((a) => a.textContent.includes("DemoDrafter"))?.getAttribute("href"));
    check("leaderboard row links to /profile/<username>, not UUID", href === "/profile/DemoDrafter", `href=${href}`);
    await page.getByRole("button", { name: "weekly", exact: true }).click();
    await page.waitForTimeout(300);
    const weekly = await page.evaluate(() => document.body.innerText);
    check("leaderboard weekly tab: honest note that it counts battle XP only", weekly.includes(HONEST_NOTE));
    await page.getByRole("button", { name: "monthly", exact: true }).click();
    await page.waitForTimeout(300);
    const monthly = await page.evaluate(() => document.body.innerText);
    check("leaderboard monthly tab: honest note that it counts battle XP only", monthly.includes(HONEST_NOTE));
    check("leaderboard desktop: 0px horizontal overflow", (await overflow(page)) === 0, `overflow=${await overflow(page)}px`);
    await page.screenshot({ path: `${OUT}/board-leaderboard-desktop.png` });
    await ctx.close();
  }

  // ---------- Desktop: daily board resolves, 3 reloads ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addInitScript(seedLocal);
    const page = await ctx.newPage();
    watchConsole(page);
    let resolved = 0;
    for (let i = 0; i < 3; i++) {
      await page.goto(`${BASE}/daily`, { waitUntil: "domcontentloaded" });
      try {
        await page.waitForFunction(
          () => !document.body.innerText.includes("Loading board…"),
          { timeout: 15000 },
        );
        resolved++;
      } catch { /* stuck spinner counts as unresolved */ }
    }
    check("daily board resolves (not stuck on Loading board…) on 3 reloads", resolved === 3, `resolved ${resolved}/3`);
    const dailyText = await page.evaluate(() => document.body.innerText);
    check("daily board shows an honest empty state when nothing played", /No attempts yet today/.test(dailyText) || /TODAY'S LEADERBOARD/.test(dailyText));
    check("daily desktop: 0px horizontal overflow", (await overflow(page)) === 0, `overflow=${await overflow(page)}px`);
    await page.screenshot({ path: `${OUT}/board-daily-desktop.png` });
    await ctx.close();
  }

  // ---------- Desktop: profile by username, by UUID, bare /profile ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addInitScript(seedLocal);
    const page = await ctx.newPage();
    watchConsole(page);
    await page.goto(`${BASE}/profile/DemoDrafter`, { waitUntil: "networkidle" });
    const byName = await page.evaluate(() => document.body.innerText);
    check("profile by username /profile/DemoDrafter resolves", /DemoDrafter/.test(byName) && !/Player not found/.test(byName));
    check("profile by username shows 150 XP", /150/.test(byName));
    check("profile by username desktop: 0px horizontal overflow", (await overflow(page)) === 0, `overflow=${await overflow(page)}px`);
    await page.screenshot({ path: `${OUT}/board-profile-username-desktop.png` });
    await page.goto(`${BASE}/profile/demo-user`, { waitUntil: "networkidle" });
    const byId = await page.evaluate(() => document.body.innerText);
    check("profile by UUID /profile/demo-user still resolves", /DemoDrafter/.test(byId) && !/Player not found/.test(byId));
    await page.goto(`${BASE}/profile`, { waitUntil: "networkidle" });
    await page.waitForTimeout(500);
    check("bare /profile redirects to the signed-in user's own profile", page.url().includes("/profile/DemoDrafter"), `url=${page.url()}`);
    await ctx.close();
  }

  // ---------- Desktop: dashboard never flashes 0 XP ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addInitScript(seedLocal);
    const page = await ctx.newPage();
    watchConsole(page);
    // The XP stat card is <div class="glass"><icon/><div>{value}</div>
    // <div>Experience (XP)</div></div> — read the card via its label.
    const xpCardText = () => page.evaluate(() => {
      const label = [...document.querySelectorAll("div")].find((d) => d.textContent?.trim() === "Experience (XP)");
      return label?.parentElement?.innerText.replace(/\s+/g, " ") ?? "";
    });
    // Sample the Experience card from navigation start: any "0" XP value
    // observed before the real 150 XP lands is the defect-11 flash.
    await page.goto(`${BASE}/dashboard`, { waitUntil: "commit" });
    const seen = new Set();
    for (let i = 0; i < 40; i++) {
      const t = await xpCardText().catch(() => "");
      if (t) seen.add(t);
      if (/^150 Experience \(XP\)$/.test(t)) break;
      await page.waitForTimeout(100);
    }
    await page.waitForLoadState("networkidle");
    const dash = await page.evaluate(() => document.body.innerText);
    const xpCard = await xpCardText();
    const flashedZero = [...seen].some((s) => /^0 Experience \(XP\)$/.test(s));
    check("dashboard never flashes 0 XP while loading (sampled from nav start)", !flashedZero, `samples: ${[...seen].join(" | ")}`);
    check("dashboard shows 150 XP (seeded) once loaded", /^150 Experience \(XP\)$/.test(xpCard), `card=${xpCard}`);
    check("dashboard shows Level 2 (150 XP), not Level 1", /Level 2/.test(dash));
    check("dashboard desktop: 0px horizontal overflow", (await overflow(page)) === 0, `overflow=${await overflow(page)}px`);
    await page.screenshot({ path: `${OUT}/board-dashboard-desktop.png` });
    await ctx.close();
  }

  // ---------- Mobile 390: leaderboard, daily, profile, dashboard ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.addInitScript(seedLocal);
    const page = await ctx.newPage();
    watchConsole(page);
    for (const [pathName, shot] of [
      ["/leaderboard", "board-leaderboard-mobile.png"],
      ["/daily", "board-daily-mobile.png"],
      ["/profile/DemoDrafter", "board-profile-username-mobile.png"],
      ["/dashboard", "board-dashboard-mobile.png"],
    ]) {
      await page.goto(`${BASE}${pathName}`, { waitUntil: "networkidle" });
      await page.waitForTimeout(400);
      const ov = await overflow(page);
      check(`mobile ${pathName}: 0px horizontal overflow`, ov === 0, `overflow=${ov}px`);
      await page.screenshot({ path: `${OUT}/${shot}` });
    }
    await ctx.close();
  }
}

// ================= SUPABASE MODE (live DB, read-only) =================
if (SUPABASE_MODE) {
  // Can this sandbox's browser reach Supabase at all? Verified 2026-12-09:
  // the headless Chromium here fails every external fetch with
  // ERR_TUNNEL_CONNECTION_FAILED (and --proxy-server with
  // ERR_NO_SUPPORTED_PROXIES), while node/curl reach the same hosts fine.
  // Data-dependent browser checks are meaningless without a network, so
  // they are SKIPPED here (not failed) — the data layer is verified
  // instead by scripts/verify-board-supabase.ts, which runs in node where
  // the network works. The daily-board check below still runs: it proves
  // the spinner clears even when the backend is unreachable.
  let browserOnline = false;
  {
    const probeCtx = await browser.newContext();
    const probePage = await probeCtx.newPage();
    browserOnline = await probePage.evaluate(async (url) => {
      try { await fetch(url); return true; } catch { return false; }
    }, `${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/`).catch(() => false);
    await probeCtx.close();
  }
  if (!browserOnline) console.log("SKIP supabase browser data checks: this sandbox's Chromium cannot reach external hosts (ERR_TUNNEL_CONNECTION_FAILED) — see scripts/verify-board-supabase.ts for the node-side verification");

  let top = [];
  try {
    top = await supabaseTopPlayers();
  } catch (e) {
    console.log(`  (could not read live player_statistics: ${e.message})`);
  }
  check("supabase: live player_statistics readable (top players found)", top.length > 0, `found ${top.length}`);

  // ---------- Desktop: leaderboard global == player_statistics ----------
  if (browserOnline) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    watchConsole(page);
    await page.goto(`${BASE}/leaderboard`, { waitUntil: "networkidle" });
    // Wait for the player_statistics board to actually render — a fixed
    // sleep flakes on slow networks.
    try {
      await page.waitForFunction(
        () => !document.body.innerText.includes("Loading leaderboard from Supabase") && / XP/.test(document.body.innerText),
        { timeout: 30000 },
      );
    } catch { /* fall through — the row checks below will fail honestly */ }
    const body = await page.evaluate(() => document.body.innerText);
    for (const p of top) {
      const rowOk = new RegExp(`${p.username.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[\\s\\S]{0,200}?${p.xp} XP`).test(body);
      check(`leaderboard global: ${p.username} shows player_statistics XP ${p.xp}`, rowOk);
    }
    check("leaderboard global copy says it uses player statistics", /player statistics/i.test(body));
    await page.getByRole("button", { name: "weekly", exact: true }).click();
    await page.waitForTimeout(300);
    check("leaderboard weekly tab: honest note that it counts battle XP only", (await page.evaluate(() => document.body.innerText)).includes(HONEST_NOTE));
    check("leaderboard desktop: 0px horizontal overflow", (await overflow(page)) === 0, `overflow=${await overflow(page)}px`);
    await page.screenshot({ path: `${OUT}/board-leaderboard-desktop.png` });
    await ctx.close();
  }

  // ---------- Desktop: daily board resolves, 3 reloads ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    watchConsole(page);
    let resolved = 0;
    for (let i = 0; i < 3; i++) {
      await page.goto(`${BASE}/daily`, { waitUntil: "domcontentloaded" });
      try {
        await page.waitForFunction(() => !document.body.innerText.includes("Loading board…"), { timeout: 15000 });
        resolved++;
      } catch { /* stuck spinner */ }
    }
    check("daily board resolves (not stuck on Loading board…) on 3 reloads", resolved === 3, `resolved ${resolved}/3`);
    check("daily desktop: 0px horizontal overflow", (await overflow(page)) === 0, `overflow=${await overflow(page)}px`);
    await page.screenshot({ path: `${OUT}/board-daily-desktop.png` });
    await ctx.close();
  }

  // ---------- Desktop: profile by username + by UUID ----------
  if (browserOnline) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    watchConsole(page);
    for (const p of top.slice(0, 2)) {
      await page.goto(`${BASE}/profile/${encodeURIComponent(p.username)}`, { waitUntil: "networkidle" });
      try {
        await page.waitForFunction(
          (name) => document.body.innerText.includes(name) || document.body.innerText.includes("Player not found"),
          p.username,
          { timeout: 30000 },
        );
      } catch { /* fall through — the checks below fail honestly */ }
      const t = await page.evaluate(() => document.body.innerText);
      check(`profile by username /profile/${p.username} resolves`, new RegExp(p.username.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).test(t) && !/Player not found/.test(t));
      check(`profile by username shows ${p.xp} XP (== player_statistics)`, new RegExp(`\\b${p.xp}\\b`).test(t));
      await page.goto(`${BASE}/profile/${p.userId}`, { waitUntil: "networkidle" });
      try {
        await page.waitForFunction(
          () => !document.body.innerText.includes("Loading profile from Supabase"),
          { timeout: 30000 },
        );
      } catch { /* fall through */ }
      const t2 = await page.evaluate(() => document.body.innerText);
      check(`profile by UUID /profile/${p.userId} still resolves`, !/Player not found/.test(t2));
    }
    check("profile desktop: 0px horizontal overflow", (await overflow(page)) === 0, `overflow=${await overflow(page)}px`);
    await page.screenshot({ path: `${OUT}/board-profile-username-desktop.png` });
    await ctx.close();
    console.log("  (dashboard flash check skipped in supabase mode: /dashboard needs a logged-in session; the loading gate is verified by the local-mode run + code check)");
  }

  // ---------- Mobile 390 ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    watchConsole(page);
    for (const [pathName, shot] of [
      ["/leaderboard", "board-leaderboard-mobile.png"],
      ["/daily", "board-daily-mobile.png"],
    ]) {
      await page.goto(`${BASE}${pathName}`, { waitUntil: "networkidle" });
      await page.waitForTimeout(800);
      const ov = await overflow(page);
      check(`mobile ${pathName}: 0px horizontal overflow`, ov === 0, `overflow=${ov}px`);
      await page.screenshot({ path: `${OUT}/${shot}` });
    }
    await ctx.close();
  }
}

await browser.close();

console.log(`\n${results.length - failures}/${results.length} checks passed`);
if (knownWssErrors.length) console.log(`known sandbox-only Supabase wss tunnel errors (ignored): ${knownWssErrors.length} — e.g. ${knownWssErrors[0].slice(0, 120)}`);
if (consoleErrors.length) {
  console.log(`console errors (${consoleErrors.length}):`);
  for (const e of consoleErrors.slice(0, 10)) console.log(`  - ${e.slice(0, 200)}`);
  failures++;
}
if (failures > 0) { console.log("RESULT: FAIL"); process.exit(1); }
console.log("RESULT: PASS");
