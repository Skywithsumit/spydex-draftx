// Homepage-restore check for SPYDEX DRAFTX — proves the pre-clean-look
// homepage (HEAD bf66dbb) is back after the clean-look revert:
//   hero + Daily Draft card + Featured Battle + $20 banner + Solo Role Draft
//   + Collection cards + marquee + Popular Characters + How It Works +
//   Trending Challenges + Community Activity + FAQ, old navbar with links
//   and SignInModal, plus the profile-photo UserAvatar in the navbar.
// Run: npm run build (local-mode .env.local) && npm start -- -p 3100,
// then: node scripts/e2e-homepage-restored.mjs
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";

const BASE = process.env.SDX_BASE || "http://localhost:3100";
const exe = process.env.CHROMIUM_EXE || `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;
const OUT = "docs/live-preview/homepage-restored";
mkdirSync(OUT, { recursive: true });

const results = [];
const check = (name, cond, extra = "") => { results.push({ name, ok: !!cond, extra }); console.log(`  ${cond ? "PASS" : "FAIL"} ${name} ${extra}`); };

const browser = await chromium.launch({ executablePath: exe });

// ---------- Desktop 1440 ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });

  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  const body = (await page.textContent("body")) || "";
  check("desktop: hero headline renders", /Draft\./.test(body) && /Dominate\./.test(body));
  check("desktop: old navbar links present", ["Characters", "Universes", "Leaderboard", "How to Play"].every((t) => body.includes(t)));
  check("desktop: no clean-look single MENU button", !(await page.locator('[data-testid="navbar-menu-btn"]').count()));
  check("desktop: Daily Draft card", body.includes("DAILY DRAFT"));
  check("desktop: Featured Battle card", body.includes("FEATURED BATTLE"));
  check("desktop: $20 banner", body.includes("$20 DRAFT CHALLENGE"));
  check("desktop: Solo Role Draft + Collection cards", body.includes("Solo Role Draft") && body.includes("Your Collection"));
  check("desktop: marquee", body.includes("FROM THE MULTIVERSE"));
  check("desktop: Popular Characters", body.includes("Popular Characters"));
  check("desktop: How It Works", body.includes("How It Works"));
  check("desktop: Trending Challenges", body.includes("Trending Challenges"));
  check("desktop: Community Activity", body.includes("Community Activity"));
  check("desktop: FAQ", body.includes("Questions"));
  check("desktop: party-code form", body.includes("Party Code") || body.includes("party code"));

  // Old navbar SignInModal still works
  await page.click('header button:has-text("Log in")');
  await page.waitForTimeout(600);
  const modal = await page.textContent("body");
  check("desktop: Log in opens SignInModal", /Continue with Google|Sign in/i.test(modal || ""));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);

  // Profile-photo avatar in the navbar: sign up, then the navbar shows the
  // username with the UserAvatar (colour initials when no photo uploaded).
  await page.goto(`${BASE}/signup`, { waitUntil: "networkidle" });
  await page.fill('input[placeholder*="ShadowDrafter"]', "RestoreTester");
  await page.fill('input[type="email"]', "restore@sdx.gg");
  await page.fill('input[type="password"]', "secret123");
  await page.click('button:has-text("SIGN UP")');
  await page.waitForURL("**/dashboard", { timeout: 8000 });
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  const nav = await page.locator("header").textContent();
  check("desktop: navbar shows logged-in user + avatar", (nav || "").includes("RestoreTester"));
  const avatar = page.locator("header a[href='/dashboard'] span, header a[href='/dashboard'] img").first();
  check("desktop: navbar avatar element renders", (await avatar.count()) > 0);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("desktop: 0 horizontal overflow", overflow === 0, `overflow=${overflow}px`);
  check("desktop: 0 console/page errors", errors.length === 0, errors.join(" | ").slice(0, 200));
  await page.screenshot({ path: `${OUT}/01-home-desktop.png` });
  await ctx.close();
}

// ---------- Mobile 390 ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });

  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  const body = (await page.textContent("body")) || "";
  check("mobile: hero renders", /Draft\./.test(body));
  check("mobile: Daily Draft card", body.includes("DAILY DRAFT"));
  check("mobile: $20 banner", body.includes("$20 DRAFT CHALLENGE"));
  check("mobile: Solo/Collection cards", body.includes("Solo Role Draft") && body.includes("Your Collection"));
  check("mobile: FAQ", body.includes("Questions"));
  check("mobile: marquee", body.includes("FROM THE MULTIVERSE"));

  // Old mobile SAKURA MENU opens via the hamburger
  await page.click('header button.menu-btn');
  await page.waitForTimeout(600);
  const menu = await page.textContent("body");
  check("mobile: SAKURA MENU opens", /SAKURA MENU/.test(menu || "") && (menu || "").includes("Characters"));
  await page.screenshot({ path: `${OUT}/02-menu-mobile.png` });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("mobile: 0 horizontal overflow", overflow === 0, `overflow=${overflow}px`);
  check("mobile: 0 console/page errors", errors.length === 0, errors.join(" | ").slice(0, 200));
  await page.screenshot({ path: `${OUT}/03-home-mobile.png` });
  await ctx.close();
}

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed, ${failed.length} failed`);
if (failed.length) process.exit(1);
