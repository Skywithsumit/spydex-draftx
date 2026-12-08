// E2E for the Solo Role Draft mode — run against the LOCAL-mode production build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3100   (one shell)
//   node scripts/e2e-role-draft.mjs                                          (another)
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
// Verifies, in a real browser: the homepage Solo Role Draft card + the
// Anti-Heroes Week banner (which preselects the theme and lands on Step 4),
// the Step 3 anime grid (single + Mix multi-select) and theme grid, the
// Step 4 Ready screen (style/goal switching, boss line, roles preview),
// a full playable draft in both goals (High score + Beat the Boss), the
// share button, Draft again / Back to setup, and 0 overflow on desktop
// 1440 + mobile 390.
// NOTE: the homepage checks assume the merged tree — the homepage redesign
// (Solo/Collection cards, "7 Game Modes", $20-style banners) restored.
// Against the pre-redesign HEAD homepage those home checks fail; the
// /solo-role-draft flow checks below do not depend on the homepage.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3100";
const OUT = path.resolve("docs/live-preview/merge");
fs.mkdirSync(OUT, { recursive: true });

const user = { id: "demo-user", username: "DemoDrafter", email: "demo@sdx.gg", password: "demo123", avatarColor: "#8B5CF6", createdAt: "2026-12-01T10:00:00.000Z" };
const seedUser = `(() => {
  localStorage.setItem("sdx_users", JSON.stringify([${JSON.stringify(user)}]));
  localStorage.setItem("sdx_session", JSON.stringify(${JSON.stringify(user)}));
  localStorage.setItem("sdx_rooms", "[]");
  localStorage.setItem("sdx_battles", "[]");
  localStorage.setItem("sdx_votes", "[]");
})();`;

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

// ---------- Part 1: homepage wiring -> banner preselect -> Step 3 -> Step 4 -> draft -> result (desktop) ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] });
  await ctx.addInitScript(seedUser);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`pageerror: ${e.message}`));
  await page.goto(BASE, { waitUntil: "networkidle" });
  check("home: hero stat shows 7 Game Modes", await page.getByText("7").count() > 0 && await page.getByText("Game Modes").count() > 0);
  check("home: Solo Role Draft card shows", await page.getByText("Solo Role Draft").count() > 0);
  check("home: Solo Role Draft card links to /solo-role-draft", (await page.getByRole("link", { name: /Start a Role Draft/ }).first().getAttribute("href")) === "/solo-role-draft");
  check("home: Your Collection card links to /collection", (await page.getByRole("link", { name: /Open your collection/ }).first().getAttribute("href")) === "/collection");
  check("home: Anti-Heroes Week banner shows", await page.getByText("ANTI-HEROES WEEK").count() > 0);
  const banner = page.getByRole("link", { name: /Draft anti-heroes/ });
  await banner.scrollIntoViewIfNeeded();
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(OUT, "01-role-home-desktop.png") });
  await banner.click();
  await page.waitForURL(/\/solo-role-draft\?theme=anti-heroes/, { timeout: 10000 });
  check("banner: lands on /solo-role-draft?theme=anti-heroes", page.url().includes("/solo-role-draft?theme=anti-heroes"), page.url());

  // Step 4 (Ready) straight from the banner — theme preselected.
  check("ready: Step 4 heading shows", await page.getByText("Step 4 — Ready?").count() > 0);
  check("ready: Characters card shows Anti-Heroes", await page.getByText("Anti-Heroes").count() > 0);
  check("ready: roles preview shows The Dark Knight (first Anti-Heroes role)", await page.getByText("The Dark Knight").count() > 0);
  check("ready: progress bar shows all 4 segments", await page.getByText("4. Ready").count() > 0);
  // Share button copies a setup summary. Headless shell rejects both
  // programmatic copy paths even with clipboard permissions granted, so the
  // page shows the summary to copy manually instead — accept either.
  await page.getByRole("button", { name: "Share" }).click();
  // The copy handler is async (clipboard promise) — wait for either
  // outcome before reading state, or the check races the handler.
  await page.waitForFunction(() => document.body.innerText.includes("Copied!") || document.body.innerText.includes("Automatic copy isn"), { timeout: 5000 }).catch(() => {});
  const copied = await page.getByRole("button", { name: "Copied!" }).count() > 0;
  const fallbackShown = await page.getByText("Automatic copy isn't available").count() > 0;
  const fallbackText = fallbackShown ? await page.getByLabel("Setup summary to copy").inputValue() : "";
  check("ready: Share copies the summary (or shows it to copy manually)", copied || (fallbackShown && fallbackText.includes("Solo Role Draft") && fallbackText.includes("Anti-Heroes")), copied ? "Copied!" : "manual-copy fallback");
  await page.screenshot({ path: path.join(OUT, "02-role-ready-banner.png"), fullPage: true });
  check("ready: no horizontal overflow on Step 4 (desktop)", (await overflow(page)) === 0, `${await overflow(page)}px`);

  // Change pill on the Characters card returns to Step 3.
  await page.getByRole("button", { name: "Change" }).nth(1).click();
  check("ready: Change returns to Step 3 (Pick the characters)", await page.getByText("Step 3 — Pick the characters").count() > 0);

  // Step 3, By anime (default): 22 universe cards + All anime.
  check("step3: By anime heading shows", await page.getByText("Tap one anime for its own edition.").count() > 0);
  check("step3: 22 universe cards show", (await page.locator('button[aria-label$="characters"]').count()) === 22, `${await page.locator('button[aria-label$="characters"]').count()} universe buttons`);
  check("step3: All anime card shows when Mix is off", await page.getByRole("button", { name: /All anime/ }).count() > 0);
  // Mix ON: heading changes, All anime hides, multi-select + sticky button.
  await page.getByRole("button", { name: /Mix OFF/ }).click();
  check("step3: Mix ON changes the heading", await page.getByText("Pick as many anime as you like").count() > 0);
  check("step3: Mix ON hides the All anime card", await page.getByRole("button", { name: /All anime/ }).count() === 0);
  check("step3: sticky button is disabled with nothing picked", await page.getByRole("button", { name: "Pick some anime" }).isDisabled());
  await page.getByRole("button", { name: /^Naruto — / }).click();
  await page.getByRole("button", { name: /^One Piece — / }).click();
  check("step3: sticky button activates with 2 picked", await page.getByRole("button", { name: "Pick some anime (2)" }).isEnabled());
  await page.screenshot({ path: path.join(OUT, "03-role-step3-mix.png"), fullPage: true });
  await page.getByRole("button", { name: "Pick some anime (2)" }).click();
  check("step3: Mix confirm lands on Step 4 with Naruto + One Piece", await page.getByText("Naruto + One Piece").count() > 0);
  check("step3: no horizontal overflow on Step 3 (desktop)", (await overflow(page)) === 0, `${await overflow(page)}px`);

  // Step 3, By theme: 2-column grid, Today's pick badge, pick Villains.
  await page.getByRole("button", { name: "Change" }).nth(1).click();
  await page.getByRole("tab", { name: "By theme" }).click();
  check("step3: By theme shows the full grid (Today's pick badge)", await page.getByText("Today's pick").count() > 0);
  check("step3: Villains theme card shows in the grid", await page.getByRole("button", { name: "Villains — Build the evil squad" }).count() > 0);
  await page.getByRole("button", { name: "Villains — Build the evil squad" }).click();
  check("ready: picking Villains lands on Step 4 with Villains", await page.getByText("Villains").count() > 0 && await page.getByText("Step 4 — Ready?").count() > 0);
  check("ready: Villains roles preview starts with The Big Bad", await page.getByText("The Big Bad").count() > 0);

  // Beat the Boss: boss line names Madara (highest-rated villain in the pool), who sits out.
  await page.getByRole("button", { name: /Beat the Boss/ }).click();
  check("ready: Beat the Boss shows the boss line (Boss: Madara)", await page.getByText(/Boss: Madara/).count() > 0);
  // Chaos style switches too.
  await page.getByRole("button", { name: /Chaos/ }).click();
  check("ready: Chaos style is selectable", await page.getByRole("button", { name: /Chaos/ }).isEnabled());

  // Playable draft: 6 roles, 3 options each, then the boss result.
  await page.getByRole("button", { name: "Start game" }).click();
  await page.getByText("Role 1 of 6 — The Big Bad").waitFor({ timeout: 10000 });
  check("draft: Role 1 shows with the ×3 badge", await page.getByText("Counts ×3").count() > 0);
  check("draft: 3 options per role", (await page.locator('button[aria-label^="Pick "]').count()) === 3, `${await page.locator('button[aria-label^="Pick "]').count()} Pick buttons`);
  check("draft: boss sits out note shows", await page.getByText(/sits out this draft/).count() > 0);
  await page.screenshot({ path: path.join(OUT, "04-role-draft.png"), fullPage: true });
  check("draft: no horizontal overflow on draft screen (desktop)", (await overflow(page)) === 0, `${await overflow(page)}px`);
  for (let i = 0; i < 6; i++) {
    await page.locator('button[aria-label^="Pick "]').first().click();
    if (i < 5) await page.getByText(`Role ${i + 2} of 6`).waitFor({ timeout: 10000 });
  }
  await page.getByText(/YOU BEAT THE BOSS|THE BOSS WON/).waitFor({ timeout: 10000 });
  check("result: Beat the Boss result shows win/lose vs Madara", await page.getByText(/YOU BEAT THE BOSS|THE BOSS WON/).count() > 0);
  check("result: team score shows", await page.getByText(/Team score:/).count() > 0);
  check("result: battle rounds are listed", await page.getByText(/Round 1 —/).count() > 0);
  await page.screenshot({ path: path.join(OUT, "05-role-result-boss.png"), fullPage: true });
  check("result: no horizontal overflow on result (desktop)", (await overflow(page)) === 0, `${await overflow(page)}px`);

  // Draft again starts a fresh draft; Back to setup returns to Step 3.
  await page.getByRole("button", { name: "Draft again" }).click();
  await page.getByText("Role 1 of 6 — The Big Bad").waitFor({ timeout: 10000 });
  check("result: Draft again starts a fresh draft at Role 1", true);
  await page.getByRole("button", { name: "Back to setup" }).first().click();
  check("draft: Back to setup returns to Step 3", await page.getByText("Step 3 — Pick the characters").count() > 0);

  // High-score goal via a single-anime pick: All anime -> Fair fight -> High score.
  // (Mix is still ON from the earlier step, which hides All anime — turn it off first.)
  await page.getByRole("tab", { name: "By anime" }).click();
  await page.getByRole("button", { name: /Mix ON/ }).click();
  await page.getByRole("button", { name: /All anime/ }).click();
  await page.getByText("Step 4 — Ready?").waitFor({ timeout: 10000 });
  check("ready: All anime pick shows All anime on Step 4", await page.getByText("All anime").count() > 0);
  // Style/goal persist from the Villains flow — switch back to Fair fight + High score.
  await page.getByRole("button", { name: /Fair fight/ }).click();
  await page.getByRole("button", { name: /High score/ }).click();
  await page.getByRole("button", { name: "Start game" }).click();
  await page.getByText("Role 1 of 6 — The Captain").waitFor({ timeout: 10000 });
  check("draft: anime pick uses the default roles (The Captain first)", true);
  check("draft: Fair fight shows the tier badge for the round", await page.getByText(/-tier round/).count() > 0);
  for (let i = 0; i < 6; i++) {
    await page.locator('button[aria-label^="Pick "]').first().click();
    if (i < 5) await page.getByText(`Role ${i + 2} of 6`).waitFor({ timeout: 10000 });
  }
  await page.getByText("YOUR SCORE").waitFor({ timeout: 10000 });
  check("result: High score result shows YOUR SCORE", true);
  check("result: High score explains the multipliers", await page.getByText("Role 1 ×3 · Role 2 ×2 · the rest ×1").count() > 0);
  await ctx.close();
}

// ---------- Part 2: Step 3 + Step 4 on mobile ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ["clipboard-read", "clipboard-write"] });
  await ctx.addInitScript(seedUser);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`mobile console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`mobile pageerror: ${e.message}`));
  await page.goto(`${BASE}/solo-role-draft`, { waitUntil: "networkidle" });
  check("mobile: Step 3 loads with the anime grid", await page.getByText("Step 3 — Pick the characters").count() > 0);
  await page.screenshot({ path: path.join(OUT, "06-role-mobile.png"), fullPage: true });
  check("mobile: no horizontal overflow on Step 3", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.goto(`${BASE}/solo-role-draft?theme=anti-heroes`, { waitUntil: "networkidle" });
  check("mobile: ?theme=anti-heroes lands on Step 4", await page.getByText("Step 4 — Ready?").count() > 0);
  check("mobile: no horizontal overflow on Step 4", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await ctx.close();
}

await browser.close();
const fails = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`\n${results.length - fails} passed, ${fails} failed`);
if (log.length) console.log("console/page errors:\n" + log.join("\n"));
process.exit(fails ? 1 : 0);
