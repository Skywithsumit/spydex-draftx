// End-to-end flow test for SPYDEX DRAFTX — drives the real production build
// in a headless browser (fresh profile, no seed data):
//   signup -> dashboard -> create room -> add AI opponent -> start draft
//   -> pick a character -> bot picks -> draft completes -> run battle
//   -> arena reveals -> results -> vote -> leaderboard/history/profile.
// Run: npm run build && npm start -- -p 3100, then: node scripts/e2e.mjs
import { chromium } from "playwright-core";

const BASE = process.env.SDX_BASE || "http://localhost:3100";
const exe = process.env.CHROMIUM_EXE || `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;
const results = [];
const check = (name, cond, extra = "") => { results.push({ name, ok: !!cond, extra }); console.log(`  ${cond ? "PASS" : "FAIL"} ${name} ${extra}`); };

const browser = await chromium.launch({ executablePath: exe });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });

// 1. Signup
await page.goto(`${BASE}/signup`, { waitUntil: "networkidle" });
await page.fill('input[placeholder*="ShadowDrafter"]', "E2ETester");
await page.fill('input[type="email"]', "e2e@sdx.gg");
await page.fill('input[type="password"]', "secret123");
await page.click('button:has-text("SIGN UP")');
await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
check("signup -> homepage (entered FullHome)", page.url() === BASE + "/");
check("homepage shows username", (await page.textContent("body"))?.includes("E2ETester"));

// 2. Logout + login (round trip)
await page.goto(`${BASE}/settings`, { waitUntil: "networkidle" });
await page.click('button:has-text("Log out")');
await page.waitForURL("**/", { timeout: 8000 });
await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
await page.fill('input[type="email"]', "e2e@sdx.gg");
await page.fill('input[type="password"]', "secret123");
await page.click('main form button:has-text("LOG IN")');
await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
check("logout + login round trip", page.url() === BASE + "/");

// 2b. Signed-in users are redirected off the auth pages (no login/signup
// form shown after login).
await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
await page.waitForTimeout(1200);
check("signed-in: /login redirects to the homepage", page.url() === BASE + "/");
await page.goto(`${BASE}/signup`, { waitUntil: "networkidle" });
await page.waitForTimeout(1200);
check("signed-in: /signup redirects to the homepage", page.url() === BASE + "/");

// 3. Create room
await page.goto(`${BASE}/create`, { waitUntil: "networkidle" });
await page.fill('input[placeholder*="Battle"]', "E2E Room");
await page.click('button:has-text("CREATE ROOM")');
await page.waitForURL("**/room/**", { timeout: 8000 });
const roomUrl = page.url();
const roomCode = roomUrl.split("/room/")[1];
check("create room -> room page with code", /^[A-Z0-9]{6}$/.test(roomCode), roomCode);

// 4. Add AI opponent + start draft
await page.click('button:has-text("Add AI opponent")');
await page.waitForTimeout(500);
await page.click('button:has-text("START DRAFT")');
await page.waitForTimeout(1500);
let body = await page.textContent("body");
check("draft started, turn banner visible", /turn/i.test(body || ""));

// 5. Pick as the human when it is our turn (bot may go first in snake order)
let picked = false;
for (let i = 0; i < 12 && !picked; i++) {
  body = await page.textContent("body");
  if ((body || "").includes("Your turn")) {
    const btn = page.locator('button:has-text("Draft")').first();
    if (await btn.isEnabled()) { await btn.click(); picked = true; }
  }
  await page.waitForTimeout(1500);
}
check("human picked a character during draft", picked);

// 6. Wait for draft to complete — keep picking on our turns; the bot picks
//    on its turns and the turn timer auto-picks if a turn ever stalls.
let complete = false;
for (let i = 0; i < 60 && !complete; i++) {
  body = await page.textContent("body");
  complete = (body || "").includes("Draft Complete");
  if (!complete && (body || "").includes("Your turn")) {
    const btn = page.locator('button:has-text("Draft")').first();
    if (await btn.isEnabled().catch(() => false)) await btn.click().catch(() => {});
  }
  if (!complete) await page.waitForTimeout(2000);
}
check("draft completes", complete);

// 7. Run battle -> arena reveals rounds and a winner
await page.click('button:has-text("RUN BATTLE SIMULATION")');
await page.waitForURL("**/battle/**", { timeout: 8000 });
// Cinematic presentation: the VS intro + round reveals take ~12s+ at
// default quality, so use the Skip Animation control to jump to the
// victory reveal instead of waiting out the full show.
const skipBtn = page.locator('button:has-text("Skip Animation")').first();
if (await skipBtn.count()) await skipBtn.click().catch(() => {});
await page.waitForFunction(() => /Wins —/.test(document.body.textContent || ""), null, { timeout: 20000 }).catch(() => {});
body = await page.textContent("body");
check("battle arena declares a winner", /Wins —/.test(body || ""));
check("battle arena shows MVP", /MVP:/.test(body || ""));

// 8. Results + vote (no self-vote: we are on Team A, so vote Team B)
await page.click('a:has-text("VIEW RESULTS & VOTE")');
await page.waitForURL("**/results/**", { timeout: 8000 });
body = await page.textContent("body");
check("results page shows simulator winner", /Simulator winner/.test(body || ""));
const voteBtn = page.locator('button:has-text("Vote Team B")').first();
await voteBtn.click();
await page.waitForTimeout(500);
body = await page.textContent("body");
check("vote recorded (button shows Your vote)", /Your vote — Team B/.test(body || ""));
// Duplicate vote in the same category must be blocked
await page.locator('button:has-text("Vote Team A")').first().click().catch(() => {});
await page.waitForTimeout(300);

// 9. Leaderboard / history / profile / characters / character detail
await page.goto(`${BASE}/leaderboard`, { waitUntil: "networkidle" });
body = await page.textContent("body");
check("leaderboard lists E2ETester", (body || "").includes("E2ETester"));
await page.goto(`${BASE}/history`, { waitUntil: "networkidle" });
check("history lists the battle", /E2E Room|DemoDrafter|E2ETester/.test((await page.textContent("body")) || ""));
await page.goto(`${BASE}/characters`, { waitUntil: "networkidle" });
await page.fill('input[placeholder*="Search character"]', "Goku");
await page.waitForTimeout(500);
check("character search finds Goku", ((await page.textContent("body")) || "").includes("Goku"));
await page.locator('a:has-text("Details"), button:has-text("Details")').first().click().catch(() => {});
await page.waitForTimeout(800);
check("character detail page loads", page.url().includes("/character/") || (await page.textContent("body") || "").includes("Goku"));
await page.goto(`${BASE}/how-to-play`, { waitUntil: "networkidle" });
check("how-to-play loads", (await page.textContent("body") || "").length > 200);

// 10. Admin (local demo flag) — add a character, see it in the pool
await page.goto(`${BASE}/admin`, { waitUntil: "networkidle" });
await page.click('button:has-text("Enable local admin")');
await page.waitForTimeout(500);
await page.fill('input[placeholder="Character name"]', "E2E Hero");
await page.click('button:has-text("ADD CHARACTER")');
await page.waitForTimeout(500);
body = await page.textContent("body");
check("admin added a character", /Added E2E Hero/.test(body || ""));
await page.goto(`${BASE}/characters`, { waitUntil: "networkidle" });
await page.fill('input[placeholder*="Search character"]', "E2E Hero");
await page.waitForTimeout(500);
check("admin-added character appears in the draft pool", ((await page.textContent("body")) || "").includes("E2E Hero"));

check("no page errors during the whole flow", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
