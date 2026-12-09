// Reference screenshots of the supplied static footer (served from /tmp).
// Serve first:  cd /tmp/spydex-footer-src/spydex-footer && python3 -m http.server 8124
// Then:  node scripts/shot-supplied-footer.mjs
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const OUT = path.resolve("docs/live-preview/room-lobby");
fs.mkdirSync(OUT, { recursive: true });
const exe = process.env.CHROMIUM_EXE || `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;
const browser = await chromium.launch({ executablePath: exe });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto("http://localhost:8124/index.html", { waitUntil: "networkidle" });
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(OUT, "00-supplied-footer-desktop.png"), fullPage: true });
const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
await mobile.goto("http://localhost:8124/index.html", { waitUntil: "networkidle" });
await mobile.waitForTimeout(800);
await mobile.screenshot({ path: path.join(OUT, "00-supplied-footer-mobile.png"), fullPage: true });
await browser.close();
console.log("footer reference screenshots saved");
