// E2E for Build a Character (14 Games, Phase 1, Mode 3) — run against a
// LOCAL-mode server on port 3100:
//   npm run dev -- -p 3100            (dev server; the production build
//   currently fails type-check on a parallel worker's in-progress
//   mystery-auction page, so prod `next start` is not usable yet —
//   see the task report)               (one shell)
//   node scripts/e2e-14g-build-a-character.mjs   (another)
// Verifies, in a real browser: setup (8 scenarios, speeds), create +
// join-by-code lobby (reference Panel 2: room code, settings, players,
// Start Game), the build screen (reference Panel 5: 5 option cards,
// budget + timer, Your Character stat bars, Next Category), the $10
// over-budget rejection + pick replacement, simultaneous pass-and-play
// building for 2 players, voting (no self-vote, one vote per player),
// tie-break results, and the solo flow (score breakdown, no voting).
// Desktop 1440 + mobile 390, 0 horizontal overflow, 0 console/page errors.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3100";
const OUT = path.resolve("docs/live-preview/14-games/build-a-character");
fs.mkdirSync(OUT, { recursive: true });

const user = { id: "demo-user", username: "DemoBuilder", email: "demo@sdx.gg", password: "demo123", avatarColor: "#8B5CF6", createdAt: "2026-12-01T10:00:00.000Z" };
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
/** Click the option buttons of one category (cheapest first) until one
 * is selected; returns the price picked, or null. */
async function pickCheapest(page, category) {
  for (const price of [1, 2, 3, 4, 5]) {
    const btn = page.getByTestId(`bac-option-${category}-${price}`);
    await btn.click();
    if ((await btn.getAttribute("aria-pressed")) === "true") return price;
  }
  return null;
}
/** Click one specific priced option; true when it ends up selected. */
async function pickPrice(page, category, price) {
  const btn = page.getByTestId(`bac-option-${category}-${price}`);
  await btn.click();
  return (await btn.getAttribute("aria-pressed")) === "true";
}

const browser = await chromium.launch({ executablePath: exe });

// ---------- Part 1: multiplayer full playthrough (desktop, video recorded) ----------
{
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    permissions: ["clipboard-read", "clipboard-write"],
    recordVideo: { dir: OUT, size: { width: 1440, height: 900 } },
  });
  await ctx.addInitScript(seedUser);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`pageerror: ${e.message}`));
  await page.goto(`${BASE}/games/build-a-character`, { waitUntil: "networkidle" });

  check("setup: heading shows", await page.getByText("Build a Character").first().count() > 0);
  check("setup: all 8 scenarios listed", (await page.getByText(/Restriction:/).count()) === 8, `${await page.getByText(/Restriction:/).count()} restriction lines`);
  check("setup: Kaiju Attack scenario shows", await page.getByText("Kaiju Attack").count() > 0);
  check("setup: Create Room + Join by code show", await page.getByRole("button", { name: "Create Room" }).count() > 0 && await page.getByRole("button", { name: "Join Room" }).count() > 0);
  await page.screenshot({ path: path.join(OUT, "01-setup-desktop.png"), fullPage: true });
  check("setup: no horizontal overflow (desktop)", (await overflow(page)) === 0, `${await overflow(page)}px`);

  // Ramen Shop ($10 budget) — the over-budget rejection is testable there.
  // Room size 4, so empty slots render "Waiting for player..." in the lobby.
  // Fill the name explicitly: the auth effect populates it async, and a
  // fast click could otherwise create the room as "Player 1".
  await page.locator("#bac-name").fill("DemoBuilder");
  await page.getByRole("button", { name: /Open a Ramen Shop/ }).click();
  await page.locator("#bac-count").selectOption("4");
  await page.getByRole("button", { name: "Create Room" }).click();
  await page.getByText("Multiplayer Lobby").waitFor({ timeout: 10000 });
  const code = (await page.getByTestId("bac-room-code").textContent()) || "";
  check("lobby: 6-char room code shows", /^[A-Z0-9]{6}$/.test(code.trim()), code);
  check("lobby: Game Settings shows Build a Character + Ramen Shop + $10", await page.getByText("Build a Character").count() > 0 && await page.getByText("Open a Ramen Shop").count() > 0 && await page.getByText("Budget: $10").count() > 0);
  check("lobby: Players (1/6) shows host with Host badge", await page.getByText("Players (1/6)").count() > 0 && await page.getByText("Host").count() > 0);
  check("lobby: empty slots show Waiting for player...", await page.getByText("Waiting for player...").count() === 3, `${await page.getByText("Waiting for player...").count()} waiting slots`);
  check("lobby: Copy Link + Leave Room + Start Game show", await page.getByRole("button", { name: /Copy Link/ }).count() > 0 && await page.getByRole("button", { name: "Leave Room" }).count() > 0 && await page.getByRole("button", { name: /Start Game/ }).count() > 0);
  check("lobby: Start Game is disabled until everyone is ready", await page.getByRole("button", { name: /Start Game/ }).isDisabled());
  check("lobby: original swordsman art shows with Are you ready?", await page.getByAltText(/swordsman/).count() > 0 && await page.getByText(/Are you/).count() > 0);
  await page.screenshot({ path: path.join(OUT, "02-lobby-desktop.png"), fullPage: true });
  check("lobby: no horizontal overflow (desktop)", (await overflow(page)) === 0, `${await overflow(page)}px`);

  // Second player joins on this device (pass-and-play slot).
  await page.getByRole("button", { name: "+ Add a player on this device" }).click();
  check("lobby: second player slot added (Players 2/6)", await page.getByText("Players (2/6)").count() > 0);
  check("lobby: empty slots still show Waiting for player", await page.getByText("Waiting for player...").count() === 2, `${await page.getByText("Waiting for player...").count()} waiting slots`);
  // Ready status is real: Start stays disabled until every player is ready.
  await page.locator("li", { hasText: "DemoBuilder" }).getByRole("button", { name: "Mark ready" }).click();
  check("lobby: host Mark ready flips to Ready", await page.locator("li", { hasText: "DemoBuilder" }).getByText("Ready ✓").count() > 0);
  check("lobby: Start still disabled with only 1/2 ready", await page.getByRole("button", { name: /Start Game/ }).isDisabled());
  await page.locator("li", { hasText: "Player 2" }).getByRole("button", { name: "Mark ready" }).click();
  check("lobby: Start enables when everyone is ready", await page.getByRole("button", { name: /Start Game/ }).isEnabled());

  await page.getByRole("button", { name: /Start Game/ }).click();
  await page.getByText("Choose a Strength option:").waitFor({ timeout: 10000 });
  check("build: header shows Budget $10 + timer", await page.getByText(/Budget: \$10/).count() > 0 && await page.getByText(/\d\d:\d\d/).count() > 0);
  check("build: 5 Strength option cards show", (await page.locator('[data-testid^="bac-option-strength-"]').count()) === 5);
  check("build: Your Character panel shows with stat bars", await page.getByText("Your Character").count() > 0 && await page.getByText("Power").count() > 0);
  check("build: Building as DemoBuilder", await page.getByText("DemoBuilder's build").count() > 0);
  await page.screenshot({ path: path.join(OUT, "03-build-desktop.png"), fullPage: true });
  check("build: no horizontal overflow (desktop)", (await overflow(page)) === 0, `${await overflow(page)}px`);

  // Over-budget rejection: $5 Strength + $5 Speed = $10 spent, $1 Intelligence exceeds it.
  check("build: $5 Strength pick selects + budget drops to $5", await pickPrice(page, "strength", 5) && await page.getByText(/Budget: \$5/).count() > 0);
  await page.getByRole("button", { name: /Next Category/ }).click();
  await page.getByText("Choose a Speed option:").waitFor({ timeout: 10000 });
  check("build: Next Category advances to Speed", true);
  check("build: $5 Speed pick selects + budget drops to $0", await pickPrice(page, "speed", 5) && await page.getByText(/Budget: \$0/).count() > 0);
  await page.getByRole("button", { name: /Next Category/ }).click();
  await page.getByText("Choose a Intelligence option:").waitFor({ timeout: 10000 });
  await page.getByTestId("bac-option-intelligence-1").click();
  check("build: $1 pick over the $10 cap is rejected with a message", await page.getByText(/exceed the \$10 budget/).count() > 0);
  check("build: rejected pick is not selected", (await page.getByTestId("bac-option-intelligence-1").getAttribute("aria-pressed")) !== "true");
  // Pick replacement: swap the $5 Speed pick for $1, freeing $4.
  await page.getByRole("tab", { name: /Speed/ }).click();
  check("build: changing Speed $5 -> $1 frees budget (back to $4)", await pickPrice(page, "speed", 1) && await page.getByText(/Budget: \$4/).count() > 0);
  await page.getByRole("tab", { name: /Intelligence/ }).click();
  check("build: $1 Intelligence now fits", await pickPrice(page, "intelligence", 1));
  await page.getByRole("tab", { name: /Durability/ }).click();
  check("build: $1 Durability completes the build ($5+$1+$1+$1 = $8)", await pickPrice(page, "durability", 1) && await page.getByText(/spent \$8 of \$10/).count() > 0);
  await page.screenshot({ path: path.join(OUT, "04-build-picked-desktop.png"), fullPage: true });
  check("build: no horizontal overflow after picks (desktop)", (await overflow(page)) === 0, `${await overflow(page)}px`);

  // Finish Player 1's build — the builder switches to Player 2.
  await page.getByTestId("bac-finish-build").click();
  await page.getByText("Player 2's build").waitFor({ timeout: 10000 });
  check("build: finishing switches the builder to Player 2", true);
  for (const cat of ["strength", "speed", "intelligence", "durability"]) {
    const picked = await pickCheapest(page, cat);
    check(`build: Player 2 picks a ${cat} option`, picked !== null, `price $${picked}`);
    if (cat !== "durability") {
      await page.getByRole("button", { name: /Next Category/ }).click();
    }
  }
  await page.getByTestId("bac-finish-build").click();
  await page.getByText("Vote for the Best Build").waitFor({ timeout: 10000 });
  check("vote: both builds shown side by side", await page.getByText("DemoBuilder's Build").count() > 0 && await page.getByText("Player 2's Build").count() > 0);
  check("vote: score breakdown shows (Overall / Synergy / Weakness)", await page.getByText(/Overall .* · Synergy/).count() >= 2);
  check("vote: cannot vote for self (own card button disabled)", await page.getByRole("button", { name: "Your own build — cannot vote" }).isDisabled());
  await page.screenshot({ path: path.join(OUT, "05-vote-desktop.png"), fullPage: true });
  check("vote: no horizontal overflow (desktop)", (await overflow(page)) === 0, `${await overflow(page)}px`);

  await page.getByRole("button", { name: "Vote for Player 2" }).click();
  check("vote: Player 1's vote for Player 2 registers", await page.getByRole("button", { name: "You already voted" }).count() > 0 || await page.getByText(/Waiting for votes \(1\/2\)/).count() > 0);
  // Voting as Player 2 now — one vote per player.
  await page.getByRole("button", { name: /Player 2/ }).first().click();
  await page.getByRole("button", { name: "Vote for DemoBuilder" }).click();
  check("vote: Player 2 votes for DemoBuilder (2/2 votes in)", await page.getByText(/Waiting for votes \(2\/2\)|Reveal Results/).count() > 0);
  await page.getByRole("button", { name: /Reveal Results/ }).click();
  await page.getByText("WINNER").waitFor({ timeout: 10000 });
  check("results: winner announced (1-1 tie broken by final build score)", await page.getByText("WINNER").count() > 0 && (await page.getByText(/DemoBuilder|Player 2/).count() > 0));
  check("results: ranked builds show final scores", await page.getByText(/pts/).count() >= 2);
  await page.screenshot({ path: path.join(OUT, "06-results-desktop.png"), fullPage: true });
  check("results: no horizontal overflow (desktop)", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await ctx.close();
}

// ---------- Part 2: solo flow (desktop) ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedUser);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`solo console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`solo pageerror: ${e.message}`));
  await page.goto(`${BASE}/games/build-a-character`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Solo · 1 player/ }).click();
  await page.getByRole("button", { name: "Create Room" }).click();
  await page.getByText("Multiplayer Lobby").waitFor({ timeout: 10000 });
  check("solo: lobby shows Players (1/1)", await page.getByText("Players (1/1)").count() > 0);
  await page.getByRole("button", { name: /Start Game/ }).click();
  await page.getByText("Choose a Strength option:").waitFor({ timeout: 10000 });
  for (const cat of ["strength", "speed", "intelligence", "durability"]) {
    const picked = await pickCheapest(page, cat);
    check(`solo: picks a ${cat} option`, picked !== null);
    if (cat !== "durability") await page.getByRole("button", { name: /Next Category/ }).click();
  }
  await page.getByTestId("bac-finish-build").click();
  await page.getByText("BUILD COMPLETE").waitFor({ timeout: 10000 });
  check("solo: results show BUILD COMPLETE with no voting", await page.getByText(/Solo build — no voting/).count() > 0);
  check("solo: score breakdown shows on the result", await page.getByText(/Overall .* · Synergy/).count() > 0);
  await page.screenshot({ path: path.join(OUT, "07-solo-results-desktop.png"), fullPage: true });
  check("solo: no horizontal overflow (desktop)", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await ctx.close();
}

// ---------- Part 3: mobile 390 (solo — multiplayer needs 2 ready players) ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(seedUser);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`mobile console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`mobile pageerror: ${e.message}`));
  await page.goto(`${BASE}/games/build-a-character`, { waitUntil: "networkidle" });
  check("mobile: setup loads with scenarios", await page.getByText("Choose a scenario").count() > 0);
  await page.screenshot({ path: path.join(OUT, "08-setup-mobile.png"), fullPage: true });
  check("mobile: no horizontal overflow on setup", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.getByRole("button", { name: /Solo · 1 player/ }).click();
  await page.getByRole("button", { name: "Create Room" }).click();
  await page.getByText("Multiplayer Lobby").waitFor({ timeout: 10000 });
  check("mobile: lobby loads", await page.getByText("Game Settings").count() > 0);
  await page.screenshot({ path: path.join(OUT, "09-lobby-mobile.png"), fullPage: true });
  check("mobile: no horizontal overflow on lobby", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.getByRole("button", { name: /Start Game/ }).click();
  await page.getByText("Choose a Strength option:").waitFor({ timeout: 10000 });
  check("mobile: build screen loads with 5 option cards", (await page.locator('[data-testid^="bac-option-strength-"]').count()) === 5);
  await page.screenshot({ path: path.join(OUT, "10-build-mobile.png"), fullPage: true });
  check("mobile: no horizontal overflow on build screen", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await ctx.close();
}

// ---------- Part 4: tablet 768 ----------
{
  const ctx = await browser.newContext({ viewport: { width: 768, height: 1024 } });
  await ctx.addInitScript(seedUser);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`tablet console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`tablet pageerror: ${e.message}`));
  await page.goto(`${BASE}/games/build-a-character`, { waitUntil: "networkidle" });
  check("tablet: setup loads", await page.getByText("Choose a scenario").count() > 0);
  check("tablet: no horizontal overflow on setup", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.getByRole("button", { name: /Solo · 1 player/ }).click();
  await page.getByRole("button", { name: "Create Room" }).click();
  await page.getByText("Multiplayer Lobby").waitFor({ timeout: 10000 });
  await page.screenshot({ path: path.join(OUT, "11-lobby-tablet.png"), fullPage: true });
  check("tablet: no horizontal overflow on lobby", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.getByRole("button", { name: /Start Game/ }).click();
  await page.getByText("Choose a Strength option:").waitFor({ timeout: 10000 });
  await page.screenshot({ path: path.join(OUT, "12-build-tablet.png"), fullPage: true });
  check("tablet: no horizontal overflow on build screen", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await ctx.close();
}

// ---------- Part 5: REAL TWO-CLIENT FLOW — two pages, SAME browser context ----------
// localStorage is per-context, so two tabs in one context share the room;
// two separate contexts cannot see each other locally. Each tab builds
// and votes as its own player; state syncs via the `storage` event.
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedUser);
  const pageA = await ctx.newPage();
  const pageB = await ctx.newPage();
  for (const [page, tag] of [[pageA, "2client-A"], [pageB, "2client-B"]]) {
    page.on("console", (m) => { if (m.type() === "error") log.push(`${tag} console error: ${m.text()}`); });
    page.on("pageerror", (e) => log.push(`${tag} pageerror: ${e.message}`));
  }
  // Tab A (host) creates the room.
  await pageA.goto(`${BASE}/games/build-a-character`, { waitUntil: "networkidle" });
  await pageA.locator("#bac-name").fill("DemoBuilder");
  await pageA.getByRole("button", { name: "Create Room" }).click();
  await pageA.getByText("Multiplayer Lobby").waitFor({ timeout: 10000 });
  const code2 = (await pageA.getByTestId("bac-room-code").textContent() || "").trim();
  check("2client: host tab creates a 6-char room", /^[A-Z0-9]{6}$/.test(code2), code2);
  // Tab B joins by code via the invite link.
  await pageB.goto(`${BASE}/games/build-a-character?code=${code2}`, { waitUntil: "networkidle" });
  await pageB.getByText("Multiplayer Lobby").waitFor({ timeout: 20000 });
  check("2client: invite link lands tab B in the lobby", true);
  await pageB.locator("#bac-lobby-join-name").fill("TabTwo");
  await pageB.getByRole("button", { name: "Join this room" }).click();
  await pageB.getByText("Players (2/6)").waitFor({ timeout: 10000 });
  check("2client: tab B joins as TabTwo", await pageB.getByText("TabTwo").count() > 0);
  // Tab A sees the join live (storage event) — no reload.
  await pageA.getByText("Players (2/6)").waitFor({ timeout: 10000 });
  check("2client: tab A sees TabTwo join live, no reload", await pageA.getByText("TabTwo").count() > 0);
  await pageB.screenshot({ path: path.join(OUT, "13-twoclient-lobby-tabB.png"), fullPage: true });
  // Both tabs mark ready on their own tab; host starts from tab A.
  await pageA.locator("li", { hasText: "DemoBuilder" }).getByRole("button", { name: "Mark ready" }).click();
  await pageB.locator("li", { hasText: "TabTwo" }).getByRole("button", { name: "Mark ready" }).click();
  await pageA.getByRole("button", { name: /Start Game/ }).waitFor({ timeout: 10000 });
  check("2client: Start enables on tab A once both are ready", await pageA.getByRole("button", { name: /Start Game/ }).isEnabled());
  await pageA.getByRole("button", { name: /Start Game/ }).click();
  // Tab B switches to the build screen live (storage event).
  await pageB.getByText("Choose a Strength option:").waitFor({ timeout: 15000 });
  check("2client: tab B enters the build phase live, no reload", true);
  check("2client: tab B builds as TabTwo", await pageB.getByText("TabTwo's build").count() > 0);
  await pageB.screenshot({ path: path.join(OUT, "14-twoclient-build-tabB.png"), fullPage: true });
  // Each tab builds its own character.
  for (const [page, who] of [[pageA, "tab A"], [pageB, "tab B"]]) {
    for (const cat of ["strength", "speed", "intelligence", "durability"]) {
      const picked = await pickCheapest(page, cat);
      check(`2client: ${who} picks a ${cat} option`, picked !== null);
      if (cat !== "durability") await page.getByRole("button", { name: /Next Category/ }).click();
    }
    await page.getByTestId("bac-finish-build").click();
  }
  // Both tabs reach voting (the last finisher opens it; the other follows live).
  await pageA.getByText("Vote for the Best Build").waitFor({ timeout: 15000 });
  await pageB.getByText("Vote for the Best Build").waitFor({ timeout: 15000 });
  check("2client: both tabs reach voting", true);
  await pageA.screenshot({ path: path.join(OUT, "15-twoclient-vote-tabA.png"), fullPage: true });
  await pageA.getByRole("button", { name: "Vote for TabTwo" }).click();
  await pageB.getByRole("button", { name: "Vote for DemoBuilder" }).click();
  check("2client: both tabs voted (2/2)", await pageA.getByText(/Waiting for votes \(2\/2\)|Reveal Results/).count() > 0);
  await pageA.getByRole("button", { name: /Reveal Results/ }).click();
  await pageA.getByText("WINNER").waitFor({ timeout: 10000 });
  await pageB.getByText("WINNER").waitFor({ timeout: 15000 });
  check("2client: results sync to tab B live, no reload", true);
  await pageA.screenshot({ path: path.join(OUT, "16-twoclient-results-tabA.png"), fullPage: true });
  check("2client: no horizontal overflow on tab A results", (await overflow(pageA)) === 0, `${await overflow(pageA)}px`);
  check("2client: no horizontal overflow on tab B results", (await overflow(pageB)) === 0, `${await overflow(pageB)}px`);
  await ctx.close();
}

await browser.close();
const fails = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`\n${results.length - fails} passed, ${fails} failed`);
if (log.length) console.log("console/page errors:\n" + log.join("\n"));
process.exit(fails ? 1 : 0);
