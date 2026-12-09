// E2E for the battle-room lobby — the supplied SPYDEXDRAFTX Battle Lobby
// source integrated into /room/[code] (2026-12-09), redesigned 2026-12-10
// to the pink/green reference (Sumit: "Redesign my existing SPYDEXDRAFTX
// Battle Room Lobby UI … same premium Sakura Pink and Emerald Green theme
// used on the homepage"): emerald hero with glowing pink moon, sakura +
// torii art, flanking roster portraits, scoped under .sdx-lobby-pg —
// the purple theme is gone. Sumit (2026-12-09): "battle room player add
// wla place me changes karna ha … ui pura aisa he karo ekdam detailing
// me" + "kaafi acha sound effect add karna aur animation hona chahiye"
// (2026-12-09 20:00/20:02) and "integrate the attached Battle Lobby
// source" (2026-12-09 20:41) — run against the LOCAL-mode production
// build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3118   (one shell)
//   node scripts/e2e-room-lobby.mjs                                          (another)
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
// (Port 3118: 3104/3105/3107/3117 are other agents' servers in this VM.)
// Verifies, in a real browser, the redesigned /room/[code] lobby:
//  Part 1: static wiring (pink/green theme tokens, CSS moon, warrior
//    portraits, hand-drawn sakura + torii SVG, settings gear +
//    read-only config modal, scoped CSS, AppChrome hides the global
//    Navbar on /room/*, leave confirm, no supplied crops / sample data,
//    leave-room delete, new sound cues).
//  Part 2 (desktop 1440): lobby renders the pink/green hero (emerald
//    gradient, glowing pink CSS moon, crown, title, pink Room Code pill,
//    4 mode pills, green live pill with real online count), supplied
//    header as the sole header (no global navbar), host card with crown
//    + Online, one dashed Invite slot per empty seat, bottom row (Copy
//    Invite Link / Invite Friends / Show QR Code / glowing pink START
//    DRAFT), settings gear opens the room-config modal with real values,
//    no demo-note / sample data, no purple theme anywhere, no horizontal
//    overflow.
//  Part 3: invite slot opens the QR modal; Copy Invite Link copies the
//    invite URL (clipboard); START DRAFT is host-only (non-member sees
//    JOIN THIS ROOM, member non-host sees "Waiting for the host…").
//  Part 4: Leave Room asks for confirmation, then navigates home — local
//    mode removes the leaver (last player out deletes the room; host
//    transfers to the next player).
//  Part 5: sounds — a click with sound ON plays a cue (__sdxCuesPlayed
//    counts cues that actually played); with sound OFF (sdx-sound=false)
//    it plays none. Headless cannot hear audio, so this verifies wiring +
//    the mute gate, not audible output.
//  Part 6 (mobile 390): lobby stacks, no horizontal overflow, START DRAFT
//    prominent.
//  Part 7: a player joining live (localStorage + poll) pops a new card in.
//  Part 8: short video of the entrance + invite modal + copy feedback.
//  Part 10 (lobby footer REMOVED, 2026-12-10 01:16 — Sumit: "Only lobby
//    wla remove karo baki sab sahi ha"): the supplied exact-mode anime
//    footer is gone from /room/[code] — LobbyFooter.tsx, spydex-footer.css,
//    transform-footer-css.py and public/images/footer/ deleted, no
//    <footer> renders on the room page at all (AppChrome still hides the
//    global Footer on /room/*). The global Footer on other routes is
//    untouched and still asserted in Part 10b.
// 0 console/page errors throughout.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const BASE = process.env.SDX_BASE || "http://localhost:3118";
const OUT = path.resolve("docs/live-preview/room-lobby");
fs.mkdirSync(OUT, { recursive: true });

const exe = process.env.CHROMIUM_EXE || `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;
const log = [];
const results = [];
function check(name, cond, extra = "") {
  results.push(`${cond ? "PASS" : "FAIL"} ${name}${extra ? ` — ${extra}` : ""}`);
  console.log(results[results.length - 1]);
}
async function soft(locator, timeout = 10000) {
  try { await locator.waitFor({ timeout }); return true; } catch { return false; }
}
function attachLog(page, tag) {
  page.on("console", (m) => { if (m.type() === "error") log.push(`${tag} console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`${tag} pageerror: ${e.message}`));
}

const demo = { id: "demo-user", username: "DemoDrafter", email: "demo@sdx.gg", password: "demo123", avatarColor: "#8B5CF6", createdAt: "2026-12-01T10:00:00.000Z" };
const friend = { id: "friend-user", username: "FriendPlayer", email: "friend@sdx.gg", password: "demo123", avatarColor: "#38BDF8", createdAt: "2026-12-01T10:00:00.000Z" };
const users = [demo, friend];

function seedFor(sessionUser, rooms, extraJs = "") {
  return `(() => {
    localStorage.setItem("sdx_users", JSON.stringify(${JSON.stringify(users)}));
    ${sessionUser ? `localStorage.setItem("sdx_session", JSON.stringify(${JSON.stringify(sessionUser)}));` : `localStorage.removeItem("sdx_session");`}
    localStorage.setItem("sdx_rooms", JSON.stringify(${JSON.stringify(rooms)}));
    localStorage.setItem("sdx_battles", "[]");
    localStorage.setItem("sdx_votes", "[]");
    ${extraJs}
  })();`;
}

const baseRoom = {
  name: "Lobby Test Room's Battle", hostName: "DemoDrafter",
  mode: "draft", universe: "all", teamSize: 3, rounds: 3, timerSec: 60, playerLimit: 4,
  budget: null, isPublic: true, status: "lobby",
  draft: null, auction: null, createdAt: "2026-12-08T10:00:00.000Z",
};
// 1-player lobby (host demo) — 3 empty invite seats.
const lobbyRoom = { ...baseRoom, code: "LOBBY1", hostId: "demo-user", players: [{ id: "demo-user", name: "DemoDrafter" }] };
// Full 2-player lobby (host demo + friend) — 0 empty seats.
const fullRoom = { ...baseRoom, code: "FULL01", hostId: "demo-user", playerLimit: 2, players: [{ id: "demo-user", name: "DemoDrafter" }, { id: "friend-user", name: "FriendPlayer" }] };
// Auction lobby (no auction started yet) — the new hero, not the lot hero.
const auctionLobby = { ...baseRoom, code: "AUCT01", name: "Auction Lobby Room's Battle", hostId: "demo-user", mode: "auction", teamSize: 5, playerLimit: 2, players: [{ id: "demo-user", name: "DemoDrafter" }] };

const browser = await chromium.launch({ executablePath: exe });

// ---------- Part 1: static wiring ----------
{
  const roomSrc = fs.readFileSync("src/app/room/[code]/page.tsx", "utf8");
  const soundSrc = fs.readFileSync("src/lib/sound.ts", "utf8");
  const cssSrc = fs.readFileSync("src/app/room/[code]/spydex-lobby-pg.css", "utf8");
  const appChromeSrc = fs.readFileSync("src/components/AppChrome.tsx", "utf8");
  check("wiring: pink/green theme tokens present, purple theme gone", cssSrc.includes("#ff8aba") && cssSrc.includes("#48f6a3") && cssSrc.includes("#ffdc73") && !cssSrc.includes("#a84cff") && !cssSrc.includes("#a76af2") && !cssSrc.includes("#0e091a") && !cssSrc.includes("#cd49f1") && !cssSrc.includes("#9b46ff"));
  check("wiring: moon is pure CSS (.sd-moon radial-gradient, no crop)", cssSrc.includes(".sd-moon") && cssSrc.includes("radial-gradient(circle at 30% 30%,#ffe2ee,#ff9fce 50%,#cc4d88)"));
  check("wiring: flanking warriors are the roster portraits", roomSrc.includes("/characters/sasuke-rinnegan.jpg") && roomSrc.includes("/characters/naruto-kcm.jpg"));
  check("wiring: sakura + torii are hand-drawn SVG (LobbyArt.tsx), not crops", roomSrc.includes('from "./LobbyArt"') && roomSrc.includes("SakuraSprig") && roomSrc.includes("ToriiGate") && fs.existsSync("src/app/room/[code]/LobbyArt.tsx"));
  check("wiring: bottom band is the original mountains SVG", cssSrc.includes("url(/images/lobby-mountains.svg)") && fs.existsSync("public/images/lobby-mountains.svg"));
  check("wiring: settings gear opens a read-only room-config modal (real values)", roomSrc.includes('aria-label="Room settings"') && roomSrc.includes("showSettings") && roomSrc.includes("sdx-settings-list") && roomSrc.includes("room.isPublic"));
  check("wiring: supplied CSS is scoped under .sdx-lobby-pg (no global leak)", cssSrc.includes(".sdx-lobby-pg") && !/(^|\n)body\{/.test(cssSrc) && !/(^|\n)dialog\{/.test(cssSrc) && !cssSrc.includes("AQ2USX") && !cssSrc.includes("demo-note"));
  check("wiring: AppChrome hides the global Navbar on /room/* (supplied header is the sole header)", appChromeSrc.includes("usePathname") && appChromeSrc.includes('startsWith("/room/")'));
  check("wiring: Leave Room asks for confirmation first", roomSrc.includes("confirm-leave") && roomSrc.includes("showLeaveConfirm"));
  // No supplied crop is referenced by any url()/src in the code, and none
  // of the 9 supplied webp filenames exists anywhere under public/ (the
  // asset map lives in comments only — comments name the crops to say
  // they were NOT copied, so this checks references, not mentions).
  const suppliedWebp = ["left-warrior.webp", "right-warrior.webp", "sakura.webp", "landscape.webp", "torii.webp", "logo.webp", "host-avatar.webp"];
  const cssUrls = [...cssSrc.matchAll(/url\(([^)]+)\)/g)].map((m) => m[1]);
  check("wiring: no supplied asset crops copied (no left-warrior/sakura/torii/landscape webp)", !cssSrc.includes("url(assets/") && !roomSrc.includes("assets/") && cssUrls.every((u) => u.includes("/images/lobby-mountains.svg")) && suppliedWebp.every((f) => !fs.existsSync(`public/images/${f}`) && !fs.existsSync(`public/characters/${f}`)));
  check("wiring: no sample data / demo note can render", !roomSrc.includes("AQ2USX") && !roomSrc.includes("Guest-6fd177a5") && !roomSrc.includes("sample room data") && !roomSrc.includes("UI preview"));
  check("wiring: Leave Room deletes own room_players row (Supabase)", roomSrc.includes('sb.from("room_players").delete()'));
  check("wiring: Leave Room removes the player locally + transfers host", roomSrc.includes("saveRooms(getRooms().filter") && roomSrc.includes("hostId: r.hostId === user.id ? remaining[0].id"));
  check("wiring: invite slots open the invite modal", roomSrc.includes("Invite a Player") && roomSrc.includes("onClick={openInvite}"));
  check("wiring: all 8 lobby cues exist in sound.ts", ["welcome", "join", "leave", "copied", "invite", "start-draft", "error", "hover"].every((c) => soundSrc.includes(`"${c}"`)));
  check("wiring: sounds go through playCue (mute gate) only", roomSrc.includes('playCue("welcome")') && roomSrc.includes('playCue("join")') && roomSrc.includes('playCue("start-draft")') && !roomSrc.includes("new Audio("));

  // Lobby footer REMOVED (2026-12-10, Sumit: "Only lobby wla remove
  // karo"): the supplied exact-mode footer is gone — component, scoped
  // CSS, transform script and assets deleted; the room page renders no
  // footer at all. The global Footer (other routes) is untouched.
  const layoutSrc = fs.readFileSync("src/app/layout.tsx", "utf8");
  check("wiring: LobbyFooter.tsx deleted", !fs.existsSync("src/app/room/[code]/LobbyFooter.tsx"));
  check("wiring: spydex-footer.css deleted", !fs.existsSync("src/app/room/[code]/spydex-footer.css"));
  check("wiring: transform-footer-css.py deleted", !fs.existsSync("scripts/transform-footer-css.py"));
  check("wiring: public/images/footer/ assets deleted", !fs.existsSync("public/images/footer"));
  check("wiring: layout does NOT import the footer CSS", !layoutSrc.includes('import "./room/[code]/spydex-footer.css"'));
  check("wiring: room page has no LobbyFooter import/render", !roomSrc.includes("LobbyFooter"));
  check("wiring: AppChrome still hides the global Footer on /room/* (room pages have no footer at all)", appChromeSrc.includes("{!isRoom && <Footer />}"));
  check("wiring: global Footer component still exists (other routes untouched)", fs.existsSync("src/components/Footer.tsx"));
}

// ---------- Part 2: desktop lobby render ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedFor(demo, [lobbyRoom, fullRoom, auctionLobby]));
  const page = await ctx.newPage();
  attachLog(page, "desktop");
  await page.goto(`${BASE}/room/LOBBY1`, { waitUntil: "networkidle" });
  await page.getByText("Players (1/4)").waitFor({ timeout: 10000 });
  const body = (await page.textContent("body")) || "";
  // The hero is an emerald gradient (no background image) with a CSS
  // moon, hand-drawn sakura + torii SVGs, and flanking roster
  // portraits as <img>s. The old red-moon hero background is gone.
  const heroBg = await page.evaluate(() => getComputedStyle(document.querySelector(".sdx-lobby-pg .sd-hero")).backgroundImage);
  const shellBg = await page.evaluate(() => getComputedStyle(document.querySelector(".sdx-lobby-pg")).backgroundImage);
  const moonBg = await page.evaluate(() => getComputedStyle(document.querySelector(".sdx-lobby-pg .sd-moon")).backgroundImage);
  check("desktop: hero is an emerald gradient (no red-moon art)", heroBg.includes("radial-gradient") && !heroBg.includes("room-lobby-hero.jpg"), heroBg);
  check("desktop: shell background is dark emerald (purple gone)", shellBg.includes("rgb(3, 18, 15)"), shellBg);
  check("desktop: glowing pink CSS moon renders", moonBg.includes("radial-gradient") && moonBg.includes("rgb(255, 159, 206)"), moonBg);
  check("desktop: sakura sprig + torii SVGs render", (await page.locator(".sdx-lobby-pg .sd-sakura").count()) === 1 && (await page.locator(".sdx-lobby-pg .sd-torii").count()) === 1);
  check("desktop: supplied header is the sole header (no global navbar)", (await page.locator(".sdx-lobby-pg .sd-top").count()) === 1 && (await page.getByTestId("navbar").count()) === 0);
  check("desktop: no demo-note / sample data renders", !body.includes("UI preview") && !body.includes("sample room data") && !body.includes("AQ2USX") && !body.includes("Guest-6fd177a5"));
  check("desktop: flanking warriors render", (await page.locator('img[src*="sasuke-rinnegan.jpg"]').count()) === 1 && (await page.locator('img[src*="naruto-kcm.jpg"]').count()) === 1);
  check("desktop: title + Room Code pill", body.includes("Lobby Test Room") && body.includes("LOBBY1") && body.includes("Room Code:"));
  check("desktop: 4 mode pills", body.includes("Anime Power Draft") && body.includes("Multiverse") && body.includes("Team Size: 3") && body.includes("Turn: 60s"));
  check("desktop: live bar with real online count", body.includes("Local demo room") && body.includes("1 Online"), body.match(/1 Online/)?.[0] || "no live bar");
  check("desktop: host card shows crown + (Host) + Online", body.includes("DemoDrafter") && body.includes("(Host)") && body.includes("Online"));
  check("desktop: one dashed Invite slot per empty seat (3)", (body.match(/Invite a Player/g) || []).length === 3);
  check("desktop: bottom row has Copy / Invite / QR + START DRAFT", body.includes("Copy Invite Link") && body.includes("Invite Friends") && body.includes("Show QR Code") && body.includes("START DRAFT"));
  const codeBorder = await page.evaluate(() => getComputedStyle(document.querySelector(".sdx-lobby-pg .sd-code")).borderColor);
  const panelBorder = await page.evaluate(() => getComputedStyle(document.querySelector(".sdx-lobby-pg .sd-panel")).borderColor);
  const liveBorder = await page.evaluate(() => getComputedStyle(document.querySelector(".sdx-lobby-pg .sd-live")).borderColor);
  check("desktop: pink neon Room Code pill (pink border)", codeBorder.includes("255, 138, 186"), codeBorder);
  check("desktop: pink neon Players panel border", panelBorder.includes("255, 145, 189"), panelBorder);
  check("desktop: green glowing Live Room pill (green border)", liveBorder.includes("72, 246, 163"), liveBorder);
  check("desktop: no universe-chip strip (reference has none; universe is in the hero pills)", (await page.locator(".sdx-lobby-pg .universe-art").count()) === 0);
  check("desktop: Leave Room + Back buttons render", (await page.getByRole("button", { name: "Leave Room" }).count()) === 1 && (await page.getByRole("button", { name: "Back to home" }).count()) === 1);

  // ---------- Part 2b: settings gear opens the read-only config modal ----------
  await page.getByRole("button", { name: "Room settings" }).click();
  const settingsShown = await soft(page.getByRole("dialog", { name: "Room Settings" }), 5000);
  const settingsBody = (await page.textContent("body")) || "";
  check("settings gear opens the room-config modal with REAL values", settingsShown && settingsBody.includes("Anime Power Draft") && settingsBody.includes("Multiverse") && settingsBody.includes("Team size") && settingsBody.includes("60s") && settingsBody.includes("Public — Listed on Join"));
  await page.screenshot({ path: path.join(OUT, "pink-green-05-settings-modal.png") });
  await page.getByRole("button", { name: "Close settings" }).click();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("desktop: no horizontal overflow", overflow === 0, `${overflow}px`);
  await page.screenshot({ path: path.join(OUT, "pink-green-01-desktop.png"), fullPage: true });

  // ---------- Part 3: invite slot opens the QR modal ----------
  await page.getByRole("button", { name: /Invite a Player/ }).first().click();
  const dialogShown = await soft(page.getByRole("dialog", { name: "Invite Friends" }), 5000);
  const dialogBody = (await page.textContent("body")) || "";
  check("invite slot opens the QR modal", dialogShown && dialogBody.includes("Scan this QR code to join instantly!"));
  await page.screenshot({ path: path.join(OUT, "pink-green-03-invite-modal.png") });
  await page.getByRole("button", { name: "Close invite dialog" }).click();

  // ---------- Part 3b: Copy Invite Link copies the URL ----------
  const clipCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] });
  await clipCtx.addInitScript(seedFor(demo, [lobbyRoom]));
  const clipPage = await clipCtx.newPage();
  attachLog(clipPage, "clipboard");
  await clipPage.goto(`${BASE}/room/LOBBY1`, { waitUntil: "networkidle" });
  await clipPage.getByText("Players (1/4)").waitFor({ timeout: 10000 });
  await clipPage.getByRole("button", { name: "Copy Invite Link" }).click();
  await clipPage.getByRole("button", { name: "Copied!" }).waitFor({ timeout: 5000 }).catch(() => {});
  const clip = await clipPage.evaluate(() => navigator.clipboard.readText().catch(() => ""));
  check("Copy Invite Link copies the invite URL + shows Copied!", clip === `${BASE}/room/LOBBY1`, clip);
  await clipCtx.close();
  await ctx.close();
}

// ---------- Part 3c: START DRAFT is host-only ----------
// Non-member (friend not in the room) sees JOIN THIS ROOM, no START DRAFT.
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedFor(friend, [lobbyRoom]));
  const page = await ctx.newPage();
  attachLog(page, "non-member");
  await page.goto(`${BASE}/room/LOBBY1`, { waitUntil: "networkidle" });
  await page.getByText("Players (1/4)").waitFor({ timeout: 10000 });
  const body = (await page.textContent("body")) || "";
  check("non-member: JOIN THIS ROOM shown, no START DRAFT", body.includes("JOIN THIS ROOM") && !body.includes("START DRAFT"));
  await ctx.close();
}
// Member non-host (friend in FULL01) sees "Waiting for the host…".
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedFor(friend, [fullRoom]));
  const page = await ctx.newPage();
  attachLog(page, "member-non-host");
  await page.goto(`${BASE}/room/FULL01`, { waitUntil: "networkidle" });
  await page.getByText("Players (2/2)").waitFor({ timeout: 10000 });
  const body = (await page.textContent("body")) || "";
  check("member non-host: waiting text, no START DRAFT, no invite slots", body.includes("Waiting for the host") && !body.includes("START DRAFT") && !body.includes("Invite a Player"));
  await ctx.close();
}

// ---------- Part 3d: START DRAFT is clickable (glow pulse must not block it) ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedFor(demo, [lobbyRoom]));
  const page = await ctx.newPage();
  attachLog(page, "start-click");
  await page.goto(`${BASE}/room/LOBBY1`, { waitUntil: "networkidle" });
  await page.getByText("Players (1/4)").waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: "Add AI opponent" }).click();
  await page.getByText("Players (2/4)").waitFor({ timeout: 8000 });
  await page.getByRole("button", { name: /START DRAFT/ }).click();
  const started = await soft(page.getByText("Round 1/3"), 8000);
  check("START DRAFT click starts the draft (pulse does not block clicks)", started);
  await ctx.close();
}

// ---------- Part 4: Leave Room (local mode) ----------
// Leave now asks for confirmation first (supplied demo left immediately).
// Solo host leaves -> navigates home, room deleted.
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedFor(demo, [lobbyRoom]));
  const page = await ctx.newPage();
  attachLog(page, "leave-solo");
  await page.goto(`${BASE}/room/LOBBY1`, { waitUntil: "networkidle" });
  await page.getByText("Players (1/4)").waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: "Leave Room" }).click();
  const confirmShown = await soft(page.getByRole("dialog", { name: "Leave room?" }), 5000);
  check("Leave Room opens the confirm modal", confirmShown);
  await page.screenshot({ path: path.join(OUT, "pink-green-06-leave-confirm.png") });
  await page.getByTestId("confirm-leave").click();
  await page.waitForURL(`${BASE}/`, { timeout: 8000 });
  const roomsAfter = await page.evaluate(() => JSON.parse(localStorage.getItem("sdx_rooms") || "[]"));
  check("Leave Room (solo host): navigates home + room deleted", !roomsAfter.some((r) => r.code === "LOBBY1"));
  await ctx.close();
}
// Host leaves a 2-player room -> friend becomes host, room survives.
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedFor(demo, [fullRoom]));
  const page = await ctx.newPage();
  attachLog(page, "leave-transfer");
  await page.goto(`${BASE}/room/FULL01`, { waitUntil: "networkidle" });
  await page.getByText("Players (2/2)").waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: "Leave Room" }).click();
  await page.getByTestId("confirm-leave").click();
  await page.waitForURL(`${BASE}/`, { timeout: 8000 });
  const roomsAfter = await page.evaluate(() => JSON.parse(localStorage.getItem("sdx_rooms") || "[]"));
  const kept = roomsAfter.find((r) => r.code === "FULL01");
  check("Leave Room (host, 2 players): host transfers to friend", !!kept && kept.hostId === "friend-user" && kept.players.length === 1 && kept.players[0].id === "friend-user");
  await ctx.close();
}

// ---------- Part 5: sound wiring + mute gate ----------
// Sound ON: a real click plays a cue (__sdxCuesPlayed counts cues that
// actually played, past the sound + unlock gates). The welcome chime is
// skipped pre-gesture by design — the click is the first gesture.
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedFor(demo, [lobbyRoom]));
  const page = await ctx.newPage();
  attachLog(page, "sound-on");
  await page.goto(`${BASE}/room/LOBBY1`, { waitUntil: "networkidle" });
  await page.getByText("Players (1/4)").waitFor({ timeout: 10000 });
  const before = await page.evaluate(() => window.__sdxCuesPlayed);
  // Invite Friends plays its cue unconditionally (no clipboard round trip).
  await page.getByRole("button", { name: "Invite Friends" }).first().click();
  await page.waitForTimeout(500);
  const after = await page.evaluate(() => window.__sdxCuesPlayed);
  check("sound ON: click plays a cue", (before || 0) === 0 && (after || 0) >= 1, `before=${before} after=${after}`);
  await ctx.close();
}
// Sound OFF: the same clicks must play nothing. (The AudioContext itself
// may still be created by the gesture unlock — that is pre-existing
// behaviour and silent; the cue counter is the mute signal.)
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedFor(demo, [lobbyRoom], `localStorage.setItem("sdx-sound", "false");`));
  const page = await ctx.newPage();
  attachLog(page, "sound-off");
  await page.goto(`${BASE}/room/LOBBY1`, { waitUntil: "networkidle" });
  await page.getByText("Players (1/4)").waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: "Copy Invite Link" }).click();
  await page.getByRole("button", { name: "Invite Friends" }).first().click();
  await page.waitForTimeout(500);
  const played = await page.evaluate(() => window.__sdxCuesPlayed);
  check("sound OFF: clicks play no cue (mute respected)", !played, `__sdxCuesPlayed=${played}`);
  await ctx.close();
}

// ---------- Part 6: mobile ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await ctx.addInitScript(seedFor(demo, [lobbyRoom]));
  const page = await ctx.newPage();
  attachLog(page, "mobile");
  await page.goto(`${BASE}/room/LOBBY1`, { waitUntil: "networkidle" });
  await page.getByText("Players (1/4)").waitFor({ timeout: 10000 });
  const body = (await page.textContent("body")) || "";
  check("mobile: hero, players + START DRAFT render", body.includes("LOBBY1") && body.includes("Players (1/4)") && body.includes("START DRAFT"));
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("mobile: no horizontal overflow", overflow === 0, `${overflow}px`);
  await page.screenshot({ path: path.join(OUT, "pink-green-02-mobile.png"), fullPage: true });
  await ctx.close();
}

// ---------- Part 7: live join pops a new card in ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedFor(demo, [lobbyRoom]));
  const page = await ctx.newPage();
  attachLog(page, "live-join");
  await page.goto(`${BASE}/room/LOBBY1`, { waitUntil: "networkidle" });
  await page.getByText("Players (1/4)").waitFor({ timeout: 10000 });
  await page.evaluate(() => {
    const rooms = JSON.parse(localStorage.getItem("sdx_rooms") || "[]");
    const r = rooms.find((x) => x.code === "LOBBY1");
    r.players.push({ id: "friend-user", name: "FriendPlayer" });
    localStorage.setItem("sdx_rooms", JSON.stringify(rooms));
  });
  const joined = await soft(page.getByText("Players (2/4)"), 8000);
  const body = (await page.textContent("body")) || "";
  check("live join: new player card appears (2/4, invite slots drop to 2)", joined && body.includes("FriendPlayer") && (body.match(/Invite a Player/g) || []).length === 2);
  await ctx.close();
}

// ---------- Part 8: auction lobby uses the new hero ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedFor(demo, [auctionLobby]));
  const page = await ctx.newPage();
  attachLog(page, "auction-lobby");
  await page.goto(`${BASE}/room/AUCT01`, { waitUntil: "networkidle" });
  await page.getByText("Players (1/2)").waitFor({ timeout: 10000 });
  const body = (await page.textContent("body")) || "";
  const heroBg = await page.evaluate(() => getComputedStyle(document.querySelector(".sdx-lobby-pg .sd-hero")).backgroundImage);
  check("auction lobby: new pink/green hero (not the lot hero) + START AUCTION", heroBg.includes("radial-gradient") && !heroBg.includes("room-lobby-hero.jpg") && body.includes("Character Auction") && body.includes("START AUCTION") && body.includes("Starting balance $20"), heroBg);
  await page.screenshot({ path: path.join(OUT, "pink-green-04-auction-lobby.png"), fullPage: true });
  await ctx.close();
}

// ---------- Part 9: short video (entrance + invite modal + copy) ----------
{
  const videoDir = path.join(OUT, "video-tmp");
  fs.mkdirSync(videoDir, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, recordVideo: { dir: videoDir, size: { width: 1440, height: 900 } } });
  await ctx.addInitScript(seedFor(demo, [lobbyRoom]));
  const page = await ctx.newPage();
  attachLog(page, "video");
  await page.goto(`${BASE}/room/LOBBY1`, { waitUntil: "networkidle" });
  await page.getByText("Players (1/4)").waitFor({ timeout: 10000 });
  await page.waitForTimeout(1800); // entrance stagger settles
  await page.getByRole("button", { name: /Invite a Player/ }).first().click();
  await page.waitForTimeout(1200);
  await page.getByRole("button", { name: "Close invite dialog" }).click();
  await page.getByRole("button", { name: "Copy Invite Link" }).click();
  await page.waitForTimeout(1200);
  await ctx.close();
  const webm = fs.readdirSync(videoDir).find((f) => f.endsWith(".webm"));
  if (webm) {
    const mp4 = path.join(OUT, "pink-green-room-lobby.mp4");
    execSync(`ffmpeg -y -loglevel error -i ${JSON.stringify(path.join(videoDir, webm))} -c:v libx264 -pix_fmt yuv420p -movflags +faststart ${JSON.stringify(mp4)}`);
    fs.rmSync(videoDir, { recursive: true, force: true });
    const size = fs.statSync(mp4).size;
    check("video: pink-green-room-lobby.mp4 recorded", size > 10000, `${(size / 1024).toFixed(0)} KB`);
  } else {
    check("video: pink-green-room-lobby.mp4 recorded", false, "no webm captured");
  }
}

// ---------- Part 10: NO footer on the room page (lobby footer removed) ----------
// Desktop 1440x700. The room page now ends after the lobby content —
// no <footer> element, no .spydex-footer / .sdx-footer markup, no
// footer image requests. Screenshots go to
// docs/live-preview/lobby-footer-removal/.
const OUT_NF = path.resolve("docs/live-preview/lobby-footer-removal");
fs.mkdirSync(OUT_NF, { recursive: true });
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 700 } });
  await ctx.addInitScript(seedFor(demo, [lobbyRoom]));
  const page = await ctx.newPage();
  attachLog(page, "no-footer-desktop");
  await page.goto(`${BASE}/room/LOBBY1`, { waitUntil: "networkidle" });
  await page.getByText("Players (1/4)").waitFor({ timeout: 10000 });
  check("no-footer: zero <footer> elements on the room page", (await page.locator("footer").count()) === 0, `${await page.locator("footer").count()} found`);
  check("no-footer: no .spydex-footer / .sdx-footer markup", (await page.locator(".spydex-footer, .sdx-footer").count()) === 0);
  check("no-footer: no footer image requested", (await page.locator('img[src*="images/footer"]').count()) === 0);
  // The page ends cleanly after the lobby content: <main>'s last child
  // is lobby content, never a footer wrapper.
  const lastChild = await page.evaluate(() => { const m = document.querySelector("main"); return m.lastElementChild?.className || ""; });
  check("no-footer: <main> ends with lobby content, not a footer", !/sdx-footer|spydex-footer/.test(lastChild), String(lastChild).slice(0, 80));
  // Scroll to the end: nothing footer-like appears at the bottom.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(400);
  const bottomText = await page.evaluate(() => document.body.innerText.slice(-300));
  check("no-footer: page bottom has no footer copy (no Made by / copyright bar)", !bottomText.includes("Made by") && !bottomText.includes("© 2026"), bottomText.slice(-120));
  await page.screenshot({ path: path.join(OUT_NF, "01-room-desktop.png") });
  await page.screenshot({ path: path.join(OUT_NF, "02-room-fullpage.png"), fullPage: true });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("no-footer desktop: no horizontal overflow", overflow === 0, `${overflow}px`);
  await ctx.close();
}

// ---------- Part 10b: global footer still present on other routes ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedFor(demo, [lobbyRoom]));
  const page = await ctx.newPage();
  attachLog(page, "footer-home");
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1000);
  check("footer: global footer still present on the homepage (not the supplied one)", (await page.locator("footer").count()) === 1 && (await page.locator("footer.spydex-footer").count()) === 0 && (await page.locator('footer a[href="/dashboard"]').count()) === 1);
  await ctx.close();
}

// ---------- Part 10c: mobile — no footer on the room page ----------
// The lobby footer is removed: no <footer>, no footer image, no footer
// copy at 390px either. The stacked lobby ends cleanly.
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await ctx.addInitScript(seedFor(demo, [lobbyRoom]));
  const page = await ctx.newPage();
  attachLog(page, "no-footer-mobile");
  await page.goto(`${BASE}/room/LOBBY1`, { waitUntil: "networkidle" });
  await page.getByText("Players (1/4)").waitFor({ timeout: 10000 });
  check("no-footer mobile: zero <footer> elements", (await page.locator("footer").count()) === 0);
  check("no-footer mobile: no .spydex-footer / .sdx-footer markup", (await page.locator(".spydex-footer, .sdx-footer").count()) === 0);
  check("no-footer mobile: no footer image requested", (await page.locator('img[src*="images/footer"]').count()) === 0);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(400);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("no-footer mobile: no horizontal overflow", overflow === 0, `${overflow}px`);
  await page.screenshot({ path: path.join(OUT_NF, "03-room-mobile.png") });
  await ctx.close();
}

// ---------- Part 10d: tablet — no footer on the room page ----------
{
  const ctx = await browser.newContext({ viewport: { width: 820, height: 900 }, hasTouch: true });
  await ctx.addInitScript(seedFor(demo, [lobbyRoom]));
  const page = await ctx.newPage();
  attachLog(page, "no-footer-tablet");
  await page.goto(`${BASE}/room/LOBBY1`, { waitUntil: "networkidle" });
  await page.getByText("Players (1/4)").waitFor({ timeout: 10000 });
  check("no-footer tablet: zero <footer> elements", (await page.locator("footer").count()) === 0);
  check("no-footer tablet: no .spydex-footer / .sdx-footer markup", (await page.locator(".spydex-footer, .sdx-footer").count()) === 0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("no-footer tablet: no horizontal overflow", overflow === 0, `${overflow}px`);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT_NF, "04-room-tablet.png") });
  await ctx.close();
}

await browser.close();
check("no console/page errors anywhere", log.length === 0, log.slice(0, 5).join(" | "));
const fails = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`\n${results.length - fails} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
