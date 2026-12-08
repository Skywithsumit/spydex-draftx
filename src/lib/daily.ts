// Daily Draft — SPYDEX DRAFTX. One deck a day, the same 9 cards for
// everyone, one try per day. Pure functions only (no browser APIs, no
// network, no Supabase) — unit-tested in scripts/test-logic.ts.
//
// Season 1 starts Friday 2026-10-09 (day 1). Day number = days since the
// start + 1, on the player's LOCAL calendar date, so the day rolls over at
// local midnight. 2026-12-08 (Tuesday) is day #61.
// Universe rotation: UNIVERSES[(dayNumber + 5) % 22] — day 61 -> index 0
// (Naruto). The rotation list is mirrored in SQL (migration 0013) — keep
// them in sync.
// Deck: the day's universe characters first (date-seeded shuffle); if the
// universe has fewer than 9 characters, the shortfall is filled with
// date-seeded "guest" cards from the rest of the roster, marked isGuest.
// The deck is deterministic: same date -> same 9 cards, in the same order.
// Draft: skip exactly 1 card, pick 5 from the remaining 8, assign 1 Captain
// (rating x3) and 1 Vice Captain (rating x2). Score = sum of ratings with
// those multipliers. The Daily Rival is a separate date-seeded 5-character
// team from the same universe (guest-fill if needed); overlap with the
// player's picks is allowed — it is a simulated opponent, not a draft.
import { CHARACTERS, UNIVERSES, ratingOf, type Character, type Universe } from "./data";
import { seededShuffle } from "./draft";

/** First day of Season 1 (day 1). */
export const DAILY_SEASON_START = "2026-10-09";
export const DAILY_DECK_SIZE = 9;
export const DAILY_TEAM_SIZE = 5;
export const DAILY_SEASON_STRIP_DAYS = 5;

const START_MS = Date.UTC(2026, 9, 9); // 2026-10-09 00:00 UTC
const WEEKDAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** "YYYY-MM-DD" for the player's local calendar date. */
export function dailyDateKey(d: Date): string {
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

/** Parse a "YYYY-MM-DD" key back to a local Date at noon (noon avoids any
 * DST midnight edge when diffing days). */
export function dailyDateFromKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12);
}

/** Day number for a date: days since 2026-10-09 + 1. Dates before the
 * season start return 0 or negative — callers treat those as "no daily". */
export function dailyDayNumber(d: Date): number {
  const ms = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.floor((ms - START_MS) / 86_400_000) + 1;
}

/** Universe for a day number (rotation over the 22 universes). */
export function dailyUniverse(dayNumber: number): Universe {
  const idx = (((dayNumber + 5) % UNIVERSES.length) + UNIVERSES.length) % UNIVERSES.length;
  return UNIVERSES[idx];
}

export function dailyWeekday(d: Date): string { return WEEKDAYS[d.getDay()]; }
export function dailyMonth(d: Date): string { return MONTHS[d.getMonth()]; }

export interface DailyDeckCard { character: Character; isGuest: boolean; }

export interface DailyInfo {
  dateKey: string;
  dayNumber: number;
  universe: Universe;
  deck: DailyDeckCard[];
  rival: Character[];
}

/** The full daily setup for a date: universe, 9-card deck, 5-character
 * rival team. Deterministic — the same date always gives the same result. */
export function dailyInfo(d: Date, characters: Character[] = CHARACTERS): DailyInfo {
  const dateKey = dailyDateKey(d);
  const dayNumber = dailyDayNumber(d);
  const universe = dailyUniverse(dayNumber);
  const seed = `daily-${dateKey}`;
  const inUniverse = characters.filter((c) => c.universe === universe.id);
  const universeShuffled = seededShuffle(inUniverse, `${seed}-universe`);
  const deckChars: DailyDeckCard[] = universeShuffled.slice(0, DAILY_DECK_SIZE).map((c) => ({ character: c, isGuest: false }));
  if (deckChars.length < DAILY_DECK_SIZE) {
    const guests = seededShuffle(characters.filter((c) => c.universe !== universe.id), `${seed}-guests`);
    for (const g of guests) {
      if (deckChars.length >= DAILY_DECK_SIZE) break;
      deckChars.push({ character: g, isGuest: true });
    }
  }
  const deck = seededShuffle(deckChars, `${seed}-deck`);
  const rivalPool = seededShuffle(inUniverse, `${seed}-rival`);
  const rival: Character[] = rivalPool.slice(0, DAILY_TEAM_SIZE);
  if (rival.length < DAILY_TEAM_SIZE) {
    const guests = seededShuffle(characters.filter((c) => c.universe !== universe.id), `${seed}-rival-guests`);
    for (const g of guests) {
      if (rival.length >= DAILY_TEAM_SIZE) break;
      rival.push(g);
    }
  }
  return { dateKey, dayNumber, universe, deck, rival };
}

/** Tier letter for the fanned cards (reference style): S gold, A purple,
 * B blue, C grey, D dark grey. */
export function dailyTierLetter(rating: number): "S" | "A" | "B" | "C" | "D" {
  if (rating >= 95) return "S";
  if (rating >= 90) return "A";
  if (rating >= 85) return "B";
  if (rating >= 78) return "C";
  return "D";
}

export const DAILY_TIER_COLORS: Record<string, string> = {
  S: "#E8C46A", A: "#A78BFA", B: "#60A5FA", C: "#9CA3AF", D: "#6B7280",
};

/** Team score: Captain x3, Vice Captain x2, the rest x1. Rounded to 1dp. */
export function dailyScore(team: Character[], captainId: string, viceCaptainId: string): number {
  const total = team.reduce((s, c) => {
    const mult = c.id === captainId ? 3 : c.id === viceCaptainId ? 2 : 1;
    return s + ratingOf(c) * mult;
  }, 0);
  return Math.round(total * 10) / 10;
}

export type DailySubmitError =
  | "invalid-deck" | "invalid-skip" | "invalid-team" | "invalid-roles" | null;

/** Structural validation of a Daily Draft submission (mirrors the
 * server-side checks in migration 0013 — the RPC is the real enforcement). */
export function validateDailySubmit(
  deckIds: string[], skippedId: string | null, teamIds: string[],
  captainId: string | null, viceCaptainId: string | null,
): DailySubmitError {
  if (!Array.isArray(deckIds) || deckIds.length !== DAILY_DECK_SIZE) return "invalid-deck";
  if (new Set(deckIds).size !== DAILY_DECK_SIZE) return "invalid-deck";
  if (!skippedId || !deckIds.includes(skippedId)) return "invalid-skip";
  if (teamIds.length !== DAILY_TEAM_SIZE) return "invalid-team";
  if (new Set(teamIds).size !== DAILY_TEAM_SIZE) return "invalid-team";
  if (teamIds.some((id) => !deckIds.includes(id))) return "invalid-team";
  if (teamIds.includes(skippedId)) return "invalid-team";
  if (!captainId || !viceCaptainId) return "invalid-roles";
  if (captainId === viceCaptainId) return "invalid-roles";
  if (!teamIds.includes(captainId) || !teamIds.includes(viceCaptainId)) return "invalid-roles";
  return null;
}

// ---------- Local (guest / local-mode) attempt storage ----------
// Daily Draft is SOLO — there is no multiplayer state to keep in sync, so
// localStorage is acceptable here (unlike rooms, where it is forbidden as
// the source of truth). A guest can clear it and replay the day; logged-in
// users in Supabase mode are locked server-side instead (migration 0013).

export interface DailyAttempt {
  dateKey: string;
  dayNumber: number;
  universe: string;
  deckIds: string[];
  skippedId: string;
  teamIds: string[];
  captainId: string;
  viceCaptainId: string;
  score: number;
  result: "win" | "loss";
  battleId: string | null;
  rivalIds: string[];
  createdAt: string;
}

export function dailyAttemptKey(dateKey: string): string { return `sdx_daily_${dateKey}`; }

export function readLocalDailyAttempt(dateKey: string): DailyAttempt | null {
  try {
    if (typeof window === "undefined") return null;
    const raw = window.localStorage.getItem(dailyAttemptKey(dateKey));
    if (!raw) return null;
    const a = JSON.parse(raw) as DailyAttempt;
    if (!a || a.dateKey !== dateKey || !Array.isArray(a.teamIds)) return null;
    return a;
  } catch { return null; }
}

export function saveLocalDailyAttempt(a: DailyAttempt): void {
  try {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(dailyAttemptKey(a.dateKey), JSON.stringify(a));
  } catch { /* storage unavailable — the attempt just isn't remembered */ }
}

/** Season strip: today + the previous 4 days, newest first. Each entry
 * carries its date key, day number and label (TODAY / MON 7 / SUN 6 ...). */
export function dailySeasonStrip(today: Date): { dateKey: string; dayNumber: number; label: string; weekday: string; isToday: boolean }[] {
  const out = [];
  for (let i = 0; i < DAILY_SEASON_STRIP_DAYS; i++) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i, 12);
    out.push({
      dateKey: dailyDateKey(d),
      dayNumber: dailyDayNumber(d),
      label: i === 0 ? "TODAY" : `${WEEKDAYS[d.getDay()].slice(0, 3)} ${d.getDate()}`,
      weekday: WEEKDAYS[d.getDay()],
      isToday: i === 0,
    });
  }
  return out;
}
