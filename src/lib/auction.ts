// Character Auction engine — SPYDEX DRAFTX Auction mode.
// Pure functions: local mode and unit tests share them. In Supabase mode
// the SQL RPCs (migration 0009, tightened by 0017) enforce the SAME rules
// server-side — the database is the source of truth there, this file is
// the local mirror.
//
// How a game works (approved design, updated 2026-12-08 — Sumit confirmed):
//   - 2 players, each with a FIXED starting balance of $20. No picker,
//     no presets, no custom amount.
//   - A shuffled pool of 10 characters is auctioned one at a time (a "lot"
//     each). A player may win at most 5 (their team), then they cannot bid
//     any more.
//   - The starting bid for a lot is ALWAYS $1 (not the character's draft
//     price). Every later bid must beat the current high bid by at least $1.
//   - Each lot runs 20s. A bid inside the last 5s extends the lot by 5s
//     (anti-snipe — otherwise everyone just waits for the last second).
//   - When the timer ends, the highest bidder wins: the amount is deducted
//     from their balance and the character joins their team. No bids means
//     the character goes unsold. The next lot starts immediately.
//   - After all 10 lots the auction is done and both teams battle with the
//     existing simulator (see auctionTeams()).
//
// (The character's draft price $2–$9 still matters: it is what the bot
// opponent values the character at — see botMaxWilling — but it is no
// longer the starting bid.)
//
// Tie-breaking: bids must STRICTLY exceed the current high, so two bids of
// the same amount can never both be valid. If both players submit the same
// amount at the same moment, the first one processed wins and the second is
// rejected as "too-low" (it no longer beats the high). Arrival order is the
// tie-break — in the SQL RPC the row lock makes that ordering atomic.

/** Fixed starting balance — every auction player gets $20, no choice. */
export const AUCTION_BALANCE = 20;
/** Fixed starting bid — every lot opens at $1. */
export const AUCTION_STARTING_BID = 1;
export const AUCTION_TEAM_SIZE = 5;
export const AUCTION_POOL_SIZE = 10;
export const AUCTION_LOT_SECONDS = 20;
export const AUCTION_SNIPE_WINDOW_SECONDS = 5;
export const AUCTION_SNIPE_EXTENSION_SECONDS = 5;
export const AUCTION_MIN_INCREMENT = 1;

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
export interface AuctionLotResult { characterId: string; winnerId: string | null; amount: number | null; }

export interface AuctionState {
  players: string[];
  pool: string[]; // shuffled character ids, AUCTION_POOL_SIZE long
  index: number; // current lot index into pool
  status: "running" | "done";
  current: string | null;
  endsAt: number; // ms epoch when the current lot closes
  highBid: AuctionBid | null;
  bids: AuctionBid[]; // bids on the CURRENT lot, in arrival order (live feed)
  balances: Record<string, number>;
  wins: Record<string, string[]>; // playerId -> won character ids
  unsold: string[];
  history: AuctionLotResult[]; // closed lots, in order
  startedAt: number;
}

/** Start an auction: both players get the fixed $20 balance. */
export function startAuction(playerIds: string[], pool: string[], now: number): AuctionState {
  if (playerIds.length < 2) throw new Error("auction needs 2 players");
  if (pool.length < 1) throw new Error("auction needs a pool");
  const startBalance = AUCTION_BALANCE;
  return {
    players: [...playerIds],
    pool: [...pool],
    index: 0,
    status: "running",
    current: pool[0],
    endsAt: now + AUCTION_LOT_SECONDS * 1000,
    highBid: null,
    bids: [],
    balances: Object.fromEntries(playerIds.map((p) => [p, startBalance])),
    wins: Object.fromEntries(playerIds.map((p) => [p, [] as string[]])),
    unsold: [],
    history: [],
    startedAt: now,
  };
}

export function isAuctionDone(a: AuctionState): boolean { return a.status === "done"; }
export function balanceOf(a: AuctionState, playerId: string): number { return a.balances[playerId] ?? 0; }
export function winsOf(a: AuctionState, playerId: string): string[] { return a.wins[playerId] || []; }

/** Starting price of the current lot — always $1, whatever the character.
 * (The draft price is only what the bot values the character at.) */
export function startingPrice(a: AuctionState): number {
  if (!a.current) return 0;
  return AUCTION_STARTING_BID;
}

/** Lowest legal bid right now: $1 (no bids yet) or high + $1. */
export function minBid(a: AuctionState): number {
  return a.highBid ? a.highBid.amount + AUCTION_MIN_INCREMENT : startingPrice(a);
}

export type BidError =
  | "auction-done"
  | "not-a-player"
  | "lot-closed"
  | "team-full"
  | "already-highest"
  | "too-low"
  | "insufficient-balance"
  | "invalid-character"
  | null;

export function validateBid(a: AuctionState, playerId: string, amount: number, now: number): BidError {
  if (a.status !== "running") return "auction-done";
  if (!a.players.includes(playerId)) return "not-a-player";
  if (!a.current) return "invalid-character";
  if (now >= a.endsAt) return "lot-closed";
  if (winsOf(a, playerId).length >= AUCTION_TEAM_SIZE) return "team-full";
  if (a.highBid?.playerId === playerId) return "already-highest";
  const min = minBid(a);
  if (!Number.isInteger(amount) || amount < min) return "too-low";
  if (amount > balanceOf(a, playerId)) return "insufficient-balance";
  return null;
}

/** Record a bid. Anti-snipe: a bid inside the last 5s extends the lot by 5s. */
export function placeBid(a: AuctionState, playerId: string, amount: number, now: number): AuctionState | { error: BidError } {
  const err = validateBid(a, playerId, amount, now);
  if (err) return { error: err };
  const bid: AuctionBid = { playerId, amount, at: now };
  const inSnipeWindow = a.endsAt - now <= AUCTION_SNIPE_WINDOW_SECONDS * 1000;
  return {
    ...a,
    highBid: bid,
    bids: [...a.bids, bid],
    endsAt: inSnipeWindow ? now + AUCTION_SNIPE_EXTENSION_SECONDS * 1000 : a.endsAt,
  };
}

export type CloseLotResult = { state: AuctionState; result: AuctionLotResult } | { error: "lot-open" | "auction-done" };

/** Close the current lot (only once its timer has expired). The winner pays
 * and takes the character; with no bids the character goes unsold. The next
 * lot starts immediately; after the last lot the auction is done. */
export function closeLot(a: AuctionState, now: number): CloseLotResult {
  if (a.status === "done") return { error: "auction-done" };
  if (now < a.endsAt) return { error: "lot-open" };
  const characterId = a.current!;
  const winnerId = a.highBid?.playerId ?? null;
  const amount = a.highBid?.amount ?? null;
  const balances = { ...a.balances };
  const wins: Record<string, string[]> = Object.fromEntries(Object.entries(a.wins).map(([p, w]) => [p, [...w]]));
  const unsold = [...a.unsold];
  if (winnerId && amount !== null) {
    balances[winnerId] = (balances[winnerId] ?? 0) - amount;
    wins[winnerId] = [...(wins[winnerId] || []), characterId];
  } else {
    unsold.push(characterId);
  }
  const history = [...a.history, { characterId, winnerId, amount }];
  const nextIndex = a.index + 1;
  if (nextIndex >= a.pool.length) {
    return { state: { ...a, index: nextIndex, status: "done", current: null, endsAt: 0, highBid: null, bids: [], balances, wins, unsold, history }, result: { characterId, winnerId, amount } };
  }
  return { state: { ...a, index: nextIndex, current: a.pool[nextIndex], endsAt: now + AUCTION_LOT_SECONDS * 1000, highBid: null, bids: [], balances, wins, unsold, history }, result: { characterId, winnerId, amount } };
}

/** Split the auction's two teams the same way the draft battle does:
 * first half of the players vs the second half (2 players => 1v1). */
export function auctionTeams(a: AuctionState): { teamA: { playerIds: string[]; characterIds: string[] }; teamB: { playerIds: string[]; characterIds: string[] } } {
  const half = Math.ceil(a.players.length / 2);
  const teamAPlayers = a.players.slice(0, half);
  const teamBPlayers = a.players.slice(half);
  return {
    teamA: { playerIds: teamAPlayers, characterIds: teamAPlayers.flatMap((p) => winsOf(a, p)) },
    teamB: { playerIds: teamBPlayers, characterIds: teamBPlayers.flatMap((p) => winsOf(a, p)) },
  };
}

// ---------- Bot opponent (local mode only — bots don't exist in Supabase rooms) ----------

/** Most the bot will pay for a character: ~4x its draft price, with a
 * random appetite per lot (0.85–1.15x). A $9 star is worth ~$31–41 to it,
 * a $2 bargain ~$7–9 — so stars spark bidding wars and cheap lots stay
 * cheap. Capped by the bot's balance (it never bids money it doesn't have). */
export function botMaxWilling(price: number, random: () => number): number {
  return Math.max(price, Math.round(price * 4 * (0.85 + random() * 0.3)));
}

/** The amount the bot bids right now, or null when it passes: team full,
 * can't afford the minimum, or the lot is already above what it's worth to
 * it. The bot always bids the minimum legal amount (it never jumps the
 * price on its own — the human sets the pace). `price` is the character's
 * draft price — what the bot values it at, not the starting bid ($1). */
export function botNextBid(a: AuctionState, botId: string, price: number, random: () => number): number | null {
  if (a.status !== "running" || !a.current) return null;
  if (winsOf(a, botId).length >= AUCTION_TEAM_SIZE) return null;
  if (a.highBid?.playerId === botId) return null; // already winning — never bids against itself
  const min = minBid(a);
  if (min > balanceOf(a, botId)) return null;
  if (min > botMaxWilling(price, random)) return null;
  return min;
}

// ---------- DB row mapping (Supabase mode) ----------

/** The auction_states row shape (migration 0009). balances/wins/history are
 * jsonb objects whose keys are player uuids (JSON keys are always strings). */
export interface DbAuctionStateRow {
  room_code: string;
  pool: string[];
  lot_index: number;
  status: "running" | "done";
  current_character_id: string | null;
  ends_at: string | null;
  high_bidder_id: string | null;
  high_bid_amount: number | null;
  bids: { player_id: string; amount: number; at: string }[];
  balances: Record<string, number>;
  wins: Record<string, string[]>;
  unsold: string[];
  history: { character_id: string; winner_id: string | null; amount: number | null }[];
  created_at: string;
  updated_at: string;
}

/** Convert a DB row into the local AuctionState. The high bid's `at` comes
 * from the last bid in the feed (the high bid is always the latest bid —
 * bids strictly increase, so the feed's tail IS the high bid). */
export function dbAuctionToState(row: DbAuctionStateRow, players: string[]): AuctionState {
  const bids: AuctionBid[] = (row.bids || []).map((b) => ({ playerId: b.player_id, amount: b.amount, at: new Date(b.at).getTime() }));
  const last = bids[bids.length - 1];
  return {
    players: [...players],
    pool: [...row.pool],
    index: row.lot_index,
    status: row.status,
    current: row.current_character_id,
    endsAt: row.ends_at ? new Date(row.ends_at).getTime() : 0,
    highBid: row.high_bidder_id && row.high_bid_amount !== null ? { playerId: row.high_bidder_id, amount: row.high_bid_amount, at: last?.at ?? 0 } : null,
    bids,
    balances: { ...row.balances },
    wins: Object.fromEntries(Object.entries(row.wins || {}).map(([p, w]) => [p, [...w]])),
    unsold: [...row.unsold],
    history: (row.history || []).map((h) => ({ characterId: h.character_id, winnerId: h.winner_id, amount: h.amount })),
    startedAt: new Date(row.created_at).getTime(),
  };
}
