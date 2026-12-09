// Battle presentation helpers — SPYDEX DRAFTX cinematic battle update.
// PURE functions only: they READ simulator output (BattleRecord round
// text) and real character stats, they NEVER recompute battle results.
// The simulator (src/lib/simulator.ts) stays the single source of truth
// for winners, scores and MVP — this file only turns its recorded text
// into display values (scores, damage numbers, attack categories).
import type { Stats } from "./rating";
import type { AnimQuality } from "./preferences";

export type { AnimQuality } from "./preferences";

/** Round scores as the simulator writes them into the round text:
 * `Round 3 — … (92.0 vs 89.1).` Malformed text (no "(X vs Y)") => null. */
export interface RoundScores { aScore: number; bScore: number; }

const SCORE_RE = /\((\d+(?:\.\d+)?)\s+vs\s+(\d+(?:\.\d+)?)\)/;

export function parseRoundScores(text: string): RoundScores | null {
  if (typeof text !== "string") return null;
  const m = SCORE_RE.exec(text);
  if (!m) return null;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return { aScore: a, bScore: b };
}

/** Round winner from the parsed scores (ties go to A, exactly as the
 * simulator's `aScore >= bScore` rule). */
export function roundWinner(scores: RoundScores | null): "A" | "B" {
  if (!scores) return "A";
  return scores.aScore >= scores.bScore ? "A" : "B";
}

/** Damage number shown for a round: the score delta, one decimal. */
export function roundDelta(scores: RoundScores | null): number {
  if (!scores) return 0;
  return Math.round(Math.abs(scores.aScore - scores.bScore) * 10) / 10;
}

/** SPECIAL threshold — matches the simulator's own flavour rule
 * ("devastating"/"crushing" when delta > 8): a round is SPECIAL iff
 * delta >= 8. No other trigger is invented. */
export const SPECIAL_DELTA = 8;

export function isSpecialRound(scores: RoundScores | null): boolean {
  return roundDelta(scores) >= SPECIAL_DELTA;
}

/** Attack category from the ROUND WINNER's dominant stat (real character
 * data): attack highest => "power" (red, punch), speed highest =>
 * "speed" (cyan, slash), abilities highest => "energy" (purple,
 * charge + explosion). Ties prefer attack, then speed. */
export type AttackCategory = "power" | "speed" | "energy";

export function attackCategory(stats: Stats): AttackCategory {
  if (stats.attack >= stats.speed && stats.attack >= stats.abilities) return "power";
  if (stats.speed >= stats.abilities) return "speed";
  return "energy";
}

export const CATEGORY_THEME: Record<AttackCategory, { color: string; label: string; cue: "punch" | "slash" | "charge" }> = {
  power: { color: "#FF4567", label: "Power Strike", cue: "punch" },
  speed: { color: "#38BDF8", label: "Speed Slash", cue: "slash" },
  energy: { color: "#8B5CF6", label: "Energy Blast", cue: "charge" },
};

/** Clamp a 0–100 volume to range (non-numbers fall back to `fallback`). */
export function clampVolume(v: unknown, fallback = 100): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, Math.round(n)));
}

/** Cumulative round points after revealing `count` rounds (parsed from
 * the recorded texts, never recomputed). */
export function cumulativePoints(rounds: { text: string }[], count: number): { a: number; b: number } {
  let a = 0, b = 0;
  for (const r of rounds.slice(0, count)) {
    if (roundWinner(parseRoundScores(r.text)) === "A") a++; else b++;
  }
  return { a, b };
}

/** Reveal pacing (ms) for the next round: normal ~1.1s, special ~2.4s
 * (full cinematic treatment); low quality shortens both. */
export function roundRevealMs(special: boolean, quality: AnimQuality): number {
  if (quality === "low") return special ? 1200 : 700;
  if (quality === "medium") return special ? 2000 : 1000;
  return special ? 2400 : 1100;
}

/** VS intro length (ms) — auto-advances after ~2.8s at high quality,
 * shorter when effects are trimmed. */
export function introMs(quality: AnimQuality): number {
  return quality === "low" ? 1400 : quality === "medium" ? 2200 : 2800;
}

/** Which team the viewing player is on, from real team membership
 * (playerIds vs the session user id). null when not determinable
 * (spectator / guest view / no session). */
export function viewerTeam(teamAPlayerIds: string[], teamBPlayerIds: string[], userId: string | null | undefined): "A" | "B" | null {
  if (!userId) return null;
  if (teamAPlayerIds.includes(userId)) return "A";
  if (teamBPlayerIds.includes(userId)) return "B";
  return null;
}

/** Victory cue: "defeat" when the viewing player's own team lost
 * (and that is determinable), otherwise the "battle-win" fanfare. */
export function victoryCue(viewer: "A" | "B" | null, winner: "A" | "B"): "battle-win" | "defeat" {
  return viewer && viewer !== winner ? "defeat" : "battle-win";
}

/** Effect density for an animation quality — the page and components
 * read this so "low" really removes particles/shake/streaks/lightning. */
export interface EffectDensity { particles: number; shake: boolean; streaks: boolean; lightning: boolean; }

export function effectDensity(quality: AnimQuality): EffectDensity {
  if (quality === "low") return { particles: 0, shake: false, streaks: false, lightning: false };
  if (quality === "medium") return { particles: 6, shake: false, streaks: true, lightning: false };
  return { particles: 14, shake: true, streaks: true, lightning: true };
}
