// Multiplayer Room Role Draft — SPYDEX DRAFTX (14 Games, Phase 1, Mode 1).
// Pure logic only (no browser APIs, no network, no Supabase) — unit-tested
// in scripts/test-14g-role-draft.ts.
//
// The solo engine (src/lib/role-draft.ts) is the reference, NOT the
// implementation: this room version is a NEW engine because turns, fairness
// across players, and boss comparison are multiplayer concerns. It reuses
// the solo tier function (roleDraftTier), the weighted tier bag
// (pickWeightedTier, C15/B40/A30/S15), the boss rule (bossForPool) and the
// XP rule (roleDraftXpFor / applyRoleDraftAward) where they match the spec.
//
// RULES (exact, from docs/14-games-phase1-plan.md § Mode 1):
// - 2–8 players. Anime: Naruto / One Piece / JJK / All Anime. Host picks
//   role count 3 up to all available roles (8 per set), default 6.
// - Each round: one BLIND character card per player (identity + stats hidden
//   until drafted), the player assigns it to an available role; a filled
//   role cannot be picked again; NO character repeats within a game across
//   all players.
// - Fair Mode: every player gets characters from the SAME tier in the same
//   round (pickWeightedTier with a per-round seed). Chaos Mode: tiers
//   randomized per player (per-player-per-round seed).
// - Beat the Boss: boss = highest-rated villain in the pool (bossForPool),
//   EXCLUDED from every offer; each player's final team score vs the boss
//   benchmark = sum over the SELECTED roles of the boss's own role scores
//   × the same multipliers; win iff team score >= benchmark.
// - Scoring: role compatibility per the plan's role-stat mapping table —
//   each role is a documented weighted blend of ONLY the 6 real rating
//   dimensions (Attack/Speed/Durability/Special/Intelligence/Experience);
//   Overall Power = overallRating. Team score = Σ roleScore × multiplier
//   (role 1 ×3, role 2 ×2, rest ×1, extended to the selected role count).
//   Winner = highest team score; tie → highest single best role score
//   (best single role CONTRIBUTION, i.e. roleScore × multiplier —
//   documented here so the tie-break is unambiguous); further tie →
//   earliest completion time.
// - Turn order: snake across players per round (round 1 P1..Pn, round 2
//   Pn..P1, …). Turn timer base 30s × the shared tokens' speed multiplier
//   (Fast 0.67× = 21s, Normal 1× = 30s, Relaxed 1.5× = 45s, Chill 2× =
//   60s — see src/lib/game-ui-tokens.ts); expiry = auto-assign the
//   offered card to the first empty role.
// - XP: same rule as solo (complete +25; Beat-the-Boss win +50 extra =
//   +75; one award per draft, idempotent by draft id; guests earn none)
//   — see roleDraftXpFor / applyRoleDraftAward in role-draft.ts.
// - Pool shortfall: a small pool (Naruto 8, JJK 4) cannot serve 8 players
//   × 8 roles from its own characters alone, so — exactly like the solo
//   engine's fill — offers fall back to the full roster (labelled isFill)
//   rather than inventing characters. No repeats are ever allowed.
import { CHARACTERS, getCharacter, ratingOf, type Character } from "./data";
import type { Stats } from "./rating";
import { seededShuffle, roundOrder } from "./draft";
import {
  SPEED_MULTIPLIERS as TOKEN_SPEED_MULTIPLIERS, speedSeconds,
  type GameSpeed,
} from "./game-ui-tokens";
import {
  bossForPool, pickWeightedTier, roleDraftTier, roleDraftXpFor,
  type RoleDraftTier,
} from "./role-draft";

export type RoomRoleDraftAnime = "naruto" | "one-piece" | "jujutsu-kaisen" | "all";
export type RoomRoleDraftStyle = "fair" | "chaos";
export type RoomRoleDraftGoal = "high-score" | "beat-boss";
/** Speeds come from the shared design tokens (src/lib/game-ui-tokens.ts)
 * — one speed system for all 14 games. */
export type RoomRoleDraftSpeed = GameSpeed;

export const ROOM_ROLE_DRAFT_MIN_PLAYERS = 2;
export const ROOM_ROLE_DRAFT_MAX_PLAYERS = 8;
export const ROOM_ROLE_DRAFT_MIN_ROLES = 3;
export const ROOM_ROLE_DRAFT_MAX_ROLES = 8;
export const ROOM_ROLE_DRAFT_DEFAULT_ROLES = 6;
export const ROOM_ROLE_DRAFT_BASE_TURN_SECONDS = 30;

/** Role multipliers, in role order: role 1 ×3, role 2 ×2, rest ×1. */
export const ROOM_ROLE_MULTIPLIERS = [3, 2, 1, 1, 1, 1, 1, 1] as const;

/** Speed multipliers on the 30s base timer — the SHARED tokens' values
 * (Fast 0.67× = 21s, Normal 1× = 30s, Relaxed 1.5× = 45s, Chill 2× =
 * 60s). One speed system for all 14 games; do not redefine per mode. */
export const SPEED_MULTIPLIERS = TOKEN_SPEED_MULTIPLIERS;
export const SPEED_OPTIONS: { id: RoomRoleDraftSpeed; label: string; seconds: number }[] = (
  Object.keys(SPEED_MULTIPLIERS) as RoomRoleDraftSpeed[]
).map((id) => ({
  id,
  label: id === "fast" ? "Fast" : id === "normal" ? "Normal" : id === "relaxed" ? "Relaxed" : "Chill",
  seconds: turnSecondsFor(id),
}));

export function turnSecondsFor(speed: RoomRoleDraftSpeed): number {
  return speedSeconds(ROOM_ROLE_DRAFT_BASE_TURN_SECONDS, speed);
}

export const ANIME_OPTIONS: { id: RoomRoleDraftAnime; label: string }[] = [
  { id: "naruto", label: "Naruto" },
  { id: "one-piece", label: "One Piece" },
  { id: "jujutsu-kaisen", label: "Jujutsu Kaisen" },
  { id: "all", label: "All Anime" },
];

export function animeLabel(anime: RoomRoleDraftAnime): string {
  return ANIME_OPTIONS.find((a) => a.id === anime)?.label ?? anime;
}

// ---------- Role-stat mapping (HONEST — only the 6 real dimensions) ----------
// A role's compatibility score for a character = weighted blend of the real
// rating dimensions, rounded to 1dp. "overall" = overallRating. Nothing is
// invented per role. Table per docs/14-games-phase1-plan.md § Mode 1.

export type RoleWeights = Partial<Record<keyof Stats, number>>;

export interface RoomRole {
  name: string;
  /** Weighted blend of the 6 real dimensions, or "overall" for overallRating. */
  weights: RoleWeights | "overall";
  /** Lucide icon key (the page maps it) + accent colour. */
  icon: string;
  color: string;
}

const OVERALL: RoomRole["weights"] = "overall";

export const ROLE_SETS: Record<RoomRoleDraftAnime, RoomRole[]> = {
  naruto: [
    { name: "Ninjutsu", weights: { abilities: 0.7, intelligence: 0.3 }, icon: "zap", color: "#8B5CF6" },
    { name: "Taijutsu", weights: { attack: 0.7, speed: 0.3 }, icon: "swords", color: "#F97316" },
    { name: "Genjutsu", weights: { abilities: 0.5, intelligence: 0.5 }, icon: "eye", color: "#EC4899" },
    { name: "Chakra", weights: { abilities: 0.6, durability: 0.4 }, icon: "flame", color: "#38BDF8" },
    { name: "Speed", weights: { speed: 1 }, icon: "wind", color: "#22C55E" },
    { name: "Intelligence", weights: { intelligence: 1 }, icon: "brain", color: "#F59E0B" },
    { name: "Durability", weights: { durability: 1 }, icon: "shield", color: "#14B8A6" },
    { name: "Overall Power", weights: OVERALL, icon: "star", color: "#E8C46A" },
  ],
  "one-piece": [
    { name: "Devil Fruit", weights: { abilities: 0.7, attack: 0.3 }, icon: "zap", color: "#8B5CF6" },
    { name: "Haki", weights: { experience: 0.6, durability: 0.4 }, icon: "eye", color: "#F59E0B" },
    { name: "Swordsmanship", weights: { attack: 0.7, speed: 0.3 }, icon: "swords", color: "#F97316" },
    { name: "Speed", weights: { speed: 1 }, icon: "wind", color: "#22C55E" },
    { name: "Strength", weights: { attack: 0.7, durability: 0.3 }, icon: "flame", color: "#EF4444" },
    { name: "Durability", weights: { durability: 1 }, icon: "shield", color: "#14B8A6" },
    { name: "Intelligence", weights: { intelligence: 1 }, icon: "brain", color: "#38BDF8" },
    { name: "Overall Power", weights: OVERALL, icon: "star", color: "#E8C46A" },
  ],
  "jujutsu-kaisen": [
    { name: "Cursed Technique", weights: { abilities: 0.7, intelligence: 0.3 }, icon: "zap", color: "#8B5CF6" },
    { name: "Domain Expansion", weights: { abilities: 0.6, experience: 0.4 }, icon: "eye", color: "#EC4899" },
    { name: "Cursed Energy", weights: { abilities: 0.6, durability: 0.4 }, icon: "flame", color: "#38BDF8" },
    { name: "Speed", weights: { speed: 1 }, icon: "wind", color: "#22C55E" },
    { name: "Strength", weights: { attack: 0.7, durability: 0.3 }, icon: "swords", color: "#EF4444" },
    { name: "Intelligence", weights: { intelligence: 1 }, icon: "brain", color: "#F59E0B" },
    { name: "Durability", weights: { durability: 1 }, icon: "shield", color: "#14B8A6" },
    { name: "Overall Power", weights: OVERALL, icon: "star", color: "#E8C46A" },
  ],
  all: [
    { name: "Captain", weights: OVERALL, icon: "crown", color: "#E8C46A" },
    { name: "Vice Captain", weights: OVERALL, icon: "star", color: "#A78BFA" },
    { name: "Tank", weights: { durability: 0.7, attack: 0.3 }, icon: "shield", color: "#14B8A6" },
    { name: "Healer", weights: { abilities: 0.6, intelligence: 0.4 }, icon: "heart", color: "#22C55E" },
    { name: "Support", weights: { intelligence: 0.6, experience: 0.4 }, icon: "users", color: "#38BDF8" },
    { name: "Duelist", weights: { attack: 0.6, speed: 0.4 }, icon: "swords", color: "#F97316" },
    { name: "Technique", weights: { abilities: 0.7, intelligence: 0.3 }, icon: "zap", color: "#8B5CF6" },
    { name: "Aura", weights: { experience: 0.6, abilities: 0.4 }, icon: "flame", color: "#EC4899" },
  ],
};

/** The roles in play for a config (first `roleCount` of the anime's set). */
export function rolesForRoomAnime(anime: RoomRoleDraftAnime, roleCount: number): RoomRole[] {
  return ROLE_SETS[anime].slice(0, roleCount);
}

/** Role compatibility score for a character in a role (1dp). */
export function roleScoreFor(character: Character, role: RoomRole): number {
  if (role.weights === "overall") return ratingOf(character);
  let v = 0;
  for (const [dim, w] of Object.entries(role.weights) as [keyof Stats, number][]) {
    // ?? 0 is a type-level guard only: defense/hax are optional on Stats
    // (§18); role weights use the six core stats, always present.
    v += (character.stats[dim] ?? 0) * w;
  }
  return Math.round(v * 10) / 10;
}

/** The character pool for an anime select (real roster only). */
export function poolForRoomAnime(anime: RoomRoleDraftAnime): Character[] {
  if (anime === "all") return [...CHARACTERS];
  if (anime === "naruto") return CHARACTERS.filter((c) => c.universe === "naruto");
  if (anime === "one-piece") return CHARACTERS.filter((c) => c.universe === "one-piece");
  return CHARACTERS.filter((c) => c.universe === "jujutsu-kaisen");
}

// ---------- Config ----------

export interface RoomRoleDraftConfig {
  anime: RoomRoleDraftAnime;
  style: RoomRoleDraftStyle;
  goal: RoomRoleDraftGoal;
  roleCount: number;
  speed: RoomRoleDraftSpeed;
}

export function defaultRoomConfig(): RoomRoleDraftConfig {
  return { anime: "naruto", style: "fair", goal: "high-score", roleCount: ROOM_ROLE_DRAFT_DEFAULT_ROLES, speed: "normal" };
}

/** Config errors (empty = valid). Players are validated separately. */
export function validateRoomConfig(config: RoomRoleDraftConfig): string[] {
  const errs: string[] = [];
  if (!ROLE_SETS[config.anime]) errs.push("invalid-anime");
  if (config.style !== "fair" && config.style !== "chaos") errs.push("invalid-style");
  if (config.goal !== "high-score" && config.goal !== "beat-boss") errs.push("invalid-goal");
  if (!Number.isInteger(config.roleCount) || config.roleCount < ROOM_ROLE_DRAFT_MIN_ROLES || config.roleCount > ROOM_ROLE_DRAFT_MAX_ROLES) errs.push("invalid-role-count");
  if (!(config.speed in SPEED_MULTIPLIERS)) errs.push("invalid-speed");
  return errs;
}

// ---------- Game state ----------

export interface RoomPlayer {
  id: string;
  name: string;
  avatarColor: string;
  isHost: boolean;
  /** True when this slot is a guest (earns no saved XP). */
  isGuest?: boolean;
}

export interface RoomPick {
  roleIndex: number;
  characterId: string;
  /** True when the timer expired and the engine auto-assigned this pick. */
  autoAssigned?: boolean;
}

export interface RoomOffer {
  playerId: string;
  characterId: string;
  tier: RoleDraftTier;
  /** True when the card came from outside the picked anime pool
   * (multiverse fill) — the UI labels it honestly. */
  isFill: boolean;
}

export interface RoomGameState {
  code: string;
  seed: string;
  config: RoomRoleDraftConfig;
  players: RoomPlayer[];
  status: "lobby" | "playing" | "complete";
  /** 1-based round while playing (a round = one blind card per player). */
  round: number;
  /** Index into the current round's snake order. */
  turnIndex: number;
  /** Current round's offers — one blind card per player. */
  offers: RoomOffer[];
  picks: Record<string, RoomPick[]>;
  usedCharacterIds: string[];
  /** Beat-the-Boss boss id (null for High score). Excluded from offers. */
  bossId: string | null;
  startedAt: string | null;
  /** playerId -> epoch ms when that player completed their last pick. */
  finishedAtMs: Record<string, number>;
  /** Epoch ms when the current turn expires (null outside play). */
  turnDeadlineMs: number | null;
}

export function roomGameDraftId(code: string): string {
  return `rd-room-${code}`;
}

/** Create a lobby-stage game. Returns { error } on invalid config/players. */
export function createRoomGame(
  code: string,
  config: RoomRoleDraftConfig,
  players: RoomPlayer[],
  seed?: string,
): RoomGameState | { error: string } {
  const errs = validateRoomConfig(config);
  if (errs.length > 0) return { error: errs[0] };
  if (players.length < ROOM_ROLE_DRAFT_MIN_PLAYERS || players.length > ROOM_ROLE_DRAFT_MAX_PLAYERS) return { error: "invalid-player-count" };
  if (new Set(players.map((p) => p.id)).size !== players.length) return { error: "duplicate-player-id" };
  const pool = poolForRoomAnime(config.anime);
  const boss = config.goal === "beat-boss" ? bossForPool(pool) ?? null : null;
  return {
    code, seed: seed ?? `rd-room-${code}-${Date.now().toString(36)}`,
    config, players, status: "lobby", round: 1, turnIndex: 0, offers: [],
    picks: Object.fromEntries(players.map((p) => [p.id, [] as RoomPick[]])),
    usedCharacterIds: [], bossId: boss?.id ?? null, startedAt: null,
    finishedAtMs: {}, turnDeadlineMs: null,
  };
}

// ---------- Offers ----------

/**
 * Build one round's blind offers. Fair: every player draws the SAME tier
 * (one weighted draw from the per-round seed). Chaos: each player draws
 * their own tier (per-player-per-round seed). Within a tier, characters
 * come from the anime pool first; when the pool is exhausted for that tier
 * (or entirely), the full roster fills the rest (isFill) — never invented,
 * never repeated.
 */
export function buildRoundOffers(
  config: RoomRoleDraftConfig,
  seed: string,
  round: number,
  playerIds: string[],
  usedIds: string[],
  bossId: string | null,
): RoomOffer[] {
  const used = new Set<string>([...usedIds, ...(bossId ? [bossId] : [])]);
  const pool = poolForRoomAnime(config.anime);
  const offers: RoomOffer[] = [];
  for (let i = 0; i < playerIds.length; i++) {
    const tier = config.style === "fair"
      ? pickWeightedTier(`${seed}-round-${round}`)
      : pickWeightedTier(`${seed}-round-${round}-player-${i}`);
    const draw = (chars: Character[]): Character | null => {
      const shuffled = seededShuffle(chars, `${seed}-r${round}-p${i}`);
      return shuffled.find((c) => !used.has(c.id)) ?? null;
    };
    let character = draw(pool.filter((c) => roleDraftTier(ratingOf(c)) === tier));
    let isFill = false;
    if (!character) character = draw(pool);
    if (!character) { character = draw(CHARACTERS.filter((c) => roleDraftTier(ratingOf(c)) === tier)); isFill = true; }
    if (!character) { character = draw(CHARACTERS); isFill = true; }
    if (!character) throw new Error("role-draft-room: roster exhausted — no character left to offer");
    used.add(character.id);
    offers.push({ playerId: playerIds[i], characterId: character.id, tier, isFill });
  }
  return offers;
}

function offerFor(state: RoomGameState, playerId: string): RoomOffer | undefined {
  return state.offers.find((o) => o.playerId === playerId);
}

// ---------- Turns ----------

/** Snake order for a round: round 1 as-joined, round 2 reversed, … */
export function roundPlayerOrder(state: RoomGameState, round: number): string[] {
  return roundOrder(state.players.map((p) => p.id), round);
}

export function activePlayerId(state: RoomGameState): string | null {
  if (state.status !== "playing") return null;
  return roundPlayerOrder(state, state.round)[state.turnIndex] ?? null;
}

export type RoomPickError =
  | "game-not-active" | "not-a-player" | "not-your-turn"
  | "invalid-role" | "role-filled" | "no-offer" | null;

export function validateRoomPick(state: RoomGameState, playerId: string, roleIndex: number): RoomPickError {
  if (state.status !== "playing") return "game-not-active";
  if (!state.players.some((p) => p.id === playerId)) return "not-a-player";
  if (activePlayerId(state) !== playerId) return "not-your-turn";
  if (!Number.isInteger(roleIndex) || roleIndex < 0 || roleIndex >= state.config.roleCount) return "invalid-role";
  if ((state.picks[playerId] ?? []).some((p) => p.roleIndex === roleIndex)) return "role-filled";
  if (!offerFor(state, playerId)) return "no-offer";
  return null;
}

/** First empty role index for a player (the timer-expiry target). */
export function firstEmptyRole(state: RoomGameState, playerId: string): number | null {
  for (let i = 0; i < state.config.roleCount; i++) {
    if (!(state.picks[playerId] ?? []).some((p) => p.roleIndex === i)) return i;
  }
  return null;
}

function advanceAfterPick(state: RoomGameState, nowMs: number): RoomGameState {
  const order = roundPlayerOrder(state, state.round);
  const myPicks = state.picks;
  const finishedNow = Object.fromEntries(
    state.players
      .filter((p) => (myPicks[p.id] ?? []).length >= state.config.roleCount && state.finishedAtMs[p.id] === undefined)
      .map((p) => [p.id, nowMs]),
  );
  const finishedAtMs = { ...state.finishedAtMs, ...finishedNow };
  if (state.turnIndex + 1 < order.length) {
    return { ...state, turnIndex: state.turnIndex + 1, finishedAtMs, turnDeadlineMs: nowMs + turnSecondsFor(state.config.speed) * 1000 };
  }
  if (state.round < state.config.roleCount) {
    const nextRound = state.round + 1;
    return {
      ...state, round: nextRound, turnIndex: 0, finishedAtMs,
      offers: buildRoundOffers(state.config, state.seed, nextRound, state.players.map((p) => p.id), state.usedCharacterIds, state.bossId),
      turnDeadlineMs: nowMs + turnSecondsFor(state.config.speed) * 1000,
    };
  }
  return { ...state, status: "complete", finishedAtMs, turnDeadlineMs: null };
}

/** Apply a pick. Returns the new state, or { error }. */
export function applyRoomPick(
  state: RoomGameState,
  playerId: string,
  roleIndex: number,
  nowMs: number = Date.now(),
): RoomGameState | { error: RoomPickError } {
  const err = validateRoomPick(state, playerId, roleIndex);
  if (err) return { error: err };
  const offer = offerFor(state, playerId)!;
  const next: RoomGameState = {
    ...state,
    picks: { ...state.picks, [playerId]: [...(state.picks[playerId] ?? []), { roleIndex, characterId: offer.characterId }] },
    usedCharacterIds: [...state.usedCharacterIds, offer.characterId],
  };
  return advanceAfterPick(next, nowMs);
}

/** Timer expiry: auto-assign the active player's offered card to their
 * first empty role. Returns the new state (unchanged when nothing expired)
 * plus whether it fired and which role it filled. */
export function applyTimerExpiry(
  state: RoomGameState,
  nowMs: number = Date.now(),
): { state: RoomGameState; expired: boolean; playerId: string | null; roleIndex: number | null } {
  const none = { state, expired: false, playerId: null, roleIndex: null };
  if (state.status !== "playing" || state.turnDeadlineMs === null || nowMs < state.turnDeadlineMs) return none;
  const playerId = activePlayerId(state);
  if (!playerId) return none;
  const roleIndex = firstEmptyRole(state, playerId);
  if (roleIndex === null) return none;
  const offer = offerFor(state, playerId);
  if (!offer) return none;
  const next: RoomGameState = {
    ...state,
    picks: { ...state.picks, [playerId]: [...(state.picks[playerId] ?? []), { roleIndex, characterId: offer.characterId, autoAssigned: true }] },
    usedCharacterIds: [...state.usedCharacterIds, offer.characterId],
  };
  return { state: advanceAfterPick(next, nowMs), expired: true, playerId, roleIndex };
}

/** Start a lobby game: round 1 offers + the first turn's deadline. */
export function startRoomGame(state: RoomGameState, nowMs: number = Date.now()): RoomGameState | { error: string } {
  if (state.status !== "lobby") return { error: "game-not-in-lobby" };
  return {
    ...state, status: "playing", round: 1, turnIndex: 0,
    offers: buildRoundOffers(state.config, state.seed, 1, state.players.map((p) => p.id), [], state.bossId),
    startedAt: new Date(nowMs).toISOString(),
    turnDeadlineMs: nowMs + turnSecondsFor(state.config.speed) * 1000,
  };
}

// ---------- Scoring ----------

export interface RoomPlayerScore {
  playerId: string;
  /** Per-pick breakdown, in role order. */
  picks: { roleIndex: number; roleName: string; characterId: string; roleScore: number; multiplier: number; contribution: number; autoAssigned: boolean }[];
  teamScore: number;
  /** Best single role CONTRIBUTION (roleScore × multiplier). */
  bestRole: number;
  finishedAtMs: number | null;
}

/** Score one player's finished (or partial) team. */
export function scoreRoomPlayer(state: RoomGameState, playerId: string): RoomPlayerScore {
  const roles = rolesForRoomAnime(state.config.anime, state.config.roleCount);
  const picks = [...(state.picks[playerId] ?? [])].sort((a, b) => a.roleIndex - b.roleIndex).map((p) => {
    const role = roles[p.roleIndex];
    const character = getCharacter(p.characterId);
    const roleScore = character && role ? roleScoreFor(character, role) : 0;
    const multiplier = ROOM_ROLE_MULTIPLIERS[p.roleIndex] ?? 1;
    return {
      roleIndex: p.roleIndex, roleName: role?.name ?? `Role ${p.roleIndex + 1}`,
      characterId: p.characterId, roleScore, multiplier,
      contribution: Math.round(roleScore * multiplier * 10) / 10,
      autoAssigned: Boolean(p.autoAssigned),
    };
  });
  const teamScore = Math.round(picks.reduce((s, p) => s + p.contribution, 0) * 10) / 10;
  return {
    playerId, picks, teamScore,
    bestRole: picks.reduce((m, p) => Math.max(m, p.contribution), 0),
    finishedAtMs: state.finishedAtMs[playerId] ?? null,
  };
}

/** Boss benchmark: the boss "drafted into every selected role" — the sum
 * of the boss's own role scores × the same multipliers. */
export function bossBenchmarkFor(state: RoomGameState): number | null {
  if (!state.bossId) return null;
  const boss = getCharacter(state.bossId);
  if (!boss) return null;
  const roles = rolesForRoomAnime(state.config.anime, state.config.roleCount);
  const total = roles.reduce((s, role, i) => s + roleScoreFor(boss, role) * (ROOM_ROLE_MULTIPLIERS[i] ?? 1), 0);
  return Math.round(total * 10) / 10;
}

/** Beat-the-Boss verdict for one player: win iff team score >= benchmark. */
export function bossWonFor(state: RoomGameState, playerId: string): boolean | null {
  const benchmark = bossBenchmarkFor(state);
  if (benchmark === null) return null;
  return scoreRoomPlayer(state, playerId).teamScore >= benchmark;
}

export interface RoomRankingEntry extends RoomPlayerScore {
  player: RoomPlayer;
  rank: number;
  bossWon: boolean | null;
  isWinner: boolean;
}

/** Final ranking (complete games): team score desc → best single role
 * contribution desc → earliest completion time. */
export function rankRoomPlayers(state: RoomGameState): RoomRankingEntry[] {
  const entries = state.players.map((player) => {
    const scored = scoreRoomPlayer(state, player.id);
    return { ...scored, player, rank: 0, bossWon: bossWonFor(state, player.id), isWinner: false };
  });
  entries.sort((a, b) =>
    b.teamScore - a.teamScore
    || b.bestRole - a.bestRole
    || (a.finishedAtMs ?? Infinity) - (b.finishedAtMs ?? Infinity),
  );
  entries.forEach((e, i) => { e.rank = i + 1; });
  if (entries.length > 0) entries[0].isWinner = true;
  return entries;
}

/** XP for one player in a finished game (solo rule, via roleDraftXpFor):
 * complete +25; Beat-the-Boss win +50 extra = +75. */
export function roomXpFor(state: RoomGameState, playerId: string): number {
  return roleDraftXpFor(state.config.goal, bossWonFor(state, playerId) === true);
}
