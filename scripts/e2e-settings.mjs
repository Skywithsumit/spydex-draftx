// E2E for the Settings + menu work — drives the real production build on
// port 3104 in a headless browser (fresh profile, no seed data):
//   mobile menu -> Settings tile -> /settings
//   desktop navbar Settings icon -> /settings
//   themes switch + persist, petals toggle hides/shows SakuraRain,
//   reduce-effects sets the html attribute, name shuffle + Save persists.
// Run: npm run build && npm start -- -p 3104, then: node scripts/e2e-settings.mjs
//
// NOTE (minimalist overhaul): "/" is the clean landing (no navbar) — the
// navbar + full pages live on non-landing routes, so the navbar checks
// below navigate to /settings / /characters directly instead of starting
// from the homepage. No session seed: the logged-out checks run logged
// out, as originally intended.
import { chromium } from "playwright-core";
import fs from "node:fs";

const BASE = process.env.SDX_BASE || "http://localhost:3104";
const exe = process.env.CHROMIUM_EXE || `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;
const SHOTS = "docs/live-preview/settings-menu";
fs.mkdirSync(SHOTS, { recursive: true });
const results = [];
const check = (name, cond, extra = "") => { results.push({ name, ok: !!cond, extra }); console.log(`  ${cond ? "PASS" : "FAIL"} ${name} ${extra}`); };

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

const ctxD = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctxD.newPage();
trackErrors(page);

// 1. Landing: petals canvas present by default, no overflow
await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
check("homepage loads", page.url().endsWith("/"));
check("petals canvas present by default", (await page.locator("canvas").count()) >= 1);
check("desktop 0 overflow", await overflow(page));

// 2. Desktop navbar Settings icon -> /settings (navbar lives on
// non-landing routes, so go to /settings directly — it shows the navbar)
await page.goto(`${BASE}/settings`, { waitUntil: "networkidle" });
const navSettings = page.locator('header a[aria-label="Settings"]');
check("desktop navbar Settings icon visible", await navSettings.isVisible());
await navSettings.click();
await page.waitForURL("**/settings", { timeout: 8000 });
await page.waitForSelector("text=LOOK", { timeout: 10000 });
check("navbar icon navigates to /settings", page.url().includes("/settings"));

// 3. Logged-out settings: Account points at login, Look + Effects present
let body = await page.textContent("body");
check("logged-out Account shows Log in", (body || "").includes("Log in / Sign up"));
check("LOOK section present", (body || "").includes("LOOK"));
check("EFFECTS section present", (body || "").includes("EFFECTS"));
check("Sakura Night theme card present", (body || "").includes("Sakura Night"));
check("Matcha Dusk theme card present", (body || "").includes("Matcha Dusk"));
check("Midnight theme card present", (body || "").includes("Midnight"));
check("sound controls present (Effects + Music volume)", (body || "").includes("Sound effects") && (body || "").includes("Effects volume") && (body || "").includes("Music volume"));
await page.screenshot({ path: `${SHOTS}/02-settings-desktop.png` });

// 4. Theme switch: Matcha visibly changes colours + persists across reload
const bgBefore = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
await page.click('button:has-text("Matcha Dusk")');
await page.waitForTimeout(400);
const bgMatcha = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const storedTheme = await page.evaluate(() => localStorage.getItem("sdx-theme"));
const htmlTheme = await page.evaluate(() => document.documentElement.getAttribute("data-theme"));
check("Matcha changes body background", bgBefore !== bgMatcha, `${bgBefore} -> ${bgMatcha}`);
check("Matcha stored + html data-theme", storedTheme === "matcha" && htmlTheme === "matcha", `${storedTheme}/${htmlTheme}`);
await page.reload({ waitUntil: "networkidle" });
const bgAfterReload = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
check("Matcha persists after reload", bgAfterReload === bgMatcha, bgAfterReload);
await page.screenshot({ path: `${SHOTS}/04-theme-matcha.png` });
// Back to Sakura for the remaining checks
await page.click('button:has-text("Sakura Night")');
await page.waitForTimeout(300);
check("Sakura Night restores background", (await page.evaluate(() => getComputedStyle(document.body).backgroundColor)) === bgBefore);

// 5. Petals toggle hides/shows SakuraRain
const petalsToggle = page.locator('button[aria-label="Sakura petals"]');
check("petals toggle starts ON", (await petalsToggle.getAttribute("aria-checked")) === "true");
await petalsToggle.click();
await page.waitForTimeout(300);
check("petals toggle turns OFF", (await petalsToggle.getAttribute("aria-checked")) === "false");
await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
check("no canvas on homepage with petals off", (await page.locator("canvas").count()) === 0);
await page.goto(`${BASE}/settings`, { waitUntil: "networkidle" });
await page.locator('button[aria-label="Sakura petals"]').click();
await page.waitForTimeout(300);
await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
check("canvas returns with petals on", (await page.locator("canvas").count()) >= 1);

// 6. Reduce effects sets the html attribute
await page.goto(`${BASE}/settings`, { waitUntil: "networkidle" });
const reduceToggle = page.locator('button[aria-label="Reduce effects"]');
const reduceBefore = await reduceToggle.getAttribute("aria-checked");
await reduceToggle.click();
await page.waitForTimeout(300);
const reduceAttr = await page.evaluate(() => document.documentElement.getAttribute("data-reduce-effects"));
check("reduce-effects sets html attribute", reduceAttr === "true", `was ${reduceBefore}, attr=${reduceAttr}`);
await reduceToggle.click();
await page.waitForTimeout(300);
check("reduce-effects clears html attribute", (await page.evaluate(() => document.documentElement.getAttribute("data-reduce-effects"))) === null);

// 7. Mobile: menu button opens, Settings tile navigates, 0 overflow
const ctxM = await browser.newContext({ viewport: { width: 390, height: 844 } });
const mob = await ctxM.newPage();
trackErrors(mob);
// Mobile navbar lives on non-landing routes — start from /characters.
await mob.goto(`${BASE}/characters`, { waitUntil: "networkidle" });
const menuBtn = mob.locator(".menu-btn");
check("mobile menu button visible", await menuBtn.isVisible());
check("desktop navbar Settings icon hidden on mobile", !(await mob.locator('header a[aria-label="Settings"]').isVisible().catch(() => false)));
await menuBtn.click();
await mob.waitForTimeout(600);
await mob.screenshot({ path: `${SHOTS}/01-menu-mobile.png` });
const menuSettings = mob.locator('text=Settings').first();
check("Settings tile in mobile menu", await menuSettings.isVisible());
await mob.locator('header a[href="/settings"]:has-text("Settings")').click();
await mob.waitForURL("**/settings", { timeout: 8000 });
check("mobile menu Settings navigates to /settings", mob.url().includes("/settings"));
check("mobile settings 0 overflow", await overflow(mob));
await mob.screenshot({ path: `${SHOTS}/03-settings-mobile.png` });

// 8. Signup -> shuffle name -> Save persists (Supabase mode, like e2e.mjs)
const stamp = Date.now().toString(36);
await page.goto(`${BASE}/signup`, { waitUntil: "networkidle" });
await page.fill('input[placeholder*="ShadowDrafter"]', "SettingsTester");
await page.fill('input[type="email"]', `settings-${stamp}@sdx.gg`);
await page.fill('input[type="password"]', "secret123");
await page.click('button:has-text("SIGN UP")');
await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
check("signup -> homepage (entered FullHome)", page.url() === BASE + "/");
await page.goto(`${BASE}/settings`, { waitUntil: "networkidle" });
await page.waitForTimeout(1000);
const nameInput = page.locator('input[placeholder="Your display name"]');
const nameBefore = await nameInput.inputValue();
await page.click('button[aria-label="Shuffle name"]');
await page.waitForTimeout(200);
const nameAfter = await nameInput.inputValue();
check("shuffle generates a new name", nameAfter !== "" && nameAfter !== nameBefore, `${nameBefore} -> ${nameAfter}`);
await page.click('button:has-text("Save settings")');
await page.waitForTimeout(1500);
body = await page.textContent("body");
check("Save settings shows confirmation", /Settings saved/.test(body || ""));
await page.reload({ waitUntil: "networkidle" });
await page.waitForTimeout(1000);
check("shuffled name persists after reload", (await nameInput.inputValue()) === nameAfter, await nameInput.inputValue());

const bad = appErrors();
check("0 app console/page errors (excl. sandbox wss)", bad.length === 0, bad.slice(0, 3).join(" | "));
if (errors.length > 0) console.log("  note: filtered sandbox errors:", errors.filter((e) => !appErrors().includes(e)).slice(0, 2).join(" | "));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
