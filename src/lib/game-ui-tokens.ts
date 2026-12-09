// SPYDEX DRAFTX — 14 Games shared design tokens (Phase 1).
// ONE design system for all game modes, remapped 2026-12-09 to the
// draftparty.me design language (docs/draftparty-me-design-analysis.md):
// muted green canvas, surface ladder, hairline borders, Pale Red as the
// single accent (scarce — primary CTAs, focus rings). No purple gradients,
// no neon glow. Functional game colours are kept only where they carry
// meaning (win green, loss red, money amber). All four Phase 1 mode pages
// MUST use these tokens (import { G, GC } from "@/lib/game-ui-tokens")
// instead of inventing their own colours — the coordinator extracts
// nothing later; this IS the shared system.
// Class strings are Tailwind literals so the scanner picks them up.

export const GC = {
  bg: "#3f5a44",
  bg2: "#3c4043",
  panel: "#3c4043",
  panel2: "#446048",
  border: "#58765a",
  primary1: "#f2a0bc",
  primary2: "#f4afc7",
  gold: "#f59e0b",
  green: "#22c55e",
  red: "#ef4444",
  redDark: "#7f1d1d",
  cyan: "#edf0f3",
  text: "#f5f0e3",
  muted: "#d6ddce",
  muted2: "#b8c3b1",
} as const;

/** Tailwind class strings. Use exactly these — do not restyle per mode. */
export const G = {
  /** Full game screen: muted green canvas, pale amber text, no horizontal overflow. */
  screen: "min-h-screen w-full overflow-x-hidden bg-[#3f5a44] text-[#f5f0e3]",
  /** Flat surface panel with a 1px hairline border (no glow). */
  panel: "rounded-xl border border-[#58765a] bg-[#3c4043]",
  panel2: "rounded-xl border border-[#58765a] bg-[#446048]",
  panelGold: "rounded-xl border border-[#58765a] bg-[#3c4043]",
  /** Headlines: Big Shoulders Display, bold, uppercase, sampled tracking. */
  headline: "font-display font-semibold uppercase tracking-[-0.02em] text-[#f5f0e3] leading-none",
  subhead: "text-sm text-[#d6ddce]",
  label: "text-xs font-bold uppercase tracking-wider text-[#d6ddce]",
  /** Primary action: Pale Red bg, dark text, 8px radius, sampled padding. */
  btnPrimary:
    "inline-flex items-center justify-center gap-2 rounded-lg bg-[#f2a0bc] px-6 py-3 font-bold text-[#2b1d22] transition hover:bg-[#f4afc7] active:bg-[#e49ab2] active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none",
  btnGhost:
    "inline-flex items-center justify-center gap-2 rounded-lg border border-[#58765a] bg-[#446048] px-5 py-2.5 font-bold text-[#f5f0e3] transition hover:bg-[#58765a] active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none",
  /** Destructive/leave: dark red outline. */
  btnDanger:
    "inline-flex items-center justify-center gap-2 rounded-lg border border-[#ef4444]/60 bg-transparent px-5 py-2.5 font-bold text-[#fca5a5] transition hover:bg-[#ef4444]/10 active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none",
  /** Timer chip (clock icon + mm:ss), top-right of game screens. */
  timer:
    "inline-flex items-center gap-1.5 rounded-lg border border-[#58765a] bg-[#3c4043] px-3 py-1.5 font-mono text-sm font-bold text-[#f5f0e3]",
  timerUrgent:
    "inline-flex items-center gap-1.5 rounded-lg border border-[#ef4444]/70 bg-[#ef4444]/15 px-3 py-1.5 font-mono text-sm font-bold text-[#fca5a5] animate-pulse",
  /** Host badge: Pale Red bg, dark text. */
  badgeHost:
    "inline-flex items-center rounded-md bg-[#f2a0bc] px-2 py-0.5 text-xs font-extrabold uppercase tracking-wide text-[#2b1d22]",
  /** Green ready/online check circle. */
  check: "flex h-6 w-6 items-center justify-center rounded-full bg-[#22c55e] text-black",
  /** Money: amber, bold (functional — money amounts only). */
  money: "font-extrabold text-[#f59e0b]",
  /** Inputs (clue / answer / code). */
  input:
    "w-full rounded-lg border border-[#58765a] bg-[#506e53] px-4 py-3 text-[#f5f0e3] placeholder:text-[#d6ddce] outline-none focus:border-[#e49ab2] focus:ring-2 focus:ring-[#e49ab2]/50",
  /** Empty "+" team slot. */
  slot: "flex aspect-square items-center justify-center rounded-xl border border-dashed border-[#58765a] bg-[#3c4043]/60 text-2xl text-[#d6ddce]",
  /** Selected option card (red border for the $5 top tier, per reference). */
  optionSelectedRed:
    "rounded-xl border-2 border-[#ef4444] bg-[#ef4444]/15",
  optionSelected:
    "rounded-xl border-2 border-[#f2a0bc] bg-[#f2a0bc]/15",
  optionIdle:
    "rounded-xl border border-[#58765a] bg-[#3c4043] transition hover:border-[#f2a0bc]/70",
  /** State blocks: loading / empty / error / disconnected. Never blank. */
  stateBox: "rounded-xl border border-[#58765a] bg-[#3c4043]/80 p-6 text-center",
  stateTitle: "font-display font-semibold uppercase tracking-[-0.02em] text-[#f5f0e3]",
  stateText: "mt-2 text-sm text-[#d6ddce]",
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
