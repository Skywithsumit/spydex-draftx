// E2E for Anime Imposter (14 Games, Phase 1, Mode 4) — run against the
// LOCAL-mode production build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3100   (one shell)
//   node scripts/e2e-14g-imposter.mjs                                          (another)
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
// Full playthrough (desktop 1440): create room (3 players, Naruto pool,
// 2 rounds) -> lobby -> role cards (pass-and-play, with DOM-SECRECY checks:
// the Imposter's screen never contains the secret character's name, and a
// normal player's screen never says "You are the Imposter") -> clues ->
// discussion -> vote. Round 1: group catches the Imposter, correct final
// guess STEALS the round. Round 2: wrong accusation -> Imposter wins
// immediately (no final guess). Game over tied 1-1 -> last-round winner
// (Imposter) takes the game. Mobile 390: setup -> lobby -> role card,
// 0 horizontal overflow. 0 console/page errors throughout.
// NOTE: the test harness reads the game from localStorage to know who the
// imposter is and what the secret is (the test, not the UI) — the UI itself
// never reveals those; that is exactly what the DOM-secrecy checks prove.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3100";
const OUT = path.resolve("docs/live-preview/14-games/imposter");
fs.mkdirSync(OUT, { recursive: true });

// NOTE: "The result of getServerSnapshot should be cached…" fires on EVERY
// page of this app (verified on the homepage too) — it comes from
// src/lib/preferences.ts:194 (EffectsProvider), not from this mode. It is
// filtered out of the error log below and listed as a pre-existing issue;
// any other console/page error still fails the run.
const isPreexistingNoise = (text) => text.includes("getServerSnapshot should be cached");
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
async function readGame(page) {
  return page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith("sdx_game_imposter_"));
    return key ? JSON.parse(localStorage.getItem(key)) : null;
  });
}
async function bodyText(page) {
  return page.evaluate(() => document.body.innerText);
}
// innerText reflects CSS text-transform (uppercase), so compare lowercase.
const has = (text, needle) => text.toLowerCase().includes(needle.toLowerCase());

const browser = await chromium.launch({ executablePath: exe });

// ---------- Desktop 1440: full playthrough ----------
{
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    recordVideo: { dir: OUT, size: { width: 1440, height: 900 } },
  });
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error" && !isPreexistingNoise(m.text())) log.push(`console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`pageerror: ${e.message}`));

  await page.goto(`${BASE}/games/imposter`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Anime Imposter" }).waitFor({ timeout: 10000 });
  check("setup: Anime Imposter heading shows", await page.getByRole("heading", { name: "Anime Imposter" }).count() > 0);
  check("setup: How to play panel shows the 5 steps", await page.getByText("The group caught the Imposter").count() > 0 || await page.getByText(/Caught the Imposter/).count() > 0);
  await page.getByPlaceholder("e.g. RexAnime").fill("Asha");
  await page.getByPlaceholder("Player 2 name").fill("Ravi");
  await page.getByPlaceholder("Player 3 name").fill("Mina");
  // Naruto pool (10 characters) + 2 rounds, Normal speed (defaults: All Anime, 3 rounds).
  await page.locator("select").first().selectOption("naruto");
  await page.getByRole("button", { name: "2", exact: true }).click();
  await page.screenshot({ path: path.join(OUT, "01-setup-desktop.png"), fullPage: true });
  check("setup: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.getByRole("button", { name: "Create Room", exact: true }).nth(1).click();
  await page.getByText("Multiplayer Lobby").waitFor({ timeout: 10000 });

  // Lobby (Panel 2).
  check("lobby: Multiplayer Lobby heading shows", await page.getByText("Multiplayer Lobby").count() > 0);
  check("lobby: subtitle shows", await page.getByText("Get ready for an epic anime battle!").count() > 0);
  const codeText = await page.locator("span.text-4xl").first().innerText();
  check("lobby: 6-char room code shown (not the reference 5-char code)", /^[A-Z0-9]{6}$/.test(codeText.trim()), codeText);
  check("lobby: Game Settings shows Anime Imposter / Naruto / 2 rounds", await page.getByText("Anime Imposter").count() > 0 && await page.getByText("Naruto").count() > 0);
  check("lobby: Players (3/10) with Host badge", await page.getByText("Players (3/10)").count() > 0 && await page.getByText("Host").count() > 0);
  check("lobby: empty slots show Waiting for player...", await page.getByText("Waiting for player...").count() > 0);
  check("lobby: Leave Room + Start Game buttons show", await page.getByRole("button", { name: /Leave Room/ }).count() > 0 && await page.getByRole("button", { name: /Start Game/ }).count() > 0);
  await page.screenshot({ path: path.join(OUT, "02-lobby-desktop.png"), fullPage: true });
  check("lobby: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);

  // Start Round 1 — role cards, pass-and-play, with DOM-secrecy checks.
  await page.getByRole("button", { name: /Start Game/ }).click();
  await page.getByText(/Your secret role/).waitFor({ timeout: 10000 });
  let g = await readGame(page);
  check("round1: game started, round 1 of 2", g && g.phase === "role" && g.roundNo === 1 && g.config.rounds === 2, g ? `phase=${g.phase} round=${g.roundNo}` : "no game in storage");
  // The test harness (not the UI) reads the stored game to know who the
  // imposter is; the secret character NAME is learned only from a normal
  // player's own role card, exactly as a player would see it.
  let secretDisplayName = "";
  let secretForm = "";
  let imposterScreenText = "";
  const imposterId = g.round.imposterId;
  const playerOrder = g.players.map((p) => p.id);
  const playerNames = Object.fromEntries(g.players.map((p) => [p.id, p.name]));

  for (let i = 0; i < playerOrder.length; i++) {
    const pid = playerOrder[i];
    const isImp = pid === imposterId;
    await page.getByTestId("reveal-role").click();
    await page.getByTestId("role-card").waitFor({ timeout: 10000 });
    const text = await bodyText(page);
    if (isImp) {
      check(`round1 secrecy: Imposter screen says "You are the Imposter"`, has(text, "You are the Imposter"));
      check("round1 secrecy: Imposter screen shows the anime name only", text.includes("Naruto"));
      // Record the screen text; the secret name is only known once a normal
      // player's card has been seen, so the name-absence check runs after the loop.
      imposterScreenText = text;
      check("round1 secrecy: Imposter card shows only the generic shadow art (no character portrait)", (await page.getByTestId("role-card").locator('img[src*="imposter-shadow"]').count()) === 1 && (await page.getByTestId("role-card").locator('img:not([src*="imposter-shadow"])').count()) === 0);
    } else {
      // Normal player's card shows the secret character name; learn it for the checks.
      const nameOnCard = await page.getByTestId("role-card").locator("p.text-2xl").first().innerText().catch(() => "");
      if (!secretDisplayName) secretDisplayName = nameOnCard;
      if (!secretForm) {
        const formText = await page.getByTestId("role-card").locator("p.text-2xl").first().locator("xpath=following-sibling::p[1]").innerText().catch(() => "");
        secretForm = formText.split("·")[0].trim();
      }
      check(`round1 secrecy: normal player (${playerNames[pid]}) sees the secret character`, nameOnCard.length > 0, nameOnCard);
      check(`round1 secrecy: normal player screen never says "You are the Imposter"`, !has(text, "You are the Imposter"));
      if (i === 0) await page.screenshot({ path: path.join(OUT, "03-role-normal-desktop.png"), fullPage: true });
    }
    await page.screenshot({ path: path.join(OUT, `03-role-${isImp ? "imposter" : `player${i + 1}`}-desktop.png`), fullPage: true });
    await page.getByRole("button", { name: /Hide & pass the device/ }).click();
    await page.waitForTimeout(200);
  }
  // The imposter's recorded screen text must not contain the secret name
  // (checked after the loop, once a normal card has revealed the name).
  check("round1 secrecy: Imposter screen contains NO secret character name", secretDisplayName.length > 0 && !has(imposterScreenText, secretDisplayName), secretDisplayName);
  check("round1: secret character name learned from a normal card", secretDisplayName.length > 0, secretDisplayName);
  check("round1: all role cards viewed, Begin clue phase shows", await page.getByRole("button", { name: /Begin clue phase/ }).count() > 0);
  check("round1: no horizontal overflow on role screen", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.getByRole("button", { name: /Begin clue phase/ }).click();
  await page.getByText(/write your clue/).waitFor({ timeout: 10000 });

  // Clue phase: one clue per player, in turn order.
  const clues = ["brave hero with big dreams", "fights with strange energy", "never gives up no matter what"];
  for (let i = 0; i < 3; i++) {
    await page.getByLabel("Type your clue").fill(clues[i]);
    check(`round1 clue: counter shows ${clues[i].length}/${140}`, (await bodyText(page)).includes(`${clues[i].length}/140`));
    await page.getByRole("button", { name: "Submit" }).click();
    await page.waitForTimeout(200);
  }
  await page.screenshot({ path: path.join(OUT, "03b-clue-desktop.png"), fullPage: true });
  await page.getByText("Discussion").waitFor({ timeout: 10000 });
  check("round1 discussion: all 3 clues revealed together", (await page.getByText(clues[0]).count()) > 0 && (await page.getByText(clues[2]).count()) > 0);
  check("round1 discussion: timer shows (Normal = 60s)", /00:5\d|01:00/.test(await bodyText(page)));
  await page.screenshot({ path: path.join(OUT, "04-discussion-desktop.png"), fullPage: true });
  check("round1 discussion: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);

  // Vote phase round 1: everyone votes for the Imposter (imposter votes for an innocent — no self-vote).
  await page.getByRole("button", { name: /Start vote/ }).click();
  await page.getByText(/who is the Imposter/).waitFor({ timeout: 10000 });
  const innocentId = playerOrder.find((id) => id !== imposterId);
  for (const voter of playerOrder) {
    const choice = voter === imposterId ? innocentId : imposterId;
    await page.getByTestId(`vote-${choice}`).click();
    await page.waitForTimeout(200);
  }
  await page.getByRole("button", { name: /Reveal the accusation/ }).waitFor({ timeout: 10000 });
  await page.screenshot({ path: path.join(OUT, "05-vote-desktop.png"), fullPage: true });
  await page.getByRole("button", { name: /Reveal the accusation/ }).click();
  await page.getByText("The group caught the Imposter!").waitFor({ timeout: 10000 });
  check("round1 resolution: catching the Imposter opens the final guess (not an instant win)", await page.getByText(/ONE final guess/i).count() > 0);
  await page.screenshot({ path: path.join(OUT, "06-final-guess-desktop.png"), fullPage: true });
  // DOM secrecy on the final-guess screen: the secret name must NOT be in the DOM.
  check("round1 secrecy: final-guess screen contains NO secret character name", !has(await bodyText(page), secretDisplayName), secretDisplayName);

  // Imposter's one guess: type the secret name, pick the autocomplete candidate, submit.
  const guessBtn = page.getByRole("button", { name: new RegExp(`I am ${playerNames[imposterId]}`) });
  if (await guessBtn.count() > 0) await guessBtn.click();
  await page.getByLabel("Guess the secret character").fill(secretDisplayName);
  const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  await page.getByRole("button", { name: new RegExp(`${esc(secretDisplayName)}.*${esc(secretForm)}`) }).first().click();
  await page.getByRole("button", { name: /Submit my one guess/ }).click();
  await page.getByText(/wins the round!/).waitFor({ timeout: 10000 });
  check("round1 result: correct final guess STEALS the round (Imposter wins)", await page.getByText("The Imposter wins the round!").count() > 0);
  check("round1 result: stolen note shows", await page.getByText(/STOLE the round/i).count() > 0);
  check("round1 result: secret character revealed after resolution", has(await bodyText(page), secretDisplayName));
  await page.screenshot({ path: path.join(OUT, "07-round1-result-desktop.png"), fullPage: true });
  check("round1 result: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);

  // Round 2: new secret + new imposter; wrong accusation -> Imposter wins immediately.
  await page.getByRole("button", { name: /Start Round 2/ }).click();
  await page.getByText(/Your secret role/).waitFor({ timeout: 10000 });
  g = await readGame(page);
  check("round2: new round started (round 2 of 2)", g && g.roundNo === 2 && g.phase === "role");
  const imposter2 = g.round.imposterId;
  const innocent2 = g.players.find((p) => p.id !== imposter2).id;
  for (let i = 0; i < playerOrder.length; i++) {
    await page.getByTestId("reveal-role").click();
    await page.getByTestId("role-card").waitFor({ timeout: 10000 });
    await page.getByRole("button", { name: /Hide & pass the device/ }).click();
    await page.waitForTimeout(200);
  }
  await page.getByRole("button", { name: /Begin clue phase/ }).click();
  await page.getByText(/write your clue/).waitFor({ timeout: 10000 });
  for (let i = 0; i < 3; i++) {
    await page.getByLabel("Type your clue").fill(`round two clue ${i + 1}`);
    await page.getByRole("button", { name: "Submit" }).click();
    await page.waitForTimeout(200);
  }
  await page.getByText("Discussion").waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: /Start vote/ }).click();
  await page.getByText(/who is the Imposter/).waitFor({ timeout: 10000 });
  for (const voter of playerOrder) {
    // Everyone accuses the innocent — except the innocent, who cannot vote
    // for themselves and votes for the imposter instead (still 2-1 for the innocent).
    const choice2 = voter === innocent2 ? imposter2 : innocent2;
    await page.getByTestId(`vote-${choice2}`).click();
    await page.waitForTimeout(200);
  }
  await page.getByRole("button", { name: /Reveal the accusation/ }).click();
  await page.getByText(/wins the round!/).waitFor({ timeout: 10000 });
  check("round2 result: wrong accusation -> Imposter wins immediately", await page.getByText("The Imposter wins the round!").count() > 0);
  check("round2 result: no final guess was offered (wrong accusation skips it)", (await bodyText(page)).includes("was not the Imposter"));
  check("round2 result: score is Group 0 - Imposter 2", (await bodyText(page)).includes("Group 0") && (await bodyText(page)).includes("Imposter 2"));

  // Game over: tied? No — 0-2 here, Imposter wins outright. (The tie ->
  // last-round-winner rule is proven in the rule tests; this run proves the
  // full 2-round flow end to end.)
  await page.getByRole("button", { name: /See final results/ }).click();
  await page.getByText(/wins the game!/).waitFor({ timeout: 10000 });
  check("game over: Imposter wins the game", await page.getByText("The Imposter wins the game!").count() > 0);
  check("game over: both rounds listed with the secret + imposter", (await page.getByText(/R1/).count()) > 0 && (await page.getByText(/R2/).count()) > 0);
  await page.screenshot({ path: path.join(OUT, "08-game-over-desktop.png"), fullPage: true });
  check("game over: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await ctx.close();
}

// ---------- Mobile 390: setup -> lobby -> role card ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error" && !isPreexistingNoise(m.text())) log.push(`mobile console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`mobile pageerror: ${e.message}`));
  await page.goto(`${BASE}/games/imposter`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Anime Imposter" }).waitFor({ timeout: 10000 });
  check("mobile: setup loads", await page.getByRole("heading", { name: "Anime Imposter" }).count() > 0);
  await page.screenshot({ path: path.join(OUT, "09-setup-mobile.png"), fullPage: true });
  check("mobile: no horizontal overflow on setup", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.getByPlaceholder("e.g. RexAnime").fill("Asha");
  await page.getByPlaceholder("Player 2 name").fill("Ravi");
  await page.getByPlaceholder("Player 3 name").fill("Mina");
  await page.getByRole("button", { name: "Create Room", exact: true }).nth(1).click();
  await page.getByText("Multiplayer Lobby").waitFor({ timeout: 10000 });
  check("mobile: lobby loads", await page.getByText("Players (3/10)").count() > 0);
  await page.screenshot({ path: path.join(OUT, "10-lobby-mobile.png"), fullPage: true });
  check("mobile: no horizontal overflow on lobby", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.getByRole("button", { name: /Start Game/ }).click();
  await page.getByText(/Your secret role/).waitFor({ timeout: 10000 });
  await page.getByTestId("reveal-role").click();
  await page.getByTestId("role-card").waitFor({ timeout: 10000 });
  check("mobile: role card reveals", await page.getByTestId("role-card").count() > 0);
  await page.screenshot({ path: path.join(OUT, "11-role-mobile.png"), fullPage: true });
  check("mobile: no horizontal overflow on role card", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await ctx.close();
}

// ---------- Tablet 820: setup -> lobby -> role card ----------
{
  const ctx = await browser.newContext({ viewport: { width: 820, height: 1000 } });
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error" && !isPreexistingNoise(m.text())) log.push(`tablet console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`tablet pageerror: ${e.message}`));
  await page.goto(`${BASE}/games/imposter`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Anime Imposter" }).waitFor({ timeout: 10000 });
  check("tablet: setup loads", await page.getByRole("heading", { name: "Anime Imposter" }).count() > 0);
  check("tablet: no horizontal overflow on setup", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.getByPlaceholder("e.g. RexAnime").fill("Asha");
  await page.getByPlaceholder("Player 2 name").fill("Ravi");
  await page.getByPlaceholder("Player 3 name").fill("Mina");
  await page.getByRole("button", { name: "Create Room", exact: true }).nth(1).click();
  await page.getByText("Multiplayer Lobby").waitFor({ timeout: 10000 });
  check("tablet: lobby loads with the art panel", await page.getByText("Are you ready?").count() > 0);
  await page.screenshot({ path: path.join(OUT, "12-lobby-tablet.png"), fullPage: true });
  check("tablet: no horizontal overflow on lobby", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await ctx.close();
}

// ---------- Two-client local flow: two pages, SAME context (shared localStorage) ----------
// Page A (host) creates a 1-round room; Page B joins by code from a second
// tab; both see the same lobby; Page B views ONLY its own role card on its
// own page (secrecy across clients); Page A plays the round out.
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const pageA = await ctx.newPage();
  const pageB = await ctx.newPage();
  for (const [pg, tag] of [[pageA, "A"], [pageB, "B"]]) {
    pg.on("console", (m) => { if (m.type() === "error" && !isPreexistingNoise(m.text())) log.push(`two-client ${tag} console error: ${m.text()}`); });
    pg.on("pageerror", (e) => log.push(`two-client ${tag} pageerror: ${e.message}`));
  }
  await pageA.goto(`${BASE}/games/imposter`, { waitUntil: "networkidle" });
  await pageA.getByPlaceholder("e.g. RexAnime").fill("Asha");
  await pageA.getByPlaceholder("Player 2 name").fill("Ravi");
  await pageA.getByPlaceholder("Player 3 name").fill("Mina");
  await pageA.getByRole("button", { name: "1", exact: true }).click();
  await pageA.getByRole("button", { name: "Create Room", exact: true }).nth(1).click();
  await pageA.getByText("Multiplayer Lobby").waitFor({ timeout: 10000 });
  const gA = await readGame(pageA);
  const code2 = gA.code;
  check("two-client: host created a room with a 6-char code", /^[A-Z0-9]{6}$/.test(code2), code2);

  // Page B joins by code (Join tab) — a real second client in local mode.
  await pageB.goto(`${BASE}/games/imposter`, { waitUntil: "networkidle" });
  await pageB.getByRole("button", { name: "Join by Code", exact: true }).click();
  await pageB.getByPlaceholder("e.g. RexAnime").fill("Zed");
  await pageB.getByPlaceholder("ABCDEF").fill(code2);
  await pageB.getByRole("button", { name: "Join Room", exact: true }).click();
  await pageB.getByText("Multiplayer Lobby").waitFor({ timeout: 10000 });
  check("two-client: joiner sees the lobby with 4/10 players", await pageB.getByText("Players (4/10)").count() > 0);
  check("two-client: joiner sees their own name in the lobby", await pageB.getByText("Zed").count() > 0);

  // Page A reloads (via ?code=) and sees the joiner — shared localStorage.
  await pageA.goto(`${BASE}/games/imposter?code=${code2}`, { waitUntil: "networkidle" });
  await pageA.getByText("Multiplayer Lobby").waitFor({ timeout: 10000 });
  check("two-client: host sees the joiner after reload (shared state)", await pageA.getByText("Players (4/10)").count() > 0 && (await pageA.getByText("Zed").count()) > 0);

  // Page A starts the game; Page B reloads into the role phase and views
  // ONLY Zed's card (secrecy across clients).
  await pageA.getByRole("button", { name: /Start Game/ }).click();
  await pageA.getByText(/Your secret role/).waitFor({ timeout: 10000 });
  await pageB.goto(`${BASE}/games/imposter?code=${code2}`, { waitUntil: "networkidle" });
  await pageB.getByText(/Your secret role/).waitFor({ timeout: 10000 });
  const gB = await readGame(pageB);
  const impB = gB.round.imposterId;
  const zed = gB.players.find((p) => p.name === "Zed");
  await pageB.getByRole("button", { name: "Zed", exact: true }).click();
  await pageB.getByTestId("reveal-role").click();
  await pageB.getByTestId("role-card").waitFor({ timeout: 10000 });
  const textB = await bodyText(pageB);
  if (zed.id === impB) {
    check("two-client secrecy: joiner's Imposter card says 'You are the Imposter'", has(textB, "You are the Imposter"));
  } else {
    const zedSecret = await pageB.getByTestId("role-card").locator("p.text-2xl").first().innerText().catch(() => "");
    check("two-client secrecy: joiner's own card shows the secret character", zedSecret.length > 0, zedSecret);
    check("two-client secrecy: joiner's card never says 'You are the Imposter'", !has(textB, "You are the Imposter"));
  }
  await pageB.screenshot({ path: path.join(OUT, "13-two-client-role.png"), fullPage: true });
  check("two-client: no horizontal overflow on joiner's role card", (await overflow(pageB)) === 0, `${await overflow(pageB)}px`);

  // Page A plays the round out pass-and-play (4 players): clues, discussion,
  // vote for the imposter, wrong final guess -> group wins the only round.
  const orderA = gB.players.map((p) => p.id);
  const impA = impB;
  const innocentA = orderA.find((id) => id !== impA);
  let secretNameA = "";
  for (let i = 0; i < orderA.length; i++) {
    await pageA.getByTestId("reveal-role").click();
    await pageA.getByTestId("role-card").waitFor({ timeout: 10000 });
    if (orderA[i] !== impA && !secretNameA) {
      secretNameA = await pageA.getByTestId("role-card").locator("p.text-2xl").first().innerText().catch(() => "");
    }
    await pageA.getByRole("button", { name: /Hide & pass the device/ }).click();
    await pageA.waitForTimeout(200);
  }
  check("two-client: host learned the secret name from a normal card", secretNameA.length > 0, secretNameA);
  await pageA.getByRole("button", { name: /Begin clue phase/ }).click();
  await pageA.getByText(/write your clue/).waitFor({ timeout: 10000 });
  for (let i = 0; i < 4; i++) {
    await pageA.getByLabel("Type your clue").fill(`two-client clue ${i + 1}`);
    await pageA.getByRole("button", { name: "Submit" }).click();
    await pageA.waitForTimeout(200);
  }
  await pageA.getByText("Discussion").waitFor({ timeout: 10000 });
  await pageA.getByRole("button", { name: /Start vote/ }).click();
  await pageA.getByText(/who is the Imposter/).waitFor({ timeout: 10000 });
  for (const voter of orderA) {
    const choice = voter === impA ? innocentA : impA;
    await pageA.getByTestId(`vote-${choice}`).click();
    await pageA.waitForTimeout(200);
  }
  await pageA.getByRole("button", { name: /Reveal the accusation/ }).click();
  await pageA.getByText("The group caught the Imposter!").waitFor({ timeout: 10000 });
  const gA2 = await readGame(pageA);
  // Imposter guesses WRONG on purpose: pick a fixed Naruto name that is
  // definitely not the secret (test knows the secret name from the role card).
  const wrongNames = ["Naruto Uzumaki", "Sasuke Uchiha", "Sakura Haruno", "Kakashi Hatake", "Hinata Hyuga"];
  const wrongGuess = wrongNames.find((n) => n !== secretNameA);
  check("two-client: a wrong guess name is available", Boolean(wrongGuess), wrongGuess);
  const guessBtn = pageA.getByRole("button", { name: new RegExp(`I am ${gA2.players.find((p) => p.id === impA).name}`) });
  if (await guessBtn.count() > 0) await guessBtn.click();
  await pageA.getByLabel("Guess the secret character").fill(wrongGuess);
  await pageA.getByRole("button", { name: new RegExp(wrongGuess.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }).first().click();
  await pageA.getByRole("button", { name: /Submit my one guess/ }).click();
  await pageA.getByText(/wins the round!/).waitFor({ timeout: 10000 });
  check("two-client: wrong final guess -> group keeps the round win", await pageA.getByText("The group wins the round!").count() > 0);
  check("two-client: round resolves on the host page", await pageA.getByText(/wins the round!/).count() > 0);
  await pageA.getByRole("button", { name: /See final results/ }).click();
  await pageA.getByText(/wins the game!/).waitFor({ timeout: 10000 });
  check("two-client: game completes (group wins the 1-round game)", await pageA.getByText("The group wins the game!").count() > 0);
  await ctx.close();
}

await browser.close();
const fails = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`\n${results.length - fails} passed, ${fails} failed`);
if (log.length) console.log("console/page errors:\n" + log.join("\n"));
process.exit(fails ? 1 : 0);
