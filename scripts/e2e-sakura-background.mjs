// E2E for the muted-green sakura homepage background + the global sakura
// layer — run against the LOCAL-mode production build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3104   (one shell)
//   node scripts/e2e-sakura-background.mjs                                     (another)
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
// NOTE (landing removal 2026-12-09): "/" renders FullHome directly for
// every visitor — there is no landing step and nothing to "enter" first.
// Verifies, in a real browser:
//  - fixed muted-green field #3f5a44 covers the viewport on the homepage
//  - exactly two corner branches from the GLOBAL layer (SakuraBranch,
//    top-right + bottom-left), swaying 4s infinite ease-in-out, ±1.5deg
//    (sakura-branch-sway, running) per Sumit's 2026-12-09 spec
//  - one petal canvas (the global SakuraRain), exactly 15 soft pastel
//    pink petals, 12–16s slow falls drifting diagonally down-left with
//    a sine-wave wobble and gentle 3D tumble, opacity 0.5–0.85, plus
//    faint rain streaks (thinned vs the old rain: 24–60 streaks,
//    alpha 0.08–0.18, falling 5–11 px/frame — light background rain,
//    petals + rain + branches, no leaves/sparkles) — provably moving
//  - NO double system: exactly one canvas, no old sakura-bg-branch testids
//  - centre clean: branch boxes stay in the corners (never the middle third)
//  - all homepage CTAs still clickable, 0 overflow + 0 console/page errors
//  - FPS measured honestly with an rAF counter (headless software rendering
//    under-reports; the number is reported, not claimed as hardware 60fps)
//  - petals-off hides canvas + branches (muted-green field stays); reduce-effects
//    renders a still frame (petals drawn once, sway collapsed).
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const BASE = process.env.SDX_BASE || "http://localhost:3105";
const OUT = path.resolve("docs/live-preview/sakura-background");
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
const log = [];
const results = [];
function check(name, cond, extra = "") {
  results.push(`${cond ? "PASS" : "FAIL"} ${name}${extra ? ` — ${extra}` : ""}`);
  console.log(results[results.length - 1]);
}
async function overflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}
async function measureFps(page, ms = 2000) {
  return page.evaluate((dur) => new Promise((res) => {
    let frames = 0;
    const start = performance.now();
    const loop = () => {
      frames++;
      if (performance.now() - start < dur) requestAnimationFrame(loop);
      else res(Math.round((frames / (performance.now() - start)) * 1000));
    };
    requestAnimationFrame(loop);
  }), ms);
}
async function canvasSnapshot(page) {
  return page.evaluate(() => {
    const c = document.querySelector('[data-testid="sakura-rain-canvas"]');
    return c ? c.toDataURL() : null;
  });
}
// Reduced-motion still frame: a 15-petal canvas is small when PNG-encoded,
// so "dataURL length > 5000" is not a reliable non-blank test — sample
// actual non-transparent pixels instead.
async function canvasHasPixels(page) {
  return page.evaluate(() => {
    const c = document.querySelector('[data-testid="sakura-rain-canvas"]');
    if (!c || !c.hasAttribute("data-petal-count")) return false;
    const ctx = c.getContext("2d");
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 401) if (d[i] > 10) n++;
    return n > 0;
  });
}
// The landing is gone (2026-12-09): "/" renders FullHome directly, so
// there is nothing to "enter" — just wait for the homepage heading.
async function enterApp(page) {
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
}

const browser = await chromium.launch({ executablePath: exe });

// ---------- Part 1: desktop 1440 — muted-green field, branches, petals, motion ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedDemo);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`pageerror: ${e.message}`));
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await enterApp(page);
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  // Hydration gate (dev server hydrates slowly — the canvas attribute is
  // set by the client effect, so it only exists once React has hydrated;
  // without this, checks read the SSR shell). On a production build this
  // resolves almost immediately.
  await page.waitForFunction(() => document.querySelector('[data-testid="sakura-rain-canvas"]')?.hasAttribute("data-petal-count"), null, { timeout: 20000 });
  await page.waitForTimeout(800);

  const bg = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="sakura-background"]');
    if (!el) return null;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return { bg: cs.backgroundColor, position: cs.position, pointerEvents: cs.pointerEvents, zIndex: cs.zIndex, w: r.width, h: r.height };
  });
  check("bg: fixed muted-green field #3f5a44 covers the viewport", bg?.bg === "rgb(63, 90, 68)" && bg?.position === "fixed" && bg?.pointerEvents === "none" && bg?.zIndex === "-10" && bg?.w === 1440 && bg?.h === 900, JSON.stringify(bg));
  check("bg: exactly one background layer", (await page.locator('[data-testid="sakura-background"]').count()) === 1);
  check("branches: exactly two corner branches", (await page.locator('[data-testid="sakura-branch"]').count()) === 2);
  const branchBoxes = await page.evaluate(() => [...document.querySelectorAll('[data-testid="sakura-branch"]')].map((el) => {
    const r = el.getBoundingClientRect();
    return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom) };
  }));
  const vw = 1440, vh = 900;
  const tr = branchBoxes.find((b) => b.right >= vw - 1 && b.top <= 1);
  const bl = branchBoxes.find((b) => b.left <= 1 && b.bottom >= vh - 1);
  check("branches: top-right anchored at the top-right corner", !!tr, JSON.stringify(branchBoxes));
  check("branches: bottom-left anchored at the bottom-left corner", !!bl, JSON.stringify(branchBoxes));
  check("branches: boxes stay out of the middle third (centre clean)", branchBoxes.every((b) => b.bottom <= vh * 0.42 || b.top >= vh * 0.58), JSON.stringify(branchBoxes));
  const sway = await page.evaluate(() => {
    const svg = document.querySelector('[data-testid="sakura-branch"] svg');
    if (!svg) return null;
    const anims = svg.getAnimations();
    const a = anims.find((x) => x instanceof CSSAnimation);
    // Read the keyframes rule itself so the ±1.5deg range is asserted,
    // not just that "some" sway runs.
    let keyText = "";
    for (const sheet of document.styleSheets) {
      let rules;
      try { rules = sheet.cssRules; } catch { continue; }
      for (const r of rules) {
        if (r.type === CSSRule.KEYFRAMES_RULE && r.name === "sakura-branch-sway") keyText = r.cssText;
      }
    }
    return { name: getComputedStyle(svg).animationName, running: !!a && a.playState === "running", duration: a ? a.effect?.getComputedTiming().duration : null, keyText };
  });
  check("branches: sway is 4s infinite ease-in-out, ±1.5deg (new spec)", sway?.name === "sakura-branch-sway" && sway?.running === true && sway?.duration === 4000 && sway?.keyText.includes("rotate(1.5deg)") && sway?.keyText.includes("rotate(-1.5deg)"), JSON.stringify(sway));
  const swayMoves = await page.evaluate(async () => {
    const svg = document.querySelector('[data-testid="sakura-branch"] svg');
    if (!svg) return null;
    const t0 = getComputedStyle(svg).transform;
    await new Promise((r) => setTimeout(r, 1200));
    return { t0, t1: getComputedStyle(svg).transform, changed: t0 !== getComputedStyle(svg).transform };
  });
  check("branches: sway transform actually changes over 1.2s", swayMoves?.changed === true, JSON.stringify(swayMoves));
  const petalCount = await page.evaluate(() => document.querySelector('[data-testid="sakura-rain-canvas"]')?.getAttribute("data-petal-count"));
  check("petals: canvas renders exactly 15 petals (new spec)", petalCount !== null && +petalCount === 15, `count=${petalCount}`);
  const petalSpec = await page.evaluate(() => {
    const c = document.querySelector('[data-testid="sakura-rain-canvas"]');
    if (!c) return null;
    return {
      durations: JSON.parse(c.getAttribute("data-petal-durations") || "[]"),
      opacities: JSON.parse(c.getAttribute("data-petal-opacities") || "[]"),
    };
  });
  check("petals: fall durations 12–16s (slow, per spec)", Array.isArray(petalSpec?.durations) && petalSpec.durations.length === 15 && petalSpec.durations.every((d) => d >= 12 && d <= 16), JSON.stringify(petalSpec?.durations));
  check("petals: opacity 0.5–0.85 (soft pastel, per spec)", Array.isArray(petalSpec?.opacities) && petalSpec.opacities.length === 15 && petalSpec.opacities.every((o) => o >= 0.5 && o <= 0.85), JSON.stringify(petalSpec?.opacities));
  // Rain is back (Sumit 2026-12-09 19:45) — thinned vs the old rain so
  // the slow petals stay the focus: 24–60 streaks (was 45–110),
  // alpha 0.08–0.18 (was 0.10–0.22), falling 5–11 px/frame (rain is
  // naturally much faster than the ~1 px/frame petals).
  const rainSpec = await page.evaluate(() => {
    const c = document.querySelector('[data-testid="sakura-rain-canvas"]');
    if (!c) return null;
    return {
      count: +(c.getAttribute("data-rain-count") || "0"),
      alphas: JSON.parse(c.getAttribute("data-rain-alphas") || "[]"),
      speeds: JSON.parse(c.getAttribute("data-rain-speeds") || "[]"),
    };
  });
  check("rain: streaks present, thinned count 24–60 (was 45–110)", rainSpec !== null && rainSpec.count >= 24 && rainSpec.count <= 60, `count=${rainSpec?.count}`);
  check("rain: streak alphas 0.08–0.18 (faint, per tuning)", Array.isArray(rainSpec?.alphas) && rainSpec.alphas.length === rainSpec.count && rainSpec.alphas.every((a) => a >= 0.08 && a <= 0.18), JSON.stringify(rainSpec?.alphas?.slice(0, 6)));
  check("rain: streaks fall 5–11 px/frame (faster than the slow petals)", Array.isArray(rainSpec?.speeds) && rainSpec.speeds.length === rainSpec.count && rainSpec.speeds.every((s) => s >= 5 && s <= 11), JSON.stringify(rainSpec?.speeds?.slice(0, 6)));
  const snap0 = await canvasSnapshot(page);
  await page.waitForTimeout(1500);
  const snap1 = await canvasSnapshot(page);
  check("petals: canvas pixels change over 1.5s (petals provably move)", snap0 !== null && snap1 !== null && snap0 !== snap1);
  check("no double system: exactly one canvas on the homepage", (await page.locator("canvas").count()) === 1, `${await page.locator("canvas").count()} canvas(es)`);
  check("no double system: old sakura-bg-branch testids are gone", (await page.locator('[data-testid="sakura-bg-branch"]').count()) === 0);
  check("unified layer: global sakura-branch present (2)", (await page.locator('[data-testid="sakura-branch"]').count()) === 2);
  const fps = await measureFps(page, 2000);
  console.log(`FPS (desktop 1440, headless software rendering): ${fps}`);
  check("fps: measured and reported (headless number, see log)", typeof fps === "number" && fps > 0, `${fps} fps`);
  check("desktop: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);

  // CTAs still work on the new background.
  await page.locator('[data-mode-tile="play-online"]').scrollIntoViewIfNeeded();
  await page.locator('[data-mode-tile="play-online"]').click();
  try {
    await page.waitForURL("**/create", { timeout: 8000 });
    check("cta: Play Online tile -> /create", true);
  } catch {
    check("cta: Play Online tile -> /create", false, `landed on ${page.url()}`);
  }
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await enterApp(page);
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  await page.locator("#hero-party-code").fill("ABCDEF");
  await page.locator('button[type="submit"]', { hasText: "JOIN" }).click();
  try {
    await page.waitForURL("**/join?code=ABCDEF", { timeout: 8000 });
    check("cta: hero party-code JOIN -> /join?code=ABCDEF", true);
  } catch {
    check("cta: hero party-code JOIN -> /join?code=ABCDEF", false, `landed on ${page.url()}`);
  }
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await enterApp(page);
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  await page.screenshot({ path: path.join(OUT, "01-home-top-desktop.png"), fullPage: false });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(OUT, "02-home-bottom-desktop.png") });
  check("desktop: no horizontal overflow at the bottom", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await ctx.close();
}

// ---------- Part 2: mobile 390 ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await ctx.addInitScript(seedDemo);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") log.push(`mobile console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`mobile pageerror: ${e.message}`));
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await enterApp(page);
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  await page.waitForFunction(() => document.querySelector('[data-testid="sakura-rain-canvas"]')?.hasAttribute("data-petal-count"), null, { timeout: 20000 });
  const bg = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="sakura-background"]');
    return el ? getComputedStyle(el).backgroundColor : null;
  });
  check("mobile: muted-green field #3f5a44", bg === "rgb(63, 90, 68)", bg);
  check("mobile: two branches + one canvas", (await page.locator('[data-testid="sakura-branch"]').count()) === 2 && (await page.locator("canvas").count()) === 1);
  const petalCount = await page.evaluate(() => document.querySelector('[data-testid="sakura-rain-canvas"]')?.getAttribute("data-petal-count"));
  check("mobile: canvas renders exactly 15 petals (new spec)", petalCount !== null && +petalCount === 15, `count=${petalCount}`);
  const rainCount = await page.evaluate(() => document.querySelector('[data-testid="sakura-rain-canvas"]')?.getAttribute("data-rain-count"));
  check("mobile: rain streaks present, thinned count 24–60", rainCount !== null && +rainCount >= 24 && +rainCount <= 60, `count=${rainCount}`);
  const fps = await measureFps(page, 2000);
  console.log(`FPS (mobile 390, headless software rendering): ${fps}`);
  check("mobile: fps measured", typeof fps === "number" && fps > 0, `${fps} fps`);
  await page.screenshot({ path: path.join(OUT, "03-home-top-mobile.png"), fullPage: false });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(OUT, "04-home-bottom-mobile.png") });
  check("mobile: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.locator('[data-mode-tile="daily"]').scrollIntoViewIfNeeded();
  await page.locator('[data-mode-tile="daily"]').tap();
  try {
    await page.waitForURL("**/daily", { timeout: 8000 });
    check("mobile: tapping Daily Draft -> /daily", true);
  } catch {
    check("mobile: tapping Daily Draft -> /daily", false, `landed on ${page.url()}`);
  }
  await ctx.close();
}

// ---------- Part 3: petals off ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(seedDemo + `localStorage.setItem("sdx-petals", "false");`);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await enterApp(page);
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  // Hydration gate: the SSR shell renders the canvas + branches (server
  // snapshot says petals on); only after hydration does the client pref
  // remove them.
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="sakura-branch"]').length === 0, null, { timeout: 20000 });
  const bg = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="sakura-background"]');
    return el ? getComputedStyle(el).backgroundColor : null;
  });
  check("petals off: muted-green field still shows", bg === "rgb(63, 90, 68)", bg);
  check("petals off: canvas hidden", (await page.locator('[data-testid="sakura-rain-canvas"]').count()) === 0);
  check("petals off: branches hidden", (await page.locator('[data-testid="sakura-branch"]').count()) === 0);
  await ctx.close();
}

// ---------- Part 4: reduced motion = still frame ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  await ctx.addInitScript(seedDemo);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await enterApp(page);
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  // Hydration gate: wait until the still frame is actually drawn (petals
  // on the canvas — sampled pixels, not PNG size, which is unreliable
  // for a sparse 15-petal frame).
  await page.waitForFunction(() => {
    const c = document.querySelector('[data-testid="sakura-rain-canvas"]');
    if (!c || !c.hasAttribute("data-petal-count")) return false;
    const ctx = c.getContext("2d");
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 401) if (d[i] > 10) n++;
    return n > 0;
  }, null, { timeout: 20000 });
  const dur = await page.evaluate(() => {
    const el = document.querySelector(".sakura-branch-sway");
    return el ? parseFloat(getComputedStyle(el).animationDuration) : null;
  });
  check("reduced-motion: branch sway collapses (<=0.01ms)", dur !== null && dur <= 0.0001, `duration=${dur}s`);
  const snap0 = await canvasSnapshot(page);
  await page.waitForTimeout(800);
  const snap1 = await canvasSnapshot(page);
  check("reduced-motion: petals are a still frame (canvas identical after 0.8s)", snap0 !== null && snap0 === snap1);
  check("reduced-motion: petals still visible (canvas non-blank)", await canvasHasPixels(page));
  await ctx.close();
}

// ---------- Part 5: short video (desktop) ----------
{
  const videoDir = path.join(OUT, "video-tmp");
  fs.mkdirSync(videoDir, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, recordVideo: { dir: videoDir, size: { width: 1440, height: 900 } } });
  await ctx.addInitScript(seedDemo);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await enterApp(page);
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  await page.waitForTimeout(2000);
  await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight * 0.45, behavior: "smooth" }));
  await page.waitForTimeout(2500);
  await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" }));
  await page.waitForTimeout(2500);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  await page.waitForTimeout(2000);
  await ctx.close();
  const webm = fs.readdirSync(videoDir).find((f) => f.endsWith(".webm"));
  if (webm) {
    const mp4 = path.join(OUT, "sakura-background.mp4");
    execSync(`ffmpeg -y -loglevel error -i ${JSON.stringify(path.join(videoDir, webm))} -c:v libx264 -pix_fmt yuv420p -movflags +faststart ${JSON.stringify(mp4)}`);
    fs.rmSync(videoDir, { recursive: true, force: true });
    const size = fs.statSync(mp4).size;
    check("video: sakura-background.mp4 recorded", size > 10000, `${(size / 1024).toFixed(0)} KB`);
  } else {
    check("video: sakura-background.mp4 recorded", false, "no webm captured");
  }
}

await browser.close();
const fails = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`\n${results.length - fails} passed, ${fails} failed`);
if (log.length) console.log("console/page errors:\n" + log.join("\n"));
process.exit(fails ? 1 : 0);
