// Solo Role Draft — SPYDEX DRAFTX. Pure logic only (no browser APIs, no
// network, no Supabase) — unit-tested in scripts/test-role-draft.ts.
//
// A solo draft: pick a theme or an anime (or a mix), pick a draft style
// (Fair fight / Chaos) and a goal (High score / Beat the Boss), then draft
// one character per role across 6 roles, 3 options per role, no repeats.
//
// Tiers here are the Role Draft tiers (S 95+, A 92–94, B 90–91, C <90) —
// deliberately NOT the ratingTier() MYTHIC/LEGENDARY labels in rating.ts
// and NOT dailyTierLetter()'s S/A/B/C/D cutoffs. The helper lives here as
// roleDraftTier() (not a shared rarityOf in rating.ts) so the Collection
// builder can add its own rarity helper without a duplicate or a merge
// collision — this file is the only place Role Draft tiers are defined.
import { CHARACTERS, getCharacter, ratingOf, universeName, type Character } from "./data";
import { seededShuffle } from "./draft";
import { simulateBattle, type SimFighter, type SimResult } from "./simulator";

export type RoleDraftTier = "S" | "A" | "B" | "C";

export function roleDraftTier(rating: number): RoleDraftTier {
  if (rating >= 95) return "S";
  if (rating >= 92) return "A";
  if (rating >= 90) return "B";
  return "C";
}

export type RoleDraftStyle = "fair" | "chaos";
export type RoleDraftGoal = "high-score" | "beat-boss";

export interface RoleDraftRole { name: string; description: string; }

/** Role multipliers, in role order: role 1 counts x3, role 2 counts x2. */
export const ROLE_MULTIPLIERS = [3, 2, 1, 1, 1, 1] as const;
export const ROLE_DRAFT_ROLE_COUNT = 6;
export const ROLE_DRAFT_OPTIONS_PER_ROLE = 3;

export interface RoleDraftTheme {
  id: string;
  /** URL slug — ?theme=<slug> preselects this theme (e.g. "anti-heroes"). */
  slug: string;
  title: string;
  subtitle: string;
  /** Icon key — the page maps this to a lucide icon. */
  icon: string;
  /** Optional badge shown on the theme card (e.g. "Today's pick"). */
  badge?: string;
  /** Explicit membership by character id — never invented, see data.ts. */
  memberIds: string[];
  /** Exactly 6 roles; role 1 is the x3 slot, role 2 the x2 slot. */
  roles: RoleDraftRole[];
}

// ---------- Theme membership (exact lists, by character id) ----------

export const THEMES: RoleDraftTheme[] = [
  {
    id: "main-characters", slug: "main-characters", title: "Main Characters",
    subtitle: "Only the protagonists", icon: "star", badge: "Today's pick",
    // The heroes the story follows.
    memberIds: ["naruto-base", "goku-base", "luffy-base", "ichigo-bankai", "deku", "tanjiro", "yuji", "gon", "asta", "natsu", "denji", "edward-elric", "shinji-ikari", "eren-founding", "jinwoo", "light-yagami", "koro-sensei"],
    roles: [
      { name: "The Chosen One", description: "The story picks them." },
      { name: "The Rival", description: "Pushes the hero further." },
      { name: "The Best Friend", description: "Always at their side." },
      { name: "The Mentor", description: "The guide behind the legend." },
      { name: "The Wild Card", description: "Unpredictable, unstoppable." },
      { name: "The Heart", description: "Holds the team together." },
    ],
  },
  {
    id: "villains", slug: "villains", title: "Villains",
    subtitle: "Build the evil squad", icon: "skull",
    // The roster's antagonists — also the pool Beat the Boss draws from.
    memberIds: ["madara", "frieza", "aizen", "sukuna", "muzan", "shigaraki", "garou", "dio-brando", "griffith", "makima", "kaido", "light-yagami", "hisoka"],
    roles: [
      { name: "The Big Bad", description: "Everyone else must beat them." },
      { name: "The Mastermind", description: "The plan behind the chaos." },
      { name: "The Enforcer", description: "Raw power, no mercy." },
      { name: "The Trickster", description: "Wins before the fight starts." },
      { name: "The Fallen Hero", description: "Once good, now dangerous." },
      { name: "The Wild Card", description: "Chaos for chaos' sake." },
    ],
  },
  {
    id: "mentors", slug: "mentors", title: "Mentors",
    subtitle: "Senseis only", icon: "graduation-cap",
    // Teachers, captains and senseis.
    memberIds: ["kakashi", "jiraiya", "netero", "yami", "koro-sensei", "all-might", "roy-mustang"],
    roles: [
      { name: "The Grand Master", description: "The teacher of teachers." },
      { name: "The Sensei", description: "Trains the next generation." },
      { name: "The Strategist", description: "Wins the battle before it begins." },
      { name: "The Veteran", description: "A lifetime of battles." },
      { name: "The Unorthodox", description: "Teaches lessons no one else can." },
      { name: "The Protector", description: "Guards the students at any cost." },
    ],
  },
  {
    id: "dads", slug: "dads", title: "Dads",
    subtitle: "The best and the worst", icon: "shield",
    // Small by roster reality (3): Goku and Vegeta are fathers in-story;
    // Jiraiya is Naruto's godfather — a judgement call, not a literal dad.
    memberIds: ["goku-base", "vegeta-base", "jiraiya"],
    roles: [
      { name: "The Legend Dad", description: "The one the kids look up to." },
      { name: "The Rival Dad", description: "Always competing, even with family." },
      { name: "The Godfather", description: "Family by choice, not blood." },
      { name: "The Mentor Dad", description: "Teaches by example." },
      { name: "The Traveller", description: "Rarely home, always legendary." },
      { name: "The Protector", description: "Would do anything for family." },
    ],
  },
  {
    id: "moms", slug: "moms", title: "Moms",
    subtitle: "Moms, from super to scary", icon: "heart",
    // Small by roster reality (1): Sakura Haruno is the only literal
    // mother in the roster — no characters are invented to fill it out.
    memberIds: ["sakura-haruno"],
    roles: [
      { name: "The Matriarch", description: "The heart of the family." },
      { name: "The Healer", description: "Mends wounds, body and soul." },
      { name: "The Protector", description: "Fierce when family is threatened." },
      { name: "The Strategist", description: "Runs the household like a battlefield." },
      { name: "The Inspiration", description: "The reason the hero fights." },
      { name: "The Wild Card", description: "Never underestimate mom." },
    ],
  },
  {
    id: "rivals", slug: "rivals", title: "Rivals",
    subtitle: "Eternal rivals and frenemies", icon: "swords",
    // Rivals, sparring partners and friendly enemies.
    memberIds: ["vegeta-base", "sasuke-base", "bakugo", "killua", "zoro", "sanji", "yuno", "gray", "megumi"],
    roles: [
      { name: "The Eternal Rival", description: "Never lets the hero rest." },
      { name: "The Friendly Rival", description: "Competes, but has your back." },
      { name: "The Bitter Rival", description: "The grudge runs deep." },
      { name: "The Mirror", description: "Same power, opposite path." },
      { name: "The Underdog Rival", description: "Always chasing, never quitting." },
      { name: "The Respectful Rival", description: "Fights hard, honours the result." },
    ],
  },
  {
    id: "swordsmen", slug: "swordsmen", title: "Swordsmen",
    subtitle: "Blades only", icon: "sword",
    // Sword wielders — zanpakuto, requip blades, Dragonslayer and more.
    memberIds: ["zoro", "erza", "guts", "griffith", "casca", "byakuya", "kenpachi", "ichigo-bankai", "ichigo-final"],
    roles: [
      { name: "The Grandmaster Blade", description: "The sword itself is legend." },
      { name: "The Duelist", description: "One blade, one perfect cut." },
      { name: "The Berserker Blade", description: "Power over precision." },
      { name: "The Noble Blade", description: "Honour in every strike." },
      { name: "The Assassin Blade", description: "Strikes before you see it." },
      { name: "The Prodigy Blade", description: "Young, but already deadly." },
    ],
  },
  {
    id: "geniuses-strategists", slug: "geniuses-strategists", title: "Geniuses & strategists",
    subtitle: "The big brains", icon: "brain",
    // Masterminds, detectives and tacticians.
    memberIds: ["light-yagami", "l-lawliet", "kakashi", "aizen", "makima", "griffith", "itachi", "sasuke-rinnegan", "roy-mustang"],
    roles: [
      { name: "The Mastermind", description: "Ten moves ahead, always." },
      { name: "The Detective", description: "Sees through every lie." },
      { name: "The Tactician", description: "Turns any battlefield into a chessboard." },
      { name: "The Manipulator", description: "Everyone is a piece on the board." },
      { name: "The Prodigy", description: "Brilliant beyond their years." },
      { name: "The Wild Genius", description: "Insane plans that somehow work." },
    ],
  },
  {
    id: "anti-heroes", slug: "anti-heroes", title: "Anti-Heroes",
    subtitle: "Heroes with an edge", icon: "moon",
    // Heroes who break the rules, fight for revenge, or walk the dark side.
    memberIds: ["light-yagami", "sasuke-base", "vegeta-base", "bakugo", "garou", "kaneki", "guts", "denji", "hisoka", "itachi"],
    roles: [
      { name: "The Dark Knight", description: "Justice, on their own terms." },
      { name: "The Reluctant Hero", description: "Fights because no one else will." },
      { name: "The Avenger", description: "Driven by a past that won't let go." },
      { name: "The Lone Wolf", description: "Trusts no one, saves everyone." },
      { name: "The Monster With a Heart", description: "Terrifying, but not evil." },
      { name: "The Rule-Breaker", description: "The ends justify the means." },
    ],
  },
  {
    id: "siblings", slug: "siblings", title: "Siblings",
    subtitle: "Brothers and sisters", icon: "users",
    // Brothers and sisters — blood, bond and rivalry.
    memberIds: ["sasuke-base", "sasuke-rinnegan", "itachi", "edward-elric", "alphonse-elric", "tanjiro", "nezuko", "killua", "ace", "luffy-base"],
    roles: [
      { name: "The Elder", description: "Carries the family's burden." },
      { name: "The Younger", description: "Refuses to be left behind." },
      { name: "The Prodigy Sibling", description: "Talent the family can't ignore." },
      { name: "The Protector", description: "Family first, always." },
      { name: "The Rival Sibling", description: "Love, expressed as competition." },
      { name: "The Lost One", description: "The bond that survived everything." },
    ],
  },
];

/** Default 6 roles for anime / mix picks (no theme). */
export const DEFAULT_ROLES: RoleDraftRole[] = [
  { name: "The Captain", description: "Leads the team into battle." },
  { name: "The Ace", description: "The strongest card in the hand." },
  { name: "The Strategist", description: "Wins the fight before it starts." },
  { name: "The Powerhouse", description: "Raw strength, no subtlety." },
  { name: "The Wild Card", description: "Unpredictable, unstoppable." },
  { name: "The Heart", description: "Holds the team together." },
];

export function themeBySlug(slug: string): RoleDraftTheme | undefined {
  return THEMES.find((t) => t.slug === slug);
}
export function themeById(id: string): RoleDraftTheme | undefined {
  return THEMES.find((t) => t.id === id);
}

/** Theme members, resolved from data.ts in listed order, deduped.
 * Unknown ids are dropped (defensive — every listed id exists today). */
export function themeMembers(theme: RoleDraftTheme): Character[] {
  const seen = new Set<string>();
  const out: Character[] = [];
  for (const id of theme.memberIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const c = getCharacter(id);
    if (c) out.push(c);
  }
  return out;
}

/** The Villains membership list — Beat the Boss draws the boss from it. */
export const VILLAIN_IDS: ReadonlySet<string> = new Set(
  (THEMES.find((t) => t.id === "villains")?.memberIds ?? []),
);

// ---------- Selection & pool ----------

export type RoleDraftSelection =
  | { kind: "theme"; themeId: string }
  | { kind: "anime"; universeIds: string[] }; // [] = All anime (full roster)

export function poolForSelection(sel: RoleDraftSelection): Character[] {
  if (sel.kind === "theme") {
    const theme = themeById(sel.themeId);
    return theme ? themeMembers(theme) : [];
  }
  if (sel.universeIds.length === 0) return [...CHARACTERS];
  const ids = new Set(sel.universeIds);
  return CHARACTERS.filter((c) => ids.has(c.universe));
}

export function rolesForSelection(sel: RoleDraftSelection): RoleDraftRole[] {
  if (sel.kind === "theme") {
    const theme = themeById(sel.themeId);
    if (theme) return theme.roles;
  }
  return DEFAULT_ROLES;
}

export function selectionLabel(sel: RoleDraftSelection): string {
  if (sel.kind === "theme") return themeById(sel.themeId)?.title ?? "Theme";
  if (sel.universeIds.length === 0) return "All anime";
  return sel.universeIds.map((id) => universeName(id)).join(" + ");
}

// ---------- Boss rule ----------

/** Beat the Boss: the boss is the highest-rated character in the pool that
 * is in the Villains membership list; if the pool has no villain, the
 * highest-rated character in the pool. Undefined for an empty pool. */
export function bossForPool(pool: Character[]): Character | undefined {
  if (pool.length === 0) return undefined;
  const villains = pool.filter((c) => VILLAIN_IDS.has(c.id));
  const candidates = villains.length > 0 ? villains : pool;
  return [...candidates].sort((a, b) => ratingOf(b) - ratingOf(a))[0];
}

// ---------- Draft engine ----------

/** Weighted tier draw favouring mid-tiers: C 15% / B 40% / A 30% / S 15%.
 * Deterministic per seed — a shuffled weighted bag via seededShuffle. */
const TIER_BAG: RoleDraftTier[] = [
  "C", "C", "C",
  "B", "B", "B", "B", "B", "B", "B", "B",
  "A", "A", "A", "A", "A", "A",
  "S", "S", "S",
];

export function pickWeightedTier(seed: string): RoleDraftTier {
  return seededShuffle(TIER_BAG, seed)[0];
}

export interface RoleDraftOfferCard {
  character: Character;
  tier: RoleDraftTier;
  /** True when the card came from outside the picked pool (multiverse fill)
   * — the UI labels these honestly instead of pretending they are in-theme. */
  isFill: boolean;
}

export interface RoleDraftOffer {
  roleIndex: number;
  role: RoleDraftRole;
  multiplier: number;
  /** The tier this round drew (Fair fight) — null for Chaos. */
  tier: RoleDraftTier | null;
  options: RoleDraftOfferCard[];
}

export interface BuildOffersInput {
  pool: Character[];
  style: RoleDraftStyle;
  seed: string;
  roles: RoleDraftRole[];
  /** Character ids excluded from every offer (the boss "sits out"). */
  excludeIds?: string[];
}

/** Build the 6 role offers (3 options each, no repeats within a draft).
 * Fair fight: each role's options share one weighted-random tier; if the
 * pool runs short for that tier, same-tier characters from the full roster
 * fill the remaining slots (labelled isFill). Chaos: 3 random unused
 * characters from the pool, any tier, with any-tier roster fill.
 * Thin pools (Dads 3, Moms 1) are handled by fill — never by inventing
 * characters. Last resort (only when a tier is exhausted roster-wide —
 * S and B hold 6 characters each): any-tier roster fill, still labelled. */
export function buildRoleDraftOffers(input: BuildOffersInput): RoleDraftOffer[] {
  const used = new Set<string>(input.excludeIds ?? []);
  const roles = input.roles.slice(0, ROLE_DRAFT_ROLE_COUNT);
  const offers: RoleDraftOffer[] = [];
  for (let roleIndex = 0; roleIndex < roles.length; roleIndex++) {
    const options: RoleDraftOfferCard[] = [];
    const take = (chars: Character[], tierOf: (c: Character) => RoleDraftTier, fill: boolean) => {
      for (const c of chars) {
        if (options.length >= ROLE_DRAFT_OPTIONS_PER_ROLE) break;
        if (used.has(c.id)) continue;
        options.push({ character: c, tier: tierOf(c), isFill: fill });
        used.add(c.id);
      }
    };
    let roundTier: RoleDraftTier | null = null;
    if (input.style === "fair") {
      roundTier = pickWeightedTier(`${input.seed}-tier-${roleIndex}`);
      const tier = roundTier;
      take(
        seededShuffle(input.pool.filter((c) => roleDraftTier(ratingOf(c)) === tier), `${input.seed}-pool-${roleIndex}`),
        () => tier, false,
      );
      if (options.length < ROLE_DRAFT_OPTIONS_PER_ROLE) {
        take(
          seededShuffle(CHARACTERS.filter((c) => roleDraftTier(ratingOf(c)) === tier), `${input.seed}-fill-${roleIndex}`),
          () => tier, true,
        );
      }
      if (options.length < ROLE_DRAFT_OPTIONS_PER_ROLE) {
        // Tier exhausted roster-wide (S/B hold 6 each) — any-tier fill.
        take(
          seededShuffle(CHARACTERS, `${input.seed}-any-${roleIndex}`),
          (c) => roleDraftTier(ratingOf(c)), true,
        );
      }
    } else {
      take(
        seededShuffle(input.pool, `${input.seed}-pool-${roleIndex}`),
        (c) => roleDraftTier(ratingOf(c)), false,
      );
      if (options.length < ROLE_DRAFT_OPTIONS_PER_ROLE) {
        take(
          seededShuffle(CHARACTERS, `${input.seed}-fill-${roleIndex}`),
          (c) => roleDraftTier(ratingOf(c)), true,
        );
      }
    }
    offers.push({
      roleIndex,
      role: roles[roleIndex],
      multiplier: ROLE_MULTIPLIERS[roleIndex] ?? 1,
      tier: roundTier,
      options,
    });
  }
  return offers;
}

// ---------- Scoring & boss battle ----------

/** High-score: sum of ratings with role 1 x3 and role 2 x2. Rounded to 1dp. */
export function roleDraftScore(team: Character[]): number {
  const total = team.reduce((s, c, i) => s + ratingOf(c) * (ROLE_MULTIPLIERS[i] ?? 1), 0);
  return Math.round(total * 10) / 10;
}

function toFighter(c: Character): SimFighter {
  return { id: c.id, name: c.name, universe: c.universe, stats: c.stats, abilities: c.abilities };
}

/** Beat the Boss: the drafted team vs the boss alone, via the shared
 * seeded simulator. Team A is the player; the seed derives from the draft. */
export function bossBattle(team: Character[], boss: Character, seed: string): SimResult {
  return simulateBattle(team.map(toFighter), [toFighter(boss)], seed);
}

// ---------- Solo Role Draft XP ----------
//
// SOLO ROLE DRAFT XP RULE (one award per draft, idempotent by draft id):
//   - Completing a Solo Role Draft = +25 XP (either goal).
//   - Beat the Boss goal AND winning the boss battle = +50 extra
//     (total +75 for that draft).
//   - High-score goal = +25 flat for completing (no bonus — there is no
//     opponent to beat).
// Guests earn no saved XP (same rule as every other mode): the client must
// never award/record XP for a guest, and the server RPC rejects guests.
// The draft id is client-generated at draft start (e.g. `rd-<uuid>`); the
// same id is the idempotency key in both modes — localStorage in local mode
// (store.ts) and the role_draft_attempts PK (user_id, draft_id) in
// Supabase mode (migration 0016, award_role_draft_xp RPC).

export const ROLE_DRAFT_COMPLETE_XP = 25;
export const ROLE_DRAFT_BOSS_WIN_BONUS_XP = 50;

export function roleDraftXpFor(goal: RoleDraftGoal, bossWon: boolean): number {
  if (goal === "beat-boss" && bossWon) return ROLE_DRAFT_COMPLETE_XP + ROLE_DRAFT_BOSS_WIN_BONUS_XP;
  return ROLE_DRAFT_COMPLETE_XP;
}

export interface RoleDraftAttempt {
  draftId: string;
  userId: string;
  xp: number;
  won: boolean;
  score: number;
  at: string; // ISO timestamp
}

/** Pure idempotent award: returns the attempts list unchanged when this
 * draft id was already awarded to this user, otherwise appends the award
 * and reports the XP granted. Both modes use this same rule. */
export function applyRoleDraftAward(
  attempts: RoleDraftAttempt[],
  attempt: RoleDraftAttempt,
): { attempts: RoleDraftAttempt[]; awardedXp: number } {
  if (attempts.some((a) => a.userId === attempt.userId && a.draftId === attempt.draftId)) {
    return { attempts, awardedXp: 0 };
  }
  return { attempts: [...attempts, attempt], awardedXp: attempt.xp };
}
