// Generate src/app/themes.css from src/lib/themes.ts (single source of
// truth). Run with: npx tsx scripts/generate-theme-css.ts
// The logic tests assert the checked-in file matches this output, so
// re-run after any theme change. Plain CSS (unlayered) — it beats the
// Tailwind v4 `@layer theme` :root variables, so [data-theme] overrides
// cascade through every token-based utility (bg-bg, text-text, ...).
import fs from "node:fs";
import path from "node:path";
import { THEMES, themeCssVars } from "../src/lib/themes";

const OUT = path.resolve("src/app/themes.css");

const EFFECT_CSS = `
/* ------------------------------------------------------------------ */
/* Theme background effects — decorative layers only. Every layer is  */
/* pointer-events: none and sits behind the UI (ThemeEffects renders  */
/* them at z-[1], below the navbar/menus/modals). Animations collapse */
/* under the global data-reduce-effects / prefers-reduced-motion rules */
/* in globals.css, like all other motion.                             */
/* ------------------------------------------------------------------ */
.sdx-fx { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }

/* Film: animated cinematic grain (SVG turbulence, stepped). */
.fx-grain { background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='240' height='240'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2'/%3E%3C/filter%3E%3Crect width='240' height='240' filter='url(%23n)' opacity='0.55'/%3E%3C/svg%3E"); opacity: .08; animation: fx-grain-shift 0.9s steps(4) infinite; }
@keyframes fx-grain-shift { 0% { background-position: 0 0; } 25% { background-position: -60px 40px; } 50% { background-position: 40px -70px; } 75% { background-position: -30px -30px; } 100% { background-position: 0 0; } }
.fx-vignette { background: radial-gradient(ellipse 90% 80% at 50% 45%, transparent 55%, rgba(0,0,0,.5) 100%); }

/* Sunny: soft sunlight — warm glows top corners + slow rotating rays. */
.fx-sunlight { background:
  radial-gradient(ellipse 55% 40% at 12% 0%, rgba(255, 236, 160, .55) 0%, transparent 70%),
  radial-gradient(ellipse 45% 35% at 92% 8%, rgba(255, 214, 120, .35) 0%, transparent 70%); animation: fx-drift 26s ease-in-out infinite alternate; }
@keyframes fx-drift { from { transform: translate3d(0, 0, 0) scale(1); } to { transform: translate3d(2%, -1.5%, 0) scale(1.05); } }

/* Midnight Purple: purple aura — two large blurred glows. */
.fx-aura { background:
  radial-gradient(ellipse 50% 38% at 18% 12%, rgba(144, 97, 249, .34) 0%, transparent 70%),
  radial-gradient(ellipse 55% 42% at 85% 88%, rgba(216, 180, 254, .20) 0%, transparent 70%); animation: fx-drift 30s ease-in-out infinite alternate-reverse; }

/* Cyberpunk: neon grid floor + glow line. */
.fx-grid { background-image:
  linear-gradient(rgba(0, 229, 255, .16) 1px, transparent 1px),
  linear-gradient(90deg, rgba(0, 229, 255, .16) 1px, transparent 1px),
  linear-gradient(180deg, transparent 55%, rgba(255, 49, 155, .12) 100%);
  background-size: 44px 44px, 44px 44px, 100% 100%;
  transform: perspective(600px) rotateX(58deg) scale(1.6); transform-origin: 50% 100%;
  mask-image: linear-gradient(180deg, transparent 0%, #000 30%, #000 100%);
  -webkit-mask-image: linear-gradient(180deg, transparent 0%, #000 30%, #000 100%);
  animation: fx-grid-pan 6s linear infinite; }
@keyframes fx-grid-pan { from { background-position: 0 0, 0 0, 0 0; } to { background-position: 0 44px, 0 0, 0 0; } }

/* Ocean Breeze: gentle animated waves along the bottom. */
.fx-waves { background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='600' height='120' viewBox='0 0 600 120'%3E%3Cpath d='M0 60 Q 75 20 150 60 T 300 60 T 450 60 T 600 60 V120 H0 Z' fill='rgba(64, 201, 188, 0.20)'/%3E%3C/svg%3E"); background-repeat: repeat-x; background-position: 0 100%; background-size: 600px 120px; animation: fx-wave-slide 14s linear infinite; }
.fx-waves-2 { background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='600' height='120' viewBox='0 0 600 120'%3E%3Cpath d='M0 70 Q 75 40 150 70 T 300 70 T 450 70 T 600 70 V120 H0 Z' fill='rgba(36, 138, 204, 0.16)'/%3E%3C/svg%3E"); background-repeat: repeat-x; background-position: 0 100%; background-size: 600px 140px; animation: fx-wave-slide 20s linear infinite reverse; }
@keyframes fx-wave-slide { from { background-position-x: 0; } to { background-position-x: 600px; } }

/* Crimson Moon: big red moon, top-right, with a pulsing halo. */
.fx-moon { background: radial-gradient(circle 220px at 78% 18%, rgba(255, 120, 143, .95) 0%, rgba(201, 40, 72, .55) 45%, rgba(201, 40, 72, 0) 72%); animation: fx-moon-pulse 7s ease-in-out infinite; }
@keyframes fx-moon-pulse { 0%, 100% { opacity: .85; } 50% { opacity: 1; } }

/* Lavender Dream: soft dreamy clouds — blurred drifting blobs. */
.fx-clouds { background:
  radial-gradient(ellipse 34% 22% at 22% 20%, rgba(255, 255, 255, .75) 0%, transparent 70%),
  radial-gradient(ellipse 30% 20% at 72% 32%, rgba(232, 185, 216, .55) 0%, transparent 70%),
  radial-gradient(ellipse 38% 24% at 48% 74%, rgba(255, 255, 255, .5) 0%, transparent 70%); filter: blur(2px); animation: fx-cloud-drift 36s ease-in-out infinite alternate; }
@keyframes fx-cloud-drift { from { transform: translate3d(-2%, 0, 0); } to { transform: translate3d(2%, -2%, 0); } }

/* Forest Spirit: low forest mist. */
.fx-mist { background:
  linear-gradient(180deg, transparent 55%, rgba(213, 232, 185, .14) 100%),
  radial-gradient(ellipse 55% 22% at 30% 88%, rgba(213, 232, 185, .20) 0%, transparent 70%),
  radial-gradient(ellipse 45% 20% at 78% 92%, rgba(255, 255, 255, .10) 0%, transparent 70%); animation: fx-drift 32s ease-in-out infinite alternate-reverse; }
`;

function main() {
  const blocks: string[] = [];
  blocks.push(`/* AUTO-GENERATED by scripts/generate-theme-css.ts from src/lib/themes.ts.
 * Do not edit by hand — edit the theme definitions and re-run the script.
 * Unlayered plain CSS: it beats Tailwind v4's \`@layer theme\` :root
 * variables, so [data-theme] overrides cascade through every
 * token-based utility (bg-bg, text-text, bg-surface, text-primary...).
 * The default theme (draftparty) reproduces the live retheme tokens
 * exactly; the 15 selectable themes remap the same variable keys. */`);
  for (const t of THEMES) {
    const vars = themeCssVars(t);
    const lines = Object.keys(vars).sort().map((k) => `  ${k}: ${vars[k]};`);
    blocks.push(`html[data-theme="${t.id}"] {\n${lines.join("\n")}\n}`);
  }
  // Smooth theme transitions on the main surfaces (body + flat panels).
  blocks.push(`
/* Smooth theme switching: background/border/text cross-fade instead of
 * snapping. Scoped to the main surfaces so game animations and
 * framer-motion transforms are untouched. */
body, .glass, .glass-strong, .green-panel, .eclipse-panel, .eclipse-panel-gold {
  transition: background-color .45s ease, border-color .45s ease, color .45s ease;
}`);
  blocks.push(EFFECT_CSS.trim());
  fs.writeFileSync(OUT, blocks.join("\n\n") + "\n");
  console.log(`wrote ${OUT} (${THEMES.length} themes)`);
}

main();
