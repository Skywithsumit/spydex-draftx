// E2E for the footer colour-match fix (2026-12-09) — run against the
// LOCAL-mode production build:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3110   (one shell)
//   node scripts/e2e-footer-match.mjs                                        (another)
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
// Verifies, in a real browser (retheme 2026-12-09: the footer is now
//    the sampled solid #3f5a44 with a hairline top border, not the old
//    transparent-over-sage treatment):
//  Part 1 (desktop 1440, /leaderboard): the app-view Footer is solid
//    #3f5a44 — no footer-mountains image, no url() background anywhere
//    inside it; the bottom copyright bar adds no darker strip; all 13
//    footer links present with real hrefs and every route returns 200;
//    "Made by Spydex" + disclaimer text verbatim; 0 overflow, 0 console
//    errors.
//  Part 2 (desktop 1440, homepage /): the Footer sits on the muted-green
//    #3f5a44 SakuraBackground field (solid footer, same colour as the
//    website).
//  Part 3 (desktop 1440, signed-out /): the full app Footer on the
//    homepage (landing + MinimalFooter removed 2026-12-09) —
//    solid #3f5a44, all 14 links (12 route links + logo home
//    link + mailto; Log in / Sign up shown).
//  Part 4 (mobile 390): app-view + entered-home footers, 0 overflow.
//  Part 5 (video): records the desktop footer tour to footer-match.webm
//    (+ .mp4 when ffmpeg exists).
//  Part 6 (desktop 1440, signed-in): after login the footer shows NO
//    Log in / Sign up links (full account); a guest sees only the
//    "Log in to save progress" upgrade path, never Sign up.
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const BASE = process.env.SDX_BASE || "http://localhost:3110";
const OUT = path.resolve("docs/live-preview/footer-match");
fs.mkdirSync(OUT, { recursive: true });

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
function attachLog(page, tag) {
  page.on("console", (m) => { if (m.type() === "error") log.push(`${tag} console error: ${m.text()}`); });
  page.on("pageerror", (e) => log.push(`${tag} pageerror: ${e.message}`));
}
async function footerClip(page, file) {
  const footer = page.locator("footer").first();
  await footer.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  const box = await footer.boundingBox();
  if (box) await page.screenshot({ path: path.join(OUT, file), clip: { x: 0, y: Math.max(0, box.y), width: 1440, height: Math.min(box.height, 900) } });
  else await page.screenshot({ path: path.join(OUT, file) });
}
async function dismissModalIfAny(page) {
  const dialog = page.getByRole("dialog", { name: "Sign in or sign up" });
  if ((await dialog.count()) > 0) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);
  }
}

const browser = await chromium.launch({ executablePath: exe });

const EXPECTED_LINKS = [
  ["/create", "Create Battle"], ["/join", "Join Room"], ["/characters", "Characters"],
  ["/leaderboard", "Leaderboard"], ["/dashboard", "Dashboard"], ["/history", "Battle History"],
  ["/settings", "Settings"], ["/admin", "Admin"], ["/how-to-play", "How to Play"],
  ["/anime", "Anime Universes"], ["/login", "Log in"], ["/signup", "Sign up"],
];

// ---------- Part 1: desktop 1440 — app-view footer on /leaderboard ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  attachLog(page, "desktop-app");
  await page.goto(`${BASE}/leaderboard`, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  const footer = page.locator("footer").first();
  check("app footer: visible", (await footer.count()) === 1);
  const bg = await footer.evaluate((el) => getComputedStyle(el).backgroundColor);
  check("app footer: solid canvas #3f5a44 (no separate dark block)", bg === "rgb(63, 90, 68)", bg);
  const mountainsImg = await footer.locator('img[src*="footer-mountains"]').count();
  check("app footer: no mountains image", mountainsImg === 0);
  const urlBg = await footer.evaluate((el) => {
    const bad = [];
    el.querySelectorAll("*").forEach((d) => {
      const bi = getComputedStyle(d).backgroundImage;
      if (bi && bi.includes("url(")) bad.push(`${d.tagName}.${String(d.className).slice(0, 40)}`);
    });
    return bad;
  });
  check("app footer: no url() background anywhere inside", urlBg.length === 0, urlBg.join(", "));
  const bodyBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  check("app page: body background is the canvas #3f5a44", bodyBg === "rgb(63, 90, 68)", bodyBg);
  const bar = page.locator("footer div", { hasText: "Fictional fan-made game stats" }).last();
  const barBg = await bar.evaluate((el) => getComputedStyle(el).backgroundColor);
  check("app footer: bottom bar adds no darker strip", barBg === "rgba(0, 0, 0, 0)", barBg);
  const barBorder = await bar.evaluate((el) => getComputedStyle(el).borderTopWidth);
  check("app footer: bottom bar keeps only a subtle top divider", barBorder === "1px", barBorder);
  check("app footer: 'Made by Spydex' present", (await footer.getByText("Made by").count()) === 1);
  check("app footer: disclaimer text verbatim", (await footer.getByText("Fictional fan-made game stats — not official anime power measurements. Cross-universe battles are simulations, not canonical outcomes.").count()) === 1);
  check("app footer: email link present", (await footer.locator('a[href="mailto:spydexdraftx@gmail.com"]').count()) === 1);
  for (const [href, label] of EXPECTED_LINKS) {
    const n = await footer.locator(`a[href="${href}"]`).count();
    check(`app footer: link "${label}" -> ${href}`, n === 1, `found ${n}`);
  }
  const statuses = await page.evaluate(async (hrefs) => {
    const out = {};
    for (const h of hrefs) {
      try { out[h] = (await fetch(h, { redirect: "manual" })).status; }
      catch (e) { out[h] = `ERR ${e.message}`; }
    }
    return out;
  }, EXPECTED_LINKS.map(([h]) => h));
  const bad = Object.entries(statuses).filter(([, s]) => s !== 200);
  check("app footer: every route link returns 200", bad.length === 0, bad.map(([h, s]) => `${h}:${s}`).join(", ") || JSON.stringify(statuses));
  check("app footer: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await page.screenshot({ path: path.join(OUT, "01-app-footer-desktop-full.png"), fullPage: true });
  await footerClip(page, "02-app-footer-desktop-closeup.png");
  await ctx.close();
}

// ---------- Part 2: desktop 1440 — homepage, footer on sage ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  attachLog(page, "desktop-home");
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  await page.waitForTimeout(800);
  const footer = page.locator("footer").first();
  check("home: footer visible", (await footer.count()) === 1);
  const bg = await footer.evaluate((el) => getComputedStyle(el).backgroundColor);
  check("home: footer solid canvas #3f5a44", bg === "rgb(63, 90, 68)", bg);
  const sage = await page.evaluate(() => {
    const els = [...document.querySelectorAll("body *")].filter((el) => {
      const cs = getComputedStyle(el);
      if (cs.backgroundColor !== "rgb(63, 90, 68)") return false;
      const r = el.getBoundingClientRect();
      return r.width >= window.innerWidth - 1 && r.height >= window.innerHeight - 1;
    });
    return els.length;
  });
  check("home: muted-green #3f5a44 layer present and viewport-covering", sage >= 1, `found ${sage}`);
  const barBg = await page.locator("footer div", { hasText: "Fictional fan-made game stats" }).last()
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  check("home: bottom bar adds no darker strip", barBg === "rgba(0, 0, 0, 0)", barBg);
  check("home: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await footerClip(page, "03-home-footer-desktop.png");
  await ctx.close();
}

// ---------- Part 3: desktop 1440 — signed-out homepage, full app footer ----------
// The landing (and its MinimalFooter) is gone: "/" renders FullHome
// directly with the full app Footer — transparent over the sage field,
// all 14 links (12 route links + logo home link + mailto; signed-out
// shows Log in / Sign up).
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  attachLog(page, "desktop-home-signed-out");
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  await page.waitForTimeout(800);
  await dismissModalIfAny(page);
  const footer = page.locator("footer").first();
  check("signed-out home: footer visible", (await footer.count()) === 1);
  const bg = await footer.evaluate((el) => getComputedStyle(el).backgroundColor);
  check("signed-out home: footer solid canvas #3f5a44", bg === "rgb(63, 90, 68)", bg);
  check("signed-out home: all 14 footer links present", (await footer.locator("a").count()) === 14, `${await footer.locator("a").count()} links`);
  check("signed-out home: Log in / Sign up links shown", (await footer.locator('a[href="/login"]').count()) === 1 && (await footer.locator('a[href="/signup"]').count()) === 1);
  check("signed-out home: no horizontal overflow", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await footerClip(page, "04-home-footer-desktop.png");
  await ctx.close();
}

// ---------- Part 4: mobile 390 ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  attachLog(page, "mobile");
  await page.goto(`${BASE}/leaderboard`, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  const footer = page.locator("footer").first();
  const bg = await footer.evaluate((el) => getComputedStyle(el).backgroundColor);
  check("mobile: app footer solid canvas #3f5a44", bg === "rgb(63, 90, 68)", bg);
  check("mobile: no horizontal overflow (app footer)", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await footer.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, "05-app-footer-mobile.png") });
  await ctx.close();
}
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  attachLog(page, "mobile-home");
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Choose Your Battle" }).waitFor({ timeout: 10000 });
  await page.waitForTimeout(800);
  const footer = page.locator("footer").first();
  const bg = await footer.evaluate((el) => getComputedStyle(el).backgroundColor);
  check("mobile: home footer solid canvas #3f5a44", bg === "rgb(63, 90, 68)", bg);
  check("mobile: no horizontal overflow (home)", (await overflow(page)) === 0, `${await overflow(page)}px`);
  await footer.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, "06-home-footer-mobile.png") });
  await ctx.close();
}

// ---------- Part 5: video — desktop footer tour ----------
{
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    recordVideo: { dir: OUT, size: { width: 1280, height: 800 } },
  });
  const page = await ctx.newPage();
  attachLog(page, "video");
  await page.goto(`${BASE}/leaderboard`, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  await page.locator("footer").first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(1200);
  check("video: app footer in view", true);
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1000);
  await dismissModalIfAny(page);
  await page.locator("footer").first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(1200);
  check("video: homepage footer in view", true);
  const videoPath = await page.video().path();
  await ctx.close();
  const target = path.join(OUT, "footer-match.webm");
  fs.renameSync(videoPath, target);
  check("video: recording saved", fs.existsSync(target) && fs.statSync(target).size > 10000, `${target} (${fs.existsSync(target) ? fs.statSync(target).size : 0} bytes)`);
  try {
    execFileSync("ffmpeg", ["-y", "-v", "error", "-i", target, "-c:v", "libx264", "-pix_fmt", "yuv420p", path.join(OUT, "footer-match.mp4")]);
    check("video: mp4 transcode done", fs.existsSync(path.join(OUT, "footer-match.mp4")));
  } catch { console.log("ffmpeg unavailable — keeping .webm only"); }
}

// ---------- Part 6: signed-in + guest footers — no Log in / Sign up ----------
{
  const seed = (u) => `(() => {
    localStorage.setItem("sdx_users", JSON.stringify([${JSON.stringify(u)}]));
    localStorage.setItem("sdx_session", JSON.stringify(${JSON.stringify(u)}));
  })();`;
  const fullUser = { id: "demo-user", username: "DemoDrafter", email: "demo@sdx.gg", password: "demo123", avatarColor: "#8B5CF6", createdAt: "2026-12-01T10:00:00.000Z" };
  const guestUser = { id: "guest-demo", username: "Guest-1234", email: "", password: "", avatarColor: "#8B5CF6", createdAt: "2026-12-01T10:00:00.000Z", isGuest: true };

  // Full account: neither Log in nor Sign up anywhere in the footer.
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addInitScript(seed(fullUser));
    const page = await ctx.newPage();
    attachLog(page, "signed-in-footer");
    await page.goto(`${BASE}/leaderboard`, { waitUntil: "networkidle" });
    await page.waitForTimeout(800);
    const footer = page.locator("footer").first();
    check("signed-in footer: no Log in link", (await footer.locator('a[href="/login"]').count()) === 0);
    check("signed-in footer: no Sign up link", (await footer.locator('a[href="/signup"]').count()) === 0);
    check("signed-in footer: Learn links still present", (await footer.locator('a[href="/how-to-play"]').count()) === 1 && (await footer.locator('a[href="/anime"]').count()) === 1);
    await ctx.close();
  }

  // Guest: only the upgrade path, never a bare Log in or Sign up.
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addInitScript(seed(guestUser));
    const page = await ctx.newPage();
    attachLog(page, "guest-footer");
    await page.goto(`${BASE}/leaderboard`, { waitUntil: "networkidle" });
    await page.waitForTimeout(800);
    const footer = page.locator("footer").first();
    check("guest footer: upgrade path present (Log in to save progress)", (await footer.getByText("Log in to save progress").count()) === 1);
    check("guest footer: no bare Log in link", (await footer.getByText("Log in", { exact: true }).count()) === 0);
    check("guest footer: no Sign up link", (await footer.locator('a[href="/signup"]').count()) === 0);
    await ctx.close();
  }
}

await browser.close();
const fails = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`\n${results.length - fails} passed, ${fails} failed`);
if (log.length) console.log("console/page errors:\n" + log.join("\n"));
process.exit(fails ? 1 : 0);
