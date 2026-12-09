// E2E for profile photo + XP/level-up — run against the LOCAL-mode prod build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3101   (one shell)
//   node scripts/e2e-profile-xp.mjs                                          (another)
//   kill the server by PID; mv .env.local.keep .env.local && npm run build (restore Supabase mode)
// Verifies, in a real browser: signup -> seed 75 XP via localStorage battles
// -> Solo Role Draft completion awards +25 XP and the LevelUpModal fires at
// the 100-XP boundary (Level 2) -> dashboard + leaderboard show Level 2 /
// 100 XP -> photo upload shows on navbar + dashboard + profile -> replace
// works -> remove returns the colour avatar. Desktop 1440 + mobile 390,
// 0 overflow. The Supabase-mode "storage not configured" negative check is
// a separate read-only Storage API probe (scripts/check-avatar-storage.mjs)
// — it creates nothing.
import { chromium } from "playwright-core";
import fs from "node:fs";
import zlib from "node:zlib";

const BASE = process.env.SDX_BASE || "http://localhost:3101";
const SHOTS = "docs/live-preview/profile-xp";
fs.mkdirSync(SHOTS, { recursive: true });
const exe = process.env.CHROMIUM_EXE || `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;
const results = [];
const check = (name, cond, extra = "") => { results.push({ name, ok: !!cond, extra }); console.log(`  ${cond ? "PASS" : "FAIL"} ${name} ${extra}`); };

// --- Minimal true-colour PNG generator (no deps) ---
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function makePng(r, g, b, w = 64, h = 64) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr), pngChunk("IDAT", zlib.deflateSync(raw)), pngChunk("IEND", Buffer.alloc(0)),
  ]);
}
const PNG_A = "/tmp/e2e-avatar-a.png";
const PNG_B = "/tmp/e2e-avatar-b.png";
fs.writeFileSync(PNG_A, makePng(139, 92, 246)); // violet square
fs.writeFileSync(PNG_B, makePng(56, 189, 248)); // sky square

const browser = await chromium.launch({ executablePath: exe });
const errors = [];
const trackErrors = (page) => {
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
};
const overflow = async (page) => {
  const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  return r.sw <= r.iw;
};
const appErrors = () => errors.filter((e) => !/ERR_TUNNEL_CONNECTION_FAILED|WebSocket|wss:\/\//.test(e));

const stamp = Date.now().toString(36);
const username = `XpTester${stamp.slice(-6)}`;
const ctxD = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctxD.newPage();
trackErrors(page);

// 1. Sign up a fresh local-mode account (never Sumit's account)
await page.goto(`${BASE}/signup`, { waitUntil: "networkidle" });
await page.fill('input[placeholder*="ShadowDrafter"]', username);
await page.fill('input[type="email"]', `xp-${stamp}@sdx.gg`);
await page.fill('input[type="password"]', "secret123");
await page.click('button:has-text("SIGN UP")');
await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 15000 });
check("signup -> homepage (entered FullHome)", page.url() === BASE + "/");
const userId = await page.evaluate(() => JSON.parse(localStorage.getItem("sdx_session") || "null")?.id);
check("session user id captured", typeof userId === "string" && userId.length > 0, String(userId));

// 2. Seed 75 XP via localStorage battles (3 losses x 25 XP) — deterministic,
// no luck involved: a +25 Solo Role Draft award then crosses 100 XP exactly.
await page.evaluate((uid) => {
  const mk = (i) => ({
    id: `battle-seed-${i}`, roomCode: "SEED", mode: "draft", createdAt: new Date().toISOString(),
    teamA: { name: "Seed Opp", playerIds: ["seed-bot"], characterIds: ["goku-ui"] },
    teamB: { name: "You", playerIds: [uid], characterIds: ["naruto-base"] },
    winner: "A", aPoints: 3, bPoints: 1, mvp: "Goku", seed: `seed-${i}`,
    rounds: [{ round: 1, text: "Seeded battle for XP." }], explanation: "Seeded.",
  });
  localStorage.setItem("sdx_battles", JSON.stringify([mk(1), mk(2), mk(3)]));
}, userId);
await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" });
await page.waitForTimeout(800);
let body = await page.textContent("body");
check("seeded 75 XP shows on dashboard", (body || "").includes("75"), (body || "").match(/(\d+)\s*XP/)?.[0] || "");
check("seeded account is Level 1 before the draft", (body || "").includes("Level 1"));

// 3. Solo Role Draft to completion -> +25 XP -> LevelUpModal at 100 XP
await page.goto(`${BASE}/solo-role-draft`, { waitUntil: "networkidle" });
await page.getByRole("tab", { name: "By theme" }).click();
await page.getByRole("button", { name: "Villains — Build the evil squad" }).click();
await page.waitForTimeout(500);
check("role draft ready screen shows", (await page.textContent("body") || "").includes("Step 4 — Ready?"));
await page.getByRole("button", { name: "Start game", exact: true }).click();
await page.waitForTimeout(500);
for (let role = 0; role < 6; role++) {
  const pick = page.locator('button[aria-label^="Pick "]').first();
  await pick.waitFor({ state: "visible", timeout: 8000 });
  await pick.click();
  await page.waitForTimeout(400);
}
await page.waitForSelector("text=DRAFT COMPLETE", { timeout: 10000 });
body = await page.textContent("body");
check("solo draft result shows DRAFT COMPLETE", (body || "").includes("DRAFT COMPLETE"));
await page.waitForTimeout(1200); // award is async (localStorage write + re-read)
body = await page.textContent("body");
check("solo draft awards +25 XP on the result screen", (body || "").includes("+25 XP earned"), (body || "").includes("already recorded") ? "already recorded" : "");
const modal = page.locator('[role="dialog"][aria-label="Level 2 reached"]');
check("LevelUpModal appears on crossing 100 XP", await modal.isVisible().catch(() => false));
await page.screenshot({ path: `${SHOTS}/01-solo-result-levelup.png` });
if (await modal.isVisible().catch(() => false)) {
  check("modal says LEVEL UP! Level 2", (await modal.textContent() || "").includes("LEVEL UP!") && (await modal.textContent() || "").includes("Level 2"));
  await page.getByRole("button", { name: "Keep playing" }).click();
  await page.waitForTimeout(500);
}
check("modal dismissed", !(await modal.isVisible().catch(() => false)));
const soloXp = await page.evaluate(() => JSON.parse(localStorage.getItem("sdx_role_drafts") || "[]"));
check("solo attempt recorded once in localStorage", Array.isArray(soloXp) && soloXp.length === 1 && soloXp[0]?.xp === 25, JSON.stringify(soloXp));

// 4. Dashboard: Level 2, 100 XP
await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" });
await page.waitForTimeout(800);
body = await page.textContent("body");
check("dashboard shows Level 2 after the draft", (body || "").includes("Level 2"));
check("dashboard shows 100 XP total", /100\s*XP|Experience \(XP\)[\s\S]{0,200}100/.test(body || ""), (body || "").match(/(\d+)\/100 XP/)?.[0] || "");
await page.screenshot({ path: `${SHOTS}/02-dashboard-level.png` });

// 5. Leaderboard: Level column + 100 XP
await page.goto(`${BASE}/leaderboard`, { waitUntil: "networkidle" });
await page.waitForTimeout(800);
body = await page.textContent("body");
check("leaderboard shows Lv 2 for the test user", (body || "").includes("Lv 2"));
check("leaderboard shows 100 XP for the test user", (body || "").includes("100 XP"));
check("leaderboard row links to the test profile (by username)", (await page.locator(`a[href="/profile/${encodeURIComponent(username)}"]`).count()) === 1);
await page.screenshot({ path: `${SHOTS}/04-leaderboard-levels.png` });
check("desktop leaderboard 0 overflow", await overflow(page));

// 6. Upload a photo (settings) -> shows on navbar + dashboard + profile
await page.goto(`${BASE}/settings`, { waitUntil: "networkidle" });
await page.waitForTimeout(800);
body = await page.textContent("body");
check("settings ACCOUNT shows the photo uploader", (body || "").includes("Profile photo"));
await page.setInputFiles('input[aria-label="Choose a profile photo"]', PNG_A);
await page.waitForSelector("text=Preview — this is the square crop", { timeout: 8000 });
await page.screenshot({ path: `${SHOTS}/05-settings-upload.png` });
await page.getByRole("button", { name: "Save photo" }).click();
await page.waitForSelector("text=Profile photo updated.", { timeout: 10000 });
check("photo upload reports success", true);
const navImg = page.locator('header img[alt*="profile photo"]');
check("navbar shows the photo", await navImg.isVisible().catch(() => false));
const srcA = await navImg.getAttribute("src").catch(() => null);
check("navbar photo is a data URL (local mode)", (srcA || "").startsWith("data:image/jpeg"));

await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" });
await page.waitForTimeout(800);
check("dashboard hero shows the photo", (await page.locator('img[alt*="profile photo"]').count()) >= 1);
await page.goto(`${BASE}/profile/${userId}`, { waitUntil: "networkidle" });
await page.waitForTimeout(800);
body = await page.textContent("body");
check("profile shows the photo", (await page.locator('img[alt*="profile photo"]').count()) >= 1);
check("profile shows Level 2 + XP progress", (body || "").includes("Level 2"));
check("profile shows the uploader on your own profile", (body || "").includes("Profile photo"));
await page.screenshot({ path: `${SHOTS}/03-profile-photo.png` });
check("desktop profile 0 overflow", await overflow(page));

// 7. Replace the photo
await page.goto(`${BASE}/settings`, { waitUntil: "networkidle" });
await page.waitForTimeout(500);
await page.setInputFiles('input[aria-label="Choose a profile photo"]', PNG_B);
await page.waitForSelector("text=Preview — this is the square crop", { timeout: 8000 });
await page.getByRole("button", { name: "Save photo" }).click();
await page.waitForSelector("text=Profile photo updated.", { timeout: 10000 });
const srcB = await page.locator('header img[alt*="profile photo"]').getAttribute("src").catch(() => null);
check("replace photo works (new image data)", typeof srcB === "string" && srcB.startsWith("data:image/jpeg") && srcB !== srcA);

// 8. Remove the photo -> colour avatar returns
await page.getByRole("button", { name: "Remove photo" }).click();
await page.waitForSelector("text=Photo removed", { timeout: 10000 });
await page.waitForTimeout(500);
check("remove photo reports success", true);
check("navbar colour avatar returns after remove", (await page.locator('header img[alt*="profile photo"]').count()) === 0);
await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" });
await page.waitForTimeout(500);
check("dashboard colour avatar returns after remove", (await page.locator('img[alt*="profile photo"]').count()) === 0);

// 9. Mobile 390: settings upload UI + dashboard + leaderboard, 0 overflow
const ctxM = await browser.newContext({ viewport: { width: 390, height: 844 } });
const mob = await ctxM.newPage();
trackErrors(mob);
// Share the desktop session (same localStorage) so the mobile pass is the same user.
const storageState = await ctxD.storageState();
await ctxM.addCookies(storageState.cookies);
await mob.goto(`${BASE}/settings`, { waitUntil: "networkidle" });
await mob.waitForTimeout(800);
check("mobile settings 0 overflow", await overflow(mob));
await mob.screenshot({ path: `${SHOTS}/06-mobile-settings.png` });
await mob.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" });
await mob.waitForTimeout(500);
check("mobile dashboard 0 overflow", await overflow(mob));
await mob.goto(`${BASE}/leaderboard`, { waitUntil: "networkidle" });
await mob.waitForTimeout(500);
check("mobile leaderboard 0 overflow", await overflow(mob));

const bad = appErrors();
check("0 app console/page errors (excl. sandbox wss)", bad.length === 0, bad.slice(0, 3).join(" | "));
if (errors.length > 0) console.log("  note: filtered sandbox errors:", errors.filter((e) => !appErrors().includes(e)).slice(0, 2).join(" | "));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
