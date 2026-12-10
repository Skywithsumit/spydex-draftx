// Draft engine — SPYDEX DRAFTX. Server (Supabase RPC) is the source of truth in
// production; these pure functions are shared by the local mode and unit tests.

export interface DraftState {
  players: string[]; // player ids in join order
  turnOrder: string[]; // shuffled order for round 1; snake draft reverses each round
  picks: Record<string, string[]>; // playerId -> characterIds picked
  pickedCharacterIds: string[];
  currentTurnIndex: number; // index into the round's order
  round: number;
  totalRounds: number; // = team size
  paused: boolean;
  status: "lobby" | "drafting" | "complete";
  /** $20 Draft Challenge: per-player spend cap. Absent = classic mode, no budget. */
  budget?: number;
  /** characterId -> $ price. Required when budget is set. */
  prices?: Record<string, number>;
}

/** Total spent by one player in this draft (0 when no budget/prices). */
export function spentFor(d: DraftState, playerId: string): number {
  if (!d.budget || !d.prices) return 0;
  return (d.picks[playerId] || []).reduce((s, id) => s + (d.prices![id] || 0), 0);
}

export function remainingBudgetFor(d: DraftState, playerId: string): number {
  if (!d.budget) return Infinity;
  return d.budget - spentFor(d, playerId);
}

/**
 * Cheapest possible cost to fill the slots a player still has AFTER taking
 * `candidateId` — the sum of the cheapest still-unpicked characters.
 * Guarantees a budget draft can never deadlock AT PICK TIME: a pick is
 * only legal when the team can still be completed within the budget
 * against the CURRENT pool. (It does not reserve characters opponents may
 * take before the player's next turn — that would block the fun picks,
 * e.g. a $9 first pick in a 3-player room, even when opponents are
 * drafting stars and the cheap pool is untouched. The trade-off is
 * documented: in 3–5 player rooms, opponents deliberately drafting the
 * cheapest characters can strand a heavy early spender. Budget rooms are
 * capped at 5 players (playability limit, unchanged by the low-tier
 * expansion — lifting it is a product decision): the OLD justification,
 * "6+ star-first drafts stall in round 5 — the $2 pool (16 deep) cannot
 * serve 6+ players needing cheap finishers", no longer holds — the $2
 * pool is now 26 deep, the cheapest 30 characters cost $64 (was $74),
 * and a 6-player rating-first drive completes (see test-logic.ts).
 * It was never an arithmetic limit: the cheapest 30 characters cost $64,
 * well under a 6-player combined budget of $120.)
 */
export function minCompletionCost(d: DraftState, playerId: string, candidateId: string): number {
  if (!d.budget || !d.prices) return 0;
  const slotsLeft = d.totalRounds - (d.picks[playerId] || []).length - 1;
  if (slotsLeft <= 0) return 0;
  const taken = new Set([...d.pickedCharacterIds, candidateId]);
  const available = Object.entries(d.prices)
    .filter(([id]) => !taken.has(id))
    .map(([, p]) => p)
    .sort((a, b) => a - b);
  return available.slice(0, slotsLeft).reduce((s, p) => s + p, 0);
}

/** Character ids the player may legally pick right now (budget-aware). */
export function affordablePicks(d: DraftState, playerId: string, poolIds: string[]): string[] {
  return poolIds.filter((id) => validatePick(d, playerId, id) === null);
}

export function seededShuffle<T>(items: T[], seed: string): T[] {
  let h = 2166136261; for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  let a = h >>> 0;
  const rand = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
  return arr;
}

/** Snake draft: round 1 order as-is, round 2 reversed, round 3 as-is, … */
export function roundOrder(turnOrder: string[], round: number): string[] {
  return round % 2 === 1 ? [...turnOrder] : [...turnOrder].reverse();
}

export function startDraft(players: string[], teamSize: number, roomCode: string, opts?: { budget?: number; prices?: Record<string, number> }): DraftState {
  return {
    players, turnOrder: seededShuffle(players, `draft-${roomCode}`), picks: Object.fromEntries(players.map((p) => [p, []])),
    pickedCharacterIds: [], currentTurnIndex: 0, round: 1, totalRounds: teamSize, paused: false, status: "drafting",
    ...(opts?.budget ? { budget: opts.budget, prices: opts.prices || {} } : {}),
  };
}

export function activePlayer(d: DraftState): string | null {
  if (d.status !== "drafting" || d.paused) return null;
  return roundOrder(d.turnOrder, d.round)[d.currentTurnIndex] ?? null;
}

export type PickError = "not-your-turn" | "already-picked" | "draft-not-active" | "draft-paused" | "not-a-player" | "invalid-character" | "over-budget" | "budget-incomplete" | null;

export function validatePick(d: DraftState, playerId: string, characterId: string): PickError {
  if (d.status !== "drafting") return "draft-not-active";
  if (d.paused) return "draft-paused";
  if (!d.players.includes(playerId)) return "not-a-player";
  if (!characterId || typeof characterId !== "string") return "invalid-character";
  if (activePlayer(d) !== playerId) return "not-your-turn";
  if (d.pickedCharacterIds.includes(characterId)) return "already-picked";
  if (d.budget && d.prices) {
    const price = d.prices[characterId];
    if (price === undefined) return "invalid-character";
    if (spentFor(d, playerId) + price > d.budget) return "over-budget";
    if (spentFor(d, playerId) + price + minCompletionCost(d, playerId, characterId) > d.budget) return "budget-incomplete";
  }
  return null;
}

export function applyPick(d: DraftState, playerId: string, characterId: string): DraftState | { error: PickError } {
  const err = validatePick(d, playerId, characterId);
  if (err) return { error: err };
  const next: DraftState = { ...d, picks: { ...d.picks, [playerId]: [...(d.picks[playerId] || []), characterId] }, pickedCharacterIds: [...d.pickedCharacterIds, characterId] };
  const order = roundOrder(d.turnOrder, d.round);
  if (d.currentTurnIndex + 1 < order.length) { next.currentTurnIndex = d.currentTurnIndex + 1; }
  else if (d.round < d.totalRounds) { next.round = d.round + 1; next.currentTurnIndex = 0; }
  else { next.status = "complete"; }
  return next;
}

export function isDraftComplete(d: DraftState): boolean { return d.status === "complete"; }
