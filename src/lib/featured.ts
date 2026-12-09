// Featured Character carousel for the Sakura Eclipse dashboard — REAL roster
// characters only. The reference image's "Rikuto Hoshigami / Celestial
// Blades" is fictional and is deliberately NOT here: every id below is a
// real character in src/lib/data.ts with a real original portrait in
// public/characters/. The carousel rotates sword-wielding legends, matching
// the reference's swordsman art direction.
//
// The "role" badge is DERIVED from the character's real stats (pure
// function roleOf): the dominant stat names the role; a balanced spread
// reads as All-Rounder. No role is invented out of thin air.
import type { Character } from "./data";
import { getCharacter, ratingOf } from "./data";
import { rarityOf } from "./rating";

export const FEATURED_IDS = ["guts", "zoro", "ichigo-bankai", "tanjiro", "byakuya"];

export function featuredCharacters(): Character[] {
  return FEATURED_IDS.map((id) => getCharacter(id)).filter((c): c is Character => Boolean(c));
}

const ROLE_BY_STAT: Record<string, string> = {
  attack: "Striker",
  speed: "Speedster",
  durability: "Guardian",
  abilities: "Specialist",
  intelligence: "Strategist",
  experience: "Veteran",
};

export function roleOf(c: Character): string {
  const entries = Object.entries(c.stats) as [keyof typeof c.stats, number][];
  const values = entries.map(([, v]) => v);
  const max = Math.max(...values);
  const min = Math.min(...values);
  // A balanced spread (all six stats within 10 points) is an All-Rounder.
  if (max - min <= 10) return "All-Rounder";
  const sorted = [...entries].sort((a, b) => b[1] - a[1]);
  const [topStat] = sorted[0];
  return ROLE_BY_STAT[topStat] ?? "All-Rounder";
}

export function featuredMeta(c: Character): { rating: number; rarity: ReturnType<typeof rarityOf>; role: string } {
  return { rating: ratingOf(c), rarity: rarityOf(ratingOf(c)), role: roleOf(c) };
}
