// E2E for the sakura branch + falling-petals work — drives the real
// production build on port 3103 in a headless browser (fresh profile):
//   branches in both corners (homepage + another route), 15 soft petals
//   drifting slowly down-left (canvas animates, 12–16s falls), CTAs still
//   clickable, petals/reduce-effects toggles hide branches + petals,
//   reduced motion keeps branches as a still frame, 0 overflow,
//   0 console errors.
//   Records an 8 s homepage video + desktop/mobile screenshots.
// Run: npm run build && npm start -- -p 3103, then: node scripts/e2e-branch.mjs
import { chromium } from "playwright-core";
import fs from "node:fs";

const BASE = process.env.SDX_BASE || "http://localhost:3103";
const exe = process.env.CHROMIUM_EXE || `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;
const SHOTS = "docs/live-preview/sakura-branch";
fs.mkdirSync(SHOTS, { recursive: true });
const results = [];
const check = (name, cond, extra = "") => { results.push({ name, ok: !!cond, extra }); console.log(`  ${cond ? "PASS" : "FAIL"} ${name} ${extra}`); };

const browser = await chromium.launch({ executablePath: exe });
const errors = [];
const trackErrors = (page) => {
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
};
const appErrors = () => errors.filter((e) => !/ERR_TUNNEL_CONNECTION_FAILED|WebSocket|wss:\/\//.test(e));
const overflow = async (page) => {
  const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  return r.sw <= r.iw;
};
const canvasShot = async (page) => page.evaluate(() => {
  const c = document.querySelector("canvas");
  return c ? c.toDataURL() : "";
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- Desktop ---
const ctxD = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctxD.newPage();
trackErrors(page);
await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
check("homepage loads", page.url().endsWith("/"));
check("2 branch SVGs present", (await page.locator('[data-testid="sakura-branch"]').count()) === 2);
check("petals canvas present", (await page.locator("canvas").count()) >= 1);
check("desktop 0 overflow", await overflow(page));
const corners = await page.evaluate(() => {
  const els = [...document.querySelectorAll('[data-testid="sakura-branch"]')];
  return els.map((el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; });
});
console.log("  branch boxes:", JSON.stringify(corners));
const vw = 1440;
check("top-right branch hugs top-right corner", corners[0] && corners[0].x + corners[0].w >= vw - 2 && corners[0].y <= 2, JSON.stringify(corners[0]));
check("bottom-left branch hugs bottom-left corner", corners[1] && corners[1].x <= 2 && corners[1].y + corners[1].h >= 898, JSON.stringify(corners[1]));
const pe = await page.evaluate(() => [...document.querySelectorAll('[data-testid="sakura-branch"]')].every((el) => getComputedStyle(el).pointerEvents === "none"));
check("branches are pointer-events none", pe);
// Hero CTA still clickable: element at the Play Online card centre is the link itself.
// NOTE: select the tile by data-mode-tile, NOT a[href="/create"] — the
// navbar's "Draft" link is also /create and comes first in DOM order, and
// it is hidden (0x0 rect) below the xl breakpoint, so the bare selector
// samples a dead point on mobile. (Latent since the landing removal put
// the Navbar on "/"; the petal redesign only exposed it by re-running
// this suite.) Scroll the tile into view first — on desktop it can sit
// below the fold, and elementFromPoint returns null off-viewport — and
// wait out the hero entrance so the rect is final.
await page.locator('[data-mode-tile="play-online"]').scrollIntoViewIfNeeded();
await page.waitForTimeout(1200);
const ctaOk = await page.evaluate(() => {
  const link = document.querySelector('[data-mode-tile="play-online"]');
  if (!link) return false;
  const r = link.getBoundingClientRect();
  const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  return !!el && (el === link || link.contains(el));
});
check("hero Play Online card clickable (not covered)", ctaOk);
// Petals visibly drifting: canvas pixels change over 1.2 s.
const shot1 = await canvasShot(page);
await sleep(1200);
const shot2 = await canvasShot(page);
check("canvas animates (petals drifting)", shot1 !== "" && shot1 !== shot2);
// New spec (2026-12-09): exactly 15 soft pastel petals, 12–16s slow
// falls, opacity 0.5–0.85 — read off the live canvas attributes.
const petalSpec = await page.evaluate(() => {
  const c = document.querySelector("canvas");
  if (!c) return null;
  return {
    count: c.getAttribute("data-petal-count"),
    durations: JSON.parse(c.getAttribute("data-petal-durations") || "[]"),
    opacities: JSON.parse(c.getAttribute("data-petal-opacities") || "[]"),
  };
});
check("petals: exactly 15 soft petals", petalSpec?.count === "15", `count=${petalSpec?.count}`);
check("petals: fall durations 12–16s", Array.isArray(petalSpec?.durations) && petalSpec.durations.length === 15 && petalSpec.durations.every((d) => d >= 12 && d <= 16), JSON.stringify(petalSpec?.durations));
check("petals: opacity 0.5–0.85", Array.isArray(petalSpec?.opacities) && petalSpec.opacities.length === 15 && petalSpec.opacities.every((o) => o >= 0.5 && o <= 0.85), JSON.stringify(petalSpec?.opacities));
await page.screenshot({ path: `${SHOTS}/01-desktop.png` });

// --- Branch on another route (collection): persists across screens ---
await page.goto(`${BASE}/collection`, { waitUntil: "networkidle" });
check("collection loads", page.url().includes("/collection"));
check("branches persist on /collection", (await page.locator('[data-testid="sakura-branch"]').count()) === 2);
check("canvas persists on /collection", (await page.locator("canvas").count()) >= 1);
check("collection 0 overflow", await overflow(page));

// --- Mobile ---
const ctxM = await browser.newContext({ viewport: { width: 390, height: 844 } });
const mp = await ctxM.newPage();
trackErrors(mp);
await mp.goto(`${BASE}/`, { waitUntil: "networkidle" });
check("mobile: 2 branches present", (await mp.locator('[data-testid="sakura-branch"]').count()) === 2);
check("mobile: 0 overflow", await overflow(mp));
const mshot1 = await canvasShot(mp);
await sleep(1200);
const mshot2 = await canvasShot(mp);
check("mobile: canvas animates", mshot1 !== "" && mshot1 !== mshot2);
await mp.locator('[data-mode-tile="play-online"]').scrollIntoViewIfNeeded();
await mp.waitForTimeout(1200);
const mCtaOk = await mp.evaluate(() => {
  const link = document.querySelector('[data-mode-tile="play-online"]');
  if (!link) return false;
  const r = link.getBoundingClientRect();
  const el = document.elementFromPoint(r.x + r.width / 2, r.y + Math.min(r.height - 4, 40));
  return !!el && (el === link || link.contains(el));
});
check("mobile: hero Play Online clickable", mCtaOk);
await mp.screenshot({ path: `${SHOTS}/02-mobile.png` });

// --- Toggles: petals off hides branches + petals ---
await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
await page.evaluate(() => localStorage.setItem("sdx-petals", "false"));
await page.reload({ waitUntil: "networkidle" });
// Hydration gate: the SSR shell renders branches + canvas (server
// snapshot says petals on); only after hydration does the client pref
// remove them. Counting immediately after reload races hydration (and
// loses under CPU contention), so wait for the removal to land.
await page.waitForFunction(() => document.querySelectorAll('[data-testid="sakura-branch"]').length === 0, null, { timeout: 20000 });
check("petals off: branches gone", (await page.locator('[data-testid="sakura-branch"]').count()) === 0);
check("petals off: canvas gone", (await page.locator("canvas").count()) === 0);
await page.evaluate(() => localStorage.setItem("sdx-petals", "true"));
await page.reload({ waitUntil: "networkidle" });
await page.waitForFunction(() => document.querySelectorAll('[data-testid="sakura-branch"]').length === 2, null, { timeout: 20000 });
check("petals back on: branches return", (await page.locator('[data-testid="sakura-branch"]').count()) === 2);

// --- Reduce effects hides branches + petals ---
await page.evaluate(() => localStorage.setItem("sdx-reduce-effects", "true"));
await page.reload({ waitUntil: "networkidle" });
await page.waitForFunction(() => document.querySelectorAll('[data-testid="sakura-branch"]').length === 0, null, { timeout: 20000 });
check("reduce-effects: branches gone", (await page.locator('[data-testid="sakura-branch"]').count()) === 0);
check("reduce-effects: canvas gone", (await page.locator("canvas").count()) === 0);
await page.evaluate(() => localStorage.removeItem("sdx-reduce-effects"));
await page.reload({ waitUntil: "networkidle" });

// --- Reduced motion: branches stay, canvas is a still frame ---
const ctxR = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
const rp = await ctxR.newPage();
await rp.goto(`${BASE}/`, { waitUntil: "networkidle" });
check("reduced-motion: branches still visible", (await rp.locator('[data-testid="sakura-branch"]').count()) === 2);
const r1 = await canvasShot(rp);
await sleep(1200);
const r2 = await canvasShot(rp);
check("reduced-motion: canvas is a still frame", r1 !== "" && r1 === r2);

const errs = appErrors();
check("0 console/page errors", errs.length === 0, errs.slice(0, 3).join(" | "));

// --- 8 s homepage video (desktop) ---
const ctxV = await browser.newContext({ viewport: { width: 1440, height: 900 }, recordVideo: { dir: SHOTS, size: { width: 1440, height: 900 } } });
const vp = await ctxV.newPage();
await vp.goto(`${BASE}/`, { waitUntil: "networkidle" });
await sleep(8000);
await ctxV.close();

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) { console.log("FAILED:", failed.map((f) => f.name).join("; ")); process.exitCode = 1; }
