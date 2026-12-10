// Mystery Auction engine — SPYDEX DRAFTX, 14-games Phase 1, Mode 2.
// Pure functions: local mode and unit tests share them. In Supabase mode
// the SQL RPCs (migration 0025) enforce the SAME rules server-side — the
// database is the source of truth there, this file is the local mirror.
//
// This is a SEPARATE mode from the Character Auction in src/lib/auction.ts
// (2 players, $20 fixed, $1 lots, 10 lots, OPEN names, 5-char teams).
// auction.ts is UNTOUCHABLE — nothing here changes its rules, and this
// file does not import it. The shapes it proved (auctionSecondsLeft /
// serverClockOffsetMs) are reused by re-export, not re-derived.
//
// How a game works (spec: docs/14-games-master-prompt.md, Mode 2):
//   - 2–8 players, each with a FIXED starting balance of $20 virtual.
//     Each team = 4 characters. Each character slot costs a MINIMUM of $5,
//     so the minimum bid on any lot is $5.
//   - Pool: 4 x players + 4 spare lots (2p -> 12 lots, 8p -> 36), drawn
//     from ONE hidden Secret Theme pool (a THEMES entry from role-draft.ts
//     or a single universe). All lots share the theme.
//   - Lots run one at a time, 20s base (speed multiplier applies); a bid
//     in the last 5s extends the lot by 5s (anti-snipe, same as auction.ts).
//   - Lots are shown by CLUE, never by name/portrait (silhouette + "???"
//     card). Clue modes (host picks one): Open (real name shown — the only
//     mode that names the character), Troll (technically-true-but-misleading
//     descriptions), Mixed (per lot, one type chosen at random: stats /
//     canon group / two traits / story clue).
//   - Secret Theme: each player may submit ONE theme guess per game
//     (typed input, normalised lowercase/trim/strip punctuation, matched
//     against the theme title + defined aliases). A correct guess pays
//     +$3 immediately (usable in later lots). The theme is revealed to
//     everyone at the end.
//   - Unsold lots: a lot with no bids goes unsold. The auction ends when
//     the pool is exhausted OR every player has 4 characters. A player may
//     finish with fewer than 4 (their team is what they won).
//   - Result: simultaneous dramatic reveal of all characters; per player:
//     characters, money spent, remaining budget, team strength, theme
//     bonus (+$3 if guessed), winner. Team strength = sum of overall
//     ratings of won characters. Winner = highest team strength; tie ->
//     higher remaining budget; further tie -> earliest final-lot win.
//   - After the auction, teams may battle with the existing simulator
//     where it fits cleanly (see mysteryAuctionTeams / canBattleAfter);
//     otherwise the result screen stands alone with an honest note —
//     a battle is never faked.
//
// Budget-protection rule (the rule that makes $5-minimum slots work):
// a bid is rejected when, after paying it, the player could no longer
// afford $5 for each remaining empty slot. A bid that would strand the
// player is rejected, so a team can never be left unfinishable by its
// own bidding.
//
// Tie-breaking: bids must STRICTLY exceed the current high, so two bids
// of the same amount can never both be valid. Arrival order is the
// tie-break — in the SQL RPC the row lock makes that ordering atomic
// (same proven rule as auction.ts).
//
// POOL-SIZE LIMIT (honest limitation, documented, not silently worked
// around): the pool is 4 x players + 4 DISTINCT characters from the theme
// pool. Some themes are small (Moms: 1 member, Dads: 3, Mentors: 7) and
// no single theme or universe holds 36 distinct characters, so for thin
// themes / large player counts the pool is the whole theme pool
// (min(4p+4, theme size)). The setup screen shows the real lot count for
// the chosen theme so the host picks knowingly, and the result screen
// states honestly when a player finished with fewer than 4 characters.
// Characters are never invented and never repeated to pad a pool.

import { CHARACTERS, getCharacter, ratingOf, universeName, type Character } from "./data";
import { seededShuffle } from "./draft";
import { themeById, themeMembers, type RoleDraftTheme } from "./role-draft";
import { speedSeconds } from "./game-ui-tokens";
import { auctionSecondsLeft, serverClockOffsetMs } from "./auction";
import { simulateBattle, type SimFighter, type SimResult } from "./simulator";

// Re-exported (not re-derived) from the proven auction engine.
export { auctionSecondsLeft, serverClockOffsetMs };

/** Fixed starting balance — every Mystery Auction player gets $20. */
export const MYSTERY_BALANCE = 20;
/** Team size — every player aims for 4 characters. */
export const MYSTERY_TEAM_SIZE = 4;
/** Minimum cost of a character slot — the minimum bid on any lot. */
export const MYSTERY_MIN_SLOT = 5;
/** Minimum raise over the current high bid. */
export const MYSTERY_MIN_INCREMENT = 1;
export const MYSTERY_MIN_PLAYERS = 2;
export const MYSTERY_MAX_PLAYERS = 8;
/** Spare lots beyond 4 x players. */
export const MYSTERY_SPARE_LOTS = 4;
/** Base lot time in seconds (before the speed multiplier). */
export const MYSTERY_LOT_SECONDS = 20;
export const MYSTERY_SNIPE_WINDOW_SECONDS = 5;
export const MYSTERY_SNIPE_EXTENSION_SECONDS = 5;
/** Theme-guess bonus, paid immediately on a correct guess. */
export const MYSTERY_THEME_BONUS = 3;

/** Game speeds (spec): Fast / Normal / Relaxed (1.5x) / Chill (2x) —
 * multipliers on the 20s base lot timer, from the shared design tokens
 * (src/lib/game-ui-tokens.ts — SPEED_MULTIPLIERS): Fast is 0.67x (14s),
 * Normal 1x (20s), Relaxed 1.5x (30s), Chill 2x (40s). */
export type MysterySpeed = "fast" | "normal" | "relaxed" | "chill";
export const MYSTERY_SPEEDS: { id: MysterySpeed; label: string; multiplier: number; seconds: number }[] = [
  { id: "fast", label: "Fast", multiplier: 0.67, seconds: 14 },
  { id: "normal", label: "Normal", multiplier: 1, seconds: 20 },
  { id: "relaxed", label: "Relaxed · 1.5×", multiplier: 1.5, seconds: 30 },
  { id: "chill", label: "Chill · 2×", multiplier: 2, seconds: 40 },
];
export function lotSecondsForSpeed(speed: MysterySpeed): number {
  return speedSeconds(MYSTERY_LOT_SECONDS, speed);
}
export function speedLabel(speed: MysterySpeed): string {
  return MYSTERY_SPEEDS.find((s) => s.id === speed)?.label ?? "Normal";
}

export type MysteryClueMode = "open" | "troll" | "mixed";
export const MYSTERY_CLUE_MODES: { id: MysteryClueMode; label: string; blurb: string }[] = [
  { id: "open", label: "Open Mode", blurb: "Real names shown — the only mode that names the character." },
  { id: "troll", label: "Troll Mode", blurb: "Technically true, but misleading. Trust nothing at face value." },
  { id: "mixed", label: "Mixed Clues", blurb: "Every lot gets one random clue: stats, canon group, traits or story." },
];

// ---------- Secret Theme ----------

/** The pool is drawn from ONE hidden theme: a THEMES entry from
 * role-draft.ts, or a single universe. */
export type MysteryThemeSource =
  | { kind: "theme"; themeId: string }
  | { kind: "universe"; universeId: string };

export function themeSourceLabel(source: MysteryThemeSource): string {
  if (source.kind === "theme") return themeById(source.themeId)?.title ?? "Theme";
  return universeName(source.universeId);
}

/** Members of the theme pool, in listed order, deduped. Unknown ids are
 * dropped (defensive — every listed id exists today). */
export function themeSourceMembers(source: MysteryThemeSource): Character[] {
  if (source.kind === "theme") {
    const theme = themeById(source.themeId);
    return theme ? themeMembers(theme) : [];
  }
  return CHARACTERS.filter((c) => c.universe === source.universeId);
}

/** Theme-guess aliases: the title plus obvious spellings, matched after
 * normalisation. Deliberately conservative — a guess only counts when it
 * names the theme, never on a vague word. */
const THEME_ALIASES: Record<string, string[]> = {
  "main-characters": ["main characters", "protagonists", "heroes", "mains", "main character"],
  villains: ["villain", "villains", "bad guys", "antagonists", "antagonist"],
  mentors: ["mentor", "mentors", "sensei", "senseis", "teachers", "teacher"],
  dads: ["dad", "dads", "father", "fathers"],
  moms: ["mom", "moms", "mother", "mothers"],
  rivals: ["rival", "rivals"],
  swordsmen: ["swordsman", "swordsmen", "sword", "swords", "blade", "blades"],
  "geniuses-strategists": ["genius", "geniuses", "strategist", "strategists", "geniuses and strategists", "smart", "brain"],
  "anti-heroes": ["anti-hero", "anti-heroes", "antihero", "antiheroes"],
  siblings: ["sibling", "siblings", "brother", "brothers", "sister", "sisters"],
};

/** All accepted answers for a theme source: title + slug/id + aliases
 * (universes: name + id). Returned raw; callers normalise before compare. */
export function themeSourceAliases(source: MysteryThemeSource): string[] {
  if (source.kind === "theme") {
    const theme: RoleDraftTheme | undefined = themeById(source.themeId);
    if (!theme) return [];
    return [theme.title, theme.slug, ...(THEME_ALIASES[theme.id] ?? [])];
  }
  return [universeName(source.universeId), source.universeId];
}

/** Normalise a theme guess: lowercase, trim, strip punctuation, collapse
 * whitespace. "  Villains!! " -> "villains". */
export function normaliseThemeGuess(guess: string): string {
  return guess.toLowerCase().trim().replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
}

/** True when the normalised guess equals any normalised alias. */
export function isCorrectThemeGuess(source: MysteryThemeSource, guess: string): boolean {
  const g = normaliseThemeGuess(guess);
  if (!g) return false;
  return themeSourceAliases(source).some((a) => normaliseThemeGuess(a) === g);
}

// ---------- Pool ----------

/** Pool size for a player count: 4 x players + 4 spare lots. */
export function poolSizeForPlayers(playerCount: number): number {
  return MYSTERY_TEAM_SIZE * playerCount + MYSTERY_SPARE_LOTS;
}

/** Build the pool: a seeded shuffle of the theme members, capped at
 * 4p+4 (see the POOL-SIZE LIMIT note at the top of this file). */
export function buildMysteryPool(source: MysteryThemeSource, playerCount: number, seed: string): string[] {
  const members = themeSourceMembers(source);
  const shuffled = seededShuffle(members, `${seed}-pool`);
  return shuffled.slice(0, Math.min(poolSizeForPlayers(playerCount), shuffled.length)).map((c) => c.id);
}

// ---------- Clues (all derived from real data.ts fields) ----------

export type MysteryClueType = "open" | "stats" | "group" | "traits" | "story" | "troll";

/** Curated CLUE_GROUPS: well-established canon groups ONLY. A character
 * with no entry here NEVER receives the canon-group clue type — Mixed
 * Clues picks only from the types available for that character. Never
 * invent a group: if a character's affiliation is debatable, they are
 * left out of this map entirely. */
export const CLUE_GROUPS: Record<string, string> = {
  // Naruto — Team 7, the Sannin, Akatsuki.
  "naruto-base": "Team 7", "naruto-kcm": "Team 7",
  "sasuke-base": "Team 7", "sasuke-rinnegan": "Team 7",
  kakashi: "Team 7", "sakura-haruno": "Team 7",
  jiraiya: "The Legendary Sannin",
  itachi: "Akatsuki", madara: "Akatsuki",
  // Dragon Ball — Z Fighters, Frieza Force.
  "goku-base": "Z Fighters", "goku-ui": "Z Fighters",
  "vegeta-base": "Z Fighters", "vegeta-ue": "Z Fighters",
  // Frieza is deliberately NOT in this map: his group ("Frieza Force")
  // contains his own name, so a group clue would name the character.
  // One Piece — the crews.
  "luffy-base": "Straw Hat Pirates", "luffy-gear5": "Straw Hat Pirates",
  zoro: "Straw Hat Pirates", sanji: "Straw Hat Pirates",
  ace: "Whitebeard Pirates", shanks: "Red Hair Pirates", kaido: "Beast Pirates",
  // Bleach — Gotei 13 captains (Aizen is a former captain).
  byakuya: "Gotei 13", kenpachi: "Gotei 13", aizen: "Gotei 13",
  // Jujutsu Kaisen — Tokyo Jujutsu High.
  gojo: "Tokyo Jujutsu High", yuji: "Tokyo Jujutsu High", megumi: "Tokyo Jujutsu High",
  // Demon Slayer — the Corps.
  tanjiro: "Demon Slayer Corps", nezuko: "Demon Slayer Corps", rengoku: "Demon Slayer Corps",
  // Attack on Titan — the Survey Corps.
  "eren-founding": "Survey Corps", levi: "Survey Corps", mikasa: "Survey Corps",
  // One Punch Man — the Hero Association.
  saitama: "Hero Association", genos: "Hero Association",
  // My Hero Academia — U.A. High, League of Villains.
  deku: "U.A. High School", bakugo: "U.A. High School", "all-might": "U.A. High School",
  shigaraki: "League of Villains",
  // Hunter x Hunter — Hunter Association, Phantom Troupe.
  gon: "Hunter Association", killua: "Hunter Association", netero: "Hunter Association",
  hisoka: "Phantom Troupe",
  // Black Clover — the Magic Knight squads.
  asta: "Black Bulls", yami: "Black Bulls", yuno: "Golden Dawn",
  // Chainsaw Man — Public Safety Devil Hunters.
  denji: "Public Safety Devil Hunters", makima: "Public Safety Devil Hunters", power: "Public Safety Devil Hunters",
  // Tokyo Ghoul — Anteiku.
  kaneki: "Anteiku", touka: "Anteiku",
  // Fairy Tail — the guild.
  natsu: "Fairy Tail", erza: "Fairy Tail", gray: "Fairy Tail",
  // Fullmetal Alchemist — State Alchemists.
  "edward-elric": "State Alchemists", "alphonse-elric": "State Alchemists", "roy-mustang": "State Alchemists",
  // Evangelion — NERV.
  "shinji-ikari": "NERV", "asuka-langley": "NERV", "rei-ayanami": "NERV",
  // Assassination Classroom — Class 3-E.
  "koro-sensei": "Class 3-E", "karma-akabane": "Class 3-E", "nagisa-shiota": "Class 3-E",
  // Berserk — the Band of the Hawk.
  guts: "Band of the Hawk", griffith: "Band of the Hawk", casca: "Band of the Hawk",
  // JoJo — Stardust Crusaders, Passione.
  "jotaro-kujo": "Stardust Crusaders", "giorno-giovanna": "Passione",
};

/** Clue types available for one character in Mixed mode. Stats, traits
 * and story are always available; the canon-group type only when the
 * character is in CLUE_GROUPS. */
export function clueTypesAvailableFor(c: Character): Exclude<MysteryClueType, "open" | "troll">[] {
  const types: Exclude<MysteryClueType, "open" | "troll">[] = ["stats", "traits", "story"];
  if (CLUE_GROUPS[c.id]) types.push("group");
  return types;
}

const STAT_LABELS: { key: keyof Character["stats"]; short: string; label: string }[] = [
  { key: "attack", short: "ATK", label: "Attack" },
  { key: "speed", short: "SPD", label: "Speed" },
  { key: "durability", short: "DUR", label: "Durability" },
  { key: "abilities", short: "ABL", label: "Abilities" },
  { key: "intelligence", short: "INT", label: "Intelligence" },
  { key: "experience", short: "EXP", label: "Experience" },
];

/** The character's lowest stat (first in fixed order on a tie), with its
 * label and real value. Troll Mode's "Lowest stat" clue comes from here. */
export function lowestStatOf(c: Character): { key: string; short: string; label: string; value: number } {
  let lowest = STAT_LABELS[0];
  for (const s of STAT_LABELS) {
    // ?? 0 is a type-level guard only: defense/hax are optional on Stats
    // (§18), so stats[key] is number | undefined; the six labels here are
    // always present.
    if ((c.stats[s.key] ?? 0) < (c.stats[lowest.key] ?? 0)) lowest = s;
  }
  return { key: lowest.key, short: lowest.short, label: lowest.label, value: c.stats[lowest.key] ?? 0 };
}

/** Mask the character's own name inside a text (case-sensitive, word
 * boundaries, longest match first) so a story clue never names its own
 * character. Name parts shorter than 3 characters are skipped ("L" would
 * match stray letters). Only the name is masked — other names in the text
 * stay, they are story facts, not a reveal. */
export function maskCharacterName(text: string, c: Character): string {
  const parts = [c.name, ...c.name.split(/\s+/)].filter((p) => p.length >= 3);
  parts.sort((a, b) => b.length - a.length);
  let out = text;
  for (const part of parts) {
    const escaped = part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(`\\b${escaped}\\b`, "g"), "this character");
  }
  return out;
}

/** The story clue: the character's description first sentence verbatim,
 * with the character's own name masked as "this character". Descriptions
 * in data.ts are single sentences, so this is the whole description. */
export function storyClueFor(c: Character): string {
  const first = c.description.split(/(?<=\.)\s/)[0].trim();
  return maskCharacterName(first, c);
}

/** Build one clue for a character under a clue mode. `seed` makes Mixed /
 * Troll picks deterministic per lot (the same lot always shows the same
 * clue). Every clue is derived from real data.ts fields — see the per-type
 * notes. Open mode is the ONLY mode whose clue names the character. */
export function clueFor(c: Character, mode: MysteryClueMode, seed: string): { type: MysteryClueType; text: string } {
  if (mode === "open") {
    return { type: "open", text: `${c.name} — ${c.form} · ${universeName(c.universe)}` };
  }
  if (mode === "troll") {
    // Troll Mode: true statements drawn from the character's weaknesses[]
    // and lowest stat, framed to mislead. Both options are literally true
    // of the character — see the troll-truthfulness tests.
    const options: { type: "troll"; text: string }[] = [];
    const weakness = seededShuffle([...c.weaknesses], `${seed}-troll-w`)[0];
    if (weakness) options.push({ type: "troll", text: `Known weakness: ${weakness}` });
    const lowest = lowestStatOf(c);
    options.push({ type: "troll", text: `Lowest stat: ${lowest.label} ${lowest.value}` });
    return seededShuffle(options, `${seed}-troll`)[0];
  }
  // Mixed: one type chosen at random from the types available for THIS
  // character (a character with no canon group never gets a group clue).
  const available = clueTypesAvailableFor(c);
  const type = seededShuffle(available, `${seed}-mixed`)[0];
  if (type === "group") return { type, text: `Affiliation: ${CLUE_GROUPS[c.id]}` };
  if (type === "traits") {
    // First two strengths verbatim (characters with a single recorded
    // strength show that one trait — never invented filler).
    return { type, text: `Known for: ${c.strengths.slice(0, 2).join(" · ")}` };
  }
  if (type === "story") return { type, text: storyClueFor(c) };
  return {
    type: "stats",
    text: `ATK ${c.stats.attack} · SPD ${c.stats.speed} · DUR ${c.stats.durability} · Overall ${ratingOf(c)}`,
  };
}

// ---------- State ----------

export interface MysteryPlayer { id: string; name: string; avatarColor: string; }
export interface MysteryBid { playerId: string; amount: number; at: number; }
export interface MysteryLot {
  /** SECRET — the hidden character. Never rendered before the reveal;
   * publicLotView() strips it (see below). */
  characterId: string;
  clueType: MysteryClueType;
  clueText: string;
  status: "open" | "sold" | "unsold";
  endsAt: number; // ms epoch when the current lot closes
  highBid: MysteryBid | null;
  bids: MysteryBid[]; // bids on this lot, in arrival order (live feed)
  winnerId: string | null;
  amount: number | null;
}
export interface MysteryThemeGuess { guess: string; correct: boolean; at: number; }

export interface MysteryAuctionState {
  code: string;
  hostId: string;
  players: MysteryPlayer[];
  clueMode: MysteryClueMode;
  theme: MysteryThemeSource;
  speed: MysterySpeed;
  seed: string;
  status: "lobby" | "running" | "done";
  lots: MysteryLot[];
  lotIndex: number; // current lot index into lots
  balances: Record<string, number>;
  wins: Record<string, string[]>; // playerId -> won character ids
  lastWinAt: Record<string, number>; // playerId -> ms epoch of their latest win (tie-break)
  guesses: Record<string, MysteryThemeGuess>; // one guess per player, ever
  themeBonus: Record<string, number>; // 0 or MYSTERY_THEME_BONUS
  createdAt: number;
  startedAt: number | null;
}

/** The public view of one lot: everything the UI may render BEFORE the
 * reveal. characterId is exposed ONLY as revealedCharacterId once the lot
 * is closed (sold/unsold) — an open lot reveals nothing — EXCEPT in Open
 * Mode, where the character is public by design (the only mode that names
 * the character). */
export interface PublicMysteryLot {
  clueType: MysteryClueType;
  clueText: string;
  status: "open" | "sold" | "unsold";
  endsAt: number;
  highBid: MysteryBid | null;
  bids: MysteryBid[];
  winnerId: string | null;
  amount: number | null;
  revealedCharacterId: string | null;
}
export function publicLotView(lot: MysteryLot, isOpenMode = false): PublicMysteryLot {
  return {
    clueType: lot.clueType,
    clueText: lot.clueText,
    status: lot.status,
    endsAt: lot.endsAt,
    highBid: lot.highBid,
    bids: lot.bids,
    winnerId: lot.winnerId,
    amount: lot.amount,
    revealedCharacterId: lot.status === "open" ? (isOpenMode ? lot.characterId : null) : lot.characterId,
  };
}

/** The public view of the whole game: lots stripped of secrets, and the
 * theme label hidden ("???") until the game is done. The serialised public
 * state contains no hidden character id and no theme answer. */
export function publicStateView(a: MysteryAuctionState): {
  code: string; hostId: string; players: MysteryPlayer[]; clueMode: MysteryClueMode;
  themeLabel: string | null; speed: MysterySpeed; status: "lobby" | "running" | "done";
  lots: PublicMysteryLot[]; lotIndex: number; balances: Record<string, number>;
  wins: Record<string, number>; guesses: Record<string, { correct: boolean }>;
  themeBonus: Record<string, number>;
} {
  return {
    code: a.code,
    hostId: a.hostId,
    players: a.players,
    clueMode: a.clueMode,
    themeLabel: a.status === "done" ? themeSourceLabel(a.theme) : null,
    speed: a.speed,
    status: a.status,
    lots: a.lots.map((l) => publicLotView(l, a.clueMode === "open")),
    lotIndex: a.lotIndex,
    balances: { ...a.balances },
    wins: Object.fromEntries(Object.entries(a.wins).map(([p, w]) => [p, w.length])),
    guesses: Object.fromEntries(Object.entries(a.guesses).map(([p, g]) => [p, { correct: g.correct }])),
    themeBonus: { ...a.themeBonus },
  };
}

// ---------- Setup / lobby ----------

export function createMysteryGame(input: {
  code: string; host: MysteryPlayer; clueMode: MysteryClueMode;
  theme: MysteryThemeSource; speed: MysterySpeed; seed?: string; now?: number;
}): MysteryAuctionState {
  const now = input.now ?? Date.now();
  return {
    code: input.code,
    hostId: input.host.id,
    players: [input.host],
    clueMode: input.clueMode,
    theme: input.theme,
    speed: input.speed,
    seed: input.seed ?? `${input.code}-${now}`,
    status: "lobby",
    lots: [],
    lotIndex: 0,
    balances: { [input.host.id]: MYSTERY_BALANCE },
    wins: { [input.host.id]: [] },
    lastWinAt: {},
    guesses: {},
    themeBonus: { [input.host.id]: 0 },
    createdAt: now,
    startedAt: null,
  };
}

export type AddPlayerError = "game-started" | "room-full" | "already-in-room" | null;

/** Add a player to a lobby (local pass-and-play join). Rejected once the
 * game has started or the room is full (8). */
export function addMysteryPlayer(a: MysteryAuctionState, player: MysteryPlayer): MysteryAuctionState | { error: AddPlayerError } {
  if (a.status !== "lobby") return { error: "game-started" };
  if (a.players.length >= MYSTERY_MAX_PLAYERS) return { error: "room-full" };
  if (a.players.some((p) => p.id === player.id)) return { error: "already-in-room" };
  return {
    ...a,
    players: [...a.players, player],
    balances: { ...a.balances, [player.id]: MYSTERY_BALANCE },
    wins: { ...a.wins, [player.id]: [] },
    themeBonus: { ...a.themeBonus, [player.id]: 0 },
  };
}

export type StartError = "already-started" | "need-two-players" | "empty-pool" | null;

/** Start the auction: build the pool from the hidden theme, deal one clue
 * per lot, open lot 0. */
export function startMysteryAuction(a: MysteryAuctionState, now: number): MysteryAuctionState | { error: StartError } {
  if (a.status !== "lobby") return { error: "already-started" };
  if (a.players.length < MYSTERY_MIN_PLAYERS) return { error: "need-two-players" };
  const pool = buildMysteryPool(a.theme, a.players.length, a.seed);
  if (pool.length === 0) return { error: "empty-pool" };
  const lots: MysteryLot[] = pool.map((characterId, i) => {
    const c = getCharacter(characterId)!;
    const clue = clueFor(c, a.clueMode, `${a.seed}-lot-${i}`);
    return {
      characterId,
      clueType: clue.type,
      clueText: clue.text,
      status: "open" as const,
      endsAt: i === 0 ? now + lotSecondsForSpeed(a.speed) * 1000 : 0,
      highBid: null,
      bids: [],
      winnerId: null,
      amount: null,
    };
  });
  return { ...a, status: "running", lots, lotIndex: 0, startedAt: now };
}

// ---------- Bidding ----------

export function isMysteryDone(a: MysteryAuctionState): boolean { return a.status === "done"; }
export function mysteryBalanceOf(a: MysteryAuctionState, playerId: string): number { return a.balances[playerId] ?? 0; }
export function mysteryWinsOf(a: MysteryAuctionState, playerId: string): string[] { return a.wins[playerId] || []; }
export function currentLot(a: MysteryAuctionState): MysteryLot | null {
  return a.status === "running" ? a.lots[a.lotIndex] ?? null : null;
}
/** Empty character slots a player still has (4 - wins). */
export function slotsLeftFor(a: MysteryAuctionState, playerId: string): number {
  return Math.max(0, MYSTERY_TEAM_SIZE - mysteryWinsOf(a, playerId).length);
}
/** Lowest legal bid right now: $5 (no bids yet) or high + $1. */
export function mysteryMinBid(a: MysteryAuctionState): number {
  const lot = currentLot(a);
  if (!lot) return 0;
  return lot.highBid ? lot.highBid.amount + MYSTERY_MIN_INCREMENT : MYSTERY_MIN_SLOT;
}
/** Money a player has spent on won lots (sum of winning amounts). */
export function mysterySpentFor(a: MysteryAuctionState, playerId: string): number {
  return a.lots.filter((l) => l.winnerId === playerId).reduce((s, l) => s + (l.amount ?? 0), 0);
}
/** Team strength = sum of overall ratings of won characters, 1dp. */
export function mysteryTeamStrength(characterIds: string[]): number {
  const total = characterIds.reduce((s, id) => s + (ratingOf(getCharacter(id)!) ?? 0), 0);
  return Math.round(total * 10) / 10;
}

export type MysteryBidError =
  | "auction-done"
  | "not-a-player"
  | "lot-closed"
  | "team-full"
  | "already-highest"
  | "too-low"
  | "insufficient-balance"
  | "would-strand"
  | "invalid-lot"
  | null;

export function validateMysteryBid(a: MysteryAuctionState, playerId: string, amount: number, now: number): MysteryBidError {
  if (a.status !== "running") return "auction-done";
  if (!a.players.some((p) => p.id === playerId)) return "not-a-player";
  const lot = currentLot(a);
  if (!lot) return "invalid-lot";
  if (now >= lot.endsAt) return "lot-closed";
  if (mysteryWinsOf(a, playerId).length >= MYSTERY_TEAM_SIZE) return "team-full";
  if (lot.highBid?.playerId === playerId) return "already-highest";
  const min = mysteryMinBid(a);
  if (!Number.isInteger(amount) || amount < min) return "too-low";
  if (amount > mysteryBalanceOf(a, playerId)) return "insufficient-balance";
  // Budget protection: after this bid, the player must still be able to
  // afford $5 for every remaining empty slot (a bid that would strand the
  // player is rejected). Wins after this lot = wins + 1.
  const remainingAfter = mysteryBalanceOf(a, playerId) - amount;
  const emptyAfter = MYSTERY_TEAM_SIZE - (mysteryWinsOf(a, playerId).length + 1);
  if (remainingAfter < MYSTERY_MIN_SLOT * emptyAfter) return "would-strand";
  return null;
}

/** Record a bid. Anti-snipe: a bid inside the last 5s extends the lot
 * by 5s (same proven rule as auction.ts). */
export function placeMysteryBid(a: MysteryAuctionState, playerId: string, amount: number, now: number): MysteryAuctionState | { error: MysteryBidError } {
  const err = validateMysteryBid(a, playerId, amount, now);
  if (err) return { error: err };
  const lot = currentLot(a)!;
  const bid: MysteryBid = { playerId, amount, at: now };
  const inSnipeWindow = lot.endsAt - now <= MYSTERY_SNIPE_WINDOW_SECONDS * 1000;
  const lots = a.lots.map((l, i) =>
    i === a.lotIndex
      ? { ...l, highBid: bid, bids: [...l.bids, bid], endsAt: inSnipeWindow ? now + MYSTERY_SNIPE_EXTENSION_SECONDS * 1000 : l.endsAt }
      : l,
  );
  return { ...a, lots };
}

// ---------- Theme guesses ----------

export type ThemeGuessError = "auction-done" | "not-a-player" | "already-guessed" | "empty-guess" | null;

export function validateThemeGuess(a: MysteryAuctionState, playerId: string, guess: string): ThemeGuessError {
  if (a.status === "done") return "auction-done";
  if (!a.players.some((p) => p.id === playerId)) return "not-a-player";
  if (a.guesses[playerId]) return "already-guessed";
  if (!normaliseThemeGuess(guess)) return "empty-guess";
  return null;
}

/** Submit the player's ONE theme guess. A correct guess pays +$3
 * immediately (added to the balance, usable in later lots) and is
 * recorded as the theme bonus for the result screen. */
export function submitThemeGuess(
  a: MysteryAuctionState, playerId: string, guess: string, now: number,
): MysteryAuctionState | { error: ThemeGuessError; correct?: boolean } {
  const err = validateThemeGuess(a, playerId, guess);
  if (err) return { error: err };
  const correct = isCorrectThemeGuess(a.theme, guess);
  return {
    ...a,
    guesses: { ...a.guesses, [playerId]: { guess: guess.trim(), correct, at: now } },
    balances: correct ? { ...a.balances, [playerId]: mysteryBalanceOf(a, playerId) + MYSTERY_THEME_BONUS } : a.balances,
    themeBonus: { ...a.themeBonus, [playerId]: correct ? MYSTERY_THEME_BONUS : 0 },
  };
}

// ---------- Closing lots ----------

export type CloseMysteryLotResult =
  | { state: MysteryAuctionState; result: { characterId: string; winnerId: string | null; amount: number | null } }
  | { error: "lot-open" | "auction-done" };

/** Close the current lot (only once its timer has expired). The winner
 * pays and takes the character; with no bids the character goes unsold.
 * The next lot starts immediately. The auction ends when the pool is
 * exhausted OR every player has 4 characters. */
export function closeMysteryLot(a: MysteryAuctionState, now: number): CloseMysteryLotResult {
  if (a.status === "done") return { error: "auction-done" };
  const lot = currentLot(a);
  if (!lot) return { error: "auction-done" };
  if (now < lot.endsAt) return { error: "lot-open" };
  const characterId = lot.characterId;
  const winnerId = lot.highBid?.playerId ?? null;
  const amount = lot.highBid?.amount ?? null;
  const balances = { ...a.balances };
  const wins: Record<string, string[]> = Object.fromEntries(Object.entries(a.wins).map(([p, w]) => [p, [...w]]));
  const lastWinAt = { ...a.lastWinAt };
  if (winnerId && amount !== null) {
    balances[winnerId] = (balances[winnerId] ?? 0) - amount;
    wins[winnerId] = [...(wins[winnerId] || []), characterId];
    lastWinAt[winnerId] = now;
  }
  const closedStatus: "sold" | "unsold" = winnerId ? "sold" : "unsold";
  const lots = a.lots.map((l, i) =>
    i === a.lotIndex ? { ...l, status: closedStatus, winnerId, amount } : l,
  );
  const nextIndex = a.lotIndex + 1;
  const everyoneFull = a.players.every((p) => (wins[p.id] || []).length >= MYSTERY_TEAM_SIZE);
  if (nextIndex >= lots.length || everyoneFull) {
    return {
      state: { ...a, lots, lotIndex: nextIndex, status: "done", balances, wins, lastWinAt },
      result: { characterId, winnerId, amount },
    };
  }
  const nextLots = lots.map((l, i) => (i === nextIndex ? { ...l, endsAt: now + lotSecondsForSpeed(a.speed) * 1000 } : l));
  return {
    state: { ...a, lots: nextLots, lotIndex: nextIndex, balances, wins, lastWinAt },
    result: { characterId, winnerId, amount },
  };
}

// ---------- Results ----------

export interface MysteryPlayerResult {
  playerId: string;
  name: string;
  characterIds: string[];
  spent: number;
  remaining: number;
  teamStrength: number;
  themeBonus: number;
  themeGuessed: boolean;
  lastWinAt: number | null; // null when the player won nothing
  shortBy: number; // empty slots left (0 = full team of 4)
}

export interface MysteryResults {
  players: MysteryPlayerResult[];
  winnerId: string | null;
  themeLabel: string;
  unsoldCharacterIds: string[];
}

/** Compute the result table (only meaningful once the game is done).
 * Winner = highest team strength; tie -> higher remaining budget;
 * further tie -> earliest final-lot win; final fallback -> join order
 * (deterministic, documented). */
export function mysteryResults(a: MysteryAuctionState): MysteryResults {
  const players: MysteryPlayerResult[] = a.players.map((p) => {
    const ids = mysteryWinsOf(a, p.id);
    return {
      playerId: p.id,
      name: p.name,
      characterIds: ids,
      spent: mysterySpentFor(a, p.id),
      remaining: mysteryBalanceOf(a, p.id),
      teamStrength: mysteryTeamStrength(ids),
      themeBonus: a.themeBonus[p.id] ?? 0,
      themeGuessed: Boolean(a.guesses[p.id]?.correct),
      lastWinAt: a.lastWinAt[p.id] ?? null,
      shortBy: MYSTERY_TEAM_SIZE - ids.length,
    };
  });
  const ranked = [...players].sort((x, y) =>
    y.teamStrength - x.teamStrength ||
    y.remaining - x.remaining ||
    (x.lastWinAt ?? Infinity) - (y.lastWinAt ?? Infinity) ||
    a.players.findIndex((p) => p.id === x.playerId) - a.players.findIndex((p) => p.id === y.playerId),
  );
  return {
    players,
    winnerId: ranked[0]?.playerId ?? null,
    themeLabel: themeSourceLabel(a.theme),
    unsoldCharacterIds: a.lots.filter((l) => l.status === "unsold").map((l) => l.characterId),
  };
}

// ---------- Battle after the auction ----------

/** Split the players the same way the Character Auction does: first half
 * vs second half. */
export function mysteryAuctionTeams(a: MysteryAuctionState): {
  teamA: { playerIds: string[]; characterIds: string[] };
  teamB: { playerIds: string[]; characterIds: string[] };
} {
  const half = Math.ceil(a.players.length / 2);
  const teamAPlayers = a.players.slice(0, half);
  const teamBPlayers = a.players.slice(half);
  return {
    teamA: { playerIds: teamAPlayers.map((p) => p.id), characterIds: teamAPlayers.flatMap((p) => mysteryWinsOf(a, p.id)) },
    teamB: { playerIds: teamBPlayers.map((p) => p.id), characterIds: teamBPlayers.flatMap((p) => mysteryWinsOf(a, p.id)) },
  };
}

/** A battle only fits cleanly when every player won at least one
 * character (so neither half-team is empty — simulateBattle throws on an
 * empty team) and there are 2+ players. Otherwise the result screen
 * stands alone with an honest note — a battle is never faked. */
export function canBattleAfter(a: MysteryAuctionState): boolean {
  if (a.status !== "done" || a.players.length < 2) return false;
  return a.players.every((p) => mysteryWinsOf(a, p.id).length >= 1);
}

function toFighter(c: Character): SimFighter {
  return { id: c.id, name: c.name, universe: c.universe, stats: c.stats, abilities: c.abilities };
}

/** Battle the two half-teams with the existing seeded simulator. Returns
 * null when the battle does not fit (see canBattleAfter) — callers show
 * the honest note instead of a fake battle. */
export function battleMysteryTeams(a: MysteryAuctionState): SimResult | null {
  if (!canBattleAfter(a)) return null;
  const { teamA, teamB } = mysteryAuctionTeams(a);
  const fightersA = teamA.characterIds.map((id) => toFighter(getCharacter(id)!));
  const fightersB = teamB.characterIds.map((id) => toFighter(getCharacter(id)!));
  return simulateBattle(fightersA, fightersB, `mystery-${a.code}`);
}

// ---------- DB row mapping (Supabase mode) ----------
// The lots table carries NO character_id (see migration 0025): the hidden
// character lives in mystery_auction_secrets, readable only via the
// close/reveal RPC. A lot row carries clue_type/clue_text/status/ends_at/
// high_bidder/high_bid/bids plus revealed_character_id (null until the lot
// closes). This builder turns those public rows back into local state for
// the UI — characterId stays "" (unknown) for open lots.

export interface DbMysteryLotRow {
  lot_index: number;
  clue_type: MysteryClueType;
  clue_text: string;
  status: "open" | "sold" | "unsold";
  ends_at: string | null;
  high_bidder_id: string | null;
  high_bid_amount: number | null;
  bids: { player_id: string; amount: number; at: string }[];
  revealed_character_id: string | null;
  winner_id: string | null;
  amount: number | null;
}

export function dbMysteryLotToState(row: DbMysteryLotRow): MysteryLot {
  return {
    characterId: row.revealed_character_id ?? "",
    clueType: row.clue_type,
    clueText: row.clue_text,
    status: row.status,
    endsAt: row.ends_at ? new Date(row.ends_at).getTime() : 0,
    highBid: row.high_bidder_id && row.high_bid_amount !== null
      ? { playerId: row.high_bidder_id, amount: row.high_bid_amount, at: 0 }
      : null,
    bids: (row.bids || []).map((b) => ({ playerId: b.player_id, amount: b.amount, at: new Date(b.at).getTime() })),
    winnerId: row.winner_id,
    amount: row.amount,
  };
}
