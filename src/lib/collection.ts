// Collection — SPYDEX DRAFTX.
// DERIVED from finished battles, never stored separately: a character is
// collected when it appears on ANY team of the signed-in user in ANY battle
// record (battle_teams rows in Supabase mode, sdx_battles in local mode).
// No new table, no migration needed — the battles are the collection.
import { CHARACTERS, UNIVERSES, type Character, type Universe } from "./data";
import type { BattleRecord } from "./store";

/** The character ids the user has had on a finished team. Pure: takes an
 * explicit battle list so it works in both modes (local getBattles() or
 * Supabase fetchBattlesForUser). Battles the user never played in are
 * ignored; the same character on many teams counts once (a Set). */
export function collectedCharacterIds(battles: BattleRecord[], userId: string): Set<string> {
  const out = new Set<string>();
  if (!userId) return out;
  for (const b of battles) {
    const team = b.teamA.playerIds.includes(userId) ? b.teamA : b.teamB.playerIds.includes(userId) ? b.teamB : null;
    if (!team) continue;
    for (const id of team.characterIds) out.add(id);
  }
  return out;
}

export interface UniverseCollection { universe: Universe; collected: number; total: number; }

/** Per-universe "{Universe} {collected}/{total}" counts, in UNIVERSES order
 * (the real roster — never draftparty's counts). Universes with no
 * characters in the roster report 0/0. */
export function perUniverseCounts(collected: Set<string>, characters: Character[] = CHARACTERS): UniverseCollection[] {
  return UNIVERSES.map((u) => {
    const inUniverse = characters.filter((c) => c.universe === u.id);
    return { universe: u, collected: inUniverse.filter((c) => collected.has(c.id)).length, total: inUniverse.length };
  });
}

/** Split the universe list into the two marquee rows (first half / second
 * half, order preserved). 22 universes -> 11 + 11. */
export function splitMarqueeRows<T>(items: T[]): [T[], T[]] {
  const mid = Math.ceil(items.length / 2);
  return [items.slice(0, mid), items.slice(mid)];
}

/** Marquee speed in px/s — ONE constant for both rows. Each row's duration
 * is computed from its own measured track width (marqueeDurationSec), so
 * rows of different widths still scroll at exactly the same on-screen speed.
 * (Giving both rows the same duration would make the wider row faster.) */
export const MARQUEE_SPEED_PX_PER_SEC = 40;

/** Animation duration (seconds) for a marquee track of `trackWidthPx` to
 * travel its own width at `speedPxPerSec`. Returns 0 for nonsense input —
 * callers fall back to a fixed duration instead of animating at 0s. */
export function marqueeDurationSec(trackWidthPx: number, speedPxPerSec: number = MARQUEE_SPEED_PX_PER_SEC): number {
  if (!(trackWidthPx > 0) || !(speedPxPerSec > 0)) return 0;
  return trackWidthPx / speedPxPerSec;
}
