// Anime Auction abilities + cosmetic interactions — EFFECTS.
// Spec §12–§17. Pure functions over AuctionState (src/lib/auction.ts):
// the local-mode mirror of migration 0030's use_auction_ability /
// log_auction_interaction RPCs, which enforce the SAME rules server-side
// in Supabase mode. The client never decides an outcome — these functions
// are the validation; the room page applies the returned state (local) or
// the RPC's returned state (Supabase).
//
// STEAL (§12): 1 per match, only when the mode enables abilities (Chaos /
//   custom-with-abilities). The player picks ONE eligible character from
//   the opponent's drafted team, confirms, and ownership transfers after
//   validation. The ORIGINAL purchase transaction stays recorded in
//   history (the lot's winner/amount never change — the steal is recorded
//   separately in abilities.steals), the character's price stays what the
//   opponent paid, no cash moves, and duplicate ownership is impossible
//   (the character is removed from the opponent's wins in the same step).
//   Steal is only usable while the auction is running — once the match is
//   done the teams are final.
// +5 DRAFT CASH (§13): 1 per match, +$5 budget. Maximum total draft cash
//   is the starting budget + $5 ($25 in a $20 Chaos match). The display
//   updates from the returned state and bidding eligibility is recalculated
//   from the new balance (minBid validation reads balances — nothing else
//   to update). Disabled after use.
// FLASHBANG / TOMATO / FAT SEAL / FILTER (§14–§17): COSMETIC ONLY. Each
//   has a 15 s cooldown (per item, per player) and a 3-use-per-match limit.
//   Using one records an active effect (kind, from, at, expiresAt = +4 s)
//   and nothing else — the effect NEVER touches endsAt (timer), balances,
//   wins, history or the result. Effects auto-remove when they expire
//   (pruneInteractionEffects / the renderer's expiry check). The renderer
//   must honour the player's visual-effects toggle; the engine cannot
//   render anything. NO access to the real camera, ever (Filter applies to
//   the opponent's in-game avatar presentation only).
// Abilities stay DISABLED in Classic and Ranked: usesLeft is 0 there by
// construction (initialAbilityUses), and applySteal/applyPlus5/applyInteraction
// all reject with 'abilities-disabled' / 'interactions-disabled' when the
// mode does not enable them — the buttons being greyed out is presentation,
// this is enforcement.

import type { AuctionState } from "./auction";
import { auctionTeamOf, normalizeAuctionState } from "./auction";
import { CLASSIC_AUCTION_CONFIG } from "./auction-modes";
import type {
  AbilityId,
  AuctionAbilitiesState,
  AuctionInteractionsState,
  InteractionEffect,
  InteractionId,
  StealRecord,
} from "./auction-ability-state";
import {
  INTERACTION_COOLDOWN_MS,
  INTERACTION_DURATION_MS,
  INTERACTION_MAX_USES,
  PLUS5_AMOUNT,
  PLUS5_TOTAL_BONUS_CAP,
} from "./auction-ability-state";

/** Re-exported so callers import state shapes from the engine module. */
export type { AbilityId, InteractionId, StealRecord, AuctionAbilitiesState, InteractionUse, InteractionEffect, AuctionInteractionsState } from "./auction-ability-state";
export { STEAL_MAX_USES, PLUS5_MAX_USES, PLUS5_AMOUNT, PLUS5_TOTAL_BONUS_CAP, INTERACTION_COOLDOWN_MS, INTERACTION_MAX_USES, INTERACTION_DURATION_MS } from "./auction-ability-state";
export { initialAbilityUses, initialAbilitiesState, initialInteractionsState } from "./auction-ability-state";

/** Remaining uses of one ability for one player (0 when the mode disables it). */
export function usesLeftFor(state: AuctionState, playerId: string, abilityId: AbilityId): number {
  const s = normalizeAuctionState(state);
  return s.abilities?.usesLeft?.[playerId]?.[abilityId] ?? 0;
}

/** Active (unexpired) cosmetic effects for rendering. Pure read — never mutates. */
export function activeInteractionEffects(state: AuctionState, now: number): InteractionEffect[] {
  const s = normalizeAuctionState(state);
  return (s.interactions?.active || []).filter((e) => e.expiresAt > now);
}

/** Drop expired cosmetic effects from the state (called on any ability/interaction use). */
export function pruneInteractionEffects(state: AuctionState, now: number): AuctionState {
  const s = normalizeAuctionState(state);
  if (!s.interactions) return s;
  // Defensive: rooms persisted before the field existed (or hand-seeded
  // fixtures) may lack `active` — treat as empty rather than crashing.
  return { ...s, interactions: { ...s.interactions, active: (s.interactions.active || []).filter((e) => e.expiresAt > now) } };
}

export type StealError =
  | "auction-done"
  | "not-a-player"
  | "abilities-disabled"
  | "already-used"
  | "invalid-target"
  | "duplicate-ownership"
  | null;

export function validateSteal(state: AuctionState, playerId: string, characterId: string): StealError {
  const s = normalizeAuctionState(state);
  if (s.status !== "running") return "auction-done";
  if (!s.players.includes(playerId)) return "not-a-player";
  const config = s.config ?? CLASSIC_AUCTION_CONFIG;
  if (!config.abilitiesEnabled) return "abilities-disabled";
  if (usesLeftFor(s, playerId, "steal") <= 0) return "already-used";
  // Phase 2: the target must be owned by a player on the OPPOSING team
  // (seat parity differs — odd seats Team A, even seats Team B), exactly
  // as migration 0032's use_auction_ability does server-side: look up the
  // real owner, then require the owner's team to differ from the caller's.
  // A teammate's character — or a character nobody drafted — is
  // 'invalid-target'. For 2 players the only other player IS the
  // opponent, so behaviour is identical to the old single-opponent check.
  const ownerId = s.players.find((p) => p !== playerId && (s.wins[p] || []).includes(characterId));
  if (!ownerId) return "invalid-target";
  if (auctionTeamOf(s, ownerId) === auctionTeamOf(s, playerId)) return "invalid-target";
  if ((s.wins[playerId] || []).includes(characterId)) return "duplicate-ownership";
  return null;
}

/**
 * STEAL: transfer one character from the opponent's drafted team to the
 * stealer's. Ownership moves in one step (removed from the opponent, added
 * to the stealer), the use is consumed, the steal is recorded with the
 * original purchase price, and the lot history is NOT rewritten — the
 * original purchase transaction stays recorded. No cash moves either way.
 */
export type StealResult = { state: AuctionState; record: StealRecord } | { error: StealError };
export function applySteal(state: AuctionState, playerId: string, characterId: string, now: number): StealResult {
  const err = validateSteal(state, playerId, characterId);
  if (err) return { error: err };
  const s = pruneInteractionEffects(normalizeAuctionState(state), now);
  // The owner is whoever actually holds the character (validated above
  // to be an opposing-team player) — NOT just the first other player.
  const ownerId = s.players.find((p) => p !== playerId && (s.wins[p] || []).includes(characterId))!;
  const original = s.history.find((h) => h.characterId === characterId);
  const record: StealRecord = {
    fromPlayerId: ownerId,
    toPlayerId: playerId,
    characterId,
    originalPrice: original?.amount ?? null,
    at: now,
  };
  const wins: Record<string, string[]> = Object.fromEntries(
    Object.entries(s.wins).map(([p, w]) => [p, [...w]]),
  );
  wins[ownerId] = (wins[ownerId] || []).filter((c) => c !== characterId);
  wins[playerId] = [...(wins[playerId] || []), characterId];
  const abilities: AuctionAbilitiesState = {
    usesLeft: Object.fromEntries(
      Object.entries(s.abilities?.usesLeft || {}).map(([p, u]) => [p, { ...u }]),
    ),
    bonusCash: { ...(s.abilities?.bonusCash || {}) },
    steals: [...(s.abilities?.steals || []), record],
  };
  abilities.usesLeft[playerId] = { ...abilities.usesLeft[playerId], steal: 0 };
  return {
    state: { ...s, wins, abilities, version: s.version + 1 },
    record,
  };
}

export type Plus5Error =
  | "auction-done"
  | "not-a-player"
  | "abilities-disabled"
  | "already-used"
  | null;

export function validatePlus5(state: AuctionState, playerId: string): Plus5Error {
  const s = normalizeAuctionState(state);
  if (s.status !== "running") return "auction-done";
  if (!s.players.includes(playerId)) return "not-a-player";
  const config = s.config ?? CLASSIC_AUCTION_CONFIG;
  if (!config.abilitiesEnabled) return "abilities-disabled";
  if (usesLeftFor(s, playerId, "plus5") <= 0) return "already-used";
  return null;
}

/**
 * +5 DRAFT CASH: +$5 to the player's balance, once per match. The total
 * draft cash available can never exceed starting budget + $5 ($25 in a
 * $20 Chaos match): the grant is capped at (budget + 5) − (balance +
 * spent), where spent is what the player has already paid for lots. In
 * practice a Chaos player has spent ≤ $20, so the full $5 always lands —
 * the cap only matters if a future mode starts above $20 with abilities on.
 */
export type Plus5Result = { state: AuctionState; granted: number } | { error: Plus5Error };
export function applyPlus5(state: AuctionState, playerId: string, now: number): Plus5Result {
  const err = validatePlus5(state, playerId);
  if (err) return { error: err };
  const s = pruneInteractionEffects(normalizeAuctionState(state), now);
  const config = s.config ?? CLASSIC_AUCTION_CONFIG;
  const spent = s.history
    .filter((h) => h.winnerId === playerId && h.amount !== null)
    .reduce((sum, h) => sum + (h.amount || 0), 0);
  const balance = s.balances[playerId] ?? 0;
  const maxTotal = config.budget + PLUS5_TOTAL_BONUS_CAP;
  const granted = Math.max(0, Math.min(PLUS5_AMOUNT, maxTotal - (balance + spent)));
  const abilities: AuctionAbilitiesState = {
    usesLeft: Object.fromEntries(
      Object.entries(s.abilities?.usesLeft || {}).map(([p, u]) => [p, { ...u }]),
    ),
    bonusCash: { ...(s.abilities?.bonusCash || {}), [playerId]: (s.abilities?.bonusCash?.[playerId] || 0) + granted },
    steals: [...(s.abilities?.steals || [])],
  };
  abilities.usesLeft[playerId] = { ...abilities.usesLeft[playerId], plus5: 0 };
  return {
    state: {
      ...s,
      balances: { ...s.balances, [playerId]: balance + granted },
      abilities,
      version: s.version + 1,
    },
    granted,
  };
}

export type InteractionError =
  | "auction-done"
  | "not-a-player"
  | "interactions-disabled"
  | "usage-limit"
  | "cooldown"
  | null;

export function validateInteraction(
  state: AuctionState,
  playerId: string,
  kind: InteractionId,
  now: number,
): InteractionError {
  const s = normalizeAuctionState(state);
  if (s.status !== "running") return "auction-done";
  if (!s.players.includes(playerId)) return "not-a-player";
  const config = s.config ?? CLASSIC_AUCTION_CONFIG;
  if (!config.interactionsEnabled) return "interactions-disabled";
  const use = s.interactions?.uses?.[playerId]?.[kind];
  if (use && use.count >= INTERACTION_MAX_USES) return "usage-limit";
  if (use && now - use.lastAt < INTERACTION_COOLDOWN_MS) return "cooldown";
  return null;
}

/**
 * COSMETIC INTERACTION: records one use + one active effect (4 s) and
 * NOTHING else. The returned state is identical to the input except for
 * interactions + version — timer (endsAt), balances, wins, history and
 * the result are provably untouched (the logic tests assert exactly that).
 */
export type InteractionResult = { state: AuctionState; effect: InteractionEffect } | { error: InteractionError };
export function applyInteraction(
  state: AuctionState,
  playerId: string,
  kind: InteractionId,
  now: number,
): InteractionResult {
  const err = validateInteraction(state, playerId, kind, now);
  if (err) return { error: err };
  const s = pruneInteractionEffects(normalizeAuctionState(state), now);
  const prev = s.interactions?.uses?.[playerId]?.[kind] || { count: 0, lastAt: 0 };
  const effect: InteractionEffect = {
    id: `${kind}-${playerId}-${now}`,
    kind,
    fromPlayerId: playerId,
    at: now,
    expiresAt: now + INTERACTION_DURATION_MS,
  };
  const uses: AuctionInteractionsState["uses"] = Object.fromEntries(
    Object.entries(s.interactions?.uses || {}).map(([p, u]) => [p, { ...u }]),
  );
  uses[playerId] = {
    ...uses[playerId],
    [kind]: { count: prev.count + 1, lastAt: now },
  };
  return {
    state: {
      ...s,
      interactions: { uses, active: [...(s.interactions?.active || []), effect] },
      version: s.version + 1,
    },
    effect,
  };
}

/** Remaining uses of one cosmetic item for one player (3 → 0 per match). */
export function interactionUsesLeftFor(state: AuctionState, playerId: string, kind: InteractionId): number {
  const s = normalizeAuctionState(state);
  const used = s.interactions?.uses?.[playerId]?.[kind]?.count ?? 0;
  return Math.max(0, INTERACTION_MAX_USES - used);
}
