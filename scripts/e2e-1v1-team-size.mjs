// 1v1 team-size enforcement check — drives the real production build in a
// headless browser (fresh profile, local mode):
//   signup -> /create -> pick "1v1 Character Battle" -> team-size slider is
//   locked at 1 with the 1v1 note -> create room -> stored room has
//   teamSize 1 and rounds 1 (never a 5-character 1v1 team).
// Run: npm run build (local mode) && npm start -- -p 3100, then:
//   node scripts/e2e-1v1-team-size.mjs
import { chromium } from "playwright-core";

const BASE = process.env.SDX_BASE || "http://localhost:3100";
const exe = process.env.CHROMIUM_EXE || `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;
const results = [];
const check = (name, cond, extra = "") => { results.push({ name, ok: !!cond, extra }); console.log(`  ${cond ? "PASS" : "FAIL"} ${name} ${extra}`); };

const browser = await chromium.launch({ executablePath: exe });

async function runDesktop() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });

  // Signup (local mode)
  await page.goto(`${BASE}/signup`, { waitUntil: "networkidle" });
  await page.fill('input[placeholder*="ShadowDrafter"]', "OneVOneTester");
  await page.fill('input[type="email"]', "onevone@sdx.gg");
  await page.fill('input[type="password"]', "secret123");
  await page.click('button:has-text("SIGN UP")');
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("desktop: signup -> homepage (entered FullHome)", page.url() === BASE + "/");

  // Create page, pick 1v1 mode
  await page.goto(`${BASE}/create`, { waitUntil: "networkidle" });
  await page.locator("select").first().selectOption("1v1");
  await page.waitForTimeout(300);
  const body = await page.textContent("body");
  check("desktop: 1v1 note shown", (body || "").includes("one character each, head to head"));
  check("desktop: team-size label shows 1 for 1v1", (body || "").includes("Team size (draft rounds): 1 (1 character each in 1v1 mode)"));
  const slider = page.locator('input[type="range"]').first();
  check("desktop: team-size slider disabled in 1v1 mode", await slider.isDisabled());
  check("desktop: team-size slider value is 1", (await slider.inputValue()) === "1");

  // Create the room and verify the stored room
  await page.fill('input[placeholder*="Battle"]', "1v1 Test Room");
  await page.click('button:has-text("CREATE ROOM")');
  await page.waitForURL("**/room/**", { timeout: 8000 });
  const roomCode = page.url().split("/room/")[1];
  check("desktop: 1v1 room created with code", /^[A-Z0-9]{6}$/.test(roomCode), roomCode);
  const stored = await page.evaluate((code) => {
    const rooms = JSON.parse(localStorage.getItem("sdx_rooms") || "[]");
    return rooms.find((r) => r.code === code) || null;
  }, roomCode);
  check("desktop: stored 1v1 room has teamSize 1", stored !== null && stored.teamSize === 1, stored ? `teamSize=${stored.teamSize}` : "room not found");
  check("desktop: stored 1v1 room has rounds 1", stored !== null && stored.rounds === 1, stored ? `rounds=${stored.rounds}` : "room not found");
  check("desktop: stored 1v1 room mode is 1v1", stored !== null && stored.mode === "1v1");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("desktop: no horizontal overflow on room page", overflow === 0, `overflow=${overflow}px`);
  check("desktop: 0 console/page errors", errors.length === 0, errors.join(" | ").slice(0, 200));
  await ctx.close();
}

async function runMobile() {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto(`${BASE}/signup`, { waitUntil: "networkidle" });
  await page.fill('input[placeholder*="ShadowDrafter"]', "OneVOneMobile");
  await page.fill('input[type="email"]', "onevone-m@sdx.gg");
  await page.fill('input[type="password"]', "secret123");
  await page.click('button:has-text("SIGN UP")');
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  await page.goto(`${BASE}/create`, { waitUntil: "networkidle" });
  await page.locator("select").first().selectOption("1v1");
  await page.waitForTimeout(300);
  const body = await page.textContent("body");
  check("mobile: team-size label shows 1 for 1v1", (body || "").includes("Team size (draft rounds): 1 (1 character each in 1v1 mode)"));
  const slider = page.locator('input[type="range"]').first();
  check("mobile: team-size slider disabled in 1v1 mode", await slider.isDisabled());
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("mobile: no horizontal overflow on create page", overflow === 0, `overflow=${overflow}px`);
  check("mobile: 0 console/page errors", errors.length === 0, errors.join(" | ").slice(0, 200));
  await ctx.close();
}

await runDesktop();
await runMobile();
await browser.close();
const fail = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - fail}/${results.length} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
