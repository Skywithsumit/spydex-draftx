// E2E for the /games hub (14 Games, Phase 1 integration) — run against the
// LOCAL-mode production build:
//   NEXT_PUBLIC_SUPABASE_URL= NEXT_PUBLIC_SUPABASE_ANON_KEY= npm run build
//   npm start -- -p 3100   (one shell)
//   node scripts/e2e-14g-hub.mjs
// Verifies: hub hero + featured card render; all 14 mode tiles present;
// the 5 live modes are real links that load their routes; the 9 Phase 2
// modes are "Coming soon" NON-links (no <a> / <button> inside the tile);
// the navbar carries a real Games entry (desktop nav + mobile menu); 0 horizontal overflow
// and 0 console/page errors on desktop 1440 + mobile 390.
// The pre-existing `getServerSnapshot should be cached` warning from
// src/lib/preferences.ts:194 is a dev-mode warning and is filtered out.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3100";
const OUT = path.resolve("docs/live-preview/14-games/hub");
fs.mkdirSync(OUT, { recursive: true });

const exe = process.env.CHROMIUM_EXE || `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;
const results = [];
function check(name, cond, extra = "") {
  results.push(cond);
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${extra ? ` — ${extra}` : ""}`);
}
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const LIVE = [
  { name: "Role Draft", href: "/games/role-draft" },
  { name: "Mystery Auction", href: "/games/mystery-auction" },
  { name: "Build a Character", href: "/games/build-a-character" },
  { name: "Anime Imposter", href: "/games/imposter" },
  { name: "Daily Draft", href: "/daily" },
];
const COMING = ["Perfect Anime Draft", "Who Am I?", "Closest Without Going Over", "Anime Guess Who", "Forehead", "Keep 3, The Rest Hunt You", "Anime Scale", "Guess the Age", "Name Chain"];

const browser = await chromium.launch({ executablePath: exe });

// ---------- Desktop 1440 ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("getServerSnapshot")) errors.push(m.text()); });
  await page.goto(`${BASE}/games`, { waitUntil: "networkidle" });

  check("hub: hero headline shows", await page.getByRole("heading", { name: /The Ultimate Anime/i }).count() > 0);
  check("hub: Play Now button links to Role Draft", (await page.getByRole("link", { name: /Play Now/ }).first().getAttribute("href")) === "/games/role-draft");
  check("hub: featured game of the day is Role Draft", await page.getByRole("link", { name: /Play Role Draft/ }).count() > 0);
  check("hub: no fake online-players number", (await page.locator("text=Online Now").count()) === 0 && (await page.locator("text=/24,582/").count()) === 0);
  check("hub: '5 live' badge shows", await page.getByText("5 live", { exact: true }).count() > 0);

  // All 14 tiles present: 5 live links + 9 coming-soon divs.
  for (const m of LIVE) {
    // Tile link is the one carrying aria-label "Play <name>" (the featured
    // card also has a "Play Role Draft" button — count the tile only).
    const link = page.locator(`a[aria-label="Play ${m.name}"]`);
    check(`hub: live mode "${m.name}" is a real link to ${m.href}`, (await link.count()) === 1 && (await link.first().getAttribute("href")) === m.href);
  }
  for (const name of COMING) {
    const tile = page.locator(`[aria-label="${name} — coming soon in Phase 2"]`);
    check(`hub: "${name}" is a coming-soon non-link`, (await tile.count()) === 1 && (await tile.locator("a, button").count()) === 0 && (await tile.getByText("Coming soon").count()) === 1);
  }
  check("hub: exactly 9 coming-soon tiles", (await page.getByText("Coming soon").count()) === 9);

  // Every live link loads its route (heading present on the target page).
  for (const m of LIVE) {
    await page.goto(`${BASE}${m.href}`, { waitUntil: "networkidle" });
    const heading = await page.getByRole("heading", { name: new RegExp(m.name.replace(/[?]/g, "\\?"), "i") }).count();
    check(`hub-link: ${m.href} loads (heading "${m.name}" present)`, heading > 0);
  }
  await page.goto(`${BASE}/games`, { waitUntil: "networkidle" });

  // Navbar carries a real Games entry (desktop nav, visible at 1440).
  const navGames = page.locator('header nav a[href="/games"]');
  check("nav: desktop navbar has a Games link", (await navGames.count()) === 1 && (await navGames.first().textContent())?.includes("Games"));
  // Active state on /games.
  check("nav: Games link is active on /games", (await navGames.first().getAttribute("aria-current")) === "page");

  await page.screenshot({ path: path.join(OUT, "01-hub-desktop.png"), fullPage: true });
  check("hub: 0 horizontal overflow (desktop 1440)", (await overflow(page)) === 0, `${await overflow(page)}px`);
  check("hub: 0 console/page errors (desktop)", errors.length === 0, errors.join(" | "));
  await ctx.close();
}

// ---------- Mobile 390 ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("getServerSnapshot")) errors.push(m.text()); });
  await page.goto(`${BASE}/games`, { waitUntil: "networkidle" });
  check("hub: hero headline shows (mobile)", await page.getByRole("heading", { name: /The Ultimate Anime/i }).count() > 0);
  check("hub: all 5 live links present (mobile)", (await page.locator('a[aria-label^="Play "]').count()) === 5);
  check("hub: all 9 coming-soon tiles present (mobile)", (await page.getByText("Coming soon").count()) === 9);
  await page.screenshot({ path: path.join(OUT, "02-hub-mobile.png"), fullPage: true });
  check("hub: 0 horizontal overflow (mobile 390)", (await overflow(page)) === 0, `${await overflow(page)}px`);
  check("hub: 0 console/page errors (mobile)", errors.length === 0, errors.join(" | "));

  // Mobile menu (hamburger) carries the Games entry.
  await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Open menu/i }).click();
  await page.waitForTimeout(500);
  check("nav: mobile menu has a Games link", (await page.locator('a[href="/games"]').count()) >= 1);
  await page.screenshot({ path: path.join(OUT, "03-mobile-menu.png") });
  await ctx.close();
}

await browser.close();
const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} hub checks passed`);
process.exit(passed === results.length ? 0 : 1);
