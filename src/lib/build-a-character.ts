// Build a Character — SPYDEX DRAFTX 14 Games, Phase 1, Mode 3.
// Pure logic only (no browser APIs, no network, no Supabase) — unit-tested
// in scripts/test-14g-build-a-character.ts.
//
// Rules (exact, from docs/14-games-master-prompt.md + docs/14-games-phase1-plan.md):
//   - Players 2-6 (1 player = solo, no voting). Starting budget $15.
//   - Four trait categories, in order: Strength, Speed, Intelligence,
//     Durability. Each offers FIVE choices priced $5, $4, $3, $2, $1.
//     One choice per category. Total spend must never exceed the budget
//     (a pick that would exceed it is rejected).
//   - All players build SIMULTANEOUSLY within a build timer (base 120s,
//     speed multiplier); expiry = auto-complete with the cheapest
//     remaining legal options. Then voting: one vote per player, never
//     for self; winner = most votes, tie -> highest final build score,
//     further tie -> earliest build completion. A player who did not
//     finish building cannot vote and cannot win.
//
// TRAIT-OPTION DERIVATION (real roster data only):
//   Each option = a real character's real value in that category's
//   dimension (Strength -> attack, Speed -> speed, Intelligence ->
//   intelligence, Durability -> durability), labelled with the source
//   character's name and value. Price tiers come from the value's
//   PERCENTILE within the real roster, computed at runtime from
//   CHARACTERS — never hardcoded per character:
//     $5 = top decile (>= 95th percentile), $4 = >= 80th, $3 = >= 60th,
//     $2 = >= 40th, $1 = below 40th.
//   Percentile here = fraction of roster values strictly below this
//   value, over (n - 1) — so the roster maximum scores 1.0 and the
//   minimum scores 0. Each category offers 5 DISTINCT source characters
//   (a character has exactly one value per dimension, so it lands in
//   exactly one price bucket per category — distinctness is structural).
//   The SAME character MAY source options in different categories
//   (e.g. Saitama can be the $5 Strength AND the $5 Durability source);
//   scenarios may forbid that reuse, but the base game allows it.
import { CHARACTERS, getCharacter, ratingOf, type Character } from "./data";
import { overallRating, teamSynergy } from "./rating";
import { seededShuffle } from "./draft";
import { VILLAIN_IDS } from "./role-draft";
// Shared design-system timers (src/lib/game-ui-tokens.ts): the build
// timer uses the same speed multipliers + formatter as every other
// Phase 1 mode — Fast 0.67x, Normal 1x, Relaxed 1.5x, Chill 2x.
import { SPEED_MULTIPLIERS, speedSeconds } from "./game-ui-tokens";
export { SPEED_MULTIPLIERS };

export type BuildCategoryId = "strength" | "speed" | "intelligence" | "durability";
export const BUILD_CATEGORIES: BuildCategoryId[] = ["strength", "speed", "intelligence", "durability"];

export const BUILD_BASE_BUDGET = 15;
export const BUILD_TIMER_BASE_SEC = 120;
export type BuildSpeed = "fast" | "normal" | "relaxed" | "chill";
/** Speed multipliers on the 120s base timer — the shared tokens'
 * SPEED_MULTIPLIERS (Fast 0.67x, Normal 1x, Relaxed 1.5x, Chill 2x). */
export const BUILD_SPEED_MULTIPLIERS: Record<BuildSpeed, number> = SPEED_MULTIPLIERS;
export const BUILD_SPEED_LABELS: Record<BuildSpeed, string> = {
  fast: "Fast",
  normal: "Normal",
  relaxed: "Relaxed (1.5×)",
  chill: "Chill (2×)",
};
export function buildDurationSec(speed: BuildSpeed): number {
  return speedSeconds(BUILD_TIMER_BASE_SEC, speed);
}

export const BUILD_MIN_PLAYERS = 2;
export const BUILD_MAX_PLAYERS = 6;

/** The dimension of the real roster each category reads. */
export const CATEGORY_DIMENSION: Record<BuildCategoryId, "attack" | "speed" | "durability" | "intelligence"> = {
  strength: "attack",
  speed: "speed",
  intelligence: "intelligence",
  durability: "durability",
};
export const CATEGORY_LABEL: Record<BuildCategoryId, string> = {
  strength: "Strength",
  speed: "Speed",
  intelligence: "Intelligence",
  durability: "Durability",
};
/** Stat label shown next to the source value (e.g. "Saitama (ATK 100)"). */
export const CATEGORY_STAT_LABEL: Record<BuildCategoryId, string> = {
  strength: "ATK",
  speed: "SPD",
  intelligence: "INT",
  durability: "DUR",
};
/** Tier names per price, shared across categories (the reference panel
 * shows Ultra/Super/Great/Strong/Basic Strength). */
export const PRICE_TIER_NAMES: Record<number, string> = {
  5: "Ultra",
  4: "Super",
  3: "Great",
  2: "Strong",
  1: "Basic",
};

export interface TraitOption {
  category: BuildCategoryId;
  price: number; // 1..5
  tierName: string; // e.g. "Ultra Strength"
  sourceId: string;
  sourceName: string;
  sourceUniverse: string;
  value: number; // the source character's real stat in this dimension
}

// ---------- Percentile pricing (computed from the real roster) ----------

export function valuePercentile(dimension: keyof Character["stats"], value: number): number {
  // ?? 0 is a type-level guard only: defense/hax are optional on Stats
  // (§18), so stats[dimension] is number | undefined; the six core stats
  // this is called with are always present.
  const values = CHARACTERS.map((c) => c.stats[dimension] ?? 0).sort((a, b) => a - b);
  if (values.length < 2) return 0;
  const below = values.filter((v) => v < value).length;
  return below / (values.length - 1);
}

/** Price tier from a value's roster percentile: $5 >= 95th, $4 >= 80th,
 * $3 >= 60th, $2 >= 40th, $1 below 40th. */
export function priceTierForValue(dimension: keyof Character["stats"], value: number): number {
  const p = valuePercentile(dimension, value);
  if (p >= 0.95) return 5;
  if (p >= 0.8) return 4;
  if (p >= 0.6) return 3;
  if (p >= 0.4) return 2;
  return 1;
}

/**
 * The five options for one category: exactly one per price tier, drawn
 * deterministically from the tier's roster bucket with the room seed, so
 * every player in a room sees the SAME five options (fair simultaneous
 * build). Distinct sources within the category are structural — each
 * character sits in exactly one bucket per dimension.
 */
export function buildCategoryOptions(seed: string, category: BuildCategoryId): TraitOption[] {
  const dim = CATEGORY_DIMENSION[category];
  const options: TraitOption[] = [];
  for (const price of [5, 4, 3, 2, 1]) {
    const bucket = CHARACTERS.filter((c) => priceTierForValue(dim, c.stats[dim]) === price);
    const shuffled = seededShuffle(bucket, `${seed}-${category}-${price}`);
    const source = shuffled[0];
    if (!source) continue; // cannot happen on the real roster (every bucket is non-empty) — defensive only
    options.push({
      category,
      price,
      tierName: `${PRICE_TIER_NAMES[price]} ${CATEGORY_LABEL[category]}`,
      sourceId: source.id,
      sourceName: source.name,
      sourceUniverse: source.universe,
      value: source.stats[dim],
    });
  }
  return options;
}

export type BuildOptions = Record<BuildCategoryId, TraitOption[]>;
export function buildAllOptions(seed: string): BuildOptions {
  return {
    strength: buildCategoryOptions(seed, "strength"),
    speed: buildCategoryOptions(seed, "speed"),
    intelligence: buildCategoryOptions(seed, "intelligence"),
    durability: buildCategoryOptions(seed, "durability"),
  };
}

// ---------- Scenarios (all 8 — each a config, not a separate screen) ----------
// Every scenario has a DISTINCT enforced restriction AND a DISTINCT
// scoring tweak (one explicit multiplier or budget change, applied in
// computeBuildScore and tested). Restrictions are enforced by
// validatePick / validateBuild — never decorative.

export interface BuildScenario {
  id: string;
  name: string;
  objective: string;
  restrictionText: string;
  scoringText: string;
  /** Starting budget for this scenario ($15 unless stated otherwise). */
  budget: number;
  /** No source character may have an overall rating above this. */
  maxSourceOverall?: number;
  /** The finished build must include at least one villain source
   * (VILLAIN_IDS from role-draft.ts — the roster's antagonists). */
  requireVillain?: boolean;
  /** The 4 sources must all be different characters (base game allows
   * the same character to source options in different categories). */
  requireDistinctSources?: boolean;
  /** The 4 sources must come from 4 different universes. */
  requireDistinctUniverses?: boolean;
  /** The finished build must include at least one $1 pick. */
  requireCheapPick?: boolean;
  /** The Durability pick must cost at least this much. */
  minDurabilityPrice?: number;
  /** Every chosen trait value must be at least this. */
  minTraitValue?: number;
  /** Speed's weight in overall power doubles (0.15 -> 0.30). */
  speedDouble?: boolean;
  /** Durability's weight in overall power doubles (0.15 -> 0.30). */
  durabilityDouble?: boolean;
  /** Multiplier applied to overall power in the final score. */
  overallMultiplier?: number;
  /** Multiplier applied to synergy in the final score. */
  synergyMultiplier?: number;
}

export const BUILD_SCENARIOS: BuildScenario[] = [
  {
    id: "build-your-army",
    name: "Build Your Army",
    objective: "Assemble the strongest all-round army — four different legends, one unstoppable force.",
    restrictionText: "All 4 sources must be different characters (no reusing one legend across categories).",
    scoringText: "Synergy ×1.5 — an army that fights as one hits harder.",
    budget: 15,
    requireDistinctSources: true,
    synergyMultiplier: 1.5,
  },
  {
    id: "take-out-your-best-friend",
    name: "Take Out Your Best Friend",
    objective: "Beat your best friend's build — no superstar sources allowed.",
    restrictionText: "No source character above 90 overall rating.",
    scoringText: "Overall power ×1.1 — underdogs punch above their weight.",
    budget: 15,
    maxSourceOverall: 90,
    overallMultiplier: 1.1,
  },
  {
    id: "the-heist",
    name: "The Heist",
    objective: "Pull off the perfect heist on a tight budget — get in fast, get out faster.",
    restrictionText: "Budget $12, not $15 — and the build must include at least one $1 pick (the inside man).",
    scoringText: "Speed counts double in overall power.",
    budget: 12,
    requireCheapPick: true,
    speedDouble: true,
  },
  {
    id: "plan-the-perfect-date",
    name: "Plan the Perfect Date",
    objective: "Chemistry is everything — bring four legends together for one perfect evening.",
    restrictionText: "All 4 sources must come from 4 different universes.",
    scoringText: "Synergy ×2 — chemistry matters twice as much on a date.",
    budget: 15,
    requireDistinctUniverses: true,
    synergyMultiplier: 2,
  },
  {
    id: "break-out-of-prison",
    name: "Break Out of Prison",
    objective: "Break out — you need a build tough enough to smash through the walls.",
    restrictionText: "Your Durability pick must cost $4 or $5.",
    scoringText: "Durability counts double in overall power.",
    budget: 15,
    minDurabilityPrice: 4,
    durabilityDouble: true,
  },
  {
    id: "open-a-ramen-shop",
    name: "Open a Ramen Shop",
    objective: "Run a ramen shop on a shoestring — every dollar counts, and the kitchen crew must click.",
    restrictionText: "Budget $10, not $15.",
    scoringText: "Synergy ×1.25 — teamwork keeps the kitchen alive.",
    budget: 10,
    synergyMultiplier: 1.25,
  },
  {
    id: "kaiju-attack",
    name: "Kaiju Attack",
    objective: "A kaiju is attacking the city — build the hero (and the villain) who can stop it.",
    restrictionText: "The build must include a villain source.",
    scoringText: "Overall power ×1.15 — desperation brings out hidden strength.",
    budget: 15,
    requireVillain: true,
    overallMultiplier: 1.15,
  },
  {
    id: "the-road-trip",
    name: "The Road Trip",
    objective: "Hit the road with a balanced crew — no weak links on a long trip.",
    restrictionText: "Every chosen trait value must be 70 or higher.",
    scoringText: "Overall power ×1.05 — a balanced crew travels better.",
    budget: 15,
    minTraitValue: 70,
    overallMultiplier: 1.05,
  },
];

export function scenarioById(id: string): BuildScenario {
  return BUILD_SCENARIOS.find((s) => s.id === id) ?? BUILD_SCENARIOS[0];
}

// ---------- Picks, budget & scenario enforcement ----------

export type BuildPicks = Partial<Record<BuildCategoryId, TraitOption>>;

export function spentForPicks(picks: BuildPicks): number {
  return BUILD_CATEGORIES.reduce((s, c) => s + (picks[c]?.price ?? 0), 0);
}
export function remainingBudget(picks: BuildPicks, scenario: BuildScenario): number {
  return scenario.budget - spentForPicks(picks);
}
export function isBuildComplete(picks: BuildPicks): boolean {
  return BUILD_CATEGORIES.every((c) => picks[c] !== undefined);
}

export type BuildPickError =
  | "already-picked-category"
  | "over-budget"
  | "source-overall-too-high"
  | "durability-too-cheap"
  | "source-reused"
  | "universe-reused"
  | "trait-value-too-low"
  | "would-break-scenario"
  | null;

/**
 * Validate ONE pick against the current partial build and the scenario.
 * Per-pick rejections (budget, overall cap, durability floor, distinct
 * source/universe, minimum trait value) fire immediately. Final-build
 * requirements (villain, cheap pick) are checked when this pick would
 * COMPLETE the build — an illegal finishing pick is rejected, so a
 * player can never submit a build that breaks the scenario.
 */
export function validatePick(
  picks: BuildPicks,
  category: BuildCategoryId,
  option: TraitOption,
  scenario: BuildScenario,
): BuildPickError {
  if (picks[category]) return "already-picked-category";
  if (spentForPicks(picks) + option.price > scenario.budget) return "over-budget";
  const source = getCharacter(option.sourceId);
  if (source && scenario.maxSourceOverall !== undefined && ratingOf(source) > scenario.maxSourceOverall) {
    return "source-overall-too-high";
  }
  if (category === "durability" && scenario.minDurabilityPrice !== undefined && option.price < scenario.minDurabilityPrice) {
    return "durability-too-cheap";
  }
  if (scenario.requireDistinctSources) {
    const used = BUILD_CATEGORIES.map((c) => picks[c]?.sourceId).filter(Boolean);
    if (used.includes(option.sourceId)) return "source-reused";
  }
  if (scenario.requireDistinctUniverses && source) {
    const used = BUILD_CATEGORIES.map((c) => picks[c]).filter(Boolean).map((o) => getCharacter(o!.sourceId)?.universe);
    if (used.includes(source.universe)) return "universe-reused";
  }
  if (scenario.minTraitValue !== undefined && option.value < scenario.minTraitValue) {
    return "trait-value-too-low";
  }
  // Finishing pick: the completed build must satisfy the scenario.
  const next: BuildPicks = { ...picks, [category]: option };
  if (isBuildComplete(next) && validateBuild(next, scenario) !== null) return "would-break-scenario";
  return null;
}

/** Validate a COMPLETE build against the scenario's final requirements.
 * Returns the broken rule, or null when the build is legal. */
export function validateBuild(picks: BuildPicks, scenario: BuildScenario): BuildPickError {
  if (!isBuildComplete(picks)) return "would-break-scenario";
  if (scenario.requireVillain) {
    const hasVillain = BUILD_CATEGORIES.some((c) => VILLAIN_IDS.has(picks[c]!.sourceId));
    if (!hasVillain) return "would-break-scenario";
  }
  if (scenario.requireCheapPick) {
    const hasCheap = BUILD_CATEGORIES.some((c) => picks[c]!.price === 1);
    if (!hasCheap) return "would-break-scenario";
  }
  return null;
}

/**
 * Timer expiry: auto-complete with the CHEAPEST remaining legal options.
 * A plain cheapest-first pass can strand a scenario: e.g. in Kaiju
 * Attack the cheapest option in every category may be a non-villain,
 * leaving the last category with no legal finishing pick. So the
 * completion is a search over the (5^4 = 625) option combinations:
 * the cheapest LEGAL complete build that keeps the player's existing
 * picks where possible wins. Existing picks are preserved whenever any
 * legal completion keeps them; only if no such completion exists are
 * they replaced (and then by the cheapest legal build overall). If no
 * legal combination exists at all, the partial build is returned
 * unchanged and stays incomplete (the player then cannot vote or win)
 * — with the real roster this never happens, and the rule tests prove
 * a legal completion exists for every scenario.
 */
export function autoCompleteBuild(
  picks: BuildPicks,
  options: BuildOptions,
  scenario: BuildScenario,
): BuildPicks {
  const combos: BuildPicks[] = [];
  for (const s of options.strength)
    for (const sp of options.speed)
      for (const i of options.intelligence)
        for (const d of options.durability) {
          const combo: BuildPicks = { strength: s, speed: sp, intelligence: i, durability: d };
          // Legal = every pick passes validatePick in category order
          // (budget, caps, floors, distinctness) and the finished build
          // satisfies the scenario's final requirements.
          let legal = true;
          const acc: BuildPicks = {};
          for (const c of BUILD_CATEGORIES) {
            if (validatePick(acc, c, combo[c]!, scenario) !== null) { legal = false; break; }
            acc[c] = combo[c];
          }
          if (legal && validateBuild(combo, scenario) === null) combos.push(combo);
        }
  if (combos.length === 0) return { ...picks };
  const kept = (combo: BuildPicks) =>
    BUILD_CATEGORIES.filter((c) => picks[c] && combo[c]?.sourceId === picks[c]!.sourceId && combo[c]?.price === picks[c]!.price).length;
  combos.sort((a, b) => kept(b) - kept(a) || spentForPicks(a) - spentForPicks(b));
  return { ...combos[0] };
}

// ---------- Scoring ----------

/** The keyword set teamSynergy() in rating.ts scores on — reused here
 * (rating.ts does not export the list, so it is repeated verbatim and
 * documented as the same set). */
export const SYNERGY_KEYWORDS = ["heal", "barrier", "support", "energy", "speed", "regen"];

/**
 * Ability keywords shared by at least TWO of the four source characters
 * (searched across their ability lists, lowercased). Empty = no shared
 * keywords. This is stricter than teamSynergy's count (which credits a
 * keyword appearing even once) — sharing needs two voices.
 */
export function sharedAbilityKeywords(sources: Character[]): string[] {
  const perChar = sources.map((c) => c.abilities.join(" ").toLowerCase());
  return SYNERGY_KEYWORDS.filter((k) => perChar.filter((text) => text.includes(k)).length >= 2);
}

export interface BuildScore {
  values: Record<BuildCategoryId, number>;
  overall: number;
  synergy: number;
  /** The lowest chosen trait's named weakness: the source character's
   * weaknesses[0], shown verbatim. */
  weakness: string;
  weaknessTrait: BuildCategoryId;
  weaknessSource: string;
  sharedKeywords: string[];
  finalScore: number;
  spent: number;
}

/**
 * Overall power = weighted mean of the 4 chosen trait values using the
 * rating weights renormalised over the 4 traits (attack .25, speed .15,
 * durability .15, intelligence .10 -> divide by .65), rounded to 1dp.
 * Scenario weight tweaks (speed/durability double) change the weights
 * BEFORE renormalising. Synergy = teamSynergy() over the 4 source
 * characters' universes + ability lists (0-10). Final build score =
 * min(100, overall x overallMultiplier + synergy x synergyMultiplier),
 * rounded to 1dp.
 */
export function computeBuildScore(picks: BuildPicks, scenario: BuildScenario): BuildScore | null {
  if (!isBuildComplete(picks)) return null;
  const values = {
    strength: picks.strength!.value,
    speed: picks.speed!.value,
    intelligence: picks.intelligence!.value,
    durability: picks.durability!.value,
  };
  const weights: Record<BuildCategoryId, number> = {
    strength: 0.25,
    speed: scenario.speedDouble ? 0.3 : 0.15,
    intelligence: 0.1,
    durability: scenario.durabilityDouble ? 0.3 : 0.15,
  };
  const weightSum = BUILD_CATEGORIES.reduce((s, c) => s + weights[c], 0);
  const overall = Math.round((BUILD_CATEGORIES.reduce((s, c) => s + weights[c] * values[c], 0) / weightSum) * 10) / 10;
  const sources = BUILD_CATEGORIES.map((c) => getCharacter(picks[c]!.sourceId)!).filter(Boolean);
  const synergy = teamSynergy(
    sources.map((c) => c.universe),
    sources.map((c) => c.abilities),
  );
  const lowestTrait = BUILD_CATEGORIES.reduce((worst, c) => (values[c] < values[worst] ? c : worst), BUILD_CATEGORIES[0]);
  const weaknessSource = getCharacter(picks[lowestTrait]!.sourceId)!;
  const finalScore = Math.min(
    100,
    Math.round((overall * (scenario.overallMultiplier ?? 1) + synergy * (scenario.synergyMultiplier ?? 1)) * 10) / 10,
  );
  return {
    values,
    overall,
    synergy,
    weakness: weaknessSource.weaknesses[0] ?? "None listed",
    weaknessTrait: lowestTrait,
    weaknessSource: weaknessSource.name,
    sharedKeywords: sharedAbilityKeywords(sources),
    finalScore,
    spent: spentForPicks(picks),
  };
}

// ---------- Voting & winner ----------

export interface CompletedBuild {
  playerId: string;
  playerName: string;
  picks: BuildPicks;
  score: BuildScore;
  /** ISO timestamp of when the build was completed — the final tie-break. */
  completedAt: string;
}

export interface BuildVote {
  voterId: string;
  choicePlayerId: string;
  at: string; // ISO timestamp
}

export type BuildVoteError = "not-finished" | "no-self-vote" | "already-voted" | "choice-not-finished" | null;

/**
 * Voting rules: the voter must have finished building, the choice must
 * be a finished build, never yourself, one vote per player.
 */
export function validateBuildVote(
  votes: BuildVote[],
  voterId: string,
  choicePlayerId: string,
  builds: CompletedBuild[],
): BuildVoteError {
  if (!builds.some((b) => b.playerId === voterId)) return "not-finished";
  if (voterId === choicePlayerId) return "no-self-vote";
  if (votes.some((v) => v.voterId === voterId)) return "already-voted";
  if (!builds.some((b) => b.playerId === choicePlayerId)) return "choice-not-finished";
  return null;
}

export function tallyBuildVotes(votes: BuildVote[]): Map<string, number> {
  const tally = new Map<string, number>();
  for (const v of votes) tally.set(v.choicePlayerId, (tally.get(v.choicePlayerId) ?? 0) + 1);
  return tally;
}

/**
 * Winner = most votes; tie -> highest final build score; further tie ->
 * earliest build completion. Unfinished builders are never in `builds`,
 * so they can neither vote nor win. Null when nobody voted.
 */
export function determineBuildWinner(
  builds: CompletedBuild[],
  votes: BuildVote[],
): { winner: CompletedBuild; votes: number } | null {
  if (votes.length === 0) return null;
  const tally = tallyBuildVotes(votes);
  const ranked = builds
    .map((b) => ({ build: b, votes: tally.get(b.playerId) ?? 0 }))
    .sort((a, b) =>
      b.votes - a.votes ||
      b.build.score.finalScore - a.build.score.finalScore ||
      a.build.completedAt.localeCompare(b.build.completedAt),
    );
  const top = ranked[0];
  if (!top || top.votes === 0) return null;
  return { winner: top.build, votes: top.votes };
}

/** Overall rating of a source character — used by the UI for the
 * scenario restriction hints (e.g. "above 90 overall"). Re-exported
 * from rating.ts via data.ts so the page imports one module. */
export function sourceOverall(option: TraitOption): number {
  const c = getCharacter(option.sourceId);
  return c ? overallRating(c.stats) : 0;
}
