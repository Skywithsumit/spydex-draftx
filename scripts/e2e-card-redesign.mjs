// E2E for the hero room-card redesign (BattleCards) — run against the
// LOCAL-mode production build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3105   (one shell)
//   node scripts/e2e-card-redesign.mjs                                        (another)
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
// Verifies, in a real browser: the two new hero cards render with the
// supplied artwork (pink neon Play Online, emerald Join a Room), Play
// Online navigates to /create and Join a Room to /join (exactly the old
// hero cards' behaviour — whole-card links), the party-code form below
// them still submits to /join?code=XXXXXX, the ModeButtons grid is
// untouched (15 tiles, play-online/join-room tiles still navigate),
// hover lift + click scale run, reduced-motion collapses them, and 0
// overflow + 0 console/page errors on desktop 1440 + mobile 390.
// Screenshots land in docs/live-preview/card-redesign/.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3105";
const OUT = path.resolve("docs/live-preview/card-redesign");
fs.mkdirSync(OUT, { recursive: true });

const user = { id: "demo-user", username: "DemoDrafter", email: "demo@sdx.gg", password: "demo123", avatarColor: "#8B5CF6", createdAt: "2026-12-01T10:00:00.000Z" };
const seedDemo = `(() => {
  localStorage.setItem("sdx_users", JSON.stringify([${JSON.stringify(user)}]));
  localStorage.setItem("sdx_session", JSON.stringify(${JSON.stringify(user)}));
  localStorage.setItem("sdx_rooms", "[]");
  localStorage.setItem("sdx_battles", "[]");
  localStorage.setItem("sdx_votes", "[]");
})();`;

const exe = process.env.CHROMIUM_EXE || `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;
const results = [];
function check(name, cond, extra = "") {
  results.push(`${cond ? "PASS" : "FAIL"} ${name}${extra ? ` — ${extra}` : ""}`);
  console.log(results[results.length - 1]);
}
async function overflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}
const heroCard = (page, id) => page.locator(`[data-hero-card="${id}"]`);

const browser = await chromium.launch({ executablePath: exe });
const errors = [];
const failures = [];

// ---------- Desktop 1440, signed in ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`desktop: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errors.push(`desktop: ${m.text()}`); });
  await page.addInitScript(seedDemo);
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });

  check("desktop: Play Online hero card renders", (await heroCard(page, "play-online").count()) === 1);
  check("desktop: Join a Room hero card renders", (await heroCard(page, "join-room").count()) === 1);
  check("desktop: Play card links to /create", (await heroCard(page, "play-online").getAttribute("href")) === "/create");
  check("desktop: Join card links to /join", (await heroCard(page, "join-room").getAttribute("href")) === "/join");
  check("desktop: Play card copy kept (Start a Room)", (await heroCard(page, "play-online").innerText()).includes("Start a Room"));
  check("desktop: Join card copy kept (Enter Code & Join)", (await heroCard(page, "join-room").innerText()).includes("Enter Code & Join"));
  const artPlay = await page.evaluate(() => getComputedStyle(document.querySelector('[data-hero-card="play-online"]'), "::before").backgroundImage);
  const artJoin = await page.evaluate(() => getComputedStyle(document.querySelector('[data-hero-card="join-room"]'), "::before").backgroundImage);
  check("desktop: Play art is the supplied webp", artPlay.includes("card-play-online.webp"), artPlay);
  check("desktop: Join art is the supplied webp", artJoin.includes("card-join-room.webp"), artJoin);
  const rPlay = await page.request.get(`${BASE}/images/card-play-online.webp`);
  const rJoin = await page.request.get(`${BASE}/images/card-join-room.webp`);
  check("desktop: play-online.webp serves 200", rPlay.status() === 200, `got ${rPlay.status()}`);
  check("desktop: join-room.webp serves 200", rJoin.status() === 200, `got ${rJoin.status()}`);
  const borderPlay = await page.evaluate(() => getComputedStyle(document.querySelector('[data-hero-card="play-online"]')).borderColor);
  const borderJoin = await page.evaluate(() => getComputedStyle(document.querySelector('[data-hero-card="join-room"]')).borderColor);
  check("desktop: Play border is pink neon", borderPlay === "rgb(255, 95, 168)", borderPlay);
  check("desktop: Join border is emerald neon", borderJoin === "rgb(71, 200, 135)", borderJoin);
  const radius = await page.evaluate(() => getComputedStyle(document.querySelector('[data-hero-card="play-online"]')).borderRadius);
  check("desktop: rounded corners ~21px", radius.startsWith("21px"), radius);
  const titleStyle = await page.evaluate(() => { const el = document.querySelector('[data-hero-card="play-online"] .spydex-room-title'); const cs = getComputedStyle(el); return `${cs.fontStyle}/${cs.fontWeight}/${cs.fontSize}`; });
  check("desktop: title is bold italic", titleStyle.startsWith("italic/900/"), titleStyle);

  // Hover lift: transform changes on hover.
  const t0 = await page.evaluate(() => getComputedStyle(document.querySelector('[data-hero-card="play-online"]')).transform);
  await heroCard(page, "play-online").hover();
  await page.waitForTimeout(300);
  const t1 = await page.evaluate(() => getComputedStyle(document.querySelector('[data-hero-card="play-online"]')).transform);
  check("desktop: hover lifts the card", t0 !== t1, `${t0} -> ${t1}`);

  // Click navigates (whole-card link).
  await heroCard(page, "play-online").click();
  await page.waitForURL("**/create", { timeout: 8000 });
  check("desktop: Play card click -> /create", page.url() === `${BASE}/create`, page.url());
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await heroCard(page, "join-room").click();
  await page.waitForURL("**/join", { timeout: 8000 });
  check("desktop: Join card click -> /join", page.url() === `${BASE}/join`, page.url());

  // Party-code form still works (untouched, below the cards).
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.fill("#hero-party-code", "ABCDEF");
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL("**/join?code=ABCDEF", { timeout: 8000 });
  check("desktop: party-code form -> /join?code=ABCDEF", page.url() === `${BASE}/join?code=ABCDEF`, page.url());

  // ModeButtons grid untouched: 15 tiles, same destinations.
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  check("desktop: ModeButtons grid still has 15 tiles", (await page.locator("[data-mode-tile]").count()) === 15, `${await page.locator("[data-mode-tile]").count()} tiles`);
  check("desktop: grid play-online tile still -> /create", (await page.locator('[data-mode-tile="play-online"]').getAttribute("href")) === "/create");
  check("desktop: grid join-room tile still -> /join", (await page.locator('[data-mode-tile="join-room"]').getAttribute("href")) === "/join");

  // Side-by-side: two cards in one row at 1440 (hero column). Wait for
  // the framer-motion entrance to settle first (staggered y can leave a
  // 1–2px transient offset).
  await page.waitForTimeout(900);
  const boxes = await page.evaluate(() => [...document.querySelectorAll("[data-hero-card]")].map((el) => { const r = el.getBoundingClientRect(); return { top: Math.round(r.top), left: Math.round(r.left) }; }));
  check("desktop: cards sit side-by-side", boxes.length === 2 && Math.abs(boxes[0].top - boxes[1].top) <= 4 && boxes[1].left > boxes[0].left, JSON.stringify(boxes));
  check("desktop: 0px overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);

  await heroCard(page, "play-online").scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, "01-hero-cards-desktop.png") });
  await ctx.close();
}

// ---------- Mobile 390, signed out ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`mobile: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errors.push(`mobile: ${m.text()}`); });
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  check("mobile: both hero cards render signed out", (await page.locator("[data-hero-card]").count()) === 2);
  const boxes = await page.evaluate(() => [...document.querySelectorAll("[data-hero-card]")].map((el) => { const r = el.getBoundingClientRect(); return { top: Math.round(r.top), left: Math.round(r.left), w: Math.round(r.width) }; }));
  check("mobile: cards stack vertically", boxes.length === 2 && boxes[1].top > boxes[0].top && boxes[0].left === boxes[1].left, JSON.stringify(boxes));
  check("mobile: 0px overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);
  // Signed out, the hero Play card is still a plain link to /create (the
  // old hero behaviour — the auth modal lives on the grid PLAY tile only).
  await heroCard(page, "play-online").click();
  await page.waitForURL("**/create", { timeout: 8000 });
  check("mobile: signed-out Play click -> /create", page.url() === `${BASE}/create`, page.url());
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await heroCard(page, "play-online").scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(OUT, "02-hero-cards-mobile.png") });
  await heroCard(page, "play-online").screenshot({ path: path.join(OUT, "03-play-card-mobile.png") });
  await heroCard(page, "join-room").screenshot({ path: path.join(OUT, "04-join-card-mobile.png") });
  await ctx.close();
}

// ---------- Reduced motion: hover must not move the card ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`reduced-motion: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errors.push(`reduced-motion: ${m.text()}`); });
  await page.addInitScript(seedDemo);
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  const t0 = await page.evaluate(() => getComputedStyle(document.querySelector('[data-hero-card="play-online"]')).transform);
  await heroCard(page, "play-online").hover();
  await page.waitForTimeout(300);
  const t1 = await page.evaluate(() => getComputedStyle(document.querySelector('[data-hero-card="play-online"]')).transform);
  check("reduced-motion: hover does not move the card", t0 === t1, `${t0} -> ${t1}`);
  await ctx.close();
}

check("0 console/page errors across all runs", errors.length === 0, errors.join(" | ").slice(0, 400));
await browser.close();
const failed = results.filter((r) => r.startsWith("FAIL"));
console.log(`\n${results.length - failed.length}/${results.length} passed${failed.length ? ` — ${failed.length} FAILED` : ""}`);
if (failed.length) { console.log(failed.join("\n")); process.exitCode = 1; }
