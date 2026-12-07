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

export function startDraft(players: string[], teamSize: number, roomCode: string): DraftState {
  return {
    players, turnOrder: seededShuffle(players, `draft-${roomCode}`), picks: Object.fromEntries(players.map((p) => [p, []])),
    pickedCharacterIds: [], currentTurnIndex: 0, round: 1, totalRounds: teamSize, paused: false, status: "drafting",
  };
}

export function activePlayer(d: DraftState): string | null {
  if (d.status !== "drafting" || d.paused) return null;
  return roundOrder(d.turnOrder, d.round)[d.currentTurnIndex] ?? null;
}

export type PickError = "not-your-turn" | "already-picked" | "draft-not-active" | "draft-paused" | "not-a-player" | "invalid-character" | null;

export function validatePick(d: DraftState, playerId: string, characterId: string): PickError {
  if (d.status !== "drafting") return "draft-not-active";
  if (d.paused) return "draft-paused";
  if (!d.players.includes(playerId)) return "not-a-player";
  if (!characterId || typeof characterId !== "string") return "invalid-character";
  if (activePlayer(d) !== playerId) return "not-your-turn";
  if (d.pickedCharacterIds.includes(characterId)) return "already-picked";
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
