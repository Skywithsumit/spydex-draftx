// E2E for the $20 Draft Challenge
// NOTE (2026-12-10): card locator was div.rounded-3xl until the aa84c8a
// retheme changed CharacterCard to rounded-xl — updated here, no product
// change. Run against the LOCAL-mode production build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3100   (one shell)
//   node scripts/e2e-budget.mjs                                              (another)
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
// Verifies, in a real browser: create-page budget mode (team size 5, Multiverse
// locked), the live draft budget bar after a $9 pick, and that over-budget /
// budget-incomplete picks are disabled in a seeded mid-draft room.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3100";
const OUT = path.resolve("docs/live-preview/budget");
fs.mkdirSync(OUT, { recursive: true });
const prices = JSON.parse(fs.readFileSync("scripts/budget-prices.json", "utf8"));

const user = { id: "demo-user", username: "DemoDrafter", email: "demo@sdx.gg", password: "demo123", avatarColor: "#8B5CF6", createdAt: "2026-12-01T10:00:00.000Z" };
const bot1 = { id: "bot-1", name: "KiraBot", isBot: true };
const seedUser = `(() => {
  localStorage.setItem("sdx_users", JSON.stringify([${JSON.stringify(user)}]));
  localStorage.setItem("sdx_session", JSON.stringify(${JSON.stringify(user)}));
  localStorage.setItem("sdx_rooms", "[]");
  localStorage.setItem("sdx_battles", "[]");
  localStorage.setItem("sdx_votes", "[]");
})();`;

// Mid-draft budget room: human's turn, spent $13 (Beerus $9 + Kakashi $4),
// 2/5 picks, $7 left. Sukuna ($9) must be over-budget-blocked (13+9 = $22),
// a $7 pick (Vegeta) budget-incomplete-blocked (13+7 = $20 but 2 slots left
// need >= $4), Zoro ($3) and Gon ($2) still legal.
const budgetRoom = {
  code: "BUDG01", name: "Budget Test Room", hostId: "demo-user", hostName: "DemoDrafter",
  mode: "budget", universe: "all", teamSize: 5, rounds: 5, timerSec: 60, playerLimit: 4,
  budget: 20, isPublic: true, status: "drafting",
  players: [{ id: "demo-user", name: "DemoDrafter" }, bot1],
  draft: {
    players: ["demo-user", "bot-1"], turnOrder: ["demo-user", "bot-1"],
    picks: { "demo-user": ["beerus", "kakashi"], "bot-1": ["goku-ui", "light-yagami"] },
    pickedCharacterIds: ["beerus", "kakashi", "goku-ui", "light-yagami"],
    currentTurnIndex: 1, round: 2, totalRounds: 5, paused: false, status: "drafting",
    budget: 20, prices,
  },
  createdAt: "2026-12-08T10:00:00.000Z",
};
const seedBudgetRoom = seedUser.replace(`localStorage.setItem("sdx_rooms", "[]");`, `localStorage.setItem("sdx_rooms", JSON.stringify([${JSON.stringify(budgetRoom)}]));`);

const exe = process.env.CHROMIUM_EXE || `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;
const log = [];
const results = [];
function check(name, cond, extra = "") {
  results.push(`${cond ? "PASS" : "FAIL"} ${name}${extra ? ` — ${extra}` : ""}`);
  console.log(results[results.length - 1]);
}

const browser = await chromium.launch({ executablePath: exe });

// ---------- Part 1: create flow + live pick (desktop) ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(seedUser);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`pageerror: ${e.message}`));
  await page.goto(`${BASE}/create`, { waitUntil: "networkidle" });
  // Select the $20 Draft Challenge mode.
  const modeSelect = page.locator('select:has(option[value="budget"])');
  await modeSelect.selectOption("budget");
  check("create: $20 Draft Challenge option exists", await modeSelect.inputValue() === "budget");
  check("create: team size locks to 5 in budget mode", await page.getByText("Team size (draft rounds): 5").count() > 0);
  const universeSelect = page.locator('select:has(option[value="naruto"])');
  check("create: universe locks to Multiverse in budget mode", await universeSelect.isDisabled());
  check("create: budget explainer shows", await page.getByText("$20 Draft Challenge — each player builds").count() > 0);
  await page.getByRole("button", { name: "CREATE ROOM" }).click();
  await page.waitForURL(/\/room\/[A-Z0-9]{6}/, { timeout: 10000 });
  const roomUrl = page.url();
  check("create: budget room created, landed on room page", /\/room\/[A-Z0-9]{6}/.test(roomUrl), roomUrl);
  await page.getByRole("button", { name: "Add AI opponent" }).click();
  await page.getByRole("button", { name: "START DRAFT" }).click();
  // Wait for the human's turn, then pick Sukuna ($9) via search. (The local
  // draft shuffles turn order, so the bot may go first and take Beerus —
  // Sukuna is the other $9 star and is free either way.)
  await page.getByText("Your turn").waitFor({ timeout: 15000 });
  await page.getByPlaceholder("Search characters…").fill("Sukuna");
  await page.getByRole("button", { name: "Draft", exact: true }).click();
  await page.waitForTimeout(800);
  const budgetText = await page.locator("div.glass", { hasText: "YOUR DRAFT BUDGET" }).textContent();
  check("draft: budget bar shows Spent $9 after first $9 pick", (budgetText || "").includes("$9"), budgetText?.slice(0, 200) || "");
  check("draft: budget bar shows Remaining $11", (budgetText || "").includes("$11"));
  check("draft: budget bar shows Picks 1/5", (budgetText || "").includes("1/5"));
  // Searching a form ("Ultra Instinct") must find Goku UI — the room search
  // used to match names only, so "Goku Ultra Instinct" found nothing.
  await page.getByPlaceholder("Search characters…").fill("Ultra Instinct");
  check("draft: searching a form (\"Ultra Instinct\") finds Goku UI", (await page.locator("div.rounded-xl.overflow-hidden", { hasText: "Ultra Instinct" }).count()) > 0 && (await page.getByText("No characters match that search.").count()) === 0);
  await page.getByPlaceholder("Search characters…").fill("");
  await page.screenshot({ path: path.join(OUT, "10-budget-bar-after-9-pick.png"), fullPage: true });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("draft: no horizontal overflow (desktop)", overflow === 0, `${overflow}px`);
  await ctx.close();
}

// ---------- Part 2: seeded mid-draft room — blocking rules ----------
for (const vp of [{ width: 1280, height: 800, tag: "desktop" }, { width: 390, height: 844, tag: "mobile" }]) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
  await ctx.addInitScript(seedBudgetRoom);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`${vp.tag} console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`${vp.tag} pageerror: ${e.message}`));
  await page.goto(`${BASE}/room/BUDG01`, { waitUntil: "networkidle" });
  await page.getByText("Your turn").waitFor({ timeout: 15000 });
  const budgetText = await page.locator("div.glass", { hasText: "YOUR DRAFT BUDGET" }).textContent();
  check(`${vp.tag}: seeded room shows Spent $13 / Remaining $7 / Picks 2/5`, (budgetText || "").includes("$13") && (budgetText || "").includes("$7") && (budgetText || "").includes("2/5"), budgetText?.slice(0, 200) || "");
  // Sukuna ($9): 13+9 = $22 > $20 → over-budget, must be disabled.
  await page.getByPlaceholder("Search characters…").fill("Sukuna");
  const sukuna = page.locator("div.rounded-xl.overflow-hidden", { hasText: "Ryomen Sukuna" });
  check(`${vp.tag}: Sukuna ($9) Draft button disabled (over-budget)`, await sukuna.getByRole("button", { name: "Draft" }).isDisabled());
  // Vegeta ($7): 13+7 = $20 but 2 slots left need >= $4 → budget-incomplete.
  await page.getByPlaceholder("Search characters…").fill("Vegeta");
  const vegeta = page.locator("div.rounded-xl.overflow-hidden", { hasText: "Vegeta" }).first();
  check(`${vp.tag}: Vegeta ($7) Draft button disabled (budget-incomplete)`, await vegeta.getByRole("button", { name: "Draft" }).isDisabled());
  // Zoro ($3): 13+3+4 = $20 exactly → legal, button enabled.
  await page.getByPlaceholder("Search characters…").fill("Zoro");
  const zoro = page.locator("div.rounded-xl.overflow-hidden", { hasText: "Roronoa Zoro" });
  check(`${vp.tag}: Zoro ($3) Draft button enabled (fits exactly)`, await zoro.getByRole("button", { name: "Draft" }).isEnabled());
  // Gon ($2): 13+2+4 = $19 → legal, button enabled.
  await page.getByPlaceholder("Search characters…").fill("Gon");
  const gon = page.locator("div.rounded-xl.overflow-hidden", { hasText: "Gon Freecss" });
  check(`${vp.tag}: Gon ($2) Draft button enabled`, await gon.getByRole("button", { name: "Draft" }).isEnabled());
  await page.getByPlaceholder("Search characters…").fill("");
  await page.screenshot({ path: path.join(OUT, `11-budget-seeded-${vp.tag}.png`), fullPage: true });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(`${vp.tag}: no horizontal overflow on budget room`, overflow === 0, `${overflow}px`);
  await ctx.close();
}

// ---------- Part 3: characters page — price sort ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(seedUser);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`characters console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`characters pageerror: ${e.message}`));
  await page.goto(`${BASE}/characters`, { waitUntil: "networkidle" });
  const sort = page.locator('select:has(option[value="price-asc"])');
  await sort.selectOption("price-asc");
  await page.waitForTimeout(600);
  const firstPrice = await page.locator("div.rounded-xl.overflow-hidden").first().textContent();
  check("characters: price-asc sort puts a $2 character first", (firstPrice || "").includes("$2"), (firstPrice || "").slice(0, 150));
  await page.screenshot({ path: path.join(OUT, "12-characters-price-sort.png"), fullPage: true });
  await ctx.close();
}

await browser.close();
const fails = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`\n${results.length - fails} passed, ${fails} failed`);
if (log.length) console.log("console/page errors:\n" + log.join("\n"));
process.exit(fails ? 1 : 0);
