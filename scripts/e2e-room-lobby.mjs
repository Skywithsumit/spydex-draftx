// E2E for the battle-room lobby — the supplied SPYDEXDRAFTX Battle Lobby
// source integrated into /room/[code] (2026-12-09): the supplied purple
// neon design (topbar, hero, Players panel, action row) scoped under
// .sdx-lobby, wired to the real backend. Sumit: "battle room player add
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
//  Part 1: static wiring (hero art, warrior portraits, settings gear +
//    read-only config modal, scoped CSS, AppChrome hides the global
//    Navbar on /room/*, leave confirm, no supplied crops / sample data,
//    leave-room delete, new sound cues).
//  Part 2 (desktop 1440): lobby renders the supplied hero (red-moon art
//    as a CSS background, crown, title, Room Code pill, 4 mode pills, live
//    bar with real online count), supplied topbar as the sole header (no
//    global navbar), host card with crown + Online, one dashed Invite slot
//    per empty seat, bottom row (Copy Invite Link / Invite Friends / Show
//    QR Code / universe chips / glowing START DRAFT), settings gear opens
//    the room-config modal with real values, no demo-note / sample data,
//    no horizontal overflow.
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
//  Part 10 (footer, 2026-12-09 21:45): the supplied exact-mode anime
//    footer at the bottom of /room/[code] — normal flow (never fixed /
//    sticky), appears only after scrolling to the end, global Footer
//    hidden on /room/* (no duplication), the exact reference image
//    shows at ALL widths (desktop, tablet and phone — Sumit 2026-12-09:
//    "Phone par bhi landscape image dikhao"), HTML content visually
//    hidden at all widths (1px, screen-reader only), zero links /
//    buttons / focusable controls inside (fully decorative), Play +
//    Learn sections only. Global footer still present on other routes.
//  Resize (2026-12-09 22:15, Sumit: "footer ko website according resize
//    karo"): the footer is constrained to the website's max-w-7xl
//    container — same width/centering/padding as the lobby above — on
//    desktop, tablet and mobile; the exact image scales down
//    proportionally (native 1672:941 aspect ratio, no crop).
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
  const cssSrc = fs.readFileSync("src/app/room/[code]/spydex-lobby.css", "utf8");
  const appChromeSrc = fs.readFileSync("src/components/AppChrome.tsx", "utf8");
  check("wiring: hero art is the original red-moon art (scoped CSS background)", cssSrc.includes("url(/images/room-lobby-hero.jpg)") && fs.existsSync("public/images/room-lobby-hero.jpg"));
  check("wiring: flanking warriors are the roster portraits", roomSrc.includes("/characters/sasuke-rinnegan.jpg") && roomSrc.includes("/characters/naruto-kcm.jpg"));
  check("wiring: settings gear opens a read-only room-config modal (real values)", roomSrc.includes('aria-label="Room settings"') && roomSrc.includes("showSettings") && roomSrc.includes("sdx-settings-list") && roomSrc.includes("room.isPublic"));
  check("wiring: supplied CSS is scoped under .sdx-lobby (no global leak)", cssSrc.includes(".sdx-lobby") && !/(^|\n)body\{/.test(cssSrc) && !/(^|\n)dialog\{/.test(cssSrc) && !cssSrc.includes("AQ2USX") && !cssSrc.includes("demo-note"));
  check("wiring: AppChrome hides the global Navbar on /room/* (supplied topbar is the sole header)", appChromeSrc.includes("usePathname") && appChromeSrc.includes('startsWith("/room/")'));
  check("wiring: Leave Room asks for confirmation first", roomSrc.includes("confirm-leave") && roomSrc.includes("showLeaveConfirm"));
  // No supplied crop is referenced by any url()/src in the code, and none
  // of the 9 supplied webp filenames exists anywhere under public/ (the
  // asset map lives in comments only — comments name the crops to say
  // they were NOT copied, so this checks references, not mentions).
  const suppliedWebp = ["hero-left.webp", "hero-right.webp", "avatar.webp", "lobby-art.webp", "moon-castle.webp", "universes.webp", "logo.webp", "bottom-left.webp", "bottom-right.webp"];
  const cssUrls = [...cssSrc.matchAll(/url\(([^)]+)\)/g)].map((m) => m[1]);
  check("wiring: no supplied asset crops copied (no hero-left/lobby-art/universes/moon-castle webp)", !cssSrc.includes("url(assets/") && !roomSrc.includes("assets/") && cssUrls.every((u) => u.includes("/images/room-lobby-hero.jpg")) && suppliedWebp.every((f) => !fs.existsSync(`public/images/${f}`) && !fs.existsSync(`public/characters/${f}`)));
  check("wiring: no sample data / demo note can render", !roomSrc.includes("AQ2USX") && !roomSrc.includes("Guest-6fd177a5") && !roomSrc.includes("sample room data") && !roomSrc.includes("UI preview"));
  check("wiring: Leave Room deletes own room_players row (Supabase)", roomSrc.includes('sb.from("room_players").delete()'));
  check("wiring: Leave Room removes the player locally + transfers host", roomSrc.includes("saveRooms(getRooms().filter") && roomSrc.includes("hostId: r.hostId === user.id ? remaining[0].id"));
  check("wiring: invite slots open the invite modal", roomSrc.includes("Invite a Player") && roomSrc.includes("onClick={openInvite}"));
  check("wiring: all 8 lobby cues exist in sound.ts", ["welcome", "join", "leave", "copied", "invite", "start-draft", "error", "hover"].every((c) => soundSrc.includes(`"${c}"`)));
  check("wiring: sounds go through playCue (mute gate) only", roomSrc.includes('playCue("welcome")') && roomSrc.includes('playCue("join")') && roomSrc.includes('playCue("start-draft")') && !roomSrc.includes("new Audio("));

  // Footer (supplied exact-mode footer at the bottom of /room/[code]).
  const footerSrc = fs.readFileSync("src/app/room/[code]/LobbyFooter.tsx", "utf8");
  const footerCss = fs.readFileSync("src/app/room/[code]/spydex-footer.css", "utf8");
  const layoutSrc = fs.readFileSync("src/app/layout.tsx", "utf8");
  check("wiring: footer is the supplied exact-mode markup (reference image + Play/Learn)", footerSrc.includes("/images/footer/footer-reference.png") && footerSrc.includes("sdf-play-panel") && footerSrc.includes("sdf-learn-panel") && footerSrc.includes("spydex-footer sdf-exact"));
  check("wiring: footer has zero links/buttons/handlers (fully decorative)", !footerSrc.includes("<a") && !footerSrc.includes("<button") && !footerSrc.includes("onClick") && !footerSrc.includes("href") && !footerSrc.includes("mailto") && !footerSrc.includes("Link"));
  check("wiring: footer has Play + Learn panels only (no other panel)", [...footerSrc.matchAll(/sdf-(\w+)-panel/g)].map((m) => m[1]).join(",") === "play,learn");
  check("wiring: footer CSS is scoped under .sdx-footer, in normal flow (no fixed/sticky)", footerCss.includes(".sdx-footer") && !/position:\s*fixed/.test(footerCss) && !/position:\s*sticky/.test(footerCss) && footerCss.includes("position:relative"));
  check("wiring: footer assets live under public/images/footer/ (7 files)", ["footer-reference.png", "brand.webp", "sky.webp", "landscape.webp", "play-art.webp", "learn-art.webp", "social-art.webp"].every((f) => fs.existsSync(`public/images/footer/${f}`)));
  check("wiring: layout imports the scoped footer CSS", layoutSrc.includes('import "./room/[code]/spydex-footer.css"'));
  check("wiring: AppChrome hides the global Footer on /room/* (no duplication)", appChromeSrc.includes("{!isRoom && <Footer />}"));
  check("wiring: room page renders LobbyFooter after all content", roomSrc.includes("import LobbyFooter") && roomSrc.includes("<LobbyFooter />"));
  check("wiring: footer is constrained to the site container (max-w-7xl, not full-bleed)", /\.sdx-footer\{[^}]*max-width:80rem[^}]*margin-left:auto[^}]*margin-right:auto[^}]*padding-left:1rem[^}]*padding-right:1rem/.test(footerCss));
  // Mobile landscape image (2026-12-09, Sumit: "Phone par bhi landscape
  // image dikhao"): the reference image is never display:none, and the
  // HTML content is visually hidden at ALL widths (unconditional 1px
  // rule, not only above 900px).
  check("wiring: footer image visible at all widths (no display:none on .sdf-reference)", !/\.sdf-reference\{display:none\}/.test(footerCss.replace(/\s+/g, "")));
  check("wiring: footer HTML content visually hidden at all widths (unconditional 1px rule)", footerCss.includes(".sdf-content{position:absolute!important"));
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
  // The hero art is a CSS background on .hero now (not an <img>), and the
  // roster-art is a different crop of the same original image.
  const heroBg = await page.evaluate(() => getComputedStyle(document.querySelector(".sdx-lobby .hero")).backgroundImage);
  const rosterBg = await page.evaluate(() => getComputedStyle(document.querySelector(".sdx-lobby .roster-art")).backgroundImage);
  check("desktop: hero art renders (CSS background)", heroBg.includes("room-lobby-hero.jpg"), heroBg);
  check("desktop: roster-art is the same original art (different crop)", rosterBg.includes("room-lobby-hero.jpg"), rosterBg);
  check("desktop: supplied topbar is the sole header (no global navbar)", (await page.locator(".sdx-lobby .topbar").count()) === 1 && (await page.getByTestId("navbar").count()) === 0);
  check("desktop: no demo-note / sample data renders", !body.includes("UI preview") && !body.includes("sample room data") && !body.includes("AQ2USX") && !body.includes("Guest-6fd177a5"));
  check("desktop: flanking warriors render", (await page.locator('img[src*="sasuke-rinnegan.jpg"]').count()) === 1 && (await page.locator('img[src*="naruto-kcm.jpg"]').count()) === 1);
  check("desktop: title + Room Code pill", body.includes("Lobby Test Room") && body.includes("LOBBY1") && body.includes("Room Code:"));
  check("desktop: 4 mode pills", body.includes("Anime Power Draft") && body.includes("Multiverse") && body.includes("Team Size: 3") && body.includes("Turn: 60s"));
  check("desktop: live bar with real online count", body.includes("Local demo room") && body.includes("1 Online"), body.match(/1 Online/)?.[0] || "no live bar");
  check("desktop: host card shows crown + (Host) + Online", body.includes("DemoDrafter") && body.includes("(Host)") && body.includes("Online"));
  check("desktop: one dashed Invite slot per empty seat (3)", (body.match(/Invite a Player/g) || []).length === 3);
  check("desktop: bottom row has Copy / Invite / QR + START DRAFT", body.includes("Copy Invite Link") && body.includes("Invite Friends") && body.includes("Show QR Code") && body.includes("START DRAFT"));
  check("desktop: universe chips render (6 for Multiverse)", (await page.locator('[title="Naruto"], [title="Dragon Ball"], [title="One Piece"], [title="Bleach"], [title="Jujutsu Kaisen"], [title="Demon Slayer"]').count()) === 6);
  check("desktop: Leave Room + Back buttons render", (await page.getByRole("button", { name: "Leave Room" }).count()) === 1 && (await page.getByRole("button", { name: "Back to home" }).count()) === 1);

  // ---------- Part 2b: settings gear opens the read-only config modal ----------
  await page.getByRole("button", { name: "Room settings" }).click();
  const settingsShown = await soft(page.getByRole("dialog", { name: "Room Settings" }), 5000);
  const settingsBody = (await page.textContent("body")) || "";
  check("settings gear opens the room-config modal with REAL values", settingsShown && settingsBody.includes("Anime Power Draft") && settingsBody.includes("Multiverse") && settingsBody.includes("Team size") && settingsBody.includes("60s") && settingsBody.includes("Public — Listed on Join"));
  await page.screenshot({ path: path.join(OUT, "05-settings-modal.png") });
  await page.getByRole("button", { name: "Close settings" }).click();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("desktop: no horizontal overflow", overflow === 0, `${overflow}px`);
  await page.screenshot({ path: path.join(OUT, "01-lobby-desktop.png"), fullPage: true });

  // ---------- Part 3: invite slot opens the QR modal ----------
  await page.getByRole("button", { name: /Invite a Player/ }).first().click();
  const dialogShown = await soft(page.getByRole("dialog", { name: "Invite Friends" }), 5000);
  const dialogBody = (await page.textContent("body")) || "";
  check("invite slot opens the QR modal", dialogShown && dialogBody.includes("Scan this QR code to join instantly!"));
  await page.screenshot({ path: path.join(OUT, "03-invite-modal.png") });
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
  await page.screenshot({ path: path.join(OUT, "06-leave-confirm.png") });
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
  await page.screenshot({ path: path.join(OUT, "02-lobby-mobile.png"), fullPage: true });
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
  const heroBg = await page.evaluate(() => getComputedStyle(document.querySelector(".sdx-lobby .hero")).backgroundImage);
  check("auction lobby: new hero (not the lot hero) + START AUCTION", heroBg.includes("room-lobby-hero.jpg") && body.includes("Character Auction") && body.includes("START AUCTION") && body.includes("Starting balance $20"), heroBg);
  await page.screenshot({ path: path.join(OUT, "04-auction-lobby.png"), fullPage: true });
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
    const mp4 = path.join(OUT, "room-lobby.mp4");
    execSync(`ffmpeg -y -loglevel error -i ${JSON.stringify(path.join(videoDir, webm))} -c:v libx264 -pix_fmt yuv420p -movflags +faststart ${JSON.stringify(mp4)}`);
    fs.rmSync(videoDir, { recursive: true, force: true });
    const size = fs.statSync(mp4).size;
    check("video: room-lobby.mp4 recorded", size > 10000, `${(size / 1024).toFixed(0)} KB`);
  } else {
    check("video: room-lobby.mp4 recorded", false, "no webm captured");
  }
}

// ---------- Part 10: supplied anime footer at the bottom of the room page ----------
// Desktop 1440x700 (the lobby content is ~921px tall, so at a 700px
// viewport the footer starts well below the fold — it appears only after
// scrolling to the end).
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 700 } });
  await ctx.addInitScript(seedFor(demo, [lobbyRoom]));
  const page = await ctx.newPage();
  attachLog(page, "footer-desktop");
  await page.goto(`${BASE}/room/LOBBY1`, { waitUntil: "networkidle" });
  await page.getByText("Players (1/4)").waitFor({ timeout: 10000 });
  // Exactly one <footer> on the room page: the supplied one. The global
  // footer is hidden on /room/* (AppChrome) — no duplication.
  check("footer: exactly one footer on the room page (the supplied one)", (await page.locator("footer").count()) === 1 && (await page.locator("footer.spydex-footer.sdf-exact").count()) === 1);
  // Normal flow: computed position is relative, never fixed/sticky; the
  // footer is the last child of <main>, after all lobby content.
  const pos = await page.evaluate(() => getComputedStyle(document.querySelector(".spydex-footer")).position);
  const lastChild = await page.evaluate(() => { const m = document.querySelector("main"); return m.lastElementChild?.classList.contains("sdx-footer") ?? false; });
  check("footer: in normal flow (position:relative) and last in <main>", pos === "relative" && lastChild, pos);
  // Not visible on load: it appears only after scrolling to the end.
  // (On this short desktop lobby the footer top sits at ~597px, so at a
  // 700px viewport its first ~100px are already in view — the footer is
  // in normal flow, so that is the page being short, not the footer
  // floating. The below-the-fold behaviour is asserted on mobile, where
  // the stacked lobby is far taller than the viewport. What the desktop
  // check proves here is that the footer IMMEDIATELY follows the lobby
  // content — no gap, no overlay.)
  const gap = await page.evaluate(() => {
    const container = document.querySelector("main > div.relative.mx-auto");
    const footer = document.querySelector(".spydex-footer");
    if (!container || !footer) return -1;
    const c = container.getBoundingClientRect();
    const f = footer.getBoundingClientRect();
    return f.top - c.bottom;
  });
  check("footer: immediately after all page content (no gap, no overlay)", gap >= 0 && gap < 100, `gap=${gap}px`);
  // Desktop >900px: the exact reference image shows at the site
  // container width (not full-bleed); the HTML content is visually
  // hidden (1px clipped) but present for screen readers.
  const refVisible = await page.locator(".spydex-footer .sdf-reference").isVisible();
  const refNatural = await page.evaluate(() => { const img = document.querySelector(".spydex-footer .sdf-reference"); return img ? img.naturalWidth : 0; });
  const contentW = await page.evaluate(() => getComputedStyle(document.querySelector(".spydex-footer .sdf-content")).width);
  // Resize (2026-12-09): the footer matches the website's content width
  // — same max-w-7xl container as the lobby above. Wrapper == lobby
  // container, footer == container minus the px-4 side padding,
  // centered; the exact image scales down proportionally (native
  // 1672:941 aspect ratio kept, no crop, no distortion).
  const widths = await page.evaluate(() => {
    const container = document.querySelector("main > div.relative.mx-auto");
    const wrapper = document.querySelector(".sdx-footer");
    const footer = document.querySelector(".spydex-footer");
    const img = document.querySelector(".spydex-footer .sdf-reference");
    if (!container || !wrapper || !footer || !img) return null;
    const c = container.getBoundingClientRect();
    const w = wrapper.getBoundingClientRect();
    const f = footer.getBoundingClientRect();
    const r = img.getBoundingClientRect();
    return { containerW: c.width, containerLeft: c.left, wrapperW: w.width, footerW: f.width, footerLeft: f.left, imgW: r.width, imgH: r.height };
  });
  const close = (a, b, tol = 3) => Math.abs(a - b) <= tol;
  check("footer desktop: footer width matches the lobby container (max-w-7xl, centered)", !!widths && close(widths.wrapperW, widths.containerW) && close(widths.footerW, widths.containerW - 32) && close(widths.footerLeft, widths.containerLeft + 16), JSON.stringify(widths));
  check("footer desktop: exact image scales proportionally (native 1672:941, no crop/distortion)", !!widths && refVisible && refNatural === 1672 && close(widths.imgW, widths.footerW) && Math.abs(widths.imgW / widths.imgH - 1672 / 941) < 0.01, `natural=${refNatural} img=${widths?.imgW}x${widths?.imgH}`);
  check("footer desktop: HTML content visually hidden (1px, screen-reader only)", contentW === "1px", contentW);
  // Zero links/buttons/focusable controls inside the footer.
  const interactive = await page.locator(".spydex-footer a, .spydex-footer button, .spydex-footer [tabindex], .spydex-footer input, .spydex-footer select").count();
  check("footer: zero links/buttons/focusable controls inside", interactive === 0, `${interactive}`);
  // Play + Learn only.
  const footerText = (await page.locator(".spydex-footer").textContent()) || "";
  check("footer: Play + Learn sections, no Account section", footerText.includes("Play") && footerText.includes("Learn") && footerText.includes("Create Battle") && footerText.includes("How to Play") && !footerText.includes("Account"));
  // Scroll to the end: the footer comes into view.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(400);
  const footerBox = await page.locator(".spydex-footer").boundingBox();
  const inView = !!footerBox && footerBox.y < 700 && footerBox.y + footerBox.height > 0;
  check("footer: appears after scrolling to the end", inView, `top=${footerBox?.y}`);
  // Clicking a decorative option navigates nowhere.
  const urlBefore = page.url();
  await page.locator(".spydex-footer .sdf-option", { hasText: "Create Battle" }).click({ timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(300);
  check("footer: clicking a decorative option does nothing (no navigation)", page.url() === urlBefore, page.url());
  await page.screenshot({ path: path.join(OUT, "07-footer-desktop.png") });
  await page.screenshot({ path: path.join(OUT, "08-footer-fullpage.png"), fullPage: true });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("footer desktop: no horizontal overflow", overflow === 0, `${overflow}px`);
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

// ---------- Part 10c: mobile footer (landscape image, like desktop) ----------
// Sumit 2026-12-09 ("Phone par bhi landscape image dikhao"): the exact
// reference image shows at ALL widths now, including phone — the HTML
// layout is visually hidden (1px, screen-reader only) instead of
// replacing the image. At 390px the image renders ~358x201, a proper
// landscape strip.
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await ctx.addInitScript(seedFor(demo, [lobbyRoom]));
  const page = await ctx.newPage();
  attachLog(page, "footer-mobile");
  await page.goto(`${BASE}/room/LOBBY1`, { waitUntil: "networkidle" });
  await page.getByText("Players (1/4)").waitFor({ timeout: 10000 });
  const refVisible = await page.locator(".spydex-footer .sdf-reference").isVisible();
  const refNatural = await page.evaluate(() => { const img = document.querySelector(".spydex-footer .sdf-reference"); return img ? img.naturalWidth : 0; });
  const contentW = await page.evaluate(() => getComputedStyle(document.querySelector(".spydex-footer .sdf-content")).width);
  // (getBoundingClientRect reports the panel's LAYOUT box, which can be
  // wider than its clipped visible area — the grid's 1fr track sizes by
  // min-content — so visibility is measured by intersecting the panel
  // rect with the 1px clipped content rect: at most 1px can show.)
  const panelVisibleW = await page.evaluate(() => {
    const content = document.querySelector(".spydex-footer .sdf-content");
    const panel = document.querySelector(".spydex-footer .sdf-play-panel");
    if (!content || !panel) return -1;
    const c = content.getBoundingClientRect();
    const p = panel.getBoundingClientRect();
    return Math.max(0, Math.min(p.right, c.right) - Math.max(p.left, c.left));
  });
  check("footer mobile: landscape image visible (not hidden)", refVisible && refNatural === 1672, `natural=${refNatural}`);
  check("footer mobile: HTML content visually hidden (1px, panels not visible)", contentW === "1px" && panelVisibleW <= 1, `contentW=${contentW} panelVisibleW=${panelVisibleW}`);
  // The mobile lobby is far taller than the 844px viewport, so the
  // footer genuinely starts below the fold — it appears only after
  // scrolling to the end.
  const mobileTopBefore = await page.evaluate(() => { const f = document.querySelector(".spydex-footer"); return f ? f.getBoundingClientRect().top : -1; });
  check("footer mobile: NOT visible in the initial viewport (scroll-to-end only)", mobileTopBefore > 844, `top=${mobileTopBefore}`);
  // Resize: the mobile footer also sits inside the same container, and
  // the landscape image scales down proportionally (native 1672:941,
  // no crop, no distortion).
  const mWidths = await page.evaluate(() => {
    const container = document.querySelector("main > div.relative.mx-auto");
    const wrapper = document.querySelector(".sdx-footer");
    const footer = document.querySelector(".spydex-footer");
    const img = document.querySelector(".spydex-footer .sdf-reference");
    if (!container || !wrapper || !footer || !img) return null;
    const c = container.getBoundingClientRect();
    const w = wrapper.getBoundingClientRect();
    const f = footer.getBoundingClientRect();
    const r = img.getBoundingClientRect();
    return { containerW: c.width, containerLeft: c.left, wrapperW: w.width, footerW: f.width, footerLeft: f.left, imgW: r.width, imgH: r.height };
  });
  const mClose = (a, b, tol = 3) => Math.abs(a - b) <= tol;
  check("footer mobile: footer width matches the lobby container (centered)", !!mWidths && mClose(mWidths.wrapperW, mWidths.containerW) && mClose(mWidths.footerW, mWidths.containerW - 32) && mClose(mWidths.footerLeft, mWidths.containerLeft + 16), JSON.stringify(mWidths));
  check("footer mobile: landscape image scales proportionally (native 1672:941, no crop/distortion)", !!mWidths && refVisible && refNatural === 1672 && mClose(mWidths.imgW, mWidths.footerW) && Math.abs(mWidths.imgW / mWidths.imgH - 1672 / 941) < 0.01, `natural=${refNatural} img=${mWidths?.imgW}x${mWidths?.imgH}`);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(400);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("footer mobile: no horizontal overflow", overflow === 0, `${overflow}px`);
  await page.screenshot({ path: path.join(OUT, "09-footer-mobile.png") });
  await ctx.close();
}

// ---------- Part 10d: tablet footer (820px, landscape image, site container) ----------
// Like mobile now: the exact reference image shows at 820px too, and
// the HTML content is visually hidden (1px, screen-reader only).
{
  const ctx = await browser.newContext({ viewport: { width: 820, height: 900 }, hasTouch: true });
  await ctx.addInitScript(seedFor(demo, [lobbyRoom]));
  const page = await ctx.newPage();
  attachLog(page, "footer-tablet");
  await page.goto(`${BASE}/room/LOBBY1`, { waitUntil: "networkidle" });
  await page.getByText("Players (1/4)").waitFor({ timeout: 10000 });
  const refVisible = await page.locator(".spydex-footer .sdf-reference").isVisible();
  const refNatural = await page.evaluate(() => { const img = document.querySelector(".spydex-footer .sdf-reference"); return img ? img.naturalWidth : 0; });
  const contentW = await page.evaluate(() => getComputedStyle(document.querySelector(".spydex-footer .sdf-content")).width);
  check("footer tablet: landscape image visible (not hidden)", refVisible && refNatural === 1672, `natural=${refNatural}`);
  check("footer tablet: HTML content visually hidden (1px)", contentW === "1px", contentW);
  // Same container width as the lobby above; image scales proportionally.
  const tWidths = await page.evaluate(() => {
    const container = document.querySelector("main > div.relative.mx-auto");
    const wrapper = document.querySelector(".sdx-footer");
    const footer = document.querySelector(".spydex-footer");
    const img = document.querySelector(".spydex-footer .sdf-reference");
    if (!container || !wrapper || !footer || !img) return null;
    const c = container.getBoundingClientRect();
    const w = wrapper.getBoundingClientRect();
    const f = footer.getBoundingClientRect();
    const r = img.getBoundingClientRect();
    return { containerW: c.width, containerLeft: c.left, wrapperW: w.width, footerW: f.width, footerLeft: f.left, imgW: r.width, imgH: r.height };
  });
  const tClose = (a, b, tol = 3) => Math.abs(a - b) <= tol;
  check("footer tablet: footer width matches the lobby container (centered)", !!tWidths && tClose(tWidths.wrapperW, tWidths.containerW) && tClose(tWidths.footerW, tWidths.containerW - 32) && tClose(tWidths.footerLeft, tWidths.containerLeft + 16), JSON.stringify(tWidths));
  check("footer tablet: landscape image scales proportionally (native 1672:941, no crop/distortion)", !!tWidths && refVisible && refNatural === 1672 && tClose(tWidths.imgW, tWidths.footerW) && Math.abs(tWidths.imgW / tWidths.imgH - 1672 / 941) < 0.01, `natural=${refNatural} img=${tWidths?.imgW}x${tWidths?.imgH}`);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("footer tablet: no horizontal overflow", overflow === 0, `${overflow}px`);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, "10-footer-tablet.png") });
  await ctx.close();
}

await browser.close();
check("no console/page errors anywhere", log.length === 0, log.slice(0, 5).join(" | "));
const fails = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`\n${results.length - fails} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
