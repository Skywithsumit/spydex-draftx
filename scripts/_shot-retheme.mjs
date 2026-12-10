// Retheme screenshots: homepage, games hub, create (tablet), room lobby (tablet)
// at 1440 / 820 / 390. Uses the running local-mode server (SDX_BASE).
// Output: docs/live-preview/retheme/
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3104";
const exe = `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`;
const OUT = path.join(process.cwd(), "docs/live-preview/retheme");
fs.mkdirSync(OUT, { recursive: true });

const users = [{ id: "demo-user", username: "DemoDrafter", email: "demo@sdx.gg", password: "demo123", avatarColor: "#8B5CF6", createdAt: "2026-12-01T10:00:00.000Z" }];
const demo = users[0];
const lobbyRoom = { name: "Lobby Test Room's Battle", hostName: "DemoDrafter", mode: "draft", universe: "all", teamSize: 3, rounds: 3, timerSec: 60, playerLimit: 4, budget: null, isPublic: true, status: "lobby", draft: null, auction: null, createdAt: "2026-12-08T10:00:00.000Z", code: "LOBBY1", hostId: "demo-user", players: [{ id: "demo-user", name: "DemoDrafter" }] };
const seed = `(() => { localStorage.setItem("sdx_users", JSON.stringify(${JSON.stringify(users)})); localStorage.setItem("sdx_session", JSON.stringify(${JSON.stringify(demo)})); localStorage.setItem("sdx_rooms", JSON.stringify(${JSON.stringify([lobbyRoom])})); localStorage.setItem("sdx_battles", "[]"); localStorage.setItem("sdx_votes", "[]"); })();`;

const shots = [
  { name: "01-home-desktop", url: "/", width: 1440, height: 900 },
  { name: "02-home-tablet", url: "/", width: 820, height: 900 },
  { name: "03-home-mobile", url: "/", width: 390, height: 844 },
  { name: "04-games-desktop", url: "/games", width: 1440, height: 900 },
  { name: "05-games-tablet", url: "/games", width: 820, height: 900 },
  { name: "06-games-mobile", url: "/games", width: 390, height: 844 },
  { name: "07-create-tablet", url: "/create", width: 820, height: 900 },
  { name: "08-lobby-tablet", url: "/room/LOBBY1", width: 820, height: 900, seed: true, waitText: "Players (1/4)" },
  { name: "09-home-desktop-full", url: "/", width: 1440, height: 900, fullPage: true },
];
const browser = await chromium.launch({ executablePath: exe });
for (const s of shots) {
  const ctx = await browser.newContext({ viewport: { width: s.width, height: s.height } });
  if (s.seed) await ctx.addInitScript(seed);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 120)));
  await page.goto(`${BASE}${s.url}`, { waitUntil: "networkidle" });
  if (s.waitText) await page.getByText(s.waitText).waitFor({ timeout: 10000 }).catch(() => console.log(`${s.name}: wait text NOT found`));
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(OUT, `${s.name}.png`), fullPage: !!s.fullPage });
  console.log(`${s.name}.png — ${s.width}px${errors.length ? ` — ERRORS: ${errors.join(" | ")}` : ""}`);
  await ctx.close();
}
await browser.close();
console.log("retheme screenshots done");
