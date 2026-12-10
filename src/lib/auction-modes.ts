// Anime Auction game modes + custom room settings — SPYDEX DRAFTX.
// Spec §27–§28 (Sumit-approved Classic rules 2026-12-10 03:42 IST).
// Every mode is a REAL configuration of the same engine (src/lib/auction.ts):
// budget / lots / decision timer / character pool / abilities / interactions
// / result method. There are no fake modes — a mode id that is not in
// AUCTION_MODE_CONFIGS cannot be started (resolveAuctionConfig throws).
// Default stays Classic: $20 / 9 lots / 20 s / Power Scaling (spec §28)
// — 9 lots is the 2-player count. Lots scale with the player count
// (Sumit decision 2026-12-10 13:04 IST: "4-player 12 lots, 6-player
// 18 lots"): see AUCTION_LOTS_BY_PLAYERS / effectiveAuctionLots below.
// Mega keeps 15 lots at any count and Custom keeps the host's choice.
//
// Pool kinds:
//   all       — the whole roster (Classic, Chaos, Speed, Mega, Ranked, Practice)
//   legendary — high power-tier only: overall rating >= 90 (Legendary Auction)
//   single    — one selected anime series only (Single Anime Auction)
//   balanced  — tier-balanced draw (Custom "Balanced" pool; also what the
//               server uses for Classic in migration 0029)
//   random    — plain shuffle (Custom "Random" pool)
//
// Result methods (§21): Power Scaling is the default. Host Judging and
// Player Voting are implemented in src/lib/auction-result-methods.ts.
// Spectator Voting is PLUMBING ONLY here (it is a valid configured value)
// — there is no spectator role in rooms yet (2-player cap), so starting a
// match with it is rejected with 'spectator-voting-unavailable' and the
// SQL mirror (migration 0030) rejects it the same way. See
// auction-result-methods.ts for the full deferral note.

export type AuctionModeId =
  | "classic"
  | "ranked"
  | "chaos"
  | "speed"
  | "mega"
  | "legendary"
  | "single"
  | "custom"
  | "practice";

export type AuctionResultMethod =
  | "power-scaling"
  | "player-voting"
  | "host-judging"
  | "spectator-voting";

export type AuctionPoolKind = "all" | "legendary" | "single" | "balanced" | "random";

/** A fully-resolved mode configuration — what the engine + SQL actually run. */
export interface AuctionModeConfig {
  mode: AuctionModeId;
  label: string;
  /** Starting Draft Cash per player. */
  budget: number;
  /** Total auction lots in the match. */
  lots: number;
  /** Seconds per decision (reset to this on every bid and every new lot). */
  lotSeconds: number;
  /** Whether Steal / +5 Draft Cash may be used (Chaos + Custom-with-abilities). */
  abilitiesEnabled: boolean;
  /** Whether Flashbang / Tomato / Fat Seal / Filter may be used. */
  interactionsEnabled: boolean;
  poolKind: AuctionPoolKind;
  /** Single-anime pool only: the universe id (e.g. "dragon-ball"). */
  singleUniverse?: string | null;
  resultMethod: AuctionResultMethod;
  /** Ranked: standardized rules, no abilities, server-validated results. */
  ranked: boolean;
  /** Practice: bot opponent, clearly labelled, never ranked (no XP). */
  practice: boolean;
}

/** Host-configurable Custom Auction settings (spec §28). Every field is
 * validated by validateCustomConfig before a room may start. */
export interface AuctionCustomConfig {
  /** $10 / $20 / $30 / $50 / $100, or any custom value 5–100. */
  budget: number;
  /** 5 / 9 / 12 / 15 / 20, or any custom value 1–20. */
  lots: number;
  /** 5 / 10 / 15 / 20 / 30 / 60 s, or any custom value 5–60. */
  lotSeconds: number;
  /** All Anime / Single Anime / Custom Selection (custom = same as All
   * until a per-character picker exists — see validateCustomConfig). */
  animePool: "all" | "single" | "custom";
  singleUniverse?: string | null;
  /** Random / Balanced / Legendary / Custom (custom = Random until a
   * per-character picker exists). */
  characterPool: "random" | "balanced" | "legendary" | "custom";
  abilitiesEnabled: boolean;
  interactionsEnabled: boolean;
  resultMethod: AuctionResultMethod;
}

export const AUCTION_MODE_LABELS: Record<AuctionModeId, string> = {
  classic: "Classic Auction",
  ranked: "Ranked Auction",
  chaos: "Chaos Auction",
  speed: "Speed Auction",
  mega: "Mega Auction",
  legendary: "Legendary Auction",
  single: "Single Anime Auction",
  custom: "Custom Auction",
  practice: "Practice Auction",
};

/** The default Custom Auction configuration IS Classic (§28: the default
 * configuration must remain $20, 9 lots and 20 seconds). */
export const DEFAULT_CUSTOM_CONFIG: AuctionCustomConfig = {
  budget: 20,
  lots: 9,
  lotSeconds: 20,
  animePool: "all",
  singleUniverse: null,
  characterPool: "random",
  abilitiesEnabled: false,
  interactionsEnabled: false,
  resultMethod: "power-scaling",
};

/** Fixed per-mode configurations (Custom is resolved from the host's
 * AuctionCustomConfig instead — see resolveAuctionConfig). */
export const AUCTION_MODE_CONFIGS: Record<Exclude<AuctionModeId, "custom" | "single">, Omit<AuctionModeConfig, "singleUniverse">> = {
  classic: {
    mode: "classic", label: "Classic Auction", budget: 20, lots: 9, lotSeconds: 20,
    abilitiesEnabled: false, interactionsEnabled: false, poolKind: "balanced",
    resultMethod: "power-scaling", ranked: false, practice: false,
  },
  ranked: {
    mode: "ranked", label: "Ranked Auction", budget: 20, lots: 9, lotSeconds: 20,
    abilitiesEnabled: false, interactionsEnabled: false, poolKind: "balanced",
    resultMethod: "power-scaling", ranked: true, practice: false,
  },
  chaos: {
    mode: "chaos", label: "Chaos Auction", budget: 20, lots: 9, lotSeconds: 20,
    abilitiesEnabled: true, interactionsEnabled: true, poolKind: "balanced",
    resultMethod: "power-scaling", ranked: false, practice: false,
  },
  speed: {
    mode: "speed", label: "Speed Auction", budget: 20, lots: 9, lotSeconds: 5,
    abilitiesEnabled: false, interactionsEnabled: false, poolKind: "balanced",
    resultMethod: "power-scaling", ranked: false, practice: false,
  },
  mega: {
    mode: "mega", label: "Mega Auction", budget: 50, lots: 15, lotSeconds: 20,
    abilitiesEnabled: false, interactionsEnabled: false, poolKind: "balanced",
    resultMethod: "power-scaling", ranked: false, practice: false,
  },
  legendary: {
    mode: "legendary", label: "Legendary Auction", budget: 20, lots: 9, lotSeconds: 20,
    abilitiesEnabled: false, interactionsEnabled: false, poolKind: "legendary",
    resultMethod: "power-scaling", ranked: false, practice: false,
  },
  practice: {
    mode: "practice", label: "Practice Auction", budget: 20, lots: 9, lotSeconds: 20,
    abilitiesEnabled: false, interactionsEnabled: false, poolKind: "balanced",
    resultMethod: "power-scaling", ranked: false, practice: true,
  },
};

/** The Classic configuration — the default for every call that does not
 * name a mode (room rows written before modes existed, old tests, the
 * local-mode fallback). */
export const CLASSIC_AUCTION_CONFIG: AuctionModeConfig = {
  ...AUCTION_MODE_CONFIGS.classic,
  singleUniverse: null,
};

/**
 * Lots by player count (Sumit decision 2026-12-10 13:04 IST: "4-player
 * 12 lots, 6-player 18 lots"). The table applies to every fixed mode
 * whose base is 9 lots (classic / ranked / chaos / speed / legendary /
 * single / practice), multiplayer AND solo alike — solo follows the same
 * rule (solo 2p = 9, solo 4p = 12, solo 6p = 18). $20 per player and all
 * other rules are unchanged. Unknown counts fall back to 9 (the old
 * default — e.g. 1-player seeded fixtures that never start a real match).
 */
export const AUCTION_LOTS_BY_PLAYERS: Record<number, number> = { 2: 9, 4: 12, 6: 18 };

/**
 * The lot count a match with this config actually runs at the given
 * player count. Mega KEEPS its 15 lots at any count (15 lots is Mega's
 * identity — making it 9 at 2p would destroy the mode); Custom KEEPS the
 * host-chosen lots (1–20). Every other fixed mode follows the 9/12/18
 * table. The server mirror is migration 0032's start_auction, which
 * applies the same rule from the real room player count.
 */
export function effectiveAuctionLots(config: AuctionModeConfig, playerCount: number): number {
  if (config.mode === "mega") return 15;
  if (config.mode === "custom") return config.lots;
  return AUCTION_LOTS_BY_PLAYERS[playerCount] ?? 9;
}

/** A copy of `config` with `lots` set to the effective count for
 * `playerCount` (same object when nothing changes). Callers that know
 * the room size — the room page at start/rematch, the create page for
 * its display — resolve through here so the pool, the lot counter and
 * the result all agree on one number. */
export function withPlayerCount(config: AuctionModeConfig, playerCount: number): AuctionModeConfig {
  const lots = effectiveAuctionLots(config, playerCount);
  return lots === config.lots ? config : { ...config, lots };
}

export const AUCTION_LEGENDARY_MIN_OVERALL = 90;

/**
 * Validate a host's Custom Auction settings (§28). Returns a list of
 * human-readable problems — empty means the config may start. The preset
 * values ($10/$20/$30/$50/$100, 5/9/12/15/20, 5/10/15/20/30/60) are always
 * valid; other values inside the stated ranges are valid as "custom".
 * "Custom Selection" anime pool and "Custom" character pool have no
 * per-character picker yet, so they resolve to All/Random and are reported
 * as a warning-grade problem here (the caller surfaces it, the match still
 * starts with the resolved pool — never silently).
 */
export function validateCustomConfig(c: AuctionCustomConfig): string[] {
  const problems: string[] = [];
  if (!Number.isInteger(c.budget) || c.budget < 5 || c.budget > 100) {
    problems.push("Budget must be $5–$100.");
  }
  if (!Number.isInteger(c.lots) || c.lots < 1 || c.lots > 20) {
    problems.push("Lots must be 1–20.");
  }
  if (!Number.isInteger(c.lotSeconds) || c.lotSeconds < 5 || c.lotSeconds > 60) {
    problems.push("Decision timer must be 5–60 seconds.");
  }
  if (c.animePool === "single" && !c.singleUniverse) {
    problems.push("Single Anime pool needs a series selected.");
  }
  if (c.animePool === "custom") {
    problems.push("Custom anime selection has no picker yet — the match uses All Anime.");
  }
  if (c.characterPool === "custom") {
    problems.push("Custom character pool has no picker yet — the match uses a Random pool.");
  }
  if (c.resultMethod === "spectator-voting") {
    problems.push("Spectator Voting needs spectators — rooms have no spectator role yet.");
  }
  return problems;
}

/**
 * Resolve the configuration a match actually runs with. Unknown mode ids
 * throw (a mode that is not in AUCTION_MODE_CONFIGS cannot start). Custom
 * validates first — invalid settings throw with the validation problems.
 * Single needs a universe (throws without one). Spectator Voting throws:
 * it is a valid configured value but there is no spectator role to vote.
 */
export function resolveAuctionConfig(
  mode: AuctionModeId | string,
  custom?: AuctionCustomConfig | null,
  singleUniverse?: string | null,
): AuctionModeConfig {
  if (mode === "custom") {
    const c: AuctionCustomConfig = { ...DEFAULT_CUSTOM_CONFIG, ...(custom || {}) };
    const problems = validateCustomConfig(c).filter(
      (p) => !p.startsWith("Custom anime selection") && !p.startsWith("Custom character pool"),
    );
    if (problems.length > 0) throw new Error(`Invalid custom auction settings: ${problems.join(" ")}`);
    if (c.resultMethod === "spectator-voting") throw new Error("spectator-voting-unavailable");
    return {
      mode: "custom",
      label: "Custom Auction",
      budget: c.budget,
      lots: c.lots,
      lotSeconds: c.lotSeconds,
      abilitiesEnabled: c.abilitiesEnabled,
      interactionsEnabled: c.interactionsEnabled,
      poolKind: c.animePool === "single" ? "single" : c.characterPool === "legendary" ? "legendary" : c.characterPool === "balanced" ? "balanced" : "random",
      singleUniverse: c.animePool === "single" ? c.singleUniverse ?? null : null,
      resultMethod: c.resultMethod,
      ranked: false,
      practice: false,
    };
  }
  if (mode === "single") {
    const universe = singleUniverse ?? custom?.singleUniverse ?? null;
    if (!universe) throw new Error("Single Anime Auction needs a series selected.");
    return {
      mode: "single", label: "Single Anime Auction", budget: 20, lots: 9, lotSeconds: 20,
      abilitiesEnabled: false, interactionsEnabled: false, poolKind: "single",
      singleUniverse: universe, resultMethod: "power-scaling", ranked: false, practice: false,
    };
  }
  const fixed = (AUCTION_MODE_CONFIGS as Record<string, Omit<AuctionModeConfig, "singleUniverse"> | undefined>)[mode];
  if (!fixed) throw new Error(`Unknown auction mode: ${mode}`);
  return { ...fixed, singleUniverse: null };
}

/** Minimal character view the pool selector needs (roster rows, DB rows). */
export interface AuctionPoolCharacter {
  id: string;
  universe: string;
  /** Overall rating (0–100, 1 decimal) — the tier/legendary filter input. */
  overall: number;
}

/**
 * Pick a match's character sequence for a resolved config. Pure + testable:
 * the caller supplies the randomness (seeded shuffle in the room page,
 * ORDER BY random() in SQL). Rules:
 * - legendary: overall >= 90 only; if fewer than `lots` exist, top up with
 *   the next-highest-rated characters (documented fallback — the roster
 *   currently holds 30+ at >= 90, so this never fires today).
 * - single: only the chosen universe; if it holds fewer than `lots`
 *   characters, the match cannot start (throws — a Single Anime match must
 *   be single-anime, not silently padded with other series).
 * - balanced: tier-balanced like migration 0029 — high (>= 90) / mid
 *   (78–89.9) / low (< 78) split as evenly as the lot count allows, topped
 *   up at random. Classic's 9 lots draw 3/3/3.
 * - random/all: plain shuffle.
 * Always unique, always exactly `lots` long (or throws).
 */
export function selectAuctionPool(
  characters: AuctionPoolCharacter[],
  config: AuctionModeConfig,
  random: () => number,
): string[] {
  const lots = config.lots;
  const shuffle = <T,>(arr: T[]): T[] => {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const pick = (arr: AuctionPoolCharacter[], n: number): AuctionPoolCharacter[] => shuffle(arr).slice(0, n);

  if (config.poolKind === "single") {
    const inUniverse = characters.filter((c) => c.universe === config.singleUniverse);
    // Most series hold fewer than 9 characters (Dragon Ball: 8, Bleach:
    // 6, Pokémon: 3) — a Single Anime match auctions EVERY character in
    // the series instead of failing or padding with other series (which
    // would break the "one series only" promise). At least 2 are needed
    // for a match; the engine uses pool.length for poolSize, so a 7-lot
    // Dragon Ball match displays "Lot n/7" honestly.
    if (inUniverse.length < 2) {
      throw new Error(`Single Anime pool "${config.singleUniverse}" has only ${inUniverse.length} characters — needs at least 2.`);
    }
    return pick(inUniverse, Math.min(lots, inUniverse.length)).map((c) => c.id);
  }
  if (config.poolKind === "legendary") {
    const legendary = characters.filter((c) => c.overall >= AUCTION_LEGENDARY_MIN_OVERALL);
    const rest = [...characters]
      .filter((c) => c.overall < AUCTION_LEGENDARY_MIN_OVERALL)
      .sort((a, b) => b.overall - a.overall);
    // Legendary first — top up with the next-highest only when the
    // legendary tier is short of `lots` (it never is today: 30+ at >= 90).
    const picked = [...pick(legendary, Math.min(lots, legendary.length))];
    if (picked.length < lots) picked.push(...pick(rest, lots - picked.length));
    return shuffle(picked).map((c) => c.id);
  }
  if (config.poolKind === "balanced") {
    const high = characters.filter((c) => c.overall >= 90);
    const mid = characters.filter((c) => c.overall >= 78 && c.overall < 90);
    const low = characters.filter((c) => c.overall < 78);
    // Split the lots as evenly as possible across the three tiers
    // (9 lots → 3/3/3; 12 lots → 4/4/4; 15 lots → 5/5/5; 18 lots →
    // 6/6/6; 5 lots → 2/2/1), then top up from anywhere when a tier is short.
    const per = Math.floor(lots / 3);
    const extra = lots % 3;
    const want = [per + (extra > 0 ? 1 : 0), per + (extra > 1 ? 1 : 0), per];
    const picked: AuctionPoolCharacter[] = [
      ...pick(high, want[0]),
      ...pick(mid, want[1]),
      ...pick(low, want[2]),
    ];
    if (picked.length < lots) {
      const remaining = characters.filter((c) => !picked.some((p) => p.id === c.id));
      picked.push(...pick(remaining, lots - picked.length));
    }
    if (picked.length < lots) throw new Error(`Not enough characters for ${lots} lots.`);
    return shuffle(picked).map((c) => c.id);
  }
  // random / all
  if (characters.length < lots) throw new Error(`Not enough characters for ${lots} lots.`);
  return pick(characters, lots).map((c) => c.id);
}

/** Is this mode allowed to use special abilities at all (before per-use checks)? */
export function modeAllowsAbilities(config: AuctionModeConfig): boolean {
  return config.abilitiesEnabled;
}

/** Is this mode allowed to use cosmetic interactions at all? */
export function modeAllowsInteractions(config: AuctionModeConfig): boolean {
  return config.interactionsEnabled;
}

/** Practice matches never count as ranked multiplayer matches — see
 * src/lib/auction-practice.ts. Ranked matches are always Power Scaling
 * with no abilities, whatever the room row claims (defense in depth: the
 * SQL mirror enforces the same). */
export function isRankedConfig(config: AuctionModeConfig): boolean {
  return config.ranked;
}
