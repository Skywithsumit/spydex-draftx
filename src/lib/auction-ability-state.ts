// Anime Auction ability + interaction STATE (types + initial values).
// Dependency-free on purpose: both src/lib/auction.ts (which owns the
// AuctionState) and src/lib/auction-abilities-engine.ts (which mutates
// this state) import from here, so neither imports the other for state.
// The behaviour lives in the engine; this file is only shape + defaults.

import type { AuctionAbilityDef } from "./auction-abilities";
import type { AuctionModeConfig } from "./auction-modes";

export type AbilityId = AuctionAbilityDef["id"];
export type InteractionId = "flashbang" | "tomato" | "fat-seal" | "filter";

export const STEAL_MAX_USES = 1;
export const PLUS5_MAX_USES = 1;
/** Exactly what +5 Draft Cash adds (§13). */
export const PLUS5_AMOUNT = 5;
/** Maximum total draft cash = starting budget + this (§13: $20 → $25). */
export const PLUS5_TOTAL_BONUS_CAP = 5;
/** Cosmetic interactions: one use of the same item per player per 15 s. */
export const INTERACTION_COOLDOWN_MS = 15_000;
/** Cosmetic interactions: at most 3 uses of each item per player per match. */
export const INTERACTION_MAX_USES = 3;
/** Cosmetic effects show for 4 s, then auto-remove. */
export const INTERACTION_DURATION_MS = 4_000;

export interface StealRecord {
  fromPlayerId: string;
  toPlayerId: string;
  characterId: string;
  /** What the opponent originally paid for the character (history is
   * never rewritten — this is the audit trail for the steal). */
  originalPrice: number | null;
  at: number;
}

export interface AuctionAbilitiesState {
  /** Remaining uses per player per ability id. */
  usesLeft: Record<string, Partial<Record<AbilityId, number>>>;
  /** +$5 already granted per player (0 or 5). */
  bonusCash: Record<string, number>;
  /** Steals this match, in order (the audit trail). */
  steals: StealRecord[];
}

export interface InteractionUse {
  count: number;
  lastAt: number;
}

export interface InteractionEffect {
  id: string;
  kind: InteractionId;
  fromPlayerId: string;
  at: number;
  expiresAt: number;
}

export interface AuctionInteractionsState {
  uses: Record<string, Partial<Record<InteractionId, InteractionUse>>>;
  /** Active cosmetic effects (expired ones are pruned on read/use). */
  active: InteractionEffect[];
}

/** Starting uses for a match: abilities/interactions enabled → Steal 1,
 * +5 Cash 1, each interaction 3; disabled (Classic/Ranked/…) → 0 each. */
export function initialAbilityUses(config: AuctionModeConfig): Partial<Record<AbilityId, number>> {
  return {
    steal: config.abilitiesEnabled ? STEAL_MAX_USES : 0,
    plus5: config.abilitiesEnabled ? PLUS5_MAX_USES : 0,
    flashbang: config.interactionsEnabled ? INTERACTION_MAX_USES : 0,
    tomato: config.interactionsEnabled ? INTERACTION_MAX_USES : 0,
    "fat-seal": config.interactionsEnabled ? INTERACTION_MAX_USES : 0,
    filter: config.interactionsEnabled ? INTERACTION_MAX_USES : 0,
  };
}

/** Default (empty) abilities state for a match. */
export function initialAbilitiesState(playerIds: string[], config: AuctionModeConfig): AuctionAbilitiesState {
  return {
    usesLeft: Object.fromEntries(playerIds.map((p) => [p, initialAbilityUses(config)])),
    bonusCash: Object.fromEntries(playerIds.map((p) => [p, 0])),
    steals: [],
  };
}

export function initialInteractionsState(): AuctionInteractionsState {
  return { uses: {}, active: [] };
}
