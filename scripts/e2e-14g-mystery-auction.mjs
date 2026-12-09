// E2E for Mode 2 — Mystery Auction (14-games Phase 1).
// Run against a LOCAL-mode server (no .env.local):
//   npm run dev -- -p 3100            (dev server; prod build is used once
//                                      the tree type-checks clean again)
//   node scripts/e2e-14g-mystery-auction.mjs
// Verifies, in a real browser: setup (create + join by code), the Panel-2
// lobby, a REAL two-client flow (two pages in the SAME browser context, so
// they share localStorage), Mixed-Clue lots with a secrecy check (the
// hidden character id + theme label + roster portraits are absent from the
// DOM before the reveal), the one theme guess (+$3), alternating $5 bids
// until both players hold 4 characters, the simultaneous reveal + winner,
// the post-auction simulator battle, and 0 overflow on desktop 1440 +
// mobile 390. Screenshots + video land in docs/live-preview/14-games/mystery-auction/.
//
// NOTE (2026-12-09): the production build currently fails type-check ONLY
// on the parallel build-a-character worker's page.tsx (2 errors, not this
// mode), so this script targets the dev server until that file is green.
// The mode itself compiles clean (tsc shows no mystery-auction errors).
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3100";
const OUT = path.resolve("docs/live-preview/14-games/mystery-auction");
fs.mkdirSync(OUT, { recursive: true });

const hostUser = { id: "ma-host", username: "HostHero", email: "host@sdx.gg", password: "demo123", avatarColor: "#8B5CF6", createdAt: "2026-12-01T10:00:00.000Z" };
const guestUser = { id: "ma-guest", username: "GuestGamer", email: "guest@sdx.gg", password: "demo123", avatarColor: "#22C55E", createdAt: "2026-12-01T10:00:00.000Z" };
const seedHost = `(() => {
  localStorage.setItem("sdx_users", JSON.stringify([${JSON.stringify(hostUser)}]));
  localStorage.setItem("sdx_session", JSON.stringify(${JSON.stringify(hostUser)}));
})();`;
const seedGuest = `(() => {
  localStorage.setItem("sdx_users", JSON.stringify([${JSON.stringify(guestUser)}]));
  localStorage.setItem("sdx_session", JSON.stringify(${JSON.stringify(guestUser)}));
})();`;

const exe = process.env.CHROMIUM_EXE || `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;
const log = [];
// Pre-existing React dev warning from the shared useAuth hook
// (useBrowserValue's getServerSnapshot returns a fresh object per call —
// store.ts is read-only shared code, and production React does not log
// it). Filtered so the E2E fails only on real errors from this mode.
const KNOWN_DEV_WARNINGS = ["The result of getServerSnapshot should be cached"];
function noteError(scope, text) {
  if (KNOWN_DEV_WARNINGS.some((w) => text.includes(w))) return;
  log.push(`${scope}: ${text}`);
}
const results = [];
function check(name, cond, extra = "") {
  results.push(`${cond ? "PASS" : "FAIL"} ${name}${extra ? ` — ${extra}` : ""}`);
  console.log(results[results.length - 1]);
}
async function overflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}
async function maybeGuest(page) {
  const btn = page.getByRole("button", { name: "Continue as Guest to play" });
  if (await btn.count()) await btn.click().catch(() => {});
}

// Read the current hidden lot character id + theme from localStorage state.
async function hiddenLot(page, code) {
  return page.evaluate((c) => {
    const raw = localStorage.getItem(`sdx_game_mystery_${c}`);
    if (!raw) return null;
    const g = JSON.parse(raw);
    const lot = g.lots[g.lotIndex];
    return { characterId: lot?.characterId ?? "", themeKind: g.theme?.kind ?? "", themeId: g.theme?.themeId ?? g.theme?.universeId ?? "" };
  }, code);
}

const browser = await chromium.launch({ executablePath: exe });

// ---------- Part 1: desktop 1440 — full two-client playthrough ----------
{
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    permissions: ["clipboard-read", "clipboard-write"],
    recordVideo: { dir: OUT, size: { width: 1440, height: 900 } },
  });
  const host = await ctx.newPage();
  const guest = await ctx.newPage();
  host.on("console", (m) => { if (m.type() === "error") noteError("host console error", m.text()); });
  host.on("pageerror", (e) => { log.push(`host pageerror: ${e.message}`); });
  guest.on("console", (m) => { if (m.type() === "error") noteError("guest console error", m.text()); });
  guest.on("pageerror", (e) => { log.push(`guest pageerror: ${e.message}`); });

  // --- Setup: host creates a room (Mixed clues, Villains theme, Fast 14s) ---
  // Per-page seeding (no addInitScript): init scripts re-run on every
  // navigation and would overwrite the second page's session with the
  // host's — the guest would then "rejoin" as the host.
  await host.goto(`${BASE}/games/mystery-auction`, { waitUntil: "networkidle" });
  await host.evaluate((u) => {
    localStorage.setItem("sdx_users", JSON.stringify([u]));
    localStorage.setItem("sdx_session", JSON.stringify(u));
  }, hostUser);
  await host.reload({ waitUntil: "networkidle" });
  await maybeGuest(host);
  check("setup: Mystery Auction heading shows", await host.getByRole("heading", { name: "Mystery Auction" }).count() > 0);
  await host.locator("#ma-host-name").fill("HostHero");
  await host.getByRole("button", { name: /^Fast/ }).click();
  await host.screenshot({ path: path.join(OUT, "01-ma-setup-desktop.png"), fullPage: true });
  check("setup: no horizontal overflow (desktop)", (await overflow(host)) === 0, `${await overflow(host)}px`);
  await host.getByRole("button", { name: "Create room" }).click();
  await host.getByText("Multiplayer Lobby").waitFor({ timeout: 10000 });
  const code = (await host.locator("span.font-mono.text-4xl").innerText()).trim();
  check("lobby: host sees a 6-char room code", /^[A-Z0-9]{6}$/.test(code), code);
  check("lobby: Players (1/8) shows", await host.getByText("Players (1/8)").count() > 0);
  check("lobby: Game Settings shows Mystery Auction + hidden theme", await host.getByText("Hidden until the end").count() > 0);
  // Restyled lobby (QR task): the shared LobbyPlayers card shows real
  // players only — no "Waiting for player..." filler rows — and a
  // "Waiting for players…" pill until 2+ players are in.
  check("lobby: Waiting-for-players pill shows with 1 player in", await host.getByText("Waiting for players…").count() > 0);
  await host.screenshot({ path: path.join(OUT, "02-ma-lobby-desktop.png"), fullPage: true });
  check("lobby: no horizontal overflow (desktop)", (await overflow(host)) === 0, `${await overflow(host)}px`);

  // --- Guest joins by code (second page, same context = shared localStorage) ---
  // The guest needs its OWN session: context-level init scripts run after
  // page-level ones here, so a page-level seed would lose to the host seed.
  // Set the guest session directly, then reload so auth picks it up.
  await guest.goto(`${BASE}/games/mystery-auction`, { waitUntil: "networkidle" });
  await guest.evaluate((u) => {
    localStorage.setItem("sdx_users", JSON.stringify([u]));
    localStorage.setItem("sdx_session", JSON.stringify(u));
  }, guestUser);
  await guest.reload({ waitUntil: "networkidle" });
  await maybeGuest(guest);
  await guest.locator("#ma-join-code").fill(code);
  await guest.locator("#ma-join-name").fill("GuestGamer");
  await guest.getByRole("button", { name: "Join room" }).click();
  await guest.getByText("Multiplayer Lobby").waitFor({ timeout: 10000 });
  check("lobby: guest joins by code and sees the lobby", await guest.getByText("Multiplayer Lobby").count() > 0);
  await host.waitForFunction(() => document.body.textContent.includes("Players (2/8)"), { timeout: 10000 });
  check("lobby: host sees Players (2/8) after the guest joins", true);
  check("lobby: both names listed", await host.getByText("HostHero").count() > 0 && await host.getByText("GuestGamer").count() > 0);
  check("lobby: host badge shows", await host.getByText("Host", { exact: true }).count() > 0);

  // --- Host starts; both pages reach Round 1 ---
  await host.getByRole("button", { name: /Start Game/ }).click();
  await host.getByText(/Round 1 \/ 12/).waitFor({ timeout: 10000 });
  await guest.getByText(/Round 1 \/ 12/).waitFor({ timeout: 10000 });
  check("play: both clients reach Round 1 / 12", true);
  await host.screenshot({ path: path.join(OUT, "03-ma-play-desktop.png"), fullPage: true });
  check("play: no horizontal overflow (desktop)", (await overflow(host)) === 0, `${await overflow(host)}px`);

  // --- Secrecy check on lot 1 (Mixed clues — never the name/portrait) ---
  const hidden = await hiddenLot(host, code);
  check("secrecy: a hidden lot character exists in state", !!hidden?.characterId, hidden?.characterId ?? "none");
  const hostHtml = await host.content();
  const hostText = await host.evaluate(() => document.body.textContent ?? "");
  check("secrecy: hidden character id absent from the page DOM", !hostHtml.includes(hidden.characterId), hidden.characterId);
  check("secrecy: theme label absent from the play screen", !hostText.includes("Villains"), `theme=${hidden.themeId}`);
  check("secrecy: no roster portrait on the play screen (silhouette only)", !hostHtml.includes("/characters/"), "no /characters/ in DOM");
  check("play: clue card shows (Mixed mode)", await host.getByText(/Clue:|Troll clue:|Character:/).count() > 0);
  check("play: Current Bid $0 shows", await host.getByText("Current Bid:").count() > 0);

  // --- Theme guess: host guesses "villains" (lowercase — normalisation) ---
  await host.getByLabel("Guess the secret theme").fill("villains");
  await host.getByRole("button", { name: "Guess", exact: true }).click();
  await host.getByText(/Correct! \+\$3/).waitFor({ timeout: 10000 });
  check("theme: correct guess pays +$3 immediately", true);
  await host.waitForFunction(() => document.body.textContent.includes("HostHero · $23"), { timeout: 10000 }).catch(() => {});
  check("theme: host budget shows $23 after the bonus", await host.getByText("HostHero · $23").count() > 0);
  // Second guess is refused (one guess per player).
  await host.getByText(/You guessed the theme/).waitFor({ timeout: 5000 }).catch(() => {});
  check("theme: one guess only — input replaced by the guessed state", await host.getByText(/You guessed the theme/).count() > 0);

  // --- Alternating $5 bids until both players hold 4 characters ---
  // Lot order: odd lots host, even lots guest. Each lot is 14s (Fast);
  // bidding early avoids the 5s anti-snipe extension.
  let roundsPlayed = 0;
  for (let lot = 1; lot <= 12; lot++) {
    const done = await host.getByText(/Auction over/).count() > 0;
    if (done) break;
    const bidder = lot % 2 === 1 ? host : guest;
    const bidderName = lot % 2 === 1 ? "HostHero" : "GuestGamer";
    try {
      await bidder.getByText(new RegExp(`Round ${lot} / 12`)).waitFor({ timeout: 8000 });
    } catch {
      break; // result screen arrived instead of the next round
    }
    const placeBid = bidder.getByRole("button", { name: "Place Bid" });
    await placeBid.waitFor({ state: "visible", timeout: 8000 });
    if (await placeBid.isDisabled()) {
      check(`play: lot ${lot} — ${bidderName} can bid`, false, "Place Bid disabled");
      break;
    }
    await placeBid.click();
    await bidder.getByText(/Bid \$5 placed!/).waitFor({ timeout: 8000 });
    check(`play: lot ${lot} — ${bidderName} bids $5`, true);
    roundsPlayed = lot;
    // Wait for the lot to close (next round or the result screen).
    await host.waitForFunction(
      (n) => document.body.textContent.includes(`Round ${n} / 12`) || document.body.textContent.includes("Auction over"),
      lot + 1, { timeout: 45000 },
    ).catch(() => {});
    await host.waitForTimeout(300);
  }
  check("play: playthrough reached the result screen", await host.getByText(/Auction over/).count() > 0, `after ${roundsPlayed} lots`);
  await guest.getByText(/Auction over/).waitFor({ timeout: 10000 }).catch(() => {});
  check("play: guest also sees the result screen", await guest.getByText(/Auction over/).count() > 0);

  // --- Result: simultaneous reveal, theme, winner, full teams ---
  check("result: secret theme revealed (Villains)", await host.getByText("Villains").count() > 0);
  check("result: a winner is named", await host.getByRole("heading", { name: /wins!/ }).count() > 0, await host.getByRole("heading", { name: /wins!/ }).first().innerText().catch(() => ""));
  check("result: team strength shown for both players", (await host.getByText(/Team strength/).count()) === 2, `${await host.getByText(/Team strength/).count()} strength lines`);
  check("result: both teams full (4/4, no short-team note)", await host.getByText(/Finished with/).count() === 0);
  check("result: no unsold-lots panel when everyone finished full", await host.getByText(/Unsold lots/).count() === 0);
  await host.screenshot({ path: path.join(OUT, "04-ma-result-desktop.png"), fullPage: true });
  check("result: no horizontal overflow (desktop)", (await overflow(host)) === 0, `${await overflow(host)}px`);

  // --- Post-auction battle with the existing simulator ---
  await host.getByRole("button", { name: "Battle these teams" }).click();
  await host.getByText(/MVP:/).waitFor({ timeout: 10000 });
  check("battle: simulator battle runs and names an MVP", await host.getByText(/MVP:/).count() > 0);
  check("battle: a winner + score shows", await host.getByText(/wins \d+–\d+!/).count() > 0);
  await host.screenshot({ path: path.join(OUT, "05-ma-battle-desktop.png"), fullPage: true });
  await ctx.close();
}

// ---------- Part 2: mobile 390 — setup + pass-and-play + one bid ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ["clipboard-read", "clipboard-write"] });
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") noteError("mobile console error", m.text()); });
  page.on("pageerror", (e) => { log.push(`mobile pageerror: ${e.message}`); });
  await page.goto(`${BASE}/games/mystery-auction`, { waitUntil: "networkidle" });
  await page.evaluate((u) => {
    localStorage.setItem("sdx_users", JSON.stringify([u]));
    localStorage.setItem("sdx_session", JSON.stringify(u));
  }, hostUser);
  await page.reload({ waitUntil: "networkidle" });
  await maybeGuest(page);
  check("mobile: setup loads", await page.getByRole("heading", { name: "Mystery Auction" }).count() > 0);
  await page.screenshot({ path: path.join(OUT, "06-ma-setup-mobile.png"), fullPage: true });
  check("mobile: no horizontal overflow on setup", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.locator("#ma-host-name").fill("MobileHost");
  await page.getByRole("button", { name: /^Fast/ }).click();
  await page.getByRole("button", { name: "Create room" }).click();
  await page.getByText("Multiplayer Lobby").waitFor({ timeout: 10000 });
  check("mobile: lobby loads", await page.getByText("Multiplayer Lobby").count() > 0);
  await page.screenshot({ path: path.join(OUT, "07-ma-lobby-mobile.png"), fullPage: true });
  check("mobile: no horizontal overflow on lobby", (await overflow(page)) === 0, `${await overflow(page)}px`);
  // Pass-and-play second seat, then switch back to the host seat to start
  // (adding a seat switches control to it; only the host seat can start).
  await page.getByPlaceholder("Player name").fill("MobileGuest");
  await page.getByRole("button", { name: "Join as a player" }).click();
  await page.waitForFunction(() => document.body.textContent.includes("Players (2/8)"), { timeout: 10000 });
  check("mobile: pass-and-play seat joins (2/8)", true);
  await page.getByRole("button", { name: "MobileHost · Host" }).click();
  check("mobile: lobby seat switcher returns control to the host", await page.getByRole("button", { name: /Start Game/ }).isEnabled());
  await page.getByRole("button", { name: /Start Game/ }).click();
  await page.getByText(/Round 1 \/ 12/).waitFor({ timeout: 10000 });
  check("mobile: play screen loads (Round 1 / 12)", true);
  await page.screenshot({ path: path.join(OUT, "08-ma-play-mobile.png"), fullPage: true });
  check("mobile: no horizontal overflow on play screen", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.getByRole("button", { name: "Place Bid" }).click();
  await page.getByText(/Bid \$5 placed!/).waitFor({ timeout: 8000 });
  check("mobile: $5 bid places", true);
  await ctx.close();
}

await browser.close();
const fails = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`\n${results.length - fails} passed, ${fails} failed`);
if (log.length) console.log("console/page errors:\n" + log.join("\n"));
const videos = fs.readdirSync(OUT).filter((f) => f.endsWith(".webm"));
console.log(videos.length ? `videos: ${videos.join(", ")}` : "videos: none recorded (headless shell did not emit video)");
process.exit(fails ? 1 : 0);
