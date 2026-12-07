// Deterministic seeded battle simulator — SPYDEX DRAFTX
// The highest-rated team does NOT automatically win. Outcome = base power + speed
// advantage + synergy + ability-counter bonuses + seeded per-round variance, so
// underdogs can stage comebacks. Same seed + same teams => same result (replayable).
// Cross-universe battles are fictional simulations, not canonical outcomes.

import { overallRating, teamSynergy, type Stats } from "./rating";

export interface SimFighter { id: string; name: string; universe: string; stats: Stats; abilities: string[]; }
export interface SimRound { round: number; text: string; aScore: number; bScore: number; }
export interface SimResult {
  seed: string; winner: "A" | "B"; aPoints: number; bPoints: number;
  rounds: SimRound[]; mvp: { name: string; team: "A" | "B"; contribution: number };
  aPower: number; bPower: number; aSynergy: number; bSynergy: number;
  explanation: string; disclaimer: string;
}

function hashSeed(s: string): number { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function mulberry32(a: number) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const COUNTERS: Record<string, string[]> = {
  energy: ["barrier", "absorb", "regen"], speed: ["time", "precog", "barrier"],
  strength: ["technique", "seal", "energy"], regen: ["seal", "soul", "energy"],
};

export function simulateBattle(teamA: SimFighter[], teamB: SimFighter[], seedInput?: string): SimResult {
  if (!teamA.length || !teamB.length) throw new Error("simulateBattle needs at least one fighter per team");
  const seed = seedInput || `sdx-${teamA.map((f) => f.id).join("-")}-vs-${teamB.map((f) => f.id).join("-")}`;
  const rand = mulberry32(hashSeed(seed));
  const aPower = Math.round(teamA.reduce((a, f) => a + overallRating(f.stats), 0) * 10) / 10;
  const bPower = Math.round(teamB.reduce((a, f) => a + overallRating(f.stats), 0) * 10) / 10;
  const aSyn = teamSynergy(teamA.map((f) => f.universe), teamA.map((f) => f.abilities));
  const bSyn = teamSynergy(teamB.map((f) => f.universe), teamB.map((f) => f.abilities));
  const contributions: Record<string, { name: string; team: "A" | "B"; contribution: number }> = {};
  const rounds: SimRound[] = [];
  let aPoints = 0, bPoints = 0;
  const totalRounds = Math.max(3, Math.min(7, teamA.length + teamB.length));
  for (let r = 1; r <= totalRounds; r++) {
    const fa = teamA[(r - 1) % teamA.length];
    const fb = teamB[(r - 1) % teamB.length];
    const ra = overallRating(fa.stats), rb = overallRating(fb.stats);
    const speedBonus = (fa.stats.speed - fb.stats.speed) * 0.08;
    // counterBonus is the NET edge for A: + when B's abilities are countered by A,
    // − when A's abilities are countered by B. counterEdge(atk, def) counts how
    // many of atk's abilities def counters, so a countered attacker is penalised.
    const counterBonus = counterEdge(fb.abilities, fa.abilities) * 3 - counterEdge(fa.abilities, fb.abilities) * 3;
    const synBonus = (aSyn - bSyn) * 0.6;
    // Seeded variance: ±12 points on the round differential — enough for genuine
    // upsets, not enough to make ratings meaningless.
    const variance = (rand() - 0.5) * 24;
    // Comeback mechanic: a team trailing by 2+ rounds gets a small surge.
    const comeback = aPoints < bPoints - 1 ? 3.5 : bPoints < aPoints - 1 ? -3.5 : 0;
    // Bonuses are a differential: apply half to each side so the stated
    // magnitudes (±12 variance, ±3.5 comeback) are the actual round swing.
    const bonus = (speedBonus + counterBonus + synBonus + variance + comeback) / 2;
    const aScore = Math.round((ra + bonus) * 10) / 10;
    const bScore = Math.round((rb - bonus) * 10) / 10;
    const aWon = aScore >= bScore;
    if (aWon) aPoints++; else bPoints++;
    const delta = Math.abs(aScore - bScore);
    const flavor = aWon
      ? pick(rand, [`${fa.name} overwhelms ${fb.name} with a ${delta > 8 ? "devastating" : "sharp"} exchange`, `${fa.name} reads ${fb.name}'s movement and lands the decisive blow`, `${fa.name}'s ${fa.abilities[0] || "technique"} breaks through ${fb.name}'s defence`])
      : pick(rand, [`${fb.name} counters ${fa.name} with a ${delta > 8 ? "crushing" : "clean"} response`, `${fb.name} turns the tide against ${fa.name} with superior timing`, `${fb.name}'s ${fb.abilities[0] || "technique"} catches ${fa.name} off guard`]);
    rounds.push({ round: r, text: `Round ${r} — ${flavor} (${aScore.toFixed(1)} vs ${bScore.toFixed(1)}).`, aScore, bScore });
    contributions[fa.id] = { name: fa.name, team: "A", contribution: (contributions[fa.id]?.contribution || 0) + Math.max(0, aScore) };
    contributions[fb.id] = { name: fb.name, team: "B", contribution: (contributions[fb.id]?.contribution || 0) + Math.max(0, bScore) };
  }
  // Team-power tiebreak only if rounds are tied.
  const winner: "A" | "B" = aPoints > bPoints ? "A" : bPoints > aPoints ? "B" : aPower >= bPower ? "A" : "B";
  const mvp = Object.values(contributions).sort((x, y) => y.contribution - x.contribution)[0];
  const underdog = (winner === "A" && aPower < bPower) || (winner === "B" && bPower < aPower);
  const explanation = underdog
    ? `Upset! Team ${winner} won ${winner === "A" ? aPoints : bPoints}–${winner === "A" ? bPoints : aPoints} despite lower total power (${winner === "A" ? aPower : bPower} vs ${winner === "A" ? bPower : aPower}). Speed edges, ability counters and round-by-round momentum mattered more than raw ratings — ${mvp.name} carried the fight with the highest contribution.`
    : `Team ${winner} won ${winner === "A" ? aPoints : bPoints}–${winner === "A" ? bPoints : aPoints}. Superior team power (${winner === "A" ? aPower : bPower}) and synergy (${winner === "A" ? aSyn : bSyn}/10) held up across the rounds, with ${mvp.name} named MVP for the highest contribution.`;
  return {
    seed, winner, aPoints, bPoints, rounds, mvp, aPower, bPower, aSynergy: aSyn, bSynergy: bSyn, explanation,
    disclaimer: "Fictional simulation for fun — cross-universe battles are not objective canonical outcomes. Ratings are game-balancing estimates.",
  };
}

function pick<T>(rand: () => number, arr: T[]): T { return arr[Math.floor(rand() * arr.length)]; }
/** counterEdge(atk, def): how many of atk's abilities are countered by def's.
 * A countered attacker is at a disadvantage — callers must subtract it. */
function counterEdge(atk: string[], def: string[]): number {
  const a = atk.join(" ").toLowerCase(), d = def.join(" ").toLowerCase();
  let edge = 0;
  for (const [k, counters] of Object.entries(COUNTERS)) if (a.includes(k) && counters.some((c) => d.includes(c))) edge++;
  return edge;
}
