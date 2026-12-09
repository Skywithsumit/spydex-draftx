// E2E for the sign-in modal (Google / Apple / email / guest) + footer email:
//   mv .env.local .env.local.keep && npm run build && npm start -- -p 3104   (one shell)
//   node scripts/e2e-signin.mjs                                              (another)
//   mv .env.local.keep .env.local && npm run build   (restore Supabase mode)
// Verifies, in a real browser: navbar "Log in" opens the SIGN IN OR SIGN UP
// modal with all four methods; the modal backdrop is transparent (home
// visible behind it) and its Back button closes it smoothly back to home;
// Google/Apple in local mode show the honest "needs Supabase" error (no
// fake success); the modal's email form expands and logs in; /login shows
// the email form open by default; /login and /signup both have a
// "Back to home" link that returns to /; /terms, /privacy and
// /auth/callback load; the footer shows "Made by Spydex" and the
// spydexdraftx@gmail.com mailto link.
//
// NOTE (landing removal 2026-12-09): "/" is the homepage directly — the
// navbar + full footer live on every route now. The footer checks below
// run from /characters as before; the mobile modal opens via the
// Play Online tile (login only on play).
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.SDX_BASE || "http://localhost:3100";
const OUT = path.resolve("docs/live-preview/signin");
fs.mkdirSync(OUT, { recursive: true });

const user = { id: "demo-user", username: "DemoDrafter", email: "demo@sdx.gg", password: "demo123", avatarColor: "#8B5CF6", createdAt: "2026-12-01T10:00:00.000Z" };
const seedUser = `(() => {
  if (!localStorage.getItem("sdx_users")) localStorage.setItem("sdx_users", JSON.stringify([${JSON.stringify(user)}]));
})();`;

let failures = 0;
function check(name, ok, extra = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? " — " + extra : ""}`);
  if (!ok) failures++;
}
function noOverflow(page) { return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); }

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await page.addInitScript(seedUser);
page.on("pageerror", (e) => { failures++; console.log("PAGE ERROR:", e.message); });
page.on("console", (m) => { if (m.type() === "error") { failures++; console.log("CONSOLE ERROR:", m.text()); } });

// 1. Full footer: Made by Spydex + email link
await page.goto(BASE + "/characters", { waitUntil: "networkidle" });
const bodyText = await page.textContent("body");
check("footer shows Made by Spydex", bodyText?.includes("Made by") && bodyText?.includes("Spydex"));
const mailto = await page.$('a[href="mailto:spydexdraftx@gmail.com"]');
check("footer mailto link present", !!mailto);
check("footer mailto text is the email", (await mailto?.textContent() || "").includes("spydexdraftx@gmail.com"));

// 2. Navbar Log in opens the modal with all four methods
await page.click('header button:has-text("Log in")');
await page.waitForSelector('[role="dialog"]', { timeout: 5000 });
const modalText = await page.textContent('[role="dialog"]');
check("modal heading SIGN IN OR SIGN UP", modalText?.includes("SIGN IN OR SIGN UP"));
check("modal has Continue with Google", modalText?.includes("Continue with Google"));
check("modal has Continue with Apple", modalText?.includes("Continue with Apple"));
check("modal has Continue with email", modalText?.includes("Continue with email"));
check("modal has KEEP PLAYING AS A GUEST", modalText?.includes("KEEP PLAYING AS A GUEST"));
check("modal links Terms + Privacy Policy", modalText?.includes("Terms") && modalText?.includes("Privacy Policy"));
await page.screenshot({ path: path.join(OUT, "10-signin-modal.png") });

// 3. Google in local mode: honest error, no fake success
await page.click('[role="dialog"] button:has-text("Continue with Google")');
await page.waitForSelector('[role="dialog"] [role="alert"]', { timeout: 5000 });
const googleErr = await page.textContent('[role="dialog"] [role="alert"]');
check("Google local-mode error is honest", (googleErr || "").includes("needs Supabase"));

// 4. Apple in local mode: same honest error
await page.click('[role="dialog"] button:has-text("Continue with Apple")');
await page.waitForSelector('[role="dialog"] [role="alert"]', { timeout: 5000 });
const appleErr = await page.textContent('[role="dialog"] [role="alert"]');
check("Apple local-mode error is honest", (appleErr || "").includes("needs Supabase"));
await page.screenshot({ path: path.join(OUT, "11-signin-modal-error.png") });

// 5. Modal email form expands and logs in (demo user seeded at page start)
await page.click('[role="dialog"] button:has-text("Continue with email")');
await page.waitForSelector('[role="dialog"] input[type="email"]', { timeout: 5000 });
await page.fill('[role="dialog"] input[type="email"]', "demo@sdx.gg");
await page.fill('[role="dialog"] input[type="password"]', "demo123");
await page.click('[role="dialog"] button:has-text("LOG IN")');
await page.waitForURL(`${BASE}/`, { timeout: 8000 });
check("modal email login -> homepage (FullHome)", page.url() === BASE + "/");
check("modal closed after login", (await page.getByRole("dialog", { name: "Sign in or sign up" }).count()) === 0);
check("homepage shows username", (await page.textContent("body"))?.includes("DemoDrafter"));
check("after login: header has no Log in / Sign up", (await page.locator("header").getByRole("button", { name: "Log in", exact: true }).count()) === 0 && (await page.locator('header a[href="/signup"]').count()) === 0);
check("after login: footer has no Log in / Sign up", (await page.locator("footer").getByText("Log in", { exact: true }).count()) === 0 && (await page.locator('footer a[href="/signup"]').count()) === 0);

// 6. /login page: email form open by default
await page.goto(`${BASE}/settings`, { waitUntil: "networkidle" });
await page.click('button:has-text("Log out")');
await page.waitForURL(BASE + "/", { timeout: 8000 });
await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
check("login page shows email input without clicking", await page.isVisible('main input[type="email"]'));
check("login page shows LOG IN button", await page.isVisible('main form button:has-text("LOG IN")'));
check("login page has Google + Apple buttons", (await page.textContent("body"))?.includes("Continue with Google") && (await page.textContent("body"))?.includes("Continue with Apple"));
await page.screenshot({ path: path.join(OUT, "12-login-page.png") });

// 6b. /login + /signup "Back to home" returns to the homepage.
check("login page has Back to home", (await page.getByRole("link", { name: "Back to home" }).count()) === 1);
await page.getByRole("link", { name: "Back to home" }).click();
await page.waitForURL(`${BASE}/`, { timeout: 8000 });
check("login Back to home -> /", page.url() === BASE + "/");
check("home after login Back shows FullHome", (await page.getByRole("heading", { name: "Choose Your Battle" }).count()) === 1);
await page.goto(`${BASE}/signup`, { waitUntil: "networkidle" });
check("signup page has Back to home", (await page.getByRole("link", { name: "Back to home" }).count()) === 1);
await page.getByRole("link", { name: "Back to home" }).click();
await page.waitForURL(`${BASE}/`, { timeout: 8000 });
check("signup Back to home -> /", page.url() === BASE + "/");
await page.screenshot({ path: path.join(OUT, "12b-home-after-signup-back.png") });

// 7. Terms / Privacy / callback pages load
for (const [p, needle] of [["/terms", "Terms of Use"], ["/privacy", "Privacy Policy"], ["/auth/callback", "Signing you in"]]) {
  const res = await page.goto(`${BASE}${p}`, { waitUntil: "networkidle" });
  check(`${p} returns 200`, res?.status() === 200);
  check(`${p} shows "${needle}"`, (await page.textContent("body"))?.includes(needle));
}

const overflow = await noOverflow(page);
check("no horizontal overflow (desktop)", overflow === 0, overflow + "px");

// Mobile modal: login-on-play — no modal auto-opens, so open it via the
// Play Online tile and verify it renders without overflow.
const mob = await browser.newPage({ viewport: { width: 390, height: 844 } });
await mob.goto(BASE, { waitUntil: "networkidle" });
await mob.locator('[data-mode-tile="play-online"]').click();
await mob.waitForSelector('[role="dialog"]', { timeout: 10000 });
// Back button: present, and closes the modal smoothly back to home.
check("mobile modal: Back button present", (await mob.getByRole("button", { name: "Back to home", exact: true }).count()) === 1);
const mobAlpha = await mob.evaluate(() => {
  const el = document.querySelector('[aria-label="Close sign-in"]');
  if (!el) return null;
  const bg = getComputedStyle(el).backgroundColor;
  // Chrome resolves Tailwind v4's color-mix to oklab slash-alpha
  // ("oklab(0 0 0 / 0.2)") — parse that first, then a color-mix
  // percentage, then rgba (see backdropAlpha in e2e-login-on-play).
  const slash = bg.match(/\/\s*([\d.]+)\s*\)/);
  if (slash) return parseFloat(slash[1]);
  const pct = bg.match(/([\d.]+)%/);
  if (pct) return parseFloat(pct[1]) / 100;
  const m = bg.match(/rgba?\(([^)]+)\)/);
  if (!m) return null;
  const parts = m[1].split(",").map((s) => parseFloat(s));
  return parts.length === 4 ? parts[3] : 1;
});
check("mobile modal: backdrop is transparent (home visible behind it)", mobAlpha !== null && mobAlpha <= 0.3, `alpha ${mobAlpha}`);
await mob.getByRole("button", { name: "Back to home", exact: true }).click();
await mob.waitForTimeout(500);
check("mobile modal: Back closes it smoothly", (await mob.getByRole("dialog", { name: "Sign in or sign up" }).count()) === 0);
check("mobile: home visible again after Back", (await mob.getByRole("heading", { name: "Choose Your Battle" }).count()) === 1);
// Reopen for the overflow + screenshot checks below.
await mob.locator('[data-mode-tile="play-online"]').click();
await mob.waitForSelector('[role="dialog"]', { timeout: 10000 });
const mobOverflow = await mob.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
check("no horizontal overflow (mobile modal)", mobOverflow === 0, mobOverflow + "px");
await mob.screenshot({ path: path.join(OUT, "13-signin-modal-mobile.png") });

await browser.close();
console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
