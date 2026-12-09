// Rank progression for the Sakura Eclipse dashboard — honest XP → rank
// mapping with configurable thresholds. Levels are 100 XP each (see
// levelForXp in store.ts); ranks are a coarser ladder on top of total XP.
// A rank is NEVER highlighted unless the player's XP actually reaches its
// threshold; guests are Unranked (handled by the dashboard, not here).
export interface RankDef {
  id: string;
  name: string;
  /** XP needed to hold this rank. */
  minXp: number;
  /** Metallic emblem colours (used by the SVG emblems). */
  metal: [string, string, string];
  glow: string;
}

export const RANKS: RankDef[] = [
  { id: "bronze", name: "Bronze", minXp: 0, metal: ["#8a5a2b", "#cd7f32", "#f0b070"], glow: "rgba(205,127,50,.45)" },
  { id: "silver", name: "Silver", minXp: 300, metal: ["#7d8590", "#c0c8d0", "#eef1f4"], glow: "rgba(192,200,208,.45)" },
  { id: "gold", name: "Gold", minXp: 1000, metal: ["#8a6a1f", "#e8c477", "#f7e3a1"], glow: "rgba(232,196,119,.55)" },
  { id: "platinum", name: "Platinum", minXp: 2500, metal: ["#6d28d9", "#b04cff", "#d8b4fe"], glow: "rgba(176,76,255,.55)" },
  { id: "diamond", name: "Diamond", minXp: 5000, metal: ["#1d4ed8", "#60a5fa", "#bfdbfe"], glow: "rgba(96,165,250,.55)" },
];

export interface RankProgress {
  /** Index into RANKS of the rank actually held. */
  index: number;
  rank: RankDef;
  /** Next rank, or null at Diamond (the top). */
  next: RankDef | null;
  /** XP earned inside the current rank. */
  xpIntoRank: number;
  /** XP needed to reach the next rank (0 at Diamond). */
  xpForNext: number;
  /** 0..1 progress toward the next rank (1 at Diamond). */
  progress: number;
}

export function rankForXp(xp: number): RankProgress {
  const safe = Math.max(0, Math.floor(xp));
  let index = 0;
  for (let i = 0; i < RANKS.length; i++) if (safe >= RANKS[i].minXp) index = i;
  const rank = RANKS[index];
  const next = index + 1 < RANKS.length ? RANKS[index + 1] : null;
  if (!next) return { index, rank, next: null, xpIntoRank: safe - rank.minXp, xpForNext: 0, progress: 1 };
  const span = next.minXp - rank.minXp;
  const into = safe - rank.minXp;
  return { index, rank, next, xpIntoRank: into, xpForNext: span, progress: Math.min(1, into / span) };
}
