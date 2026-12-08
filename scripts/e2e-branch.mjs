// E2E for the sakura branch + falling-leaves work — drives the real
// production build on port 3103 in a headless browser (fresh profile):
//   branches in both corners (homepage + another route), leaves falling
//   (canvas animates, branch-origin petals), CTAs still clickable,
//   petals/reduce-effects toggles hide branches + leaves, reduced motion
//   keeps branches as a still frame, 0 overflow, 0 console errors.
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
const ctaOk = await page.evaluate(() => {
  const link = document.querySelector('a[href="/create"]');
  if (!link) return false;
  const r = link.getBoundingClientRect();
  const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  return !!el && (el === link || link.contains(el));
});
check("hero Play Online card clickable (not covered)", ctaOk);
// Leaves/petals visibly falling: canvas pixels change over 1.2 s.
const shot1 = await canvasShot(page);
await sleep(1200);
const shot2 = await canvasShot(page);
check("canvas animates (leaves falling)", shot1 !== "" && shot1 !== shot2);
// Branch-origin petals: some petals spawn inside the corner branch zones.
const zoneInfo = await page.evaluate(() => {
  const c = document.querySelector("canvas");
  if (!c) return null;
  // Sample the top-right corner region: count non-transparent pixels there.
  const ctx = c.getContext("2d");
  const d = ctx.getImageData(c.width - 200, 0, 200, 140).data;
  let n = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] > 20) n++;
  return n;
});
check("pixels present in top-right branch zone", (zoneInfo || 0) > 0, `opaque px=${zoneInfo}`);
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
const mCtaOk = await mp.evaluate(() => {
  const link = document.querySelector('a[href="/create"]');
  if (!link) return false;
  const r = link.getBoundingClientRect();
  const el = document.elementFromPoint(r.x + r.width / 2, r.y + Math.min(r.height - 4, 40));
  return !!el && (el === link || link.contains(el));
});
check("mobile: hero Play Online clickable", mCtaOk);
await mp.screenshot({ path: `${SHOTS}/02-mobile.png` });

// --- Toggles: petals off hides branches + leaves ---
await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
await page.evaluate(() => localStorage.setItem("sdx-petals", "false"));
await page.reload({ waitUntil: "networkidle" });
check("petals off: branches gone", (await page.locator('[data-testid="sakura-branch"]').count()) === 0);
check("petals off: canvas gone", (await page.locator("canvas").count()) === 0);
await page.evaluate(() => localStorage.setItem("sdx-petals", "true"));
await page.reload({ waitUntil: "networkidle" });
check("petals back on: branches return", (await page.locator('[data-testid="sakura-branch"]').count()) === 2);

// --- Reduce effects hides branches + leaves ---
await page.evaluate(() => localStorage.setItem("sdx-reduce-effects", "true"));
await page.reload({ waitUntil: "networkidle" });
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
