"use client";
import { useId } from "react";
import { usePreferences } from "@/lib/preferences";

// Sakura branches in the page corners — SPYDEX's OWN drawing, made to feel
// like the Draft Party reference (dark branches, white/pink blossom clusters
// in the top-right and bottom-left corners, petals drifting down from them)
// without copying its image, layout or assets.
//
// The art is a hand-authored SVG: a dark slender stem entering from the
// corner, a few twigs, and clusters of small 5-petal blossoms (SPYDEX pink
// palette + white, gold centres) placed at the twig tips. The same drawing
// is mirrored for the bottom-left corner. Decorative only: pointer-events
// none, aria-hidden, fixed to the viewport corners at z-[1] (above page
// backgrounds and hero art, below the navbar/menus/modals), matching the
// SakuraRain canvas. The sway is Sumit's spec (2026-12-09): 4s infinite
// ease-in-out, ±1.5deg rotation (`.sakura-branch-sway` in globals.css),
// collapsed by the global reduced-motion / reduce-effects rules, like all
// other motion.
//
// Gated by the same stored preferences as SakuraRain: petals off or an
// explicit "Reduce effects" ON hides the branches entirely. Under an
// OS-level prefers-reduced-motion (no explicit setting) the branches stay
// as a still frame (SVG is static; the sway collapses via the global
// data-reduce-effects CSS rule) — the theme stays visible without moving.
function BranchArt({ defId, flip = false }: { defId: string; flip?: boolean }) {
  const art = (
    <>
      <defs>
        {/* One blossom glyph: five soft petals around a gold centre. */}
        <g id={defId}>
          {[0, 72, 144, 216, 288].map((a) => (
            <ellipse key={a} cx="0" cy="-5.2" rx="2.7" ry="5.4" fill="currentColor" transform={`rotate(${a})`} />
          ))}
          <circle r="1.3" fill="#FDE68A" />
        </g>
      </defs>
      {/* Main stem: enters from the top-right corner, sweeps down-left. */}
      <path d="M 430 -10 C 386 58, 334 108, 282 150 C 242 182, 202 206, 158 234" fill="none" stroke="#241A12" strokeWidth="6" strokeLinecap="round" />
      <path d="M 430 -10 C 386 58, 334 108, 282 150 C 242 182, 202 206, 158 234" fill="none" stroke="#4A3524" strokeWidth="2" strokeLinecap="round" />
      {/* Twigs. */}
      <path d="M 282 150 C 312 118, 336 94, 360 60" fill="none" stroke="#2E2118" strokeWidth="3.5" strokeLinecap="round" />
      <path d="M 330 112 C 356 100, 378 94, 400 88" fill="none" stroke="#2E2118" strokeWidth="3" strokeLinecap="round" />
      <path d="M 240 184 C 262 196, 280 210, 292 228" fill="none" stroke="#2E2118" strokeWidth="3" strokeLinecap="round" />
      <path d="M 200 208 C 186 214, 174 220, 164 230" fill="none" stroke="#2E2118" strokeWidth="2.5" strokeLinecap="round" />
      {/* A few small leaves on the stems. */}
      <ellipse cx="318" cy="128" rx="5" ry="2.6" fill="#7FA98C" transform="rotate(-38 318 128)" />
      <ellipse cx="262" cy="196" rx="5" ry="2.6" fill="#7FA98C" transform="rotate(28 262 196)" />
      <ellipse cx="352" cy="84" rx="4.4" ry="2.3" fill="#8FB89A" transform="rotate(-52 352 84)" />
      {/* Blossom cluster A — top-right, near the corner. */}
      <g>
        <use href={`#${defId}`} color="#FBCFE8" transform="translate(372 46) scale(1.35) rotate(12)" />
        <use href={`#${defId}`} color="#F9A8D4" transform="translate(398 72) scale(1.15) rotate(-20)" />
        <use href={`#${defId}`} color="#FFF7FB" transform="translate(348 78) scale(1.05) rotate(40)" />
        <use href={`#${defId}`} color="#F472B6" transform="translate(386 102) scale(0.95) rotate(8)" />
        <use href={`#${defId}`} color="#F5D0FE" transform="translate(330 52) scale(0.85) rotate(-35)" />
        <use href={`#${defId}`} color="#FBCFE8" transform="translate(410 106) scale(0.9) rotate(55)" />
        <use href={`#${defId}`} color="#FFF7FB" transform="translate(360 100) scale(0.7) rotate(-60)" />
      </g>
      {/* Blossom cluster B — mid branch. */}
      <g>
        <use href={`#${defId}`} color="#F9A8D4" transform="translate(292 138) scale(1.15) rotate(18)" />
        <use href={`#${defId}`} color="#FFF7FB" transform="translate(318 158) scale(0.95) rotate(-28)" />
        <use href={`#${defId}`} color="#F472B6" transform="translate(272 162) scale(0.9) rotate(48)" />
        <use href={`#${defId}`} color="#FBCFE8" transform="translate(306 118) scale(0.8) rotate(-10)" />
      </g>
      {/* Blossom cluster C — lower-left tip of the main stem. */}
      <g>
        <use href={`#${defId}`} color="#FBCFE8" transform="translate(168 228) scale(1.1) rotate(22)" />
        <use href={`#${defId}`} color="#F9A8D4" transform="translate(190 248) scale(0.9) rotate(-32)" />
        <use href={`#${defId}`} color="#FFF7FB" transform="translate(148 246) scale(0.85) rotate(60)" />
        <use href={`#${defId}`} color="#F472B6" transform="translate(206 220) scale(0.75) rotate(-5)" />
      </g>
      {/* Loose petals drifting just off the tips. */}
      <ellipse cx="338" cy="182" rx="4.5" ry="2.4" fill="#F9A8D4" opacity="0.9" transform="rotate(-30 338 182)" />
      <ellipse cx="258" cy="204" rx="4" ry="2.2" fill="#FBCFE8" opacity="0.85" transform="rotate(24 258 204)" />
      <ellipse cx="212" cy="262" rx="4" ry="2.2" fill="#F9A8D4" opacity="0.8" transform="rotate(-48 212 262)" />
    </>
  );
  return flip ? <g transform="translate(420 0) scale(-1 1)">{art}</g> : <>{art}</>;
}

export default function SakuraBranch({ className = "z-[1]" }: { className?: string } = {}) {
  const prefs = usePreferences();
  // Petals setting OFF hides the branches; an explicit "Reduce
  // effects" ON hides them too. Snapshot-driven gate (same as
  // SakuraRain): a direct localStorage read at render breaks
  // hydration, leaving the SSR branches in the DOM. An OS-level
  // prefers-reduced-motion (no explicit setting) keeps the branches
  // visible but still — the sway animation collapses via CSS.
  const enabled = prefs.petals && !prefs.reduceExplicit;
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const defId = `sdx-blossom-${id}`;

  if (!enabled) return null;
  return (
    <>
      <div aria-hidden="true" data-testid="sakura-branch" className={`pointer-events-none fixed right-0 top-0 ${className}`}>
        <svg className="sakura-branch-sway block h-auto w-[min(38vw,420px)]" style={{ transformOrigin: "100% 0" }} viewBox="0 0 420 300" role="presentation">
          <BranchArt defId={defId} />
        </svg>
      </div>
      <div aria-hidden="true" data-testid="sakura-branch" className={`pointer-events-none fixed bottom-0 left-0 ${className}`}>
        <svg className="sakura-branch-sway block h-auto w-[min(38vw,420px)]" style={{ transformOrigin: "0 100%" }} viewBox="0 0 420 300" role="presentation">
          <BranchArt defId={`${defId}-bl`} flip />
        </svg>
      </div>
    </>
  );
}
