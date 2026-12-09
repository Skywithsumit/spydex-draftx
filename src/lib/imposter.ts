// Anime Imposter — SPYDEX DRAFTX (14 Games, Phase 1, Mode 4).
// Pure logic only (no browser APIs, no network, no Supabase) — unit-tested
// in scripts/test-14g-imposter.ts.
//
// RULES (exact, from docs/14-games-master-prompt.md + docs/14-games-phase1-plan.md §Mode 4):
// - Players 3-10. Host selects one universe or All Anime as the pool.
//   One secret character is drawn (seeded). ALL normal players receive the
//   SAME secret character; ONE random player is the Imposter and receives
//   ONLY the anime/pool name (never the character).
// - Rounds: host picks 1-5 (default 3). Each round: a NEW secret character
//   + a NEW random Imposter. Score = rounds won (group vs Imposter); final
//   winner = most rounds won; tie -> the side that won the LAST round.
// - Clue phase: in turn order (join order), each player submits ONE short
//   written clue (max 140 chars, non-empty). All clues are revealed
//   together. The Imposter's clue is theirs to invent — the game never
//   writes clues for anyone.
// - Discussion phase: timed (base 60s, speed multiplier), then voting opens.
//   In local pass-and-play the discussion happens out loud; the UI shows
//   the timer + player list and a "Start vote" button — it does not fake a chat.
// - Voting: each player votes for ONE suspected Imposter (cannot vote for
//   self — the platform's no-self-vote rule). Most votes = accused. Tie for
//   most votes -> the tied player who received the FIRST vote (earliest vote
//   timestamp) is accused.
// - Resolution: accused IS the Imposter -> group wins the round, BUT the
//   Imposter gets ONE final guess at the secret character (typed,
//   autocomplete from the selected pool; one guess only). Correct guess =
//   Imposter steals the round win. Wrong guess = group keeps the win.
//   Accused is NOT the Imposter -> Imposter wins the round immediately
//   (no final guess).
// - Private role cards: each player sees ONLY their own role card.
//
// SECRECY (the hard requirement):
// - The shared/public game state NEVER carries a secret field: no
//   characterId, no imposterId, no per-player role — until a round is
//   resolved, when the reveal is the point. `publicImposterState()` is the
//   ONLY shape that may be broadcast / stored in a shared key; assert on
//   its serialisation in tests.
// - Supabase mode (migration 0027, drafted only): secrets live in
//   `imposter_secrets`, readable only by their own player (RLS
//   player_id = auth.uid()), assigned by the SECURITY DEFINER RPC
//   `start_imposter_round` (pgcrypto randomness), read back only via
//   `imposter_my_role(p_code)`. Never via a direct table read, never via
//   a Realtime broadcast.
// - Local mode: secrets live in memory + a localStorage key namespaced per
//   player slot (`sdx_imposter_secret_<code>_<playerId>`); the page renders
//   ONLY the current player's card.

import { CHARACTERS, getCharacter, universeName, type Character } from "./data";
import { SPEED_MULTIPLIERS, speedSeconds, type GameSpeed } from "./game-ui-tokens";

export const IMPOSTER_MIN_PLAYERS = 3;
export const IMPOSTER_MAX_PLAYERS = 10;
export const IMPOSTER_MIN_ROUNDS = 1;
export const IMPOSTER_MAX_ROUNDS = 5;
export const IMPOSTER_DEFAULT_ROUNDS = 3;
export const MAX_CLUE_LENGTH = 140;
export const DISCUSSION_BASE_SECONDS = 60;

export type ImposterSpeed = GameSpeed;
/** Speed multipliers come from the shared design tokens
 * (src/lib/game-ui-tokens.ts) — the single source of truth for all 14
 * modes. Fast is 0.67x there (the spec pins only Relaxed 1.5x / Chill 2x);
 * discussion base 60s therefore gives Fast 41s. */
export { SPEED_MULTIPLIERS };
export const SPEED_LABELS: Record<ImposterSpeed, string> = {
  fast: "Fast",
  normal: "Normal",
  relaxed: "Relaxed",
  chill: "Chill",
};

export function discussionSecondsFor(speed: ImposterSpeed): number {
  return speedSeconds(DISCUSSION_BASE_SECONDS, speed);
}

export interface ImposterPlayer {
  id: string;
  name: string;
  avatarColor?: string;
  /** True for the player who created the room. */
  isHost?: boolean;
}

export interface ImposterConfig {
  /** Universe id, or "all" for All Anime. */
  universeId: string;
  rounds: number;
  speed: ImposterSpeed;
}

export function validateConfig(cfg: ImposterConfig): string | null {
  if (!cfg) return "invalid-config";
  if (cfg.universeId !== "all" && !CHARACTERS.some((c) => c.universe === cfg.universeId)) return "invalid-universe";
  if (!Number.isInteger(cfg.rounds) || cfg.rounds < IMPOSTER_MIN_ROUNDS || cfg.rounds > IMPOSTER_MAX_ROUNDS) return "invalid-rounds";
  if (!SPEED_MULTIPLIERS[cfg.speed]) return "invalid-speed";
  return null;
}

export function validatePlayerCount(n: number): string | null {
  if (!Number.isInteger(n)) return "invalid-player-count";
  if (n < IMPOSTER_MIN_PLAYERS) return "too-few-players";
  if (n > IMPOSTER_MAX_PLAYERS) return "too-many-players";
  return null;
}

/** The character pool for a selection: one universe, or every character. */
export function poolForUniverse(universeId: string): Character[] {
  if (universeId === "all") return [...CHARACTERS];
  return CHARACTERS.filter((c) => c.universe === universeId);
}

/** What the Imposter is told: the anime name only. For the All Anime pool
 * that is the pool label "All Anime" — never a character name. */
export function poolLabel(universeId: string): string {
  return universeId === "all" ? "All Anime" : universeName(universeId);
}

// ---------- Seeded randomness (same FNV-1a + mulberry32 shape as draft.ts) ----------
function seededRand(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  let a = h >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface RoundDraw {
  characterId: string;
  imposterId: string;
}

/**
 * Draw one round's secret + imposter, deterministically from
 * (seed, roundNo). The secret is drawn from the pool EXCLUDING characters
 * already used in earlier rounds when the pool still has unused ones, so
 * each round really is a NEW secret character. The imposter is drawn
 * uniformly from the players, independent of the character draw.
 * Local mode only — Supabase mode draws server-side with pgcrypto
 * (start_imposter_round in migration 0027); this function is the
 * client-side mirror used for local play and tests.
 */
export function drawRound(
  players: ImposterPlayer[],
  pool: Character[],
  roundNo: number,
  seed: string,
  usedCharacterIds: string[] = [],
): RoundDraw {
  if (players.length < IMPOSTER_MIN_PLAYERS) throw new Error("too-few-players");
  if (pool.length === 0) throw new Error("empty-pool");
  const rand = seededRand(`${seed}:round-${roundNo}`);
  const unused = pool.filter((c) => !usedCharacterIds.includes(c.id));
  const drawPool = unused.length > 0 ? unused : pool;
  const character = drawPool[Math.floor(rand() * drawPool.length)];
  const imposter = players[Math.floor(rand() * players.length)];
  return { characterId: character.id, imposterId: imposter.id };
}

// ---------- Role views (secrecy boundary) ----------
export type ImposterRoleView =
  | { role: "player"; characterId: string; animeName: string }
  | { role: "imposter"; characterId: null; animeName: string };

/**
 * The ONLY view a player may receive of their own role. The imposter's
 * view carries characterId: null — never the secret. A normal player's
 * view carries the shared secret character id.
 */
export function roleViewForPlayer(
  draw: RoundDraw,
  playerId: string,
  universeId: string,
): ImposterRoleView {
  const animeName = poolLabel(universeId);
  if (playerId === draw.imposterId) return { role: "imposter", characterId: null, animeName };
  return { role: "player", characterId: draw.characterId, animeName };
}

// ---------- Clues ----------
export type ClueError = "empty-clue" | "clue-too-long" | "already-submitted-clue" | "not-a-player" | null;

export function validateClue(
  text: string,
  alreadySubmitted: boolean,
  isPlayer: boolean,
): ClueError {
  if (!isPlayer) return "not-a-player";
  if (alreadySubmitted) return "already-submitted-clue";
  const trimmed = (text ?? "").trim();
  if (trimmed.length === 0) return "empty-clue";
  if (trimmed.length > MAX_CLUE_LENGTH) return "clue-too-long";
  return null;
}

// ---------- Votes ----------
export interface ImposterVote {
  voterId: string;
  choiceId: string;
  /** Monotonic-ish timestamp (ms) — the tie-break uses the earliest vote. */
  at: number;
}

export type VoteError = "no-self-vote" | "already-voted" | "not-a-player" | "invalid-choice" | null;

export function validateVote(
  votes: ImposterVote[],
  voterId: string,
  choiceId: string,
  playerIds: string[],
): VoteError {
  if (!playerIds.includes(voterId)) return "not-a-player";
  if (!playerIds.includes(choiceId)) return "invalid-choice";
  if (voterId === choiceId) return "no-self-vote";
  if (votes.some((v) => v.voterId === voterId)) return "already-voted";
  return null;
}

/**
 * Most votes = accused. Tie for most votes -> the tied player who received
 * the FIRST vote (earliest vote timestamp) is accused. Returns null when
 * there are no votes.
 */
export function tallyVotes(votes: ImposterVote[]): string | null {
  if (votes.length === 0) return null;
  const counts = new Map<string, number>();
  const firstAt = new Map<string, number>();
  for (const v of votes) {
    counts.set(v.choiceId, (counts.get(v.choiceId) ?? 0) + 1);
    if (!firstAt.has(v.choiceId) || v.at < firstAt.get(v.choiceId)!) firstAt.set(v.choiceId, v.at);
  }
  let best: string | null = null;
  let bestCount = -1;
  let bestFirst = Infinity;
  for (const [choiceId, count] of counts) {
    const first = firstAt.get(choiceId)!;
    if (count > bestCount || (count === bestCount && first < bestFirst)) {
      best = choiceId; bestCount = count; bestFirst = first;
    }
  }
  return best;
}

// ---------- Final guess ----------
export type FinalGuessError = "not-the-imposter" | "already-guessed" | "invalid-character" | null;

export function validateFinalGuess(
  playerId: string,
  imposterId: string,
  alreadyGuessed: boolean,
  characterId: string,
  pool: Character[],
): FinalGuessError {
  if (playerId !== imposterId) return "not-the-imposter";
  if (alreadyGuessed) return "already-guessed";
  if (!pool.some((c) => c.id === characterId)) return "invalid-character";
  return null;
}

/** Autocomplete candidates for the final guess: pool characters whose name
 * or form matches the query (case-insensitive). Empty query -> whole pool. */
export function guessCandidates(pool: Character[], query: string): Character[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...pool];
  return pool.filter(
    (c) => c.name.toLowerCase().includes(q) || c.form.toLowerCase().includes(q),
  );
}

// ---------- Game state ----------
export type ImposterPhase =
  | "lobby"
  | "role"
  | "clue"
  | "discussion"
  | "vote"
  | "final-guess"
  | "round-result"
  | "between-rounds"
  | "game-over";

export type RoundWinner = "group" | "imposter";

export interface ImposterRoundResult {
  roundNo: number;
  winner: RoundWinner;
  accusedId: string;
  imposterId: string;
  characterId: string;
  /** True only when the imposter was caught AND guessed the secret right. */
  stolenByFinalGuess: boolean;
  /** True when the imposter made a final guess at all. */
  finalGuessMade: boolean;
  finalGuessCorrect: boolean | null;
}

export interface ImposterRoundState {
  roundNo: number;
  /** SECRET — never in the public state while the round is live. */
  characterId: string;
  /** SECRET — never in the public state while the round is live. */
  imposterId: string;
  clues: Record<string, string>;
  clueOrder: string[];
  votes: ImposterVote[];
  finalGuess: { playerId: string; characterId: string; correct: boolean } | null;
  accusedId: string | null;
  winner: RoundWinner | null;
}

export interface ImposterGameState {
  code: string;
  hostId: string;
  config: ImposterConfig;
  players: ImposterPlayer[];
  phase: ImposterPhase;
  roundNo: number;
  round: ImposterRoundState | null;
  results: ImposterRoundResult[];
  usedCharacterIds: string[];
  /** Seed for the local draw (server draws with pgcrypto in Supabase mode). */
  seed: string;
}

export function createImposterGame(
  code: string,
  host: ImposterPlayer,
  config: ImposterConfig,
): ImposterGameState {
  const cfgErr = validateConfig(config);
  if (cfgErr) throw new Error(cfgErr);
  return {
    code,
    hostId: host.id,
    config,
    players: [{ ...host, isHost: true }],
    phase: "lobby",
    roundNo: 0,
    round: null,
    results: [],
    usedCharacterIds: [],
    seed: `${code}-${Date.now().toString(36)}`,
  };
}

export function addImposterPlayer(
  game: ImposterGameState,
  player: ImposterPlayer,
): ImposterGameState | { error: string } {
  if (game.phase !== "lobby") return { error: "game-already-started" };
  if (game.players.some((p) => p.id === player.id)) return { error: "already-joined" };
  if (game.players.length >= IMPOSTER_MAX_PLAYERS) return { error: "too-many-players" };
  return { ...game, players: [...game.players, player] };
}

/** Start the next round: draw a new secret + a new imposter. */
export function startImposterRound(game: ImposterGameState): ImposterGameState {
  const countErr = validatePlayerCount(game.players.length);
  if (countErr) throw new Error(countErr);
  if (game.roundNo >= game.config.rounds) throw new Error("no-more-rounds");
  const pool = poolForUniverse(game.config.universeId);
  const roundNo = game.roundNo + 1;
  const draw = drawRound(game.players, pool, roundNo, game.seed, game.usedCharacterIds);
  return {
    ...game,
    phase: "role",
    roundNo,
    round: {
      roundNo,
      characterId: draw.characterId,
      imposterId: draw.imposterId,
      clues: {},
      clueOrder: [],
      votes: [],
      finalGuess: null,
      accusedId: null,
      winner: null,
    },
    usedCharacterIds: [...game.usedCharacterIds, draw.characterId],
  };
}

export function submitImposterClue(
  game: ImposterGameState,
  playerId: string,
  text: string,
): ImposterGameState | { error: ClueError } {
  if (!game.round || game.phase !== "clue") return { error: "not-a-player" };
  const err = validateClue(
    text,
    Object.prototype.hasOwnProperty.call(game.round.clues, playerId),
    game.players.some((p) => p.id === playerId),
  );
  if (err) return { error: err };
  const round = {
    ...game.round,
    clues: { ...game.round.clues, [playerId]: text.trim() },
    clueOrder: [...game.round.clueOrder, playerId],
  };
  return { ...game, round };
}

export function allCluesIn(game: ImposterGameState): boolean {
  if (!game.round) return false;
  return game.players.every((p) => Object.prototype.hasOwnProperty.call(game.round!.clues, p.id));
}

/** Clues are revealed together, in turn (join) order — never as they arrive. */
export function revealedClues(game: ImposterGameState): { playerId: string; clue: string }[] {
  if (!game.round) return [];
  return game.players
    .filter((p) => Object.prototype.hasOwnProperty.call(game.round!.clues, p.id))
    .map((p) => ({ playerId: p.id, clue: game.round!.clues[p.id] }));
}

export function castImposterVote(
  game: ImposterGameState,
  voterId: string,
  choiceId: string,
  at = Date.now(),
): ImposterGameState | { error: VoteError } {
  if (!game.round || game.phase !== "vote") return { error: "not-a-player" };
  const err = validateVote(game.round.votes, voterId, choiceId, game.players.map((p) => p.id));
  if (err) return { error: err };
  const round = { ...game.round, votes: [...game.round.votes, { voterId, choiceId, at }] };
  return { ...game, round };
}

export function allVotesIn(game: ImposterGameState): boolean {
  if (!game.round) return false;
  return game.round.votes.length >= game.players.length;
}

/**
 * Resolve the vote. Returns the game in phase "final-guess" (accused IS the
 * imposter — the group provisionally wins, pending the final guess) or
 * "round-result" (accused is NOT the imposter — the Imposter wins the
 * round immediately, no final guess). The round winner is NOT set until
 * the final guess resolves (or immediately, for a wrong accusation).
 */
export function resolveImposterVote(game: ImposterGameState): ImposterGameState {
  if (!game.round || game.phase !== "vote") throw new Error("not-in-vote-phase");
  const accusedId = tallyVotes(game.round.votes);
  if (!accusedId) throw new Error("no-votes");
  const round = { ...game.round, accusedId };
  if (accusedId !== game.round.imposterId) {
    // Wrong accusation: Imposter wins the round immediately.
    return { ...game, phase: "round-result", round: { ...round, winner: "imposter" } };
  }
  // Caught: group provisionally wins; the Imposter gets one final guess.
  return { ...game, phase: "final-guess", round };
}

/**
 * The Imposter's ONE final guess. Correct = Imposter steals the round win;
 * wrong = group keeps the win. Either way the round ends in "round-result".
 */
export function submitImposterFinalGuess(
  game: ImposterGameState,
  playerId: string,
  characterId: string,
): ImposterGameState | { error: FinalGuessError } {
  if (!game.round || game.phase !== "final-guess") return { error: "not-the-imposter" };
  const pool = poolForUniverse(game.config.universeId);
  const err = validateFinalGuess(playerId, game.round.imposterId, game.round.finalGuess !== null, characterId, pool);
  if (err) return { error: err };
  const correct = characterId === game.round.characterId;
  const round: ImposterRoundState = {
    ...game.round,
    finalGuess: { playerId, characterId, correct },
    winner: correct ? "imposter" : "group",
  };
  return { ...game, phase: "round-result", round };
}

/** Close the current round: record the result and move on (next round or game over). */
export function finishImposterRound(game: ImposterGameState): ImposterGameState {
  if (!game.round || game.phase !== "round-result" || !game.round.winner || !game.round.accusedId) {
    throw new Error("round-not-resolved");
  }
  const result: ImposterRoundResult = {
    roundNo: game.round.roundNo,
    winner: game.round.winner,
    accusedId: game.round.accusedId,
    imposterId: game.round.imposterId,
    characterId: game.round.characterId,
    stolenByFinalGuess: game.round.winner === "imposter" && game.round.finalGuess?.correct === true,
    finalGuessMade: game.round.finalGuess !== null,
    finalGuessCorrect: game.round.finalGuess ? game.round.finalGuess.correct : null,
  };
  const results = [...game.results, result];
  const done = game.roundNo >= game.config.rounds;
  return {
    ...game,
    phase: done ? "game-over" : "between-rounds",
    round: done ? game.round : null,
    results,
  };
}

/** Round wins per side, from the recorded results. */
export function roundWins(results: ImposterRoundResult[]): { group: number; imposter: number } {
  return {
    group: results.filter((r) => r.winner === "group").length,
    imposter: results.filter((r) => r.winner === "imposter").length,
  };
}

/**
 * Final winner: most rounds won; tie -> the side that won the LAST round.
 * Returns null when no rounds have been played yet.
 */
export function finalWinner(results: ImposterRoundResult[]): RoundWinner | null {
  if (results.length === 0) return null;
  const wins = roundWins(results);
  if (wins.group > wins.imposter) return "group";
  if (wins.imposter > wins.group) return "imposter";
  return results[results.length - 1].winner;
}

// ---------- Public (shareable) state — the secrecy boundary ----------
export interface PublicImposterRound {
  roundNo: number;
  /** Clues are public once revealed (clue phase complete). */
  clues: { playerId: string; clue: string }[];
  votes: ImposterVote[];
  accusedId: string | null;
  winner: RoundWinner | null;
  /** Only set after the round resolves (the reveal). */
  characterId: string | null;
  imposterId: string | null;
  finalGuessMade: boolean;
  finalGuessCorrect: boolean | null;
}

export interface PublicImposterState {
  code: string;
  hostId: string;
  config: ImposterConfig;
  players: ImposterPlayer[];
  phase: ImposterPhase;
  roundNo: number;
  roundsTotal: number;
  round: PublicImposterRound | null;
  results: ImposterRoundResult[];
  groupWins: number;
  imposterWins: number;
  discussionSeconds: number;
}

/**
 * The ONLY state shape that may be stored in a shared key, broadcast on a
 * Realtime channel, or rendered for a player who is not the secret's owner.
 * While a round is live (role/clue/discussion/vote/final-guess) it contains
 * NO secret fields: characterId and imposterId are null, and no per-player
 * role is present anywhere. After the round resolves, the reveal (character
 * + imposter) is public by design. The full `results` array is public too —
 * it only ever holds RESOLVED rounds, i.e. already-revealed secrets.
 */
export function publicImposterState(game: ImposterGameState): PublicImposterState {
  const wins = roundWins(game.results);
  const resolved = game.phase === "round-result" || game.phase === "game-over";
  return {
    code: game.code,
    hostId: game.hostId,
    config: game.config,
    players: game.players,
    phase: game.phase,
    roundNo: game.roundNo,
    roundsTotal: game.config.rounds,
    round: game.round
      ? {
          roundNo: game.round.roundNo,
          clues: game.phase === "clue" ? [] : revealedClues(game),
          votes: game.round.votes,
          accusedId: game.round.accusedId,
          winner: game.round.winner,
          characterId: resolved ? game.round.characterId : null,
          imposterId: resolved ? game.round.imposterId : null,
          finalGuessMade: game.round.finalGuess !== null,
          finalGuessCorrect: game.round.finalGuess ? game.round.finalGuess.correct : null,
        }
      : null,
    results: game.results,
    groupWins: wins.group,
    imposterWins: wins.imposter,
    discussionSeconds: discussionSecondsFor(game.config.speed),
  };
}

/** Convenience: the secret character object for a role view (normal players only). */
export function characterForRoleView(view: ImposterRoleView): Character | undefined {
  if (view.role !== "player") return undefined;
  return getCharacter(view.characterId);
}
