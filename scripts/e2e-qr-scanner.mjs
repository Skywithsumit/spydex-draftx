// QR scanner camera fix — end-to-end checks for SPYDEX DRAFTX.
// Covers the 2026-12-09 camera bug (exact `facingMode: "environment"`
// rejected on devices without a rear camera, and the <video> element
// was unmounted during "requesting" so srcObject was never set):
//   1. No-camera run (plain headless Chromium, no fake media): opening
//      the scanner shows the "No camera was found" error, a visible
//      "Try camera again" retry button, and the manual-code fallback
//      works end-to-end (bogus code -> "No room found").
//   2. Fake-camera run (Chrome fake-media flags): the scanner reaches
//      the "Scanning…" state with a live video stream (srcObject set,
//      videoWidth > 0) — the happy path a real phone camera takes.
//   3. Mobile viewport (390x844, Sumit scans on mobile): the error,
//      retry and manual-fallback states render with no overflow.
// Run: build + start the local-mode server first, then:
//   SDX_BASE=http://localhost:3120 node scripts/e2e-qr-scanner.mjs
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3120";
const exe = process.env.CHROMIUM_EXE || `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;
const OUT = path.join(process.cwd(), "docs/live-preview/qr-scanner");
mkdirSync(OUT, { recursive: true });

const results = [];
const check = (name, cond, extra = "") => { results.push(cond ? `PASS ${name}` : `FAIL ${name}`); console.log(`  ${cond ? "PASS" : "FAIL"} ${name} ${extra}`); };
const log = [];
const attachLog = (page, tag) => {
  page.on("pageerror", (e) => log.push(`[${tag}] pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") log.push(`[${tag}] console: ${m.text()}`); });
};
const overflow = async (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const openScanner = async (page) => {
  await page.goto(`${BASE}/join`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Scan QR to Join" }).click();
  await page.getByRole("dialog", { name: "Scan QR to Join" }).waitFor({ timeout: 8000 });
};
// The scanner's error <p role="alert">, scoped to the dialog — Next.js
// also renders a #__next-route-announcer__ with role="alert", so an
// unscoped getByRole("alert") is ambiguous.
const dialogAlert = (page) => page.getByRole("dialog", { name: "Scan QR to Join" }).getByRole("alert");

// --- Part 1: no camera (plain headless Chromium) -------------------------
{
  const browser = await chromium.launch({ executablePath: exe });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  attachLog(page, "no-camera");

  await openScanner(page);
  const alert = dialogAlert(page);
  await alert.waitFor({ timeout: 10000 });
  const alertText = (await alert.textContent()) || "";
  check("no-camera: error state shows a 'No camera' message", /No camera was found/.test(alertText), alertText.slice(0, 80));
  check("no-camera: error message points at the manual fallback", /type the room code below/.test(alertText));
  const retry = page.getByRole("button", { name: "Try camera again" });
  check("no-camera: 'Try camera again' retry button is present", await retry.isVisible());
  // Retry re-runs the attempt: requesting -> error again (not a dead end).
  await retry.click();
  await page.waitForTimeout(1500);
  check("no-camera: retry re-attempts and returns to the error state", await dialogAlert(page).isVisible() && /No camera was found/.test((await dialogAlert(page).textContent()) || ""));
  check("no-camera: retry button is still there after retry", await page.getByRole("button", { name: "Try camera again" }).isVisible());
  // Manual fallback works end-to-end.
  await page.fill("#qr-manual-code", "ZZZZZZ");
  await page.locator('form button[type="submit"]').click();
  await page.getByText("No room found with that code").waitFor({ timeout: 8000 });
  check("no-camera: manual code fallback joins (bogus code -> 'No room found')", true);
  check("no-camera: scanner dialog closes after manual Join", (await page.getByRole("dialog", { name: "Scan QR to Join" }).count()) === 0);
  await page.screenshot({ path: path.join(OUT, "01-join-no-camera-desktop.png") });
  await ctx.close();

  // Mobile viewport (390px) — Sumit scans on mobile.
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const mpage = await mctx.newPage();
  attachLog(mpage, "no-camera-mobile");
  await openScanner(mpage);
  await dialogAlert(mpage).waitFor({ timeout: 10000 });
  check("mobile: error state renders at 390px", await dialogAlert(mpage).isVisible());
  check("mobile: retry button visible at 390px", await mpage.getByRole("button", { name: "Try camera again" }).isVisible());
  check("mobile: manual code input visible at 390px", await mpage.locator("#qr-manual-code").isVisible());
  check("mobile: no horizontal overflow with scanner open", (await overflow(mpage)) === 0, `${await overflow(mpage)}px`);
  await mpage.screenshot({ path: path.join(OUT, "02-scanner-error-mobile.png") });
  await mctx.close();
  await browser.close();
}

// --- Part 2: fake camera (Chrome fake-media flags) -----------------------
// Proves the happy path: with a camera present, the scanner reaches the
// "Scanning…" state with a live stream attached to the <video> element.
{
  const browser = await chromium.launch({
    executablePath: exe,
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
  });
  // Mobile viewport first — this is the device Sumit actually scans on.
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const mpage = await mctx.newPage();
  attachLog(mpage, "fake-camera-mobile");
  await openScanner(mpage);
  await mpage.getByText("Scanning…", { exact: true }).waitFor({ timeout: 10000 });
  check("fake-camera mobile: scanner reaches 'Scanning…' state", true);
  const videoState = await mpage.evaluate(() => {
    const v = document.querySelector('video[aria-label="Camera preview"]');
    if (!v) return { found: false };
    return { found: true, visible: v.offsetParent !== null, hasStream: !!v.srcObject, width: v.videoWidth, height: v.videoHeight, readyState: v.readyState };
  });
  check("fake-camera mobile: <video> is mounted and visible", videoState.found && videoState.visible, JSON.stringify(videoState));
  check("fake-camera mobile: stream attached (srcObject set, frames flowing)", videoState.hasStream && videoState.width > 0 && videoState.readyState >= 2, JSON.stringify(videoState));
  check("fake-camera mobile: no horizontal overflow while scanning", (await overflow(mpage)) === 0, `${await overflow(mpage)}px`);
  await mpage.screenshot({ path: path.join(OUT, "03-scanner-scanning-mobile.png") });
  // Closing the scanner stops the camera (X button).
  await mpage.getByRole("button", { name: "Close scanner" }).click();
  await mpage.waitForTimeout(500);
  check("fake-camera mobile: closing the scanner removes the dialog", (await mpage.getByRole("dialog", { name: "Scan QR to Join" }).count()) === 0);
  await mctx.close();

  // Desktop happy path as well.
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  attachLog(page, "fake-camera-desktop");
  await openScanner(page);
  await page.getByText("Scanning…", { exact: true }).waitFor({ timeout: 10000 });
  const desktopVideo = await page.evaluate(() => {
    const v = document.querySelector('video[aria-label="Camera preview"]');
    return v ? { hasStream: !!v.srcObject, width: v.videoWidth, readyState: v.readyState } : null;
  });
  check("fake-camera desktop: scanner reaches 'Scanning…' with a live stream", !!desktopVideo && desktopVideo.hasStream && desktopVideo.width > 0 && desktopVideo.readyState >= 2, JSON.stringify(desktopVideo));
  await ctx.close();
  await browser.close();
}

const fails = results.filter((r) => r.startsWith("FAIL")).length;
console.log(`\n${results.length - fails} passed, ${fails} failed`);
if (log.length) console.log("console/page errors:\n" + log.join("\n"));
process.exit(fails ? 1 : 0);
