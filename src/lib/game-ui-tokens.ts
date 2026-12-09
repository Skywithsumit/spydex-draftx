// SPYDEX DRAFTX — 14 Games shared design tokens (Phase 1).
// ONE design system for all game modes, matched to the reference collage
// panels (near-black navy, glass panels, purple gradient, gold/green/red
// accents). All four Phase 1 mode pages MUST use these tokens (import { G, GC }
// from "@/lib/game-ui-tokens") instead of inventing their own colours — the
// coordinator extracts nothing later; this IS the shared system.
// Class strings are Tailwind literals so the scanner picks them up.

export const GC = {
  bg: "#0B0B1E",
  bg2: "#10102A",
  panel: "#151528",
  panel2: "#1A1A35",
  border: "#A855F7",
  primary1: "#7C3AED",
  primary2: "#A855F7",
  gold: "#F59E0B",
  green: "#22C55E",
  red: "#EF4444",
  redDark: "#7F1D1D",
  cyan: "#38BDF8",
  text: "#FFFFFF",
  muted: "#9AA3C7",
  muted2: "#6B7396",
} as const;

/** Tailwind class strings. Use exactly these — do not restyle per mode. */
export const G = {
  /** Full game screen: near-black navy, white text, no horizontal overflow. */
  screen: "min-h-screen w-full overflow-x-hidden bg-[#0B0B1E] text-white",
  /** Dark glass panel with thin glowing purple border. */
  panel: "rounded-2xl border border-[#A855F7]/35 bg-[#151528]/90 shadow-[0_0_24px_rgba(168,85,247,0.15)]",
  panel2: "rounded-2xl border border-[#A855F7]/35 bg-[#1A1A35]/90 shadow-[0_0_24px_rgba(168,85,247,0.15)]",
  panelGold: "rounded-2xl border border-[#F59E0B]/50 bg-[#151528]/90 shadow-[0_0_24px_rgba(245,158,11,0.15)]",
  /** Headlines: bold white uppercase condensed-feel. */
  headline: "font-extrabold uppercase tracking-wide text-white leading-none",
  subhead: "text-sm text-[#9AA3C7]",
  label: "text-xs font-bold uppercase tracking-wider text-[#9AA3C7]",
  /** Primary action: purple gradient + glow, hover lift, press scale. */
  btnPrimary:
    "inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#A855F7] px-6 py-3 font-bold text-white shadow-[0_0_20px_rgba(168,85,247,0.55)] transition hover:brightness-110 hover:shadow-[0_0_28px_rgba(168,85,247,0.75)] active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none",
  btnGhost:
    "inline-flex items-center justify-center gap-2 rounded-xl border border-[#A855F7]/40 bg-[#1A1A35] px-5 py-2.5 font-bold text-white transition hover:border-[#A855F7] hover:bg-[#1A1A35]/80 active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none",
  /** Destructive/leave: dark red outline. */
  btnDanger:
    "inline-flex items-center justify-center gap-2 rounded-xl border border-[#EF4444]/60 bg-transparent px-5 py-2.5 font-bold text-[#FCA5A5] transition hover:bg-[#EF4444]/10 active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none",
  /** Timer chip (clock icon + mm:ss), top-right of game screens. */
  timer:
    "inline-flex items-center gap-1.5 rounded-lg border border-[#A855F7]/40 bg-[#151528] px-3 py-1.5 font-mono text-sm font-bold text-white",
  timerUrgent:
    "inline-flex items-center gap-1.5 rounded-lg border border-[#EF4444]/70 bg-[#EF4444]/15 px-3 py-1.5 font-mono text-sm font-bold text-[#FCA5A5] animate-pulse",
  /** Gold Host badge. */
  badgeHost:
    "inline-flex items-center rounded-md bg-[#F59E0B] px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-black",
  /** Green ready/online check circle. */
  check: "flex h-6 w-6 items-center justify-center rounded-full bg-[#22C55E] text-black",
  /** Money: gold, bold. */
  money: "font-extrabold text-[#F59E0B]",
  /** Inputs (clue / answer / code). */
  input:
    "w-full rounded-xl border border-[#A855F7]/40 bg-[#0B0B1E] px-4 py-3 text-white placeholder:text-[#6B7396] outline-none focus:border-[#A855F7] focus:ring-2 focus:ring-[#A855F7]/40",
  /** Empty "+" team slot. */
  slot: "flex aspect-square items-center justify-center rounded-xl border border-dashed border-[#A855F7]/40 bg-[#0B0B1E]/60 text-2xl text-[#9AA3C7]",
  /** Selected option card (red glow for the $5 top tier, per reference). */
  optionSelectedRed:
    "rounded-xl border-2 border-[#EF4444] bg-[#EF4444]/15 shadow-[0_0_20px_rgba(239,68,68,0.45)]",
  optionSelected:
    "rounded-xl border-2 border-[#A855F7] bg-[#A855F7]/15 shadow-[0_0_20px_rgba(168,85,247,0.45)]",
  optionIdle:
    "rounded-xl border border-[#A855F7]/30 bg-[#151528] transition hover:border-[#A855F7]/70",
  /** State blocks: loading / empty / error / disconnected. Never blank. */
  stateBox: "rounded-2xl border border-[#A855F7]/30 bg-[#151528]/80 p-6 text-center",
  stateTitle: "font-extrabold uppercase tracking-wide text-white",
  stateText: "mt-2 text-sm text-[#9AA3C7]",
} as const;

/** Game speed multipliers (spec): Fast / Normal / Relaxed 1.5x / Chill 2x. */
export const SPEED_MULTIPLIERS = { fast: 0.67, normal: 1, relaxed: 1.5, chill: 2 } as const;
export type GameSpeed = keyof typeof SPEED_MULTIPLIERS;

/** Apply a speed multiplier to a base timer (seconds), rounded up. */
export function speedSeconds(baseSeconds: number, speed: GameSpeed): number {
  return Math.max(5, Math.ceil(baseSeconds * SPEED_MULTIPLIERS[speed]));
}

/** mm:ss for timer chips. */
export function formatTimer(totalSeconds: number): string {
  const s = Math.max(0, Math.ceil(totalSeconds));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}
