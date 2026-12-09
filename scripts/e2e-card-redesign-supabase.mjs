// Supabase-mode smoke check for the hero room-card redesign — run
// against the SUPABASE-mode production build (with .env.local present):
//   npm run build && npm start -- -p 3105   (one shell)
//   node scripts/e2e-card-redesign-supabase.mjs   (another)
// Render-only: no localStorage seed (auth is Supabase here), so this
// checks the cards render with the right artwork/links, the party-code
// form is present, and there is 0 overflow + 0 console/page errors on
// desktop 1440 + mobile 390. Navigation is covered by the local-mode
// script (scripts/e2e-card-redesign.mjs). The known sandbox-only
// Supabase WSS tunnel error is reported separately, not counted as a
// failure.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3105";
const OUT = path.resolve("docs/live-preview/card-redesign");
fs.mkdirSync(OUT, { recursive: true });

const exe = process.env.CHROMIUM_EXE || `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;
const results = [];
function check(name, cond, extra = "") {
  results.push(`${cond ? "PASS" : "FAIL"} ${name}${extra ? ` — ${extra}` : ""}`);
  console.log(results[results.length - 1]);
}
async function overflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

const browser = await chromium.launch({ executablePath: exe });
const errors = [];
const wssNotes = [];

for (const [label, width, height] of [["desktop", 1440, 900], ["mobile", 390, 844]]) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`${label}: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    if (m.text().includes("wss://") || m.text().includes("WebSocket")) wssNotes.push(`${label}: ${m.text().slice(0, 120)}`);
    else errors.push(`${label}: ${m.text()}`);
  });
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 15000 });
  check(`${label}: both hero cards render`, (await page.locator("[data-hero-card]").count()) === 2);
  check(`${label}: Play card links to /create`, (await page.locator('[data-hero-card="play-online"]').getAttribute("href")) === "/create");
  check(`${label}: Join card links to /join`, (await page.locator('[data-hero-card="join-room"]').getAttribute("href")) === "/join");
  check(`${label}: party-code form present`, (await page.locator("#hero-party-code").count()) === 1);
  check(`${label}: 0px overflow`, (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.locator('[data-hero-card="play-online"]').scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, `05-hero-cards-${label}-supabase.png`) });
  await ctx.close();
}
check("0 console/page errors (excluding known sandbox WSS note)", errors.length === 0, errors.join(" | ").slice(0, 400));
if (wssNotes.length) console.log(`NOTE sandbox-only WSS: ${wssNotes.join(" | ").slice(0, 300)}`);
await browser.close();
const failed = results.filter((r) => r.startsWith("FAIL"));
console.log(`\n${results.length - failed.length}/${results.length} passed${failed.length ? ` — ${failed.length} FAILED` : ""}`);
if (failed.length) { console.log(failed.join("\n")); process.exitCode = 1; }
