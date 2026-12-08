// E2E for the Collection page — run against the LOCAL-mode production build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3100   (one shell)
//   node scripts/e2e-collection.mjs                                        (another)
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
// Verifies, in a real browser: the /collection header + real-roster count
// (8 of 83 from the seeded battles), the dual-row universe pill marquee
// (11 + 11 pills, both rows at the same px/s, filter toggle), the grid
// (collected tiles named, locked tiles blurred + "???"), the character modal
// (open, unlock copy, close via x / backdrop / Escape), the guest +
// zero-battle empty states, and 0 overflow on desktop 1440 + mobile 390.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3100";
const OUT = path.resolve("docs/live-preview/merge");
fs.mkdirSync(OUT, { recursive: true });

const user = { id: "demo-user", username: "DemoDrafter", email: "demo@sdx.gg", password: "demo123", avatarColor: "#8B5CF6", createdAt: "2026-12-01T10:00:00.000Z" };
const other = { id: "other-user", username: "Rival", email: "rival@sdx.gg", password: "demo123", avatarColor: "#38BDF8", createdAt: "2026-12-01T10:00:00.000Z" };
const guest = { id: "guest-demo", username: "Guest-1234", email: "", password: "", avatarColor: "#EC4899", createdAt: "2026-12-01T10:00:00.000Z", isGuest: true };
const fresh = { id: "fresh-user", username: "FreshPlayer", email: "fresh@sdx.gg", password: "demo123", avatarColor: "#22C55E", createdAt: "2026-12-01T10:00:00.000Z" };

// Demo-user's finished teams: 5 characters in battle 1 (team A) + 3 more in
// battle 2 (team B) = 8 collected of 83. Opponent-only picks (Saitama is on
// the demo-user's team in battle 1, so he IS collected; Luffy Gear 5 and
// Sukuna are opponent-only and must stay locked).
const mkBattle = (id, aIds, aChars, bIds, bChars) => ({
  id, roomCode: "TEST", mode: "draft", createdAt: "2026-12-08T10:00:00.000Z",
  teamA: { name: "A", playerIds: aIds, characterIds: aChars },
  teamB: { name: "B", playerIds: bIds, characterIds: bChars },
  winner: "A", aPoints: 3, bPoints: 2, mvp: "", seed: "s", rounds: [], explanation: "",
});
const battles = [
  mkBattle("battle-1", ["demo-user"], ["goku-ui", "naruto-kcm", "madara", "gojo", "saitama"], ["other-user"], ["luffy-gear5", "sukuna", "zoro", "sanji", "shanks"]),
  mkBattle("battle-2", ["other-user"], ["luffy-base", "zoro", "sanji"], ["demo-user"], ["deku", "all-might", "levi"]),
];
const seedDemo = `(() => {
  localStorage.setItem("sdx_users", JSON.stringify([${JSON.stringify(user)}, ${JSON.stringify(other)}]));
  localStorage.setItem("sdx_session", JSON.stringify(${JSON.stringify(user)}));
  localStorage.setItem("sdx_rooms", "[]");
  localStorage.setItem("sdx_battles", JSON.stringify(${JSON.stringify(battles)}));
  localStorage.setItem("sdx_votes", "[]");
})();`;
const seedGuest = `(() => {
  localStorage.setItem("sdx_users", JSON.stringify([${JSON.stringify(guest)}]));
  localStorage.setItem("sdx_session", JSON.stringify(${JSON.stringify(guest)}));
  localStorage.setItem("sdx_rooms", "[]");
  localStorage.setItem("sdx_battles", "[]");
  localStorage.setItem("sdx_votes", "[]");
})();`;
const seedFresh = `(() => {
  localStorage.setItem("sdx_users", JSON.stringify([${JSON.stringify(fresh)}]));
  localStorage.setItem("sdx_session", JSON.stringify(${JSON.stringify(fresh)}));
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
// Character tiles are the only buttons whose accessible name contains " — ".
const tile = (page) => page.locator('button[aria-label*=" — "]');
// Click a universe pill the way a real user does: hover the row to pause the
// marquee, then click a copy of the pill that is FULLY inside the row's
// visible box. The track's translateX may have slid the first copy partly
// out of the overflow-hidden row (its centre can sit in the clipped zone,
// where no element is hit-testable), so the first DOM match is not always
// clickable — if no copy is fully visible yet, let the marquee run briefly
// and re-hover until one is.
async function clickVisiblePill(page, label) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const pt = await page.evaluate((label) => {
      const row = document.querySelector(".pill-marquee");
      const rr = row.getBoundingClientRect();
      const btns = [...document.querySelectorAll("button")].filter((b) => b.textContent?.includes(label));
      const vis = btns.map((b) => b.getBoundingClientRect()).find((r) => r.width > 0 && r.x >= rr.x + 8 && r.x + r.width <= rr.x + rr.width - 8);
      return vis ? { x: vis.x + vis.width / 2, y: vis.y + vis.height / 2 } : null;
    }, label);
    if (pt) { await page.mouse.click(pt.x, pt.y); return; }
    await page.mouse.move(10, 10);
    await page.waitForTimeout(2000);
    await page.locator(".pill-marquee").first().hover();
    await page.waitForTimeout(300);
  }
  throw new Error(`no fully-visible pill for ${label} after retries`);
}

const browser = await chromium.launch({ executablePath: exe });

// ---------- Part 1: logged-in user with battles (desktop) ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedDemo);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`pageerror: ${e.message}`));
  await page.goto(`${BASE}/collection`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Collection" }).waitFor({ timeout: 10000 });

  check("collection: header + subtitle show", await page.getByText("Everyone you’ve had on a finished team").count() > 0);
  check("collection: count is the real roster (8 of 83 characters)", await page.getByText("of 83 characters").count() > 0);
  check("collection: progress bar is 8/83", (await page.getByRole("progressbar").getAttribute("aria-valuenow")) === "8");
  check("collection: no empty state for a user with battles", await page.getByText("Your collection is empty yet").count() === 0);
  check("collection: all 83 tiles render", (await tile(page).count()) === 83, `${await tile(page).count()} tiles`);

  // Per-universe pill counts come from the real roster, not draftparty's.
  check("collection: pill 'Naruto 2/9' shows", await page.getByRole("button", { name: "Naruto 2/9" }).first().count() > 0);
  check("collection: pill 'Dragon Ball 1/7' shows", await page.getByRole("button", { name: "Dragon Ball 1/7" }).first().count() > 0);
  check("collection: pill 'My Hero Academia 2/4' shows", await page.getByRole("button", { name: "My Hero Academia 2/4" }).first().count() > 0);
  check("collection: pill 'One Piece 0/7' shows (no One Piece collected)", await page.getByRole("button", { name: "One Piece 0/7" }).first().count() > 0);

  // Marquee: two rows, both scrolling at the same px/s (duration derived
  // from each track's own measured width — not one shared duration).
  const speeds = await page.evaluate(() => [...document.querySelectorAll(".pill-marquee-track")].map((el) => {
    const w = el.scrollWidth / 2;
    const d = parseFloat(getComputedStyle(el).animationDuration);
    return { w, d, speed: w / d };
  }));
  check("collection: two marquee rows exist", speeds.length === 2, `${speeds.length} rows`);
  check("collection: both rows scroll at the same px/s", speeds.length === 2 && Math.abs(speeds[0].speed - speeds[1].speed) / speeds[0].speed < 0.05, speeds.map((s) => `${s.speed.toFixed(1)}px/s`).join(" vs "));
  check("collection: marquee speed is ~40px/s", speeds.length === 2 && Math.abs(speeds[0].speed - 40) < 5, speeds.map((s) => `${s.speed.toFixed(1)}px/s`).join(", "));

  // Filter: a real user hovers the row first, which pauses the marquee —
  // Playwright's stability check needs the row paused before a moving pill
  // can be clicked, so hover first, verify the pause, then click.
  await page.locator(".pill-marquee").first().hover();
  await page.waitForTimeout(400);
  const paused = await page.evaluate(() => {
    const track = document.querySelector(".pill-marquee-track");
    const a = getComputedStyle(track).transform;
    return new Promise((res) => setTimeout(() => res(getComputedStyle(track).transform === a), 350));
  });
  check("collection: hovering a marquee row pauses it", paused);
  await clickVisiblePill(page, "Naruto 2/9");
  await page.waitForFunction(() => document.querySelectorAll('button[aria-label*=" — "]').length === 9, { timeout: 5000 });
  check("collection: Naruto pill filters the grid to 9 tiles", (await tile(page).count()) === 9, `${await tile(page).count()} tiles`);
  check("collection: filtered view offers 'show all 22 universes'", await page.getByText("show all 22 universes").count() > 0);
  await page.locator(".pill-marquee").first().hover();
  await page.waitForTimeout(300);
  await clickVisiblePill(page, "Naruto 2/9");
  await page.waitForFunction(() => document.querySelectorAll('button[aria-label*=" — "]').length === 83, { timeout: 5000 });
  check("collection: clicking the active pill again clears the filter (83 tiles)", (await tile(page).count()) === 83, `${await tile(page).count()} tiles`);
  await page.screenshot({ path: path.join(OUT, "01-collection-desktop.png"), fullPage: true });
  check("collection: no horizontal overflow (desktop)", (await overflow(page)) === 0, `${await overflow(page)}px`);

  // Collected tile -> modal with the unlocked copy; close with the x.
  await page.getByRole("button", { name: "Goku — Legend rarity" }).click();
  await page.getByRole("dialog").waitFor({ timeout: 10000 });
  const dialog = page.getByRole("dialog");
  check("collection: modal opens for a collected character", await dialog.count() > 0);
  check("collection: modal shows the S Legend rarity badge", await dialog.getByText("S · Legend").count() > 0);
  check("collection: modal says 'Unlocked — played on your finished team.'", await dialog.getByText("Unlocked — played on your finished team.").count() > 0);
  await page.screenshot({ path: path.join(OUT, "02-collection-modal-collected.png") });
  await dialog.getByRole("button", { name: "Close" }).click();
  check("collection: x button closes the modal", await page.getByRole("dialog").count() === 0);

  // Locked tile -> modal with the locked copy; close with Escape.
  await page.getByRole("button", { name: "Luffy — locked" }).first().click();
  await page.getByRole("dialog").waitFor({ timeout: 10000 });
  check("collection: locked modal hides the name (??? title)", await page.getByRole("dialog").getByRole("heading", { name: "???" }).count() > 0);
  check("collection: locked modal says 'Win a game with them on your team to unlock.'", await page.getByRole("dialog").getByText("Win a game with them on your team to unlock.").count() > 0);
  await page.keyboard.press("Escape");
  check("collection: Escape closes the modal", await page.getByRole("dialog").count() === 0);

  // Backdrop click closes the modal too.
  await page.getByRole("button", { name: "Goku — Legend rarity" }).click();
  await page.getByRole("dialog").waitFor({ timeout: 10000 });
  await page.mouse.click(20, 20);
  check("collection: backdrop click closes the modal", await page.getByRole("dialog").count() === 0);

  // Locked tiles really are locked: opponent-only picks show "???".
  check("collection: opponent-only Luffy Gear 5 stays locked", await page.getByRole("button", { name: "Monkey D. Luffy — locked" }).count() > 0);
  check("collection: opponent-only Sukuna stays locked", await page.getByRole("button", { name: "Ryomen Sukuna — locked" }).count() > 0);
  await ctx.close();
}

// ---------- Part 2: guest empty state (desktop) ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedGuest);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`guest console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`guest pageerror: ${e.message}`));
  await page.goto(`${BASE}/collection`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Collection" }).waitFor({ timeout: 10000 });
  check("guest: count is 0 of 83 characters", await page.getByText("of 83 characters").count() > 0 && (await page.getByRole("progressbar").getAttribute("aria-valuenow")) === "0");
  check("guest: empty state shows", await page.getByText("Your collection is empty yet").count() > 0);
  check("guest: empty state explains guests don't save progress", await page.getByText("Guests don't save progress: log in to keep your collection.").count() > 0);
  check("guest: empty state links to /create and /login", (await page.getByRole("main").getByRole("link", { name: "Start a draft" }).getAttribute("href")) === "/create" && (await page.getByRole("main").getByRole("link", { name: "Log in" }).getAttribute("href")) === "/login");
  check("guest: all 83 tiles are locked", (await page.locator('button[aria-label$=" locked"]').count()) === 83, `${await page.locator('button[aria-label$=" locked"]').count()} locked`);
  await page.screenshot({ path: path.join(OUT, "04-collection-guest.png"), fullPage: true });
  check("guest: no horizontal overflow (desktop)", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await ctx.close();
}

// ---------- Part 3: logged-in user with zero battles (desktop) ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedFresh);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => log.push(`fresh pageerror: ${e.message}`));
  await page.goto(`${BASE}/collection`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Collection" }).waitFor({ timeout: 10000 });
  check("fresh: empty state shows for zero battles", await page.getByText("Your collection is empty yet").count() > 0);
  check("fresh: no guest sentence for a logged-in user", await page.getByText("Guests don't save progress").count() === 0);
  check("fresh: no 'Log in' link for a logged-in user", await page.getByRole("main").getByRole("link", { name: "Log in" }).count() === 0);
  await ctx.close();
}

// ---------- Part 4: mobile 390 ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(seedDemo);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`mobile console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`mobile pageerror: ${e.message}`));
  await page.goto(`${BASE}/collection`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Collection" }).waitFor({ timeout: 10000 });
  check("mobile: header + 8 of 83 count show", await page.getByText("of 83 characters").count() > 0);
  check("mobile: pill marquee renders", (await page.locator(".pill-marquee-track").count()) === 2);
  await page.screenshot({ path: path.join(OUT, "03-collection-mobile.png"), fullPage: true });
  check("mobile: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.getByRole("button", { name: "Goku — Legend rarity" }).click();
  await page.getByRole("dialog").waitFor({ timeout: 10000 });
  check("mobile: modal opens", await page.getByRole("dialog").count() > 0);
  await page.screenshot({ path: path.join(OUT, "05-collection-modal-mobile.png") });
  check("mobile: no horizontal overflow with modal open", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await ctx.close();
}

await browser.close();
const fails = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`\n${results.length - fails} passed, ${fails} failed`);
if (log.length) console.log("console/page errors:\n" + log.join("\n"));
process.exit(fails ? 1 : 0);
