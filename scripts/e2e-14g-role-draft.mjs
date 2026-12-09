// E2E for Multiplayer Room Role Draft (14 Games, Phase 1, Mode 1) — run
// against the LOCAL-mode production build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3100   (one shell)
//   node scripts/e2e-14g-role-draft.mjs                                        (another)
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
// Verifies, in a real browser: setup (anime/style/goal/roles/speed/player
// count) → lobby (Panel 2: big 6-char code, settings, players, Leave/Start)
// → play (Panel 3: Round x/y + timer, role list, ??? blind card, Your
// Team) with the exact snake turn sequence → results (winner, per-player
// lineups, role compatibility, total power, XP) in both goals (High score
// + Beat the Boss), plus a REAL two-client flow (Part 3: two pages in ONE
// browser context sharing one localStorage room — turns alternate across
// pages, both pages follow lobby → playing → results live), plus 0
// overflow on desktop 1440 + mobile 390 + tablet 820.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3100";
const OUT = path.resolve("docs/live-preview/14-games/role-draft");
fs.mkdirSync(OUT, { recursive: true });

const user = { id: "demo-user", username: "DemoDrafter", email: "demo@sdx.gg", password: "demo123", avatarColor: "#8B5CF6", createdAt: "2026-12-01T10:00:00.000Z" };
const seedUser = `(() => {
  localStorage.setItem("sdx_users", JSON.stringify([${JSON.stringify(user)}]));
  localStorage.setItem("sdx_session", JSON.stringify(${JSON.stringify(user)}));
  localStorage.setItem("sdx_rooms", "[]");
  localStorage.setItem("sdx_battles", "[]");
  localStorage.setItem("sdx_votes", "[]");
})();`;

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
const assignBtn = (page) => page.locator('button[aria-label^="Assign to "]:not([disabled])').first();

const browser = await chromium.launch({ executablePath: exe });

// ---------- Part 1: full High-score game, desktop 1440 ----------
{
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    recordVideo: { dir: path.join(OUT, "video"), size: { width: 1440, height: 900 } },
  });
  await ctx.addInitScript(seedUser);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`pageerror: ${e.message}`));
  await page.goto(`${BASE}/games/role-draft`, { waitUntil: "networkidle" });

  check("setup: Role Draft heading shows", await page.getByRole("heading", { name: "Role Draft" }).count() > 0);
  check("setup: anime options show (Naruto / One Piece / JJK / All Anime)", await page.getByRole("button", { name: "Naruto", exact: true }).count() > 0 && await page.getByRole("button", { name: "All Anime" }).count() > 0);
  // Hydration gate: the host-name effect (post-hydration) fills the name
  // from the session. Interacting with the controlled selects before
  // hydration lets React reset them to their defaults on hydrate.
  await page.waitForFunction(() => { const el = document.getElementById("host-name"); return el instanceof HTMLInputElement && el.value === "DemoDrafter"; }, { timeout: 20000 });
  check("setup: host name defaults to the signed-in user", (await page.getByLabel("Your name (Host)").inputValue()) === "DemoDrafter");
  check("setup: Fair + High score are the defaults", await page.getByRole("button", { name: /Fair/ }).getAttribute("aria-pressed") === "true" && await page.getByRole("button", { name: /High score/ }).getAttribute("aria-pressed") === "true");
  await page.getByLabel("Number of players").selectOption("2");
  await page.getByLabel("Roles to draft").selectOption("3");
  check("setup: player-count select takes 2 (not reset by hydration)", (await page.getByLabel("Number of players").inputValue()) === "2");
  check("setup: roles select takes 3", (await page.getByLabel("Roles to draft").inputValue()) === "3");
  check("setup: Fast speed is 21s per turn (shared tokens 0.67×)", await page.getByRole("button", { name: /Fast 21s/ }).count() > 0);
  await page.screenshot({ path: path.join(OUT, "01-setup-desktop.png"), fullPage: true });
  check("setup: no horizontal overflow (desktop)", (await overflow(page)) === 0, `${await overflow(page)}px`);

  await page.getByRole("button", { name: "Create Room" }).click();
  await page.getByText("Multiplayer Lobby").waitFor({ timeout: 10000 });
  check("lobby: Multiplayer Lobby heading + subtitle show", await page.getByText("Get ready for an epic anime battle!").count() > 0);
  const code = (await page.getByTestId("room-code").textContent()) || "";
  check("lobby: room code is 6 characters (SPYDEX codes, not the reference's 5)", /^[A-Z0-9]{6}$/.test(code.trim()), code);
  check("lobby: Copy Link button shows", await page.getByRole("button", { name: "Copy Link" }).count() > 0);
  check("lobby: Invite Friends button shows", await page.getByRole("button", { name: "Invite Friends" }).count() > 0);
  check("lobby: Game Settings shows Game/Anime/Mode/Rounds/Speed", await page.getByText("Game Settings").count() > 0 && await page.getByText("Naruto", { exact: true }).count() > 0 && await page.getByText("Rounds:").count() > 0);
  check("lobby: Players (2/8) shows host + Player 2 + Host badge", await page.getByText("Players (2/8)").count() > 0 && await page.getByText("Host", { exact: true }).count() > 0 && await page.getByText("Player 2").count() > 0);
  // Restyled lobby (QR task): the shared LobbyPlayers card shows real
  // players only — no "Waiting for player..." filler rows — and a green
  // "Lobby Active" pill once 2+ players are in.
  check("lobby: Lobby Active pill shows with 2 players in", await page.getByText("Lobby Active").count() > 0);
  check("lobby: Leave Room + Start Game show", await page.getByRole("button", { name: "Leave Room" }).count() > 0 && await page.getByRole("button", { name: /Start Game/ }).count() > 0);
  await page.screenshot({ path: path.join(OUT, "02-lobby-desktop.png"), fullPage: true });
  check("lobby: no horizontal overflow (desktop)", (await overflow(page)) === 0, `${await overflow(page)}px`);

  await page.getByRole("button", { name: /Start Game/ }).click();
  await page.getByText("Round 1 / 3").waitFor({ timeout: 10000 });
  check("play: header shows Round 1 / 3 + a mm:ss timer", await page.getByText("Round 1 / 3").count() > 0 && (await page.getByText(/00:\d\d/).count()) > 0);
  check("play: role list shows 'Select a role for this character:'", await page.getByText("Select a role for this character:").count() > 0);
  check("play: Naruto roles show (Ninjutsu, Taijutsu, Genjutsu)", await page.getByRole("button", { name: "Assign to Ninjutsu" }).count() > 0 && await page.getByRole("button", { name: "Assign to Genjutsu" }).count() > 0);
  check("play: blind card shows ??? + hidden-until-drafted caption", await page.getByText("???").count() > 0 && await page.getByText("Character is hidden until you draft!").count() > 0);
  check("play: Your Team panel shows + slots", await page.getByText("Your Team").count() > 0);
  await page.screenshot({ path: path.join(OUT, "03-play-round1-desktop.png"), fullPage: true });
  check("play: no horizontal overflow (desktop)", (await overflow(page)) === 0, `${await overflow(page)}px`);

  // Snake turn sequence for 2 players × 3 rounds:
  // R1: DemoDrafter, Player 2 — R2: Player 2, DemoDrafter — R3: DemoDrafter, Player 2.
  const expectedTurns = ["DemoDrafter", "Player 2", "Player 2", "DemoDrafter", "DemoDrafter", "Player 2"];
  for (let i = 0; i < 6; i++) {
    const banner = await page.getByText(/'s turn/).first().textContent();
    check(`play: turn ${i + 1} belongs to ${expectedTurns[i]} (snake order)`, banner?.includes(expectedTurns[i]) === true, banner ?? "");
    await assignBtn(page).click();
    await page.waitForTimeout(400);
    if (i < 5) {
      const round = Math.floor(i / 2) + 1;
      const nextRound = i % 2 === 1 ? round + 1 : round;
      if (nextRound <= 3) await page.getByText(`Round ${nextRound} / 3`).waitFor({ timeout: 10000 });
    }
  }
  await page.getByText("Draft Complete").waitFor({ timeout: 10000 });
  check("result: Draft Complete + Winner announcement show", await page.getByText(/Winner:/).count() > 0);
  check("result: both players' lineups show with Total Power", await page.getByText("Total Power:").count() === 2, `${await page.getByText("Total Power:").count()} lineups`);
  check("result: role compatibility shows (×3 = contribution)", await page.getByText(/×3 =/).count() > 0);
  await page.getByText("+25 XP earned").waitFor({ timeout: 10000 });
  check("result: host earned +25 XP (High-score completion)", await page.getByText("+25 XP earned").count() > 0);
  await page.screenshot({ path: path.join(OUT, "04-result-highscore-desktop.png"), fullPage: true });
  check("result: no horizontal overflow (desktop)", (await overflow(page)) === 0, `${await overflow(page)}px`);

  // ---------- Part 1b: Beat the Boss game ----------
  await page.getByRole("button", { name: "Draft again" }).click();
  await page.getByText("Role Draft").first().waitFor({ timeout: 10000 });
  await page.getByLabel("Number of players").selectOption("2");
  await page.getByLabel("Roles to draft").selectOption("3");
  await page.getByRole("button", { name: "Beat the Boss" }).click();
  await page.getByRole("button", { name: "Create Room" }).click();
  await page.getByText("Multiplayer Lobby").waitFor({ timeout: 10000 });
  check("boss: lobby shows the boss line (Madara sits out)", await page.getByText(/Boss:/).count() > 0 && await page.getByText(/sits out/).count() > 0);
  await page.getByRole("button", { name: /Start Game/ }).click();
  await page.getByText("Round 1 / 3").waitFor({ timeout: 10000 });
  check("boss: play screen shows the boss benchmark note", await page.getByText(/sits out — out-score/).count() > 0);
  for (let i = 0; i < 6; i++) {
    await assignBtn(page).click();
    await page.waitForTimeout(400);
  }
  await page.getByText("Draft Complete").waitFor({ timeout: 10000 });
  check("boss: result shows the boss benchmark + Win/Defeat per player", await page.getByText(/Boss benchmark:/).count() > 0 && await page.getByText(/Boss:/).count() > 0 && (await page.getByText(/Win|Defeat/).count()) > 0);
  await page.screenshot({ path: path.join(OUT, "05-result-boss-desktop.png"), fullPage: true });
  await ctx.close();
}

// ---------- Part 2: mobile 390 ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(seedUser);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`mobile console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`mobile pageerror: ${e.message}`));
  await page.goto(`${BASE}/games/role-draft`, { waitUntil: "networkidle" });
  check("mobile: setup loads", await page.getByRole("heading", { name: "Role Draft" }).count() > 0);
  await page.waitForFunction(() => { const el = document.getElementById("host-name"); return el instanceof HTMLInputElement && el.value === "DemoDrafter"; }, { timeout: 20000 });
  await page.screenshot({ path: path.join(OUT, "06-setup-mobile.png"), fullPage: true });
  check("mobile: no horizontal overflow on setup", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.getByRole("button", { name: "Create Room" }).click();
  await page.getByText("Multiplayer Lobby").waitFor({ timeout: 10000 });
  check("mobile: lobby loads with the 6-char code", /^[A-Z0-9]{6}$/.test(((await page.getByTestId("room-code").textContent()) || "").trim()));
  await page.screenshot({ path: path.join(OUT, "07-lobby-mobile.png"), fullPage: true });
  check("mobile: no horizontal overflow on lobby", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.getByRole("button", { name: /Start Game/ }).click();
  await page.getByText("Round 1 / 6").waitFor({ timeout: 10000 });
  check("mobile: play loads (Round 1 / 6, default 6 roles)", true);
  check("mobile: blind card shows ???", await page.getByText("???").count() > 0);
  await assignBtn(page).click();
  await page.waitForTimeout(400);
  check("mobile: a pick advances the turn (Player 2's turn next)", await page.getByText(/Player 2's turn/).count() > 0);
  await page.screenshot({ path: path.join(OUT, "08-play-mobile.png"), fullPage: true });
  check("mobile: no horizontal overflow on play", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await ctx.close();
}

// ---------- Part 3: real two-client flow (ONE context, two pages) ----------
// localStorage is per-context: two pages in the same context share the
// room, so page 2 sees page 1's lobby live and turns alternate across pages.
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedUser);
  const page1 = await ctx.newPage();
  const page2 = await ctx.newPage();
  page1.on("console", (m) => { if (m.type() === "error") log.push(`two-client p1 console error: ${m.text()}`); });
  page1.on("pageerror", (e) => log.push(`two-client p1 pageerror: ${e.message}`));
  page2.on("console", (m) => { if (m.type() === "error") log.push(`two-client p2 console error: ${m.text()}`); });
  page2.on("pageerror", (e) => log.push(`two-client p2 pageerror: ${e.message}`));
  await page1.goto(`${BASE}/games/role-draft`, { waitUntil: "networkidle" });
  await page1.waitForFunction(() => { const el = document.getElementById("host-name"); return el instanceof HTMLInputElement && el.value === "DemoDrafter"; }, { timeout: 20000 });
  await page1.getByLabel("Number of players").selectOption("2");
  await page1.getByLabel("Roles to draft").selectOption("3");
  await page1.getByRole("button", { name: "Create Room" }).click();
  await page1.getByText("Multiplayer Lobby").waitFor({ timeout: 10000 });
  const code = ((await page1.getByTestId("room-code").textContent()) || "").trim();
  check("two-client: page 1 created a 6-char room", /^[A-Z0-9]{6}$/.test(code), code);

  await page2.goto(`${BASE}/games/role-draft?code=${code}`, { waitUntil: "networkidle" });
  await page2.getByText("Multiplayer Lobby").waitFor({ timeout: 10000 });
  check("two-client: page 2 opens the same room via ?code=", ((await page2.getByTestId("room-code").textContent()) || "").trim() === code);
  check("two-client: page 2 lobby shows both players", await page2.getByText("Players (2/8)").count() > 0);
  await page2.screenshot({ path: path.join(OUT, "09-two-client-lobby.png") });
  check("two-client: no horizontal overflow on page 2 lobby", (await overflow(page2)) === 0, `${await overflow(page2)}px`);

  await page1.getByRole("button", { name: /Start Game/ }).click();
  await page2.getByText("Round 1 / 3").waitFor({ timeout: 10000 });
  check("two-client: page 2 auto-switches to playing when page 1 starts", await page2.getByText("Round 1 / 3").count() > 0);
  check("two-client: page 1 also shows Round 1 / 3", await page1.getByText("Round 1 / 3").count() > 0);
  await page2.screenshot({ path: path.join(OUT, "10-two-client-play.png") });

  const turnPages = [page1, page2, page2, page1, page1, page2];
  const expectedTurns = ["DemoDrafter", "Player 2", "Player 2", "DemoDrafter", "DemoDrafter", "Player 2"];
  for (let i = 0; i < 6; i++) {
    const p = turnPages[i];
    const other = p === page1 ? page2 : page1;
    const banner = await p.getByText(/'s turn/).first().textContent();
    check(`two-client: turn ${i + 1} is ${expectedTurns[i]} on ${p === page1 ? "page 1" : "page 2"}`, banner?.includes(expectedTurns[i]) === true, banner ?? "");
    await assignBtn(p).click();
    await p.waitForTimeout(400);
    if (i < 5) {
      const next = expectedTurns[i + 1];
      await other.getByText(new RegExp(`${next}'s turn`)).waitFor({ timeout: 10000 });
      check(`two-client: after turn ${i + 1} the other page already shows ${next}'s turn (live sync)`, true);
    }
  }
  await page1.getByText("Draft Complete").waitFor({ timeout: 10000 });
  await page2.getByText("Draft Complete").waitFor({ timeout: 10000 });
  check("two-client: results show on BOTH pages", await page1.getByText(/Winner:/).count() > 0 && await page2.getByText(/Winner:/).count() > 0);
  await page2.screenshot({ path: path.join(OUT, "11-two-client-result.png") });
  await ctx.close();
}

// ---------- Part 4: tablet 820 ----------
{
  const ctx = await browser.newContext({ viewport: { width: 820, height: 1180 } });
  await ctx.addInitScript(seedUser);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`tablet console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`tablet pageerror: ${e.message}`));
  await page.goto(`${BASE}/games/role-draft`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => { const el = document.getElementById("host-name"); return el instanceof HTMLInputElement && el.value === "DemoDrafter"; }, { timeout: 20000 });
  await page.screenshot({ path: path.join(OUT, "12-setup-tablet.png"), fullPage: true });
  check("tablet: no horizontal overflow on setup", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.getByRole("button", { name: "Create Room" }).click();
  await page.getByText("Multiplayer Lobby").waitFor({ timeout: 10000 });
  await page.screenshot({ path: path.join(OUT, "13-lobby-tablet.png"), fullPage: true });
  check("tablet: no horizontal overflow on lobby", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.getByRole("button", { name: /Start Game/ }).click();
  await page.getByText("Round 1 / 6").waitFor({ timeout: 10000 });
  await page.screenshot({ path: path.join(OUT, "14-play-tablet.png"), fullPage: true });
  check("tablet: no horizontal overflow on play", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await ctx.close();
}

await browser.close();
const fails = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`\n${results.length - fails} passed, ${fails} failed`);
if (log.length) console.log("console/page errors:\n" + log.join("\n"));
process.exit(fails ? 1 : 0);
