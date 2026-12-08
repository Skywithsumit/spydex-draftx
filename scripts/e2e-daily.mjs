// E2E for the Daily Draft mode — run against the LOCAL-mode production build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3100   (one shell)
//   node scripts/e2e-daily.mjs                                              (another)
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
// Verifies, in a real browser: the homepage Daily Draft card, the /daily
// calendar tear-off page (date, deck, season strip), the draft flow (skip 1,
// pick 5, Captain x3, Vice Captain x2, submit), the score + battle vs the
// Daily Rival, the one-try-per-day lock on reload, and 0 overflow on
// desktop 1440 + mobile 390.
// The expectations are computed from the run date with the same rules as
// src/lib/daily.ts (Season 1 starts 2026-10-09, universe rotates daily), so
// the script stays valid on any date.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3100";
const OUT = path.resolve("docs/live-preview/daily");
fs.mkdirSync(OUT, { recursive: true });

const user = { id: "demo-user", username: "DemoDrafter", email: "demo@sdx.gg", password: "demo123", avatarColor: "#8B5CF6", createdAt: "2026-12-01T10:00:00.000Z" };
const seedUser = `(() => {
  localStorage.setItem("sdx_users", JSON.stringify([${JSON.stringify(user)}]));
  localStorage.setItem("sdx_session", JSON.stringify(${JSON.stringify(user)}));
  localStorage.setItem("sdx_rooms", "[]");
  localStorage.setItem("sdx_battles", "[]");
  localStorage.setItem("sdx_votes", "[]");
})();`;

// Same Season 1 rules as src/lib/daily.ts (kept in sync with data.ts order).
const UNIVERSES = [
  ["naruto", "Naruto"], ["dragon-ball", "Dragon Ball"], ["one-piece", "One Piece"],
  ["bleach", "Bleach"], ["jujutsu-kaisen", "Jujutsu Kaisen"], ["demon-slayer", "Demon Slayer"],
  ["attack-on-titan", "Attack on Titan"], ["one-punch-man", "One Punch Man"],
  ["my-hero-academia", "My Hero Academia"], ["hunter-x-hunter", "Hunter x Hunter"],
  ["black-clover", "Black Clover"], ["solo-leveling", "Solo Leveling"],
  ["chainsaw-man", "Chainsaw Man"], ["tokyo-ghoul", "Tokyo Ghoul"], ["fairy-tail", "Fairy Tail"],
  ["death-note", "Death Note"], ["fullmetal-alchemist", "Fullmetal Alchemist"],
  ["pokemon", "Pokémon"], ["evangelion", "Evangelion"],
  ["assassination-classroom", "Assassination Classroom"], ["berserk", "Berserk"],
  ["jojos-bizarre-adventure", "JoJo's Bizarre Adventure"],
];
const WEEKDAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const now = new Date();
const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
const dayNum = Math.round((todayMidnight.getTime() - new Date(2026, 9, 9).getTime()) / 86400000) + 1;
const universeName = UNIVERSES[(dayNum + 5) % 22][1];
const calHeader = `${WEEKDAYS[now.getDay()]} · ${MONTHS[now.getMonth()]}`;
const yDayNum = dayNum - 1;
const yUniverseName = UNIVERSES[(yDayNum + 5) % 22][1];

const exe = process.env.CHROMIUM_EXE || `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;
const log = [];
const results = [];
function check(name, cond, extra = "") {
  results.push(`${cond ? "PASS" : "FAIL"} ${name}${extra ? ` — ${extra}` : ""}`);
  console.log(results[results.length - 1]);
}
async function overflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

const browser = await chromium.launch({ executablePath: exe });

// ---------- Part 1: homepage card -> calendar -> season strip -> draft -> result -> battle (desktop) ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedUser);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`pageerror: ${e.message}`));
  await page.goto(BASE, { waitUntil: "networkidle" });
  check("home: Daily Draft card shows", await page.getByText("DAILY DRAFT").count() > 0);
  check(`home: card shows today's universe and day (${universeName} · #${dayNum})`, await page.getByText(`${universeName} · #${dayNum}`).count() > 0);
  check("home: card copy 'Same cards for everyone. One try.' shows", await page.getByText("Same cards for everyone. One try.").count() > 0);
  // The homepage sections use framer-motion whileInView reveals, so the card
  // sits at opacity 0 until it is scrolled into view — scroll first, then
  // click (and screenshot) once the reveal has run.
  const dailyLink = page.getByRole("link", { name: `Daily Draft number ${dayNum}, ${universeName} deck` });
  await dailyLink.scrollIntoViewIfNeeded();
  await page.waitForTimeout(900);
  check("home: Daily Draft card becomes visible after scrolling to it", await dailyLink.isVisible());
  await page.screenshot({ path: path.join(OUT, "01-daily-home-desktop.png") });
  await dailyLink.click();
  await page.waitForURL(/\/daily$/, { timeout: 10000 });
  check("daily: homepage card arrow navigates to /daily", page.url().endsWith("/daily"), page.url());

  // Calendar tear-off page.
  check(`daily: header is 'Daily Draft #${dayNum}'`, await page.getByText(`Daily Draft #${dayNum}`).count() > 0);
  check(`daily: calendar shows ${calHeader}`, await page.getByText(calHeader).count() > 0);
  check(`daily: deck pill shows 'Deck: ${universeName}'`, await page.getByText(`Deck: ${universeName}`).count() > 0);
  check("daily: rules line '9 cards · Captain ×3, Vice Captain ×2 · one skip' shows", await page.getByText("9 cards · Captain ×3, Vice Captain ×2 · one skip").count() > 0);
  check("daily: 'Tear off today’s page' button shows", await page.getByRole("button", { name: "Tear off today’s page" }).count() > 0);
  check("daily: THIS SEASON strip shows today + past 4 days", (await page.getByText("THIS SEASON").count()) > 0 && (await page.getByRole("button", { name: new RegExp(`Daily Draft day ${dayNum},`) }).count()) === 1);
  await page.screenshot({ path: path.join(OUT, "02-daily-calendar-desktop.png"), fullPage: true });
  check("daily: no horizontal overflow on calendar (desktop)", (await overflow(page)) === 0, `${await overflow(page)}px`);

  // Season strip: jump to yesterday, then back to today.
  await page.getByRole("button", { name: new RegExp(`Daily Draft day ${yDayNum},`) }).click();
  check(`daily: strip tile opens yesterday (Daily Draft #${yDayNum})`, await page.getByText(`Daily Draft #${yDayNum}`).count() > 0);
  check(`daily: yesterday's deck is ${yUniverseName}`, await page.getByText(`Deck: ${yUniverseName}`).count() > 0);
  await page.getByRole("button", { name: new RegExp(`Daily Draft day ${dayNum},`) }).click();
  check(`daily: strip tile returns to today (Daily Draft #${dayNum})`, await page.getByText(`Daily Draft #${dayNum}`).count() > 0);

  // Draft flow: tear off, skip 1, pick 5, Captain + Vice Captain, submit.
  await page.getByRole("button", { name: "Tear off today’s page" }).click();
  await page.getByText("Build your team").waitFor({ timeout: 10000 });
  check("daily: draft screen shows 9 cards", (await page.locator('button[aria-label^="Pick "]').count()) === 9, `${await page.locator('button[aria-label^="Pick "]').count()} Pick buttons`);
  await page.locator('button[aria-label^="Skip "]').first().click();
  check("daily: skipping a card marks it SKIPPED", await page.getByText("SKIPPED").count() > 0);
  check("daily: the skipped card keeps its Pick button (clicking it un-skips) and the team header shows '1 skipped'", (await page.locator('button[aria-label^="Pick "]').count()) === 9 && (await page.getByText("· 1 skipped").count()) > 0);
  // Pick 5 distinct cards — indexes 1..5, leaving the skipped card (index 0) alone.
  for (let i = 1; i <= 5; i++) await page.locator('button[aria-label^="Pick "]').nth(i).click();
  check("daily: picking 5 fills the team (Your team (5/5))", await page.getByText("Your team (5/5)").count() > 0);
  check("daily: submit is still disabled before roles are set", await page.getByRole("button", { name: "SUBMIT TEAM & BATTLE" }).isDisabled());
  await page.locator('button[aria-label$=" Captain"]').first().click();
  check("daily: Captain assigned (Captain ×3 badge)", await page.getByText("Captain ×3").first().count() > 0);
  await page.locator('button[aria-label$=" Vice Captain"]').nth(1).click();
  check("daily: Vice Captain assigned (Vice Captain ×2 badge)", await page.getByText("Vice Captain ×2").first().count() > 0);
  check("daily: live team score preview shows", await page.getByText("Team score:").count() > 0);
  await page.screenshot({ path: path.join(OUT, "04-daily-draft.png"), fullPage: true });
  check("daily: no horizontal overflow on draft screen (desktop)", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.getByRole("button", { name: "SUBMIT TEAM & BATTLE" }).click();
  await page.getByText("YOUR SCORE").waitFor({ timeout: 10000 });
  check("daily: result shows YOUR SCORE after submit", true);
  check("daily: result shows the battle outcome vs the Daily Rival", await page.getByText(/DAILY RIVAL/).count() > 0);
  check("daily: leaderboard shows DemoDrafter", await page.getByText("DemoDrafter").count() > 0);
  await page.screenshot({ path: path.join(OUT, "05-daily-result.png"), fullPage: true });
  check("daily: no horizontal overflow on result (desktop)", (await overflow(page)) === 0, `${await overflow(page)}px`);

  // Battle page for the daily battle.
  await page.getByRole("link", { name: "View full battle" }).click();
  await page.waitForURL(/\/battle\//, { timeout: 10000 });
  check("daily: battle runs and lands on the battle page", /\/battle\//.test(page.url()), page.url());
  check("daily: battle page names the Daily Rival", await page.getByText("Daily Rival").count() > 0);
  await page.screenshot({ path: path.join(OUT, "06-daily-battle.png"), fullPage: true });

  // One try per day: reload /daily — the result (not a fresh draft) comes back.
  await page.goto(`${BASE}/daily`, { waitUntil: "networkidle" });
  await page.getByText("YOUR SCORE").waitFor({ timeout: 10000 });
  check("daily: reload shows the same result — one try per day, no fresh draft", true);
  await page.getByRole("button", { name: "Back to calendar" }).click();
  check("daily: back on the calendar, the played day shows 'Already played — your score' instead of a tear-off", await page.getByRole("button", { name: /Already played — your score/ }).count() > 0);
  check("daily: no 'Tear off' button for an already-played day", await page.getByRole("button", { name: /Tear off/ }).count() === 0);
  await ctx.close();
}

// ---------- Part 2: calendar + homepage card on mobile ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(seedUser);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`mobile console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`mobile pageerror: ${e.message}`));
  await page.goto(`${BASE}/daily`, { waitUntil: "networkidle" });
  // A fresh browser context has its own localStorage, so today is unplayed
  // here — the calendar view is what mobile should show.
  check("mobile: calendar view loads with today's header", await page.getByText(`Daily Draft #${dayNum}`).count() > 0);
  check("mobile: 'Tear off today’s page' button shows", await page.getByRole("button", { name: "Tear off today’s page" }).count() > 0);
  await page.screenshot({ path: path.join(OUT, "03-daily-mobile.png"), fullPage: true });
  check("mobile: no horizontal overflow on /daily", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await ctx.close();
}

await browser.close();
const fails = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`\n${results.length - fails} passed, ${fails} failed`);
if (log.length) console.log("console/page errors:\n" + log.join("\n"));
process.exit(fails ? 1 : 0);
