// Anime Auction §20 Power Scaling result — SPYDEX DRAFTX.
// AUCTION-ONLY result path. The shared battle simulator
// (src/lib/simulator.ts) is NEVER used for auction results and is NEVER
// edited: changing it would change every draft/1v1/team/budget battle,
// Daily Draft and Role Draft. The SQL mirror lives in migration 0029
// (complete_auction_result) — the server recomputes this exact score from
// character_ratings and REJECTS a submitted result that does not match,
// so a client can never assert its own win.
//
// Scoring (spec §20, weights as specified):
//   Attack Power            25%   stats.attack
//   Abilities and Hax       25%   stats.abilities
//   Defense and Durability  15%   stats.durability
//   Speed                   15%   stats.speed
//   Intelligence            10%   stats.intelligence
//   Team Synergy            10%   universe-based synergy (see below)
//   Total                  100%
//
// Mapping notes (documented, not hidden):
// - DEFENSE / HAX (§18, Worker 3): character_ratings now carries
//   defense_rating and hax_rating (migration 0030), and the TS roster
//   carries Stats.defense / Stats.hax for characters that have them (the
//   9 new §18 characters). Where present, Defense = the real defense
//   rating and the Abilities+Hax component = (abilities + hax) / 2. Where
//   ABSENT (the original 83 characters), Defense falls back to durability
//   and Hax folds into the abilities rating — the weights above stay the
//   same and only the inputs change, so every previously computed score is
//   unchanged (defense ?? durability === durability, and with no hax the
//   component is abilities alone).
// - Synergy is UNIVERSE-BASED ONLY: 3 base + up to +4 for teammates
//   sharing a universe ((maxSameUniverse − 1) × 2, capped at 4), 0–10
//   scale, 0 for an empty team. The shared teamSynergy() in rating.ts
//   adds up to +3 more for ability KEYWORDS — but ability keyword text
//   lives only in the TS roster, not in the DB, so the server could
//   never recompute it. The authoritative auction score therefore uses
//   the universe part alone, identically in TS and SQL.
// - TEAM SIZE IS BALANCED BY AVERAGING: the team power component is the
//   MEAN per-character score (0–90), not the sum — a team that drafted
//   more characters does not win by arithmetic alone. An empty team
//   scores 0. (Every lot awards a character, so at most one team can be
//   empty — when one player wins all 9 lots.)
// - Scores are compared at 0.1 precision: equal rounded scores are a
//   DRAW, never broken by a hidden tiebreak.

import type { Stats } from "./rating";

export const AUCTION_RESULT_WEIGHTS = {
  attack: 0.25,
  abilities: 0.25,
  durability: 0.15,
  speed: 0.15,
  intelligence: 0.10,
  synergy: 0.10,
} as const;

/** XP awards for an auction match (spec §26). Win +100 / loss +25 /
 * draw +50 per player — awarded exactly once per match (server: the
 * battle_results row is the XP token, 0022 pattern; local: derived from
 * the stored battle record, never re-granted). */
export const AUCTION_WIN_XP = 100;
export const AUCTION_LOSS_XP = 25;
export const AUCTION_DRAW_XP = 50;

export interface AuctionResultFighter {
  id: string;
  stats: Stats;
  universe: string;
}

/** §20 per-character score (0–90): the five stat components. Synergy is
 * a team-level component, added separately. Defense = stats.defense when
 * the character has a real §18 defense rating, else durability; the
 * Abilities+Hax component = (abilities + hax) / 2 when a real hax rating
 * exists, else abilities alone. Weights never change — only the inputs. */
export function auctionCharacterScore(stats: Stats): number {
  const defense = stats.defense ?? stats.durability;
  const abilitiesHax = stats.hax !== undefined ? (stats.abilities + stats.hax) / 2 : stats.abilities;
  const v =
    stats.attack * AUCTION_RESULT_WEIGHTS.attack +
    abilitiesHax * AUCTION_RESULT_WEIGHTS.abilities +
    defense * AUCTION_RESULT_WEIGHTS.durability +
    stats.speed * AUCTION_RESULT_WEIGHTS.speed +
    stats.intelligence * AUCTION_RESULT_WEIGHTS.intelligence;
  return Math.round(v * 10) / 10;
}

/** Universe-based team synergy, 0–10. Base 3 when the team is non-empty
 * (a lone fighter still has a baseline), +2 per extra teammate sharing
 * the most common universe (capped at +4). Empty team: 0. */
export function auctionTeamSynergy(universes: string[]): number {
  if (universes.length === 0) return 0;
  const counts: Record<string, number> = {};
  for (const u of universes) counts[u] = (counts[u] || 0) + 1;
  const maxSame = Math.max(...Object.values(counts), 0);
  return Math.min(10, 3 + Math.min(4, (maxSame - 1) * 2));
}

/** Full §20 team score (0–100, 1 decimal): mean per-character score +
 * synergy. Empty team scores 0. */
export function auctionTeamScore(fighters: AuctionResultFighter[]): number {
  if (fighters.length === 0) return 0;
  const mean =
    fighters.reduce((sum, f) => sum + auctionCharacterScore(f.stats), 0) / fighters.length;
  const synergy = auctionTeamSynergy(fighters.map((f) => f.universe));
  return Math.round((mean + synergy) * 10) / 10;
}

export type AuctionWinner = "A" | "B" | "DRAW";

export interface AuctionResult {
  scoreA: number;
  scoreB: number;
  winner: AuctionWinner;
  /** Highest §20 character score on the winning team (either team on a
   * draw). Null only when both teams are empty (impossible in Classic —
   * every lot awards a character). */
  mvpId: string | null;
  /** Best value on the winning team: highest character score per dollar
   * paid (score / (price + 1)). Needs purchase prices — null when they
   * are not supplied. */
  bestValueId: string | null;
  /** Per-character §20 scores, for the result display. */
  scores: Record<string, number>;
}

/** Decide an auction match from the two drafted teams. Pure and
 * deterministic — both clients compute the same result from the same
 * teams, and the server recomputes it before accepting it. */
export function computeAuctionResult(
  teamA: AuctionResultFighter[],
  teamB: AuctionResultFighter[],
  pricesPaid?: Record<string, number>,
): AuctionResult {
  const scoreA = auctionTeamScore(teamA);
  const scoreB = auctionTeamScore(teamB);
  const winner: AuctionWinner = scoreA > scoreB ? "A" : scoreB > scoreA ? "B" : "DRAW";
  const scores: Record<string, number> = {};
  for (const f of [...teamA, ...teamB]) scores[f.id] = auctionCharacterScore(f.stats);
  const mvpPool = winner === "A" ? teamA : winner === "B" ? teamB : [...teamA, ...teamB];
  // Highest §20 character score; ties break by character id ascending —
  // exactly like the SQL mirror (complete_auction_result orders by
  // cs desc, id asc), so a tie can never produce a false 'result-mismatch'.
  let mvpId: string | null = null;
  let bestScore = -1;
  for (const f of [...mvpPool].sort((x, y) => x.id.localeCompare(y.id))) {
    const s = scores[f.id];
    if (s > bestScore) { bestScore = s; mvpId = f.id; }
  }
  let bestValueId: string | null = null;
  if (pricesPaid) {
    let bestValue = -1;
    for (const f of [...mvpPool].sort((x, y) => x.id.localeCompare(y.id))) {
      const price = pricesPaid[f.id] ?? 0;
      const v = scores[f.id] / (price + 1);
      if (v > bestValue) { bestValue = v; bestValueId = f.id; }
    }
  }
  return { scoreA, scoreB, winner, mvpId, bestValueId, scores };
}

/** Server-persisted §20 result: the `result` jsonb on auction_states
 * (migration 0029, column added there), written by
 * complete_auction_result / complete_auction_result_alternate AFTER the
 * battle is recorded — { winner: "A" | "B" | "D", score_a, score_b, mvp }
 * (the alternate path also adds a `method` key, which is ignored here).
 * It is null until RUN BATTLE SIMULATION records the result, so it can
 * never be the source for the pre-battle display — it is the post-battle
 * confirmation: the server-decided scores, which survive a reload even
 * if the client-side derivation ever goes stale again. */
export interface AuctionPersistedResult {
  winner: "A" | "B" | "D";
  scoreA: number;
  scoreB: number;
  mvp: string | null;
}

/** Prefer the server-decided result when one is persisted: the scores,
 * winner and MVP come from the server, while the per-character scores
 * and best value still come from the local computation (the persisted
 * row does not carry them). "D" maps to DRAW. With no persisted result
 * the local result is returned unchanged. */
export function applyPersistedAuctionResult(
  local: AuctionResult,
  persisted: AuctionPersistedResult | null | undefined,
): AuctionResult {
  if (!persisted) return local;
  return {
    ...local,
    scoreA: persisted.scoreA,
    scoreB: persisted.scoreB,
    winner: persisted.winner === "D" ? "DRAW" : persisted.winner,
    mvpId: persisted.mvp,
  };
}
