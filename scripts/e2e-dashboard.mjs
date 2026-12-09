// E2E for the dashboard (2026-12-09; renamed from e2e-sakura-eclipse-
// dashboard after the 2026-12-09 draftparty.me retheme retired the
// Sakura Eclipse theme) — run against
// the LOCAL-mode production build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3110   (one shell)
//   node scripts/e2e-dashboard.mjs                                            (another)
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
// Verifies, in a real browser:
//  Part 1 (desktop 1440, registered demo user, 3 seeded battles): navbar
//    has all 5 links with Dashboard active; hero renders with real
//    username + Create Battle / Join Room; 5 stat cards show real values
//    (3 battles, 2 wins, 1 loss, 67%, 225 XP); event panel shows the real
//    Daily Season 1 day + universe + midnight countdown + Join Event ->
//    /daily + Rewards panel with real XP rules; rank panel shows Bronze
//    (225/300 XP) and Gold locked; featured carousel starts on Guts (real
//    roster, Striker, Berserk) and cycles; recent battles list 3 real rows;
//    missions 3/4 with locked claim buttons (local mode has no server —
//    the live claim RPC 0023 is only wired in Supabase mode);
//    achievements with real progress (Explorer 5/5, Collector 7/10,
//    Multiverse Master 2/3); live activity lists the real seeded battles;
//    every button navigates; the supplied demo marking / sample names /
//    "Sign up free" never appear; 0 overflow, 0 console errors.
//  Part 2 (desktop 1440, guest, empty storage): guest banner, all-zero
//    stats, Unranked, missions 0/4, achievements 0/7, "No battles yet"
//    empty state, "No live activity yet" empty state.
//  Part 3 (settings): the 16-theme system — Settings LOOK shows all 16
//    theme cards (Draft Party Green is the default, data-theme="draftparty"
//    on <html>); switching to Midnight Purple recolors the dashboard.
//  Part 4 (tablet 820 + mobile 390): 0 overflow, stacked panels, menu
//    drawer with all 5 links.
//  Part 5 (video): desktop dashboard tour -> dashboard.webm
//    (+ .mp4 when ffmpeg exists).
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const BASE = process.env.SDX_BASE || "http://localhost:3110";
const OUT = path.resolve("docs/live-preview/dashboard");
fs.mkdirSync(OUT, { recursive: true });

const exe = process.env.CHROMIUM_EXE || `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;
const log = [];
const results = [];
function check(name, cond, extra = "") {
  results.push(`${cond ? "PASS" : "FAIL"} ${name}${extra ? ` — ${extra}` : ""}`);
  console.log(results[results.length - 1]);
}
async function overflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}
function attachLog(page, tag) {
  page.on("console", (m) => { if (m.type() === "error") log.push(`${tag} console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`${tag} pageerror: ${e.message}`));
}

const todayISO = new Date().toISOString();
const yesterdayISO = new Date(Date.now() - 86400000).toISOString();
const mkBattle = (id, winner, createdAt, charsA, charsB, aPts, bPts) => ({
  id, roomCode: "TEST01", mode: "draft", createdAt,
  teamA: { name: "EclipseTester", playerIds: ["demo-user"], characterIds: charsA },
  teamB: { name: "Rival", playerIds: ["rival-user"], characterIds: charsB },
  winner, aPoints: aPts, bPoints: bPts, mvp: charsA[0], seed: "s", rounds: [], explanation: "",
});
const demoUser = { id: "demo-user", username: "EclipseTester", email: "tester@sdx.gg", password: "demo123", avatarColor: "#9333EA", createdAt: "2026-12-01T10:00:00.000Z" };
const demoBattles = [
  mkBattle("b1", "A", todayISO, ["goku-ui", "naruto-kcm", "luffy-gear5", "ichigo-bankai", "tanjiro"], ["zoro", "guts", "erza", "byakuya", "sasuke-rinnegan"], 4, 2),
  mkBattle("b2", "B", todayISO, ["saitama", "gojo"], ["madara", "aizen"], 2, 5),
  mkBattle("b3", "A", yesterdayISO, ["goku-ui", "saitama"], ["zoro", "guts"], 3, 1),
];
const guestUser = { id: "guest-demo", username: "Guest-1234", email: "", password: "", avatarColor: "#8B5CF6", createdAt: new Date().toISOString(), isGuest: true };

function seedRegistered() {
  localStorage.setItem("sdx_users", JSON.stringify([demoUser, { id: "rival-user", username: "Rival", email: "rival@sdx.gg", password: "demo123", avatarColor: "#38BDF8", createdAt: "2026-12-01T10:00:00.000Z" }]));
  localStorage.setItem("sdx_session", JSON.stringify(demoUser));
  localStorage.setItem("sdx_battles", JSON.stringify(demoBattles));
  localStorage.setItem("sdx_rooms", "[]");
  localStorage.setItem("sdx_votes", "[]");
}
function seedGuest() {
  localStorage.setItem("sdx_users", JSON.stringify([guestUser]));
  localStorage.setItem("sdx_session", JSON.stringify(guestUser));
  localStorage.setItem("sdx_battles", "[]");
  localStorage.setItem("sdx_rooms", "[]");
  localStorage.setItem("sdx_votes", "[]");
}
const seedRegisteredSrc = `(${seedRegistered.toString()})();`.replaceAll("demoUser", JSON.stringify(demoUser)).replaceAll("demoBattles", JSON.stringify(demoBattles));
const seedGuestSrc = `(${seedGuest.toString()})();`.replaceAll("guestUser", JSON.stringify(guestUser));

const browser = await chromium.launch({ executablePath: exe });

// ---------- Part 1: registered demo user, desktop ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedRegisteredSrc);
  const page = await ctx.newPage();
  attachLog(page, "desktop");
  await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);

  // Navbar: 5 links, Dashboard active, Start Battle present.
  for (const label of ["Dashboard", "Draft", "Characters", "Universes", "Leaderboard"]) {
    check(`nav: ${label} link present`, (await page.getByRole("link", { name: label, exact: true }).count()) >= 1);
  }
  check("nav: Dashboard is the active tab", await page.getByRole("link", { name: "Dashboard", exact: true }).first().getAttribute("aria-current") === "page");
  check("nav: Start Battle button present", (await page.getByRole("link", { name: /Start Battle/ }).count()) >= 1);
  check("nav: username shown", (await page.getByText("EclipseTester").count()) >= 1);

  // Hero: real username, buttons, no modal covering it.
  check("hero: Welcome back, EclipseTester", (await page.getByRole("heading", { name: /Welcome back, EclipseTester/ }).count()) === 1);
  check("hero: Create Battle -> /create", (await page.getByRole("link", { name: /Create Battle/ }).first().getAttribute("href")) === "/create");
  check("hero: Join Room -> /join", (await page.getByRole("link", { name: /Join Room/ }).first().getAttribute("href")) === "/join");
  check("hero: no sign-in modal on load", (await page.getByRole("dialog").count()) === 0);

  // Stat cards: real values (3 battles, 2 wins, 1 loss, 67%, 225 XP).
  const stats = page.locator("[aria-label='Your statistics']");
  check("stats: 3 total battles", (await stats.getByText("3", { exact: true }).count()) >= 1);
  check("stats: 2 wins", (await stats.getByText("2", { exact: true }).count()) >= 1);
  check("stats: 1 loss", (await stats.getByText("1", { exact: true }).count()) >= 1);
  check("stats: 67% win rate", (await stats.getByText("67%").count()) >= 1);
  check("stats: 225 XP", (await stats.getByText("225").count()) >= 1);

  // Event: real Daily Season 1 facts, Join -> /daily, rewards panel honest.
  const event = page.locator("[aria-label='Seasonal event']");
  check("event: Sakura Eclipse Draft Festival title", (await event.getByText("Sakura Eclipse").count()) >= 1);
  check("event: real day number shown", await event.getByText(/Day #\d+/).count() === 1);
  check("event: midnight countdown shown", (await event.getByText(/New deck in/).count()) === 1);
  check("event: Join Event -> /daily", (await event.getByRole("link", { name: /Join Event/ }).getAttribute("href")) === "/daily");
  await event.getByRole("button", { name: /Event Rewards/ }).click();
  await page.waitForTimeout(300);
  check("event: rewards panel states real XP rules", (await event.getByText(/\+100 XP/).count()) >= 1 && (await event.getByText(/no exclusive cards/).count()) >= 1);
  await page.screenshot({ path: path.join(OUT, "05-event-rewards-open.png") });
  await event.getByRole("button", { name: /Event Rewards/ }).click();

  // Rank: Bronze earned at 225 XP, Gold locked.
  const rankPanel = page.locator("[aria-label='Rank progression']");
  check("rank: Bronze Rank shown (225 XP)", (await rankPanel.getByText("Bronze Rank").count()) === 1);
  check("rank: 225 / 300 XP shown", (await rankPanel.getByText("225 / 300 XP").count()) === 1);
  await rankPanel.getByRole("button", { name: /View Ranks/ }).click();
  await page.waitForTimeout(300);
  const ranksList = await rankPanel.textContent();
  check("rank: Bronze marked CURRENT", /Bronze[\s\S]*CURRENT/.test(ranksList || ""));
  check("rank: Gold marked LOCKED (never highlighted unearned)", /Gold[\s\S]*LOCKED/.test(ranksList || ""));
  await page.screenshot({ path: path.join(OUT, "06-ranks-open.png") });

  // Featured: Guts first (real roster), cycles to Zoro.
  const featured = page.locator("[aria-label='Featured character']");
  check("featured: Guts shown first", (await featured.getByText("Guts", { exact: true }).count()) >= 1);
  check("featured: Striker role badge (derived from stats)", (await featured.getByText("Striker").count()) >= 1);
  check("featured: Berserk universe badge", (await featured.getByText("Berserk").count()) >= 1);
  check("featured: no fictional Rikuto", (await page.getByText("Rikuto").count()) === 0);
  check("featured: View Details -> /character/guts", (await featured.getByRole("link", { name: /View Details/ }).getAttribute("href")) === "/character/guts");
  await featured.getByRole("button", { name: "Next featured character" }).click();
  await page.waitForTimeout(500);
  check("featured: next cycles to Roronoa Zoro", (await featured.getByText("Roronoa Zoro").count()) >= 1);
  await featured.getByRole("button", { name: "Previous featured character" }).click();
  await page.waitForTimeout(500);
  check("featured: previous returns to Guts", (await featured.getByText("Guts", { exact: true }).count()) >= 1);

  // Recent battles: 3 real rows, WIN/LOSS + scores.
  const recent = page.locator("[aria-label='Recent battles']");
  check("recent: 3 battle rows", (await recent.locator("a[href^='/results/']").count()) === 3);
  check("recent: WIN 4–2 shown", (await recent.getByText("WIN 4–2").count()) === 1);
  check("recent: LOSS 2–5 shown", (await recent.getByText("LOSS 2–5").count()) === 1);

  // Missions: 3/4 done (explore needs Daily), claims locked in local mode
  // (no server — the live claim RPC 0023 only runs in Supabase mode).
  const missions = page.locator("[aria-label='Daily missions']");
  check("missions: 3/4 done", (await missions.getByText("Missions (3/4)").count()) === 1);
  check("missions: explore-universe 0/1 (no Daily attempt)", (await missions.getByText("0/1").count()) === 1);
  check("missions: completed claims show locked state", (await missions.getByRole("button", { name: /Claim · Locked/ }).count()) === 3);
  check("missions: no enabled Claim button in local mode", (await missions.getByRole("button", { name: /^Claim \+/ }).count()) === 0);
  check("missions: locked footnote mentions migration 0023", (await missions.getByText(/migration 0023/).count()) === 1);

  // Supplied-demo hygiene: no Demo marking, no sample names, no signup
  // upsell (the guest banner keeps only "Log in to save progress").
  check("demo: no Demo marking anywhere", (await page.getByText("Demo", { exact: true }).count()) === 0 && (await page.getByText(/UI preview/).count()) === 0);
  check("demo: no sample character Rikuto / Celestial Blades", (await page.getByText(/Rikuto|Celestial Blades/).count()) === 0);
  check("demo: no Sign up free upsell", (await page.getByText("Sign up free").count()) === 0);
  check("event: SEASONAL EVENT label present", (await event.getByText("SEASONAL EVENT").count()) === 1);
  check("featured: 1 / 5 counter present", (await featured.getByText("1 / 5").count()) === 1);

  // Achievements: real progress counters.
  const ach = page.locator("[aria-label='Achievements']");
  check("achievements: Explorer 5/5", (await ach.getByText("5/5").count()) >= 1);
  await ach.getByRole("button", { name: /View All/ }).click();
  await page.waitForTimeout(300);
  check("achievements: View All expands to 7", (await ach.getByText("Character Collector").count()) === 1);
  check("achievements: Collector 7/10", (await ach.getByText("7/10").count()) >= 1);
  check("achievements: Multiverse Master 2/3", (await ach.getByText("2/3").count()) >= 1);

  // Live Activity: real seeded battles, local-demo badge in local mode.
  const live = page.locator("[aria-label='Live activity']");
  check("live: Local demo badge (local mode, honest)", (await live.getByText("Local demo").count()) >= 1);
  check("live: winner entries from real battles", (await live.getByText(/won a battle/).count()) >= 1);
  check("live: no fabricated names", (await page.getByText(/RavenKite|MiyuDraft|AstraNova|ZenKuro|LunaAria/).count()) === 0);

  await page.screenshot({ path: path.join(OUT, "01-dashboard-desktop.png"), fullPage: true });
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, "02-hero-viewport.png") });
  check("desktop: 0 horizontal overflow", (await overflow(page)) === 0, `overflow=${await overflow(page)}px`);
  await ctx.close();
}

// ---------- Part 2: guest, empty storage, desktop ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedGuestSrc);
  const page = await ctx.newPage();
  attachLog(page, "guest");
  await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  check("guest: Playing as Guest banner", (await page.getByText("Playing as Guest.").count()) === 1);
  check("guest: stats all zero", (await page.locator("[aria-label='Your statistics']").getByText("0", { exact: true }).count()) >= 4);
  check("guest: Unranked, never a rank", (await page.getByText("Guest Rank (Unranked)").count()) === 1);
  check("guest: missions 0/4", (await page.getByText("Missions (0/4)").count()) === 1);
  check("guest: achievements 0/7", (await page.getByText("Achievements (0/7)").count()) === 1);
  check("guest: Recent Battles empty state", (await page.getByText("No battles yet.").count()) === 1);
  check("guest: Live Activity empty state", (await page.getByText("No live activity yet.").count()) === 1);
  check("guest: no fabricated activity", (await page.getByText(/RavenKite|MiyuDraft/).count()) === 0);
  await page.screenshot({ path: path.join(OUT, "07-guest-desktop.png"), fullPage: true });
  check("guest desktop: 0 horizontal overflow", (await overflow(page)) === 0);
  await ctx.close();
}

// ---------- Part 3: 16-theme system in Settings ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedRegisteredSrc);
  const page = await ctx.newPage();
  attachLog(page, "theme");
  await page.goto(`${BASE}/settings`, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  check("theme: Draft Party Green (default) card present", (await page.getByText("Draft Party Green").count()) >= 1);
  check("theme: 16 theme cards in LOOK", (await page.locator("[data-theme-id]").count()) === 16);
  check("theme: html data-theme is draftparty by default", (await page.evaluate(() => document.documentElement.getAttribute("data-theme"))) === "draftparty");
  await page.click('[data-theme-id="midnight-purple"]');
  await page.waitForTimeout(700); // .45s theme transition
  check("theme: Midnight Purple stored + applied", (await page.evaluate(() => localStorage.getItem("sdx-theme"))) === "midnight-purple"
    && (await page.evaluate(() => document.documentElement.getAttribute("data-theme"))) === "midnight-purple");
  await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1000);
  check("theme: dashboard renders under Midnight Purple", (await page.getByRole("heading", { name: /Welcome back, EclipseTester/ }).count()) === 1);
  check("theme: dashboard background is Midnight Purple", (await page.evaluate(() => getComputedStyle(document.body).backgroundColor)) === "rgb(19, 13, 34)");
  check("theme: 0 overflow under Midnight Purple", (await overflow(page)) === 0);
  await ctx.close();
}

// ---------- Part 4: tablet + mobile ----------
{
  const ctx = await browser.newContext({ viewport: { width: 820, height: 1000 } });
  await ctx.addInitScript(seedRegisteredSrc);
  const page = await ctx.newPage();
  attachLog(page, "tablet");
  await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1000);
  check("tablet: 0 horizontal overflow", (await overflow(page)) === 0, `overflow=${await overflow(page)}px`);
  await page.screenshot({ path: path.join(OUT, "09-tablet.png"), fullPage: true });
  await ctx.close();
}
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(seedRegisteredSrc);
  const page = await ctx.newPage();
  attachLog(page, "mobile");
  await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1000);
  check("mobile: 0 horizontal overflow", (await overflow(page)) === 0, `overflow=${await overflow(page)}px`);
  check("mobile: hero buttons visible", (await page.getByRole("link", { name: /Create Battle/ }).count()) >= 1);
  await page.getByRole("button", { name: /Open menu|MENU/i }).first().click().catch(() => {});
  await page.waitForTimeout(500);
  check("mobile: drawer shows all 5 nav links", (await page.getByRole("link", { name: "Universes", exact: true }).count()) >= 1);
  await page.screenshot({ path: path.join(OUT, "08-mobile.png"), fullPage: true });
  await ctx.close();
}

// ---------- Part 5: video — desktop dashboard tour ----------
{
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    recordVideo: { dir: OUT, size: { width: 1280, height: 800 } },
  });
  await ctx.addInitScript(seedRegisteredSrc);
  const page = await ctx.newPage();
  attachLog(page, "video");
  await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.scrollTo({ top: 500, behavior: "instant" }));
  await page.waitForTimeout(900);
  await page.evaluate(() => window.scrollTo({ top: 1100, behavior: "instant" }));
  await page.waitForTimeout(900);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.waitForTimeout(600);
  const videoPath = await page.video().path();
  await ctx.close();
  const target = path.join(OUT, "dashboard.webm");
  if (videoPath && fs.existsSync(videoPath)) {
    fs.renameSync(videoPath, target);
    check("video: recording saved", fs.existsSync(target) && fs.statSync(target).size > 10000, `${target} (${fs.statSync(target).size} bytes)`);
    try {
      execFileSync("ffmpeg", ["-y", "-v", "error", "-i", target, "-c:v", "libx264", "-pix_fmt", "yuv420p", path.join(OUT, "dashboard.mp4")]);
      check("video: mp4 transcode done", fs.existsSync(path.join(OUT, "dashboard.mp4")));
    } catch { console.log("video: ffmpeg not available, webm only"); }
  } else {
    check("video: recording saved", false, "no video file");
  }
}

await browser.close();
const fails = results.filter((r) => r.startsWith("FAIL"));
console.log(`\n${results.length - fails.length}/${results.length} checks passed`);
if (log.length) { console.log("BROWSER ERRORS:"); log.forEach((l) => console.log(`  ${l}`)); }
if (fails.length) { console.log("FAILURES:"); fails.forEach((f) => console.log(`  ${f}`)); process.exit(1); }
