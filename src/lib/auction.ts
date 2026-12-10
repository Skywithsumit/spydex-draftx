// Character Auction engine — SPYDEX DRAFTX Auction mode (Classic rules).
// Pure functions: local mode and unit tests share them. In Supabase mode
// the SQL RPCs (migration 0029, replacing 0009/0017) enforce the SAME rules
// server-side — the database is the source of truth there, this file is
// the local mirror.
//
// How a game works (Classic, Sumit-approved 2026-12-10 03:42 IST —
// supersedes the 2026-12-08 design in every conflicting point):
//   - 2, 4 or 6 players (Phase 2, 2026-12-10), each with a FIXED
//     starting balance of $20. No picker, no presets, no custom amount.
//     Seats are join order; Team A = odd seats (1st, 3rd, 5th), Team B
//     = even seats (2nd, 4th, 6th). Turns rotate in seat order.
//   - A server-chosen sequence of 9 unique characters is auctioned one at
//     a time (a "lot" each). NO team cap: a player may win any number of
//     the 9 lots (DRAFTED (n), never (n/5)).
//   - The starting price of every lot is $0. The first legal bid is $1.
//     Every later bid is EXACTLY +$1 (no jump bids, no +$5/+$10 chips,
//     no free-amount input).
//   - Bidding is strictly turn-based. The opening player alternates each
//     lot. Only the active player may bid (+$1) or PASS. Every successful
//     bid passes the turn to the opponent AND resets the timer to 20 s.
//     There is NO anti-snipe extension any more (removed 2026-12-10 — the
//     per-bid timer reset replaces it).
//   - PASS settles the lot immediately: the character goes to the highest
//     bidder (or to the opponent for $0 when nobody has bid). Timer
//     expiry is an automatic PASS by the active player, settled the same
//     way. Every lot awards its character to someone — there are no
//     unsold lots (the `unsold` field below is retained only so rows
//     written by the old engine still map; the new engine never fills it).
//   - Money is deducted ONLY at settlement, from the winner only, by the
//     final price. Losers lose nothing. A $0-balance player can still
//     receive free ($0) characters.
//   - After all 9 lots the winner is decided by the §20 Power Scaling
//     score — see src/lib/auction-result.ts (a SEPARATE auction-only
//     path; the shared simulator is never used for auction results and
//     is never edited). Equal scores are a DRAW.
//
// Tie-breaking: bids must be EXACTLY the minimum (high + $1, or $1 with
// no bids), so two bids of the same amount can never both be valid. If
// both players submit at the same moment, the first one processed wins
// and the second is rejected — in the SQL RPC the row lock makes that
// ordering atomic, and the idempotency key makes a retried bid a no-op
// instead of a second bid.
//
// Version: every mutation bumps `version` by 1. Clients pass the version
// they acted on (p_expected_version) so a stale client gets 'stale-state'
// instead of acting on a lot that already moved on.

import type { AuctionAbilitiesState, AuctionInteractionsState } from "./auction-ability-state";
import type { AuctionPersistedResult } from "./auction-result";
import { initialAbilitiesState, initialInteractionsState } from "./auction-ability-state";
import { CLASSIC_AUCTION_CONFIG, type AuctionModeConfig, type AuctionModeId } from "./auction-modes";
export const AUCTION_BALANCE = 20;
/** Fixed starting price — every lot opens at $0 (the first bid is $1). */
export const AUCTION_STARTING_BID = 0;
/** First legal bid on a lot with no bids yet. */
export const AUCTION_FIRST_BID = 1;
/** Total lots per Classic match. */
export const AUCTION_POOL_SIZE = 9;
/** Seconds per decision. Reset to this on every bid and every new lot. */
export const AUCTION_LOT_SECONDS = 20;
/** Bids rise by exactly this much — never more, never less. */
export const AUCTION_MIN_INCREMENT = 1;
/** Video-verified warning (spec §8): shown when the active player cannot
 * afford the next +$1. PASS stays available. */
export const AUCTION_INSUFFICIENT_CASH_WARNING = "Not enough cash to raise — you can only pass.";
/** Max bids one player may place in a 10 s window (server-enforced rate
 * limit, migration 0029). Turn play makes >1 bid per turn impossible, so
 * 6 is generous — it only stops spam / retry storms. */
export const AUCTION_RATE_LIMIT_MAX = 6;
export const AUCTION_RATE_LIMIT_WINDOW_SECONDS = 10;

/** Seconds left on the current lot, from the server-set close time.
 * `clockOffsetMs` is server-now minus client-now (measured once per lot
 * via the server_now RPC in Supabase mode; 0 in local mode, where the
 * client clock IS the authority). A slow device clock would otherwise make
 * the lot look open after the server already closed it, so a bid placed
 * "with time left" gets rejected as 'lot-closed'. Never below 0. */
export function auctionSecondsLeft(endsAtMs: number, nowMs: number, clockOffsetMs = 0): number {
  return Math.max(0, Math.ceil((endsAtMs - nowMs - clockOffsetMs) / 1000));
}

/** Server/client clock offset (ms) from a server_now round trip.
 * serverNowMs is the server's clock at query time; t0Ms/t1Ms bracket the
 * round trip, so the midpoint (t0Ms+t1Ms)/2 is the best estimate of "now"
 * when the server read its clock. Comparing serverNowMs with the
 * post-response Date.now() instead underestimates the offset by ~RTT —
 * enough for the lot countdown to hit 0 before the server's ends_at, so
 * the close RPC answers 'lot-open' (defect 10: lots observed at ~60 s
 * instead of the designed 20 s). */
export function serverClockOffsetMs(serverNowMs: number, t0Ms: number, t1Ms: number): number {
  return serverNowMs - (t0Ms + t1Ms) / 2;
}

export interface AuctionBid { playerId: string; amount: number; at: number; }
export interface AuctionLotResult {
  characterId: string;
  /** Never null in the Classic engine — every lot awards its character. */
  winnerId: string | null;
  amount: number | null;
  /** Who settled the lot (the passer, or the active player on timeout). */
  settledBy?: string | null;
  /** "pass" = a player pressed PASS; "timeout" = the 20 s timer expired. */
  via?: "pass" | "timeout";
}

export interface AuctionState {
  players: string[];
  pool: string[]; // shuffled character ids. Local mode: the full 9-lot
  // sequence. Supabase mode (dbAuctionToState): revealed lots only
  // (closed-lot winners + the current lot) — the future sequence lives
  // in the auction_secrets table and is never sent to clients.
  poolSize: number; // total lots in this match (9 in Classic)
  index: number; // current lot index into the match (0-based)
  status: "running" | "done";
  current: string | null;
  endsAt: number; // ms epoch when the current lot closes
  highBid: AuctionBid | null;
  bids: AuctionBid[]; // bids on the CURRENT lot, in arrival order (live feed)
  balances: Record<string, number>;
  wins: Record<string, string[]>; // playerId -> won character ids (no cap)
  /** Legacy: lots that went unsold under the pre-Classic engine. The
   * Classic engine never adds to this — every lot awards a character. */
  unsold: string[];
  history: AuctionLotResult[]; // closed lots, in order
  startedAt: number;
  /** The player whose decision it is right now (null once done). */
  turnPlayerId: string | null;
  /** The player who opened the current lot (alternates every lot). */
  openingPlayerId: string;
  /** Mutation counter — bumped on every bid/pass/settle. Clients pass the
   * version they acted on; a mismatch is 'stale-state'. */
  version: number;
  // ---------- Modes (Worker 3, spec §27–§28) ----------
  /** Auction mode id ("classic" when absent — rows written before modes). */
  mode?: AuctionModeId;
  /** Resolved mode configuration (budget / lots / decision timer / pool /
   * abilities / result method). Absent = Classic. */
  config?: AuctionModeConfig;
  /** Seconds per decision for THIS match (from config; Classic = 20,
   * Speed = 5). Every bid and every new lot resets to this. */
  lotSeconds?: number;
  /** Special-ability state (Steal / +5 Cash uses + steal audit trail).
   * All-zero in Classic/Ranked — abilities are disabled there. */
  abilities?: AuctionAbilitiesState;
  /** Cosmetic-interaction state (uses + active 4 s effects). */
  interactions?: AuctionInteractionsState;
  /** Practice match: the opponent is a bot, clearly labelled, and the
   * match awards no XP and creates no battle record. */
  isPractice?: boolean;
  /** Server-persisted §20 result (auction_states.result jsonb, migration
   * 0029): written by complete_auction_result AFTER the battle is
   * recorded — null until then, so the pre-battle display always derives
   * the result locally (see applyPersistedAuctionResult). Mapped from the
   * DB row by dbAuctionToState; local-mode states never carry it. */
  result?: AuctionPersistedResult | null;
}

/** Seconds per decision for this match's state (config value, Classic 20 default). */
export function lotSecondsOf(a: AuctionState): number {
  return a.lotSeconds ?? a.config?.lotSeconds ?? AUCTION_LOT_SECONDS;
}

/** Team of a seat index (0-based): even seats are Team A, odd seats Team B. */
export function teamOfSeatIndex(seatIndex: number): "A" | "B" {
  return seatIndex % 2 === 0 ? "A" : "B";
}

/** Which team a player is on (interleaved seats — Phase 2). Null for a bad id. */
export function auctionTeamOf(a: AuctionState, playerId: string): "A" | "B" | null {
  const i = a.players.indexOf(playerId);
  return i < 0 ? null : teamOfSeatIndex(i);
}

/** Next player in seat order after `playerId`, wrapping to players[0]
 * (undefined for a bad id or an empty roster). */
export function nextPlayerInSeatOrder(a: AuctionState, playerId: string): string | undefined {
  const i = a.players.indexOf(playerId);
  if (i < 0 || a.players.length === 0) return undefined;
  return a.players[(i + 1) % a.players.length];
}

/** Next player in seat order whose team differs from `playerId`'s team
 * (undefined for a bad id). With interleaved seats this is always the
 * opposing team — including the wrap from the last seat to the first. */
export function nextOpposingTeamPlayer(a: AuctionState, playerId: string): string | undefined {
  const team = auctionTeamOf(a, playerId);
  if (team === null) return undefined;
  let cur = nextPlayerInSeatOrder(a, playerId);
  while (cur !== undefined && cur !== playerId) {
    if (auctionTeamOf(a, cur) !== team) return cur;
    cur = nextPlayerInSeatOrder(a, cur);
  }
  return undefined;
}

/** The other player in a 2-player auction (undefined for a bad id).
 * Implemented via nextOpposingTeamPlayer, so for 2 players this is
 * exactly the old behaviour; with 4/6 players it is the next
 * opposing-team player in seat order. */
export function opponentOf(a: AuctionState, playerId: string): string | undefined {
  return nextOpposingTeamPlayer(a, playerId);
}

/** Fill Classic fields for a state written by the old engine (or seeded
 * by an old test fixture): the opener/turn default to the first player,
 * version to 0, poolSize to the pool length. Old rows stay playable
 * instead of bricking the room for everyone holding one. Modes fields
 * default to Classic (no abilities, 20 s lots, $20) — a pre-modes row is
 * a Classic match by definition. */
export function normalizeAuctionState(a: AuctionState): AuctionState {
  const opening = a.openingPlayerId || a.players[0] || "";
  const config = a.config ?? CLASSIC_AUCTION_CONFIG;
  return {
    ...a,
    poolSize: a.poolSize || a.pool.length || AUCTION_POOL_SIZE,
    turnPlayerId: a.status === "done" ? null : (a.turnPlayerId || opening || null),
    openingPlayerId: opening,
    version: a.version ?? 0,
    unsold: a.unsold || [],
    mode: a.mode ?? config.mode,
    config,
    lotSeconds: a.lotSeconds ?? config.lotSeconds,
    abilities: a.abilities ?? initialAbilitiesState(a.players, config),
    interactions: a.interactions ?? initialInteractionsState(),
    isPractice: a.isPractice ?? config.practice,
  };
}

/** Start an auction: every player gets the mode's starting balance; the first
 * player (join order) opens lot 0. `config` defaults to Classic ($20 / 9
 * lots / 20 s / no abilities) — every pre-modes call site is a Classic
 * match. Ability uses start from the config (Chaos: Steal 1, +5 Cash 1,
 * each interaction 3; Classic/Ranked: all 0). Player counts are 2, 4 or
 * 6 only (Phase 2) — an auction starts only when the room holds exactly
 * its configured count, and the server enforces the same. */
export function startAuction(playerIds: string[], pool: string[], now: number, config: AuctionModeConfig = CLASSIC_AUCTION_CONFIG): AuctionState {
  if (playerIds.length < 2) throw new Error("auction needs 2 players");
  if (playerIds.length !== 2 && playerIds.length !== 4 && playerIds.length !== 6) throw new Error(`auction needs 2, 4 or 6 players (got ${playerIds.length})`);
  if (pool.length < 1) throw new Error("auction needs a pool");
  const startBalance = config.budget;
  return {
    players: [...playerIds],
    pool: [...pool],
    poolSize: pool.length,
    index: 0,
    status: "running",
    current: pool[0],
    endsAt: now + config.lotSeconds * 1000,
    highBid: null,
    bids: [],
    balances: Object.fromEntries(playerIds.map((p) => [p, startBalance])),
    wins: Object.fromEntries(playerIds.map((p) => [p, [] as string[]])),
    unsold: [],
    history: [],
    startedAt: now,
    turnPlayerId: playerIds[0],
    openingPlayerId: playerIds[0],
    version: 0,
    mode: config.mode,
    config,
    lotSeconds: config.lotSeconds,
    abilities: initialAbilitiesState(playerIds, config),
    interactions: initialInteractionsState(),
    isPractice: config.practice,
  };
}

export function isAuctionDone(a: AuctionState): boolean { return a.status === "done"; }
export function balanceOf(a: AuctionState, playerId: string): number { return a.balances[playerId] ?? 0; }
export function winsOf(a: AuctionState, playerId: string): string[] { return a.wins[playerId] || []; }
/** Is it this player's decision right now? */
export function isTurnOf(a: AuctionState, playerId: string): boolean {
  return a.status === "running" && a.turnPlayerId === playerId;
}

/** Starting price of the current lot — always $0, whatever the character.
 * (The draft price is only what the bot values the character at.) */
export function startingPrice(a: AuctionState): number {
  if (!a.current) return 0;
  return AUCTION_STARTING_BID;
}

/** Lowest — and only — legal bid right now: $1 (no bids yet) or high + $1. */
export function minBid(a: AuctionState): number {
  return a.highBid ? a.highBid.amount + AUCTION_MIN_INCREMENT : AUCTION_FIRST_BID;
}

export type BidError =
  | "auction-done"
  | "not-a-player"
  | "not-your-turn"
  | "lot-closed"
  | "already-highest"
  | "too-low"
  | "too-high"
  | "insufficient-balance"
  | "invalid-character"
  | null;

export function validateBid(a: AuctionState, playerId: string, amount: number, now: number): BidError {
  const s = normalizeAuctionState(a);
  if (s.status !== "running") return "auction-done";
  if (!s.players.includes(playerId)) return "not-a-player";
  if (!s.current) return "invalid-character";
  if (now >= s.endsAt) return "lot-closed";
  if (s.turnPlayerId !== playerId) return "not-your-turn";
  if (s.highBid?.playerId === playerId) return "already-highest";
  const min = minBid(s);
  if (!Number.isInteger(amount) || amount < min) return "too-low";
  // Bids rise by EXACTLY +$1 — a jump bid is rejected, not rounded down.
  if (amount > min) return "too-high";
  if (amount > balanceOf(s, playerId)) return "insufficient-balance";
  return null;
}

/** Record a bid. Turn passes to the NEXT player in seat order and the
 * timer resets to a full lot (the mode's lotSeconds — 20 s Classic,
 * 5 s Speed) — that reset IS the anti-snipe rule now (no +5 s extension). */
export function placeBid(a: AuctionState, playerId: string, amount: number, now: number): AuctionState | { error: BidError } {
  const err = validateBid(a, playerId, amount, now);
  if (err) return { error: err };
  const s = normalizeAuctionState(a);
  const bid: AuctionBid = { playerId, amount, at: now };
  return {
    ...s,
    highBid: bid,
    bids: [...s.bids, bid],
    // Every successful bid resets the timer to a full lot and hands the
    // turn to the next player in seat order. No anti-snipe extension (removed 2026-12-10).
    endsAt: now + lotSecondsOf(s) * 1000,
    turnPlayerId: nextPlayerInSeatOrder(s, playerId) ?? null,
    version: s.version + 1,
  };
}

export type PassError =
  | "auction-done"
  | "not-a-player"
  | "not-your-turn"
  | "lot-closed"
  | "invalid-character"
  | null;

export function validatePass(a: AuctionState, playerId: string, now: number): PassError {
  const s = normalizeAuctionState(a);
  if (s.status !== "running") return "auction-done";
  if (!s.players.includes(playerId)) return "not-a-player";
  if (!s.current) return "invalid-character";
  if (now >= s.endsAt) return "lot-closed";
  if (s.turnPlayerId !== playerId) return "not-your-turn";
  return null;
}

/** Settle the current lot. The winner is the highest bidder — or, with no
 * bids, the NEXT OPPOSING-TEAM player after the player who passed (the $0
 * rule): the passer never receives the character for passing. With
 * interleaved seats that player is always on the other team, including
 * the wrap from the last seat to the first. Only the winner pays, and
 * only the final amount. The next lot opens with the NEXT player in seat
 * order after the previous opener (opening rotates every lot) and a fresh
 * lot timer. */
function settleLot(a: AuctionState, passerId: string, now: number, via: "pass" | "timeout"): AuctionState {
  const s = normalizeAuctionState(a);
  const characterId = s.current!;
  const winnerId = s.highBid?.playerId ?? nextOpposingTeamPlayer(s, passerId) ?? s.players[0];
  const amount = s.highBid?.amount ?? 0;
  const balances = { ...s.balances };
  const wins: Record<string, string[]> = Object.fromEntries(Object.entries(s.wins).map(([p, w]) => [p, [...w]]));
  if (winnerId) {
    balances[winnerId] = (balances[winnerId] ?? 0) - amount;
    wins[winnerId] = [...(wins[winnerId] || []), characterId];
  }
  const history = [...s.history, { characterId, winnerId, amount, settledBy: passerId, via }];
  const nextIndex = s.index + 1;
  if (nextIndex >= s.poolSize) {
    return {
      ...s, index: nextIndex, status: "done", current: null, endsAt: 0,
      highBid: null, bids: [], balances, wins, history,
      turnPlayerId: null, version: s.version + 1,
    };
  }
  const nextOpener = nextPlayerInSeatOrder(s, s.openingPlayerId) ?? s.players[0];
  return {
    ...s,
    index: nextIndex,
    current: s.pool[nextIndex] ?? null,
    endsAt: now + lotSecondsOf(s) * 1000,
    highBid: null,
    bids: [],
    balances,
    wins,
    history,
    openingPlayerId: nextOpener,
    turnPlayerId: nextOpener,
    version: s.version + 1,
  };
}

export type PassLotResult = { state: AuctionState; result: AuctionLotResult } | { error: PassError };

/** PASS — only the active player may pass, and only while the lot is
 * open. Passing settles the lot AT ONCE (it does not wait for the
 * timer): highest bidder wins, or the next opposing-team player takes it
 * for $0. */
export function passLot(a: AuctionState, playerId: string, now: number): PassLotResult {
  const err = validatePass(a, playerId, now);
  if (err) return { error: err };
  const state = settleLot(a, playerId, now, "pass");
  const result = state.history[state.history.length - 1];
  return { state, result };
}

export type CloseLotResult = { state: AuctionState; result: AuctionLotResult } | { error: "lot-open" | "auction-done" };

/** Close the current lot (only once its timer has expired). Timer expiry
 * is an automatic PASS by the active player, settled exactly like a
 * manual PASS: the highest bidder wins, or the next opposing-team player
 * takes it for $0.
 * The next lot starts immediately; after the last lot the auction is done. */
export function closeLot(a: AuctionState, now: number): CloseLotResult {
  const s = normalizeAuctionState(a);
  if (s.status === "done") return { error: "auction-done" };
  if (now < s.endsAt) return { error: "lot-open" };
  const state = settleLot(s, s.turnPlayerId ?? s.openingPlayerId, now, "timeout");
  const result = state.history[state.history.length - 1];
  return { state, result };
}

/** Split the auction's two teams by INTERLEAVED seats (Phase 2): Team A =
 * players at even indices (seats 1, 3, 5), Team B = odd indices (seats 2,
 * 4, 6). For 2 players this is IDENTICAL to the old first-half/second-half
 * split (seat 1 vs seat 2). Draft/1v1/team modes keep their own
 * first-half split in the room page — this helper is auction-only. */
export function auctionTeams(a: AuctionState): { teamA: { playerIds: string[]; characterIds: string[] }; teamB: { playerIds: string[]; characterIds: string[] } } {
  const teamAPlayers = a.players.filter((_, i) => i % 2 === 0);
  const teamBPlayers = a.players.filter((_, i) => i % 2 === 1);
  return {
    teamA: { playerIds: teamAPlayers, characterIds: teamAPlayers.flatMap((p) => winsOf(a, p)) },
    teamB: { playerIds: teamBPlayers, characterIds: teamBPlayers.flatMap((p) => winsOf(a, p)) },
  };
}

/** Rematch: a fresh match session for the same players — new pool,
 * reset budgets/teams/lots/timers, same players. No change needed for
 * Phase 2: it forwards the same player list (2, 4 or 6) into
 * startAuction, which validates the count the same way. The finished
 * match's history lives on in its battle record (the room page / battle
 * history keep it); this state object starts clean. The SAME mode config
 * carries over (a Chaos rematch is Chaos again); ability/interaction uses
 * reset with the fresh startAuction call. */
export function rematchAuction(a: AuctionState, pool: string[], now: number): AuctionState {
  const s = normalizeAuctionState(a);
  return startAuction(a.players, pool, now, s.config ?? CLASSIC_AUCTION_CONFIG);
}

// ---------- Bot opponent (local mode only — bots don't exist in Supabase rooms) ----------

/** Most the bot will pay for a character: ~4x its draft price, with a
 * random appetite per lot (0.85–1.15x). A $9 star is worth ~$31–41 to it,
 * a $2 bargain ~$7–9 — so stars spark bidding wars and cheap lots stay
 * cheap. Capped by the bot's balance (it never bids money it doesn't have). */
export function botMaxWilling(price: number, random: () => number): number {
  return Math.max(price, Math.round(price * 4 * (0.85 + random() * 0.3)));
}

/** The amount the bot bids right now, or null when it passes: not its
 * turn, already winning, can't afford the minimum, or the lot is already
 * above what it's worth to it. The bot always bids the minimum legal
 * amount (it never jumps the price on its own — the human sets the pace).
 * `price` is the character's draft price — what the bot values it at, not
 * the starting bid ($0). */
export function botNextBid(a: AuctionState, botId: string, price: number, random: () => number): number | null {
  const s = normalizeAuctionState(a);
  if (s.status !== "running" || !s.current) return null;
  if (s.turnPlayerId !== botId) return null; // turns: only the active player acts
  if (s.highBid?.playerId === botId) return null; // already winning — never bids against itself
  const min = minBid(s);
  if (min > balanceOf(s, botId)) return null;
  if (min > botMaxWilling(price, random)) return null;
  return min;
}

/** Should the bot PASS on its turn? Exactly when it would not bid: the
 * lot is above its appetite or it cannot afford the minimum. Passing
 * settles the lot — with no bids the human takes the character for $0,
 * which is the correct Classic behaviour (video lot 3: Chrollo for $0). */
export function botShouldPass(a: AuctionState, botId: string, price: number, random: () => number): boolean {
  const s = normalizeAuctionState(a);
  if (s.status !== "running" || !s.current) return false;
  if (s.turnPlayerId !== botId) return false;
  return botNextBid(s, botId, price, random) === null;
}

// ---------- DB row mapping (Supabase mode) ----------

/** The auction_states row shape (migrations 0009/0017, extended by 0029).
 * balances/wins/history are jsonb objects whose keys are player uuids
 * (JSON keys are always strings). `pool` is EMPTY for matches started
 * under 0029 — the future sequence lives in auction_secrets (no-policy
 * table) and is never sent to clients; the mapped `pool` below holds only
 * revealed characters (closed lots + the current lot). */
export interface DbAuctionStateRow {
  room_code: string;
  pool: string[];
  pool_length?: number | null;
  lot_index: number;
  status: "running" | "done";
  current_character_id: string | null;
  ends_at: string | null;
  high_bidder_id: string | null;
  high_bid_amount: number | null;
  turn_player_id?: string | null;
  opening_player_id?: string | null;
  version?: number | null;
  bids: { player_id: string; amount: number; at: string }[];
  balances: Record<string, number>;
  wins: Record<string, string[]>;
  unsold: string[];
  history: { character_id: string; winner_id: string | null; amount: number | null; settled_by?: string | null; via?: "pass" | "timeout" }[];
  created_at: string;
  updated_at: string;
  /** Modes (migration 0030): null on rows written before modes existed (= Classic). */
  mode?: string | null;
  config?: AuctionModeConfig | null;
  abilities?: AuctionAbilitiesState | null;
  interactions?: AuctionInteractionsState | null;
  is_practice?: boolean | null;
  /** Server-persisted §20 result (migration 0029): raw jsonb from the
   * row — { winner, score_a, score_b, mvp } (+ method on the alternate
   * path). Parsed defensively by parsePersistedAuctionResult; a
   * malformed value maps to null instead of breaking the page. */
  result?: { winner?: unknown; score_a?: unknown; score_b?: unknown; mvp?: unknown; [key: string]: unknown } | null;
}

/** Validate the raw `result` jsonb from an auction_states row into an
 * AuctionPersistedResult. Anything malformed (bad winner, non-numeric
 * or out-of-range scores, non-string MVP) maps to null — a bad stored
 * value must never break the room page; the display then falls back to
 * the locally computed result. Extra keys (e.g. `method` on the
 * alternate path) are ignored. */
export function parsePersistedAuctionResult(
  raw: DbAuctionStateRow["result"],
): AuctionPersistedResult | null {
  if (!raw || typeof raw !== "object") return null;
  const winner = raw.winner;
  if (winner !== "A" && winner !== "B" && winner !== "D") return null;
  const scoreA = typeof raw.score_a === "number" ? raw.score_a : Number(raw.score_a);
  const scoreB = typeof raw.score_b === "number" ? raw.score_b : Number(raw.score_b);
  if (!Number.isFinite(scoreA) || !Number.isFinite(scoreB) || scoreA < 0 || scoreA > 100 || scoreB < 0 || scoreB > 100) return null;
  if (raw.mvp !== null && raw.mvp !== undefined && typeof raw.mvp !== "string") return null;
  const mvp = typeof raw.mvp === "string" ? raw.mvp : null;
  return { winner, scoreA, scoreB, mvp };
}

/** Convert a DB row into the local AuctionState. The high bid's `at` comes
 * from the last bid in the feed (the high bid is always the latest bid —
 * bids strictly increase, so the feed's tail IS the high bid). The pool is
 * the revealed prefix only (see DbAuctionStateRow) — poolSize carries the
 * match total (9) for the "Lot n/9" display. */
export function dbAuctionToState(row: DbAuctionStateRow, players: string[]): AuctionState {
  const bids: AuctionBid[] = (row.bids || []).map((b) => ({ playerId: b.player_id, amount: b.amount, at: new Date(b.at).getTime() }));
  const last = bids[bids.length - 1];
  const history: AuctionLotResult[] = (row.history || []).map((h) => ({
    characterId: h.character_id, winnerId: h.winner_id, amount: h.amount,
    settledBy: h.settled_by ?? null, via: h.via,
  }));
  const revealed = [...history.map((h) => h.characterId)];
  if (row.current_character_id) revealed.push(row.current_character_id);
  const state: AuctionState = {
    players: [...players],
    pool: revealed,
    poolSize: row.pool_length ?? row.pool.length ?? AUCTION_POOL_SIZE,
    index: row.lot_index,
    status: row.status,
    current: row.current_character_id,
    endsAt: row.ends_at ? new Date(row.ends_at).getTime() : 0,
    highBid: row.high_bidder_id && row.high_bid_amount !== null ? { playerId: row.high_bidder_id, amount: row.high_bid_amount, at: last?.at ?? 0 } : null,
    bids,
    balances: { ...row.balances },
    wins: Object.fromEntries(Object.entries(row.wins || {}).map(([p, w]) => [p, [...w]])),
    unsold: [...(row.unsold || [])],
    history,
    startedAt: new Date(row.created_at).getTime(),
    turnPlayerId: row.turn_player_id ?? null,
    openingPlayerId: row.opening_player_id ?? players[0] ?? "",
    version: row.version ?? 0,
    mode: (row.mode as AuctionModeId | undefined) ?? row.config?.mode ?? "classic",
    config: row.config ?? undefined,
    lotSeconds: row.config?.lotSeconds,
    abilities: row.abilities ?? undefined,
    interactions: row.interactions ?? undefined,
    isPractice: row.is_practice ?? row.config?.practice ?? false,
    result: parsePersistedAuctionResult(row.result ?? null),
  };
  return normalizeAuctionState(state);
}
