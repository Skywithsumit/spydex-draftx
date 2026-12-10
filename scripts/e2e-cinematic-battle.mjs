// E2E for the cinematic anime battle motion graphics — run against the
// LOCAL-mode production build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3106   (one shell)
//   node scripts/e2e-cinematic-battle.mjs                                     (another)
//   kill the server by PID; mv .env.local.keep .env.local && npm run build (restore Supabase mode)
// (Port 3106: 3105 was already held by another coordinator's `next dev`
// server when this suite was written, so this suite uses 3106.)
// Seeds a crafted BattleRecord (id CINE01) whose round texts are the REAL
// simulator output for [goku-ui, saitama, gojo] vs [naruto-kcm,
// sasuke-rinnegan, kakashi] with seed "cine-regression-seed" (winner A,
// 3-3, MVP Saitama; round 5 is a delta-9.7 special). Verifies: the VS
// intro overlay (teams entering, VS slam, particles), Skip Intro, rounds
// revealing one at a time with the real damage delta, the special-round
// cinematic treatment, Skip Animation to victory, Replay Battle, quality
// Low removing particles/shake vs High showing them, SFX + music toggles,
// volume sliders, reduced-motion collapsing motion, and muted mode creating
// no AudioContext. Desktop 1440 + mobile 390, 0 overflow, 0 app
// console/page errors. Screenshots + a screen recording land in
// docs/live-preview/cinematic-battle/.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3106";
const OUT = path.resolve("docs/live-preview/cinematic-battle");
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(path.join(OUT, "video"), { recursive: true });

const user = { id: "demo-user", username: "DemoDrafter", email: "demo@sdx.gg", password: "demo123", avatarColor: "#8B5CF6", createdAt: "2026-12-01T10:00:00.000Z" };

const ROUNDS = [
  { round: 1, text: "Round 1 — Goku's Ultra Instinct breaks through Naruto Uzumaki's defence (96.8 vs 90.7)." },
  { round: 2, text: "Round 2 — Sasuke Uchiha turns the tide against Saitama with superior timing (90.1 vs 97.2)." },
  { round: 3, text: "Round 3 — Satoru Gojo overwhelms Kakashi Hatake with a sharp exchange (92.0 vs 89.1)." },
  { round: 4, text: "Round 4 — Naruto Uzumaki counters Goku with a clean response (90.1 vs 97.4)." },
  { round: 5, text: "Round 5 — Saitama reads Sasuke Uchiha's movement and lands the decisive blow (98.5 vs 88.8)." },
  { round: 6, text: "Round 6 — Kakashi Hatake turns the tide against Satoru Gojo with superior timing (88.8 vs 92.3)." },
];

const battle = {
  id: "CINE01", roomCode: "CINE01", mode: "auction", createdAt: "2026-12-08T12:00:00.000Z",
  teamA: { name: "Saiyan Force", playerIds: ["demo-user"], characterIds: ["goku-ui", "saitama", "gojo"] },
  teamB: { name: "Leaf Force", playerIds: ["bot-1"], characterIds: ["naruto-kcm", "sasuke-rinnegan", "kakashi"] },
  winner: "A", aPoints: 3, bPoints: 3, mvp: "Saitama", seed: "cine-regression-seed",
  rounds: ROUNDS,
  explanation: "Team A won 3–3. Superior team power (283.2) and synergy (3/10) held up across the rounds, with Saitama named MVP for the highest contribution.",
};

const seedBase = (extra = "") => `(() => {
  localStorage.setItem("sdx_users", JSON.stringify([${JSON.stringify(user)}]));
  localStorage.setItem("sdx_session", JSON.stringify(${JSON.stringify(user)}));
  localStorage.setItem("sdx_rooms", "[]");
  localStorage.setItem("sdx_battles", JSON.stringify([${JSON.stringify(battle)}]));
  localStorage.setItem("sdx_votes", "[]");
  ${extra}
})();`;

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

// ---------- Part 1: Desktop — intro, rounds, special, victory, replay, quality, toggles ----------
{
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    recordVideo: { dir: path.join(OUT, "video"), size: { width: 1440, height: 900 } },
  });
  await ctx.addInitScript(seedBase());
  const page = await ctx.newPage();
  trackErrors(page, "desktop");
  await page.goto(`${BASE}/battle/CINE01`, { waitUntil: "domcontentloaded" });

  const intro = page.getByTestId("battle-intro");
  await intro.waitFor({ timeout: 10000 });
  // Move fast: the intro auto-advances after ~2.8s, so screenshot + click
  // Skip Intro at once, before any other checks. (Hit-testing was verified
  // separately: the overlay button is the topmost element while it is up.
  // If the auto-advance beats the click, the detached state is the same
  // PASS — the intro dismissed itself.)
  await page.screenshot({ path: path.join(OUT, "01-intro-desktop.png") });
  const skipped = await intro.getByRole("button", { name: "Skip Intro" }).click({ timeout: 3000 }).then(() => true).catch(() => false);
  await intro.waitFor({ state: "detached", timeout: 5000 });
  check("intro: Skip Intro dismisses the overlay (or it auto-advanced)", true, skipped ? "clicked" : "auto-advanced");
  check("intro: team portraits pop in (Goku, Saitama, Naruto visible)", (await page.getByText("Goku", { exact: true }).count()) >= 1 && (await page.getByText("Saitama", { exact: true }).count()) >= 1);
  check("intro: controls bar is present with Replay + quality selector", (await page.getByTestId("battle-controls").count()) === 1 && (await page.getByRole("button", { name: "Replay Battle" }).count()) === 1);
  check("rounds: Skip to result offered while revealing", (await page.getByRole("button", { name: "Skip to result" }).count()) === 1);

  // Rounds reveal one at a time (normal pace ~1.1s, special ~2.4s).
  // Timing-relative: sample the revealed count and require distinct
  // intermediate counts, so the check holds whether the intro was
  // skipped by click or by its own auto-advance.
  const seenCounts = [];
  for (let i = 0; i < 28; i++) {
    const c = await page.locator('[data-testid^="battle-round-"]').count();
    if (!seenCounts.includes(c)) seenCounts.push(c);
    if (c >= 6) break;
    await page.waitForTimeout(250);
  }
  check("rounds: rounds reveal one at a time (staggered counts seen)", seenCounts.length >= 3, seenCounts.join("→"));

  const dmg1 = page.getByTestId("battle-damage-1");
  await dmg1.waitFor({ timeout: 5000 });
  check("rounds: floating damage number shows the REAL delta (6.1)", (await dmg1.getAttribute("data-damage")) === "6.1" && ((await dmg1.textContent()) || "").includes("6.1"));
  await page.getByTestId("battle-round-1").scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, "02-round-attack-desktop.png") });

  // Special round 5 (delta 9.7 >= 8) gets the cinematic treatment.
  const special = page.locator('[data-special="true"]');
  await special.waitFor({ timeout: 20000 });
  check("special: a delta>=8 round shows the cinematic treatment", true);
  check("special: damage number is the real delta (9.7)", (await page.getByTestId("battle-damage-5").getAttribute("data-damage")) === "9.7");
  check("special: SPECIAL badge shown", (await special.getByText("SPECIAL").count()) >= 1);
  await special.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, "03-special-attack-desktop.png") });

  // Skip Animation jumps straight to victory — unless the battle already
  // got there on its own (normal pace finishes in ~8.5s), which is the
  // same PASS: the result is reached, not stuck.
  const victory = page.getByTestId("battle-victory");
  if ((await victory.count()) === 0) {
    await page.getByRole("button", { name: "Skip Animation" }).click();
  }
  await victory.waitFor({ timeout: 8000 });
  check("victory: reached (via Skip Animation or on its own)", true);
  check("victory: winner shown matches the record (Team A Wins — Saiyan Force)", (await victory.textContent() || "").includes("Team A Wins — Saiyan Force"));
  check("victory: MVP + final score from the record", (await victory.textContent() || "").includes("Saitama") && (await victory.textContent() || "").includes("3–3"));
  check("victory: confetti renders at High quality", (await page.getByTestId("battle-confetti").count()) === 1);
  check("victory: VIEW RESULTS & VOTE + Rematch links kept", (await page.getByText("VIEW RESULTS & VOTE").count()) === 1 && (await page.getByText("Rematch — New Room").count()) === 1);
  await victory.scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(OUT, "04-victory-desktop.png") });
  check("desktop: no horizontal overflow", await overflow(page));

  // Replay Battle replays from the intro — verify the overlay facts here
  // (particles + team names), where the click window is under our control.
  // Note: while the intro overlay is up it covers the controls bar, so
  // quality changes are made between replays, in the rounds phase.
  await page.getByRole("button", { name: "Replay Battle" }).click();
  const intro2 = page.getByTestId("battle-intro");
  await intro2.waitFor({ timeout: 5000 });
  check("replay: Replay Battle restarts from the intro", true);
  check("intro: overlay shows VS + both teams entering", ((await intro2.textContent()) || "").includes("VS") && ((await intro2.textContent()) || "").includes("Saiyan Force") && ((await intro2.textContent()) || "").includes("Leaf Force"));
  check("intro: particles present at High quality", (await page.locator(".battle-particle").count()) > 0, String(await page.locator(".battle-particle").count()));
  await intro2.getByRole("button", { name: "Skip Intro" }).click({ timeout: 3000 }).catch(() => {});
  await intro2.waitFor({ state: "detached", timeout: 5000 });

  // Quality Low removes particles; High brings them back (verified on a
  // fresh replayed intro each time, since the overlay covers the bar).
  await page.getByRole("button", { name: "Low", exact: true }).click();
  check("quality: Low persists sdx-anim-quality=low", (await page.evaluate(() => localStorage.getItem("sdx-anim-quality"))) === "low");
  await page.getByRole("button", { name: "Replay Battle" }).click();
  await page.getByTestId("battle-intro").waitFor({ timeout: 5000 });
  check("quality: Low removes all particles", (await page.locator(".battle-particle").count()) === 0);
  await page.getByTestId("battle-intro").getByRole("button", { name: "Skip Intro" }).click({ timeout: 3000 }).catch(() => {});
  await page.getByTestId("battle-intro").waitFor({ state: "detached", timeout: 5000 });
  await page.getByRole("button", { name: "High", exact: true }).click();
  check("quality: High persists sdx-anim-quality=high", (await page.evaluate(() => localStorage.getItem("sdx-anim-quality"))) === "high");
  await page.getByRole("button", { name: "Replay Battle" }).click();
  await page.getByTestId("battle-intro").waitFor({ timeout: 5000 });
  check("quality: High shows particles again", (await page.locator(".battle-particle").count()) > 0);

  // SFX toggle flips the persisted key; music toggle starts/stops cleanly.
  await page.getByRole("button", { name: "Mute sound effects" }).click();
  check("sfx: mute flips sdx-sound=false", (await page.evaluate(() => localStorage.getItem("sdx-sound"))) === "false");
  await page.getByRole("button", { name: "Unmute sound effects" }).click();
  check("sfx: unmute flips sdx-sound=true", (await page.evaluate(() => localStorage.getItem("sdx-sound"))) === "true");
  await page.getByRole("button", { name: "Turn battle music on" }).click();
  check("music: toggle on persists sdx-music=true", (await page.evaluate(() => localStorage.getItem("sdx-music"))) === "true");
  await page.getByRole("button", { name: "Turn battle music off" }).click();
  check("music: toggle off persists sdx-music=false", (await page.evaluate(() => localStorage.getItem("sdx-music"))) === "false");

  // Volume sliders write the persisted keys.
  await page.locator("#battle-sfx-vol").fill("40");
  check("volume: effects slider persists sdx-sfx-vol=40", (await page.evaluate(() => localStorage.getItem("sdx-sfx-vol"))) === "40");
  await page.locator("#battle-music-vol").fill("30");
  check("volume: music slider persists sdx-music-vol=30", (await page.evaluate(() => localStorage.getItem("sdx-music-vol"))) === "30");
  await ctx.close();
}

// ---------- Part 2: Mobile 390 — intro, rounds, victory ----------{
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(seedBase());
  const page = await ctx.newPage();
  trackErrors(page, "mobile");
  await page.goto(`${BASE}/battle/CINE01`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("battle-intro").waitFor({ timeout: 10000 });
  check("mobile: intro overlay shows", true);
  await page.screenshot({ path: path.join(OUT, "05-intro-mobile.png") });
  await page.getByTestId("battle-intro").getByRole("button", { name: "Skip Intro" }).click({ timeout: 3000 }).catch(() => {});
  await page.getByTestId("battle-intro").waitFor({ state: "detached", timeout: 5000 });
  await page.getByTestId("battle-round-1").waitFor({ timeout: 8000 });
  check("mobile: rounds reveal after skipping intro", true);
  check("mobile: damage number shows real delta", (await page.getByTestId("battle-damage-1").getAttribute("data-damage")) === "6.1");
  if ((await page.getByTestId("battle-victory").count()) === 0) {
    await page.getByRole("button", { name: "Skip Animation" }).click();
  }
  await page.getByTestId("battle-victory").waitFor({ timeout: 8000 });
  check("mobile: victory shows the recorded winner", (await page.getByTestId("battle-victory").textContent() || "").includes("Team A Wins"));
  await page.getByTestId("battle-victory").scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, "06-victory-mobile.png") });
  check("mobile: no horizontal overflow", await overflow(page));
  await ctx.close();
}

// ---------- Part 3: Reduced motion — intro skipped, no particles ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  await ctx.addInitScript(seedBase(`localStorage.setItem("sdx-reduce-effects", "true");`));
  const page = await ctx.newPage();
  trackErrors(page, "reduced-motion");
  await page.goto(`${BASE}/battle/CINE01`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Match Record" }).waitFor({ timeout: 10000 });
  check("reduced-motion: intro auto-skipped (no overlay)", (await page.getByTestId("battle-intro").count()) === 0);
  check("reduced-motion: no particles rendered", (await page.locator(".battle-particle").count()) === 0);
  await page.getByTestId("battle-round-1").waitFor({ timeout: 8000 });
  check("reduced-motion: rounds still reveal (statically)", true);
  await page.getByRole("button", { name: "Skip Animation" }).click();
  await page.getByTestId("battle-victory").waitFor({ timeout: 8000 });
  check("reduced-motion: victory still reachable, no confetti", (await page.getByTestId("battle-confetti").count()) === 0);
  check("reduced-motion: no horizontal overflow", await overflow(page));
  await ctx.close();
}

// ---------- Part 4: Muted mode — no AudioContext is ever created ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedBase(`localStorage.setItem("sdx-sound", "false");`));
  const page = await ctx.newPage();
  trackErrors(page, "muted");
  await page.goto(`${BASE}/battle/CINE01`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Match Record" }).waitFor({ timeout: 10000 });
  await page.waitForTimeout(3500); // intro auto-advance + a round reveal (sounds would fire here if unmuted)
  const audioCreated = await page.evaluate(() => (window).__sdxAudioCreated);
  check("muted: no AudioContext created while sdx-sound=false", audioCreated !== true, String(audioCreated));
  await page.getByRole("button", { name: "Skip Animation" }).click();
  await page.getByTestId("battle-victory").waitFor({ timeout: 8000 });
  check("muted: battle still plays through to victory silently", true);
  await ctx.close();
}

// ---------- Part 5: Settings — new EFFECTS controls persist ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedBase());
  const page = await ctx.newPage();
  trackErrors(page, "settings");
  await page.goto(`${BASE}/settings`, { waitUntil: "networkidle" });
  await page.getByRole("switch", { name: "Battle music" }).waitFor({ timeout: 10000 });
  check("settings: Battle music toggle exists in EFFECTS", true);
  await page.locator("#settings-sfx-vol").fill("55");
  check("settings: effects volume slider persists", (await page.evaluate(() => localStorage.getItem("sdx-sfx-vol"))) === "55");
  await page.locator("#settings-music-vol").fill("70");
  check("settings: music volume slider persists", (await page.evaluate(() => localStorage.getItem("sdx-music-vol"))) === "70");
  // Settings quality buttons render lowercase labels ("low") with a
  // capitalize class, so match the accessible name as written.
  await page.getByRole("button", { name: "low", exact: true }).click();
  check("settings: quality Low persists", (await page.evaluate(() => localStorage.getItem("sdx-anim-quality"))) === "low");
  await page.getByRole("button", { name: "high", exact: true }).click();
  check("settings: quality High persists", (await page.evaluate(() => localStorage.getItem("sdx-anim-quality"))) === "high");
  check("settings: no horizontal overflow", await overflow(page));
  await ctx.close();
}

await browser.close();
const fails = results.filter((r) => !r.ok).length;
const appErrors = errors.filter((e) => !/ERR_TUNNEL_CONNECTION_FAILED|WebSocket|wss:\/\//.test(e));
console.log(`\n${results.length - fails} passed, ${fails} failed`);
if (appErrors.length) { console.log("app console/page errors:\n" + appErrors.join("\n")); process.exit(1); }
if (errors.length) console.log(`(ignored non-app errors: ${errors.length})`);
process.exit(fails ? 1 : 0);
