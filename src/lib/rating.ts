// Power rating engine — SPYDEX DRAFTX
// Overall = Attack*0.25 + Speed*0.15 + Durability*0.15 + Abilities*0.20 + Intelligence*0.10 + Experience*0.15
// These are game-balancing estimates, not official canonical anime power measurements.

export interface Stats { attack: number; speed: number; durability: number; abilities: number; intelligence: number; experience: number;
  /** §18 (Anime Auction): real Defense rating when present — the §20
   * "Defense and Durability" component uses this instead of durability.
   * Absent = durability (the documented fallback; see auction-result.ts). */
  defense?: number;
  /** §18: real Hax rating when present — the §20 "Abilities and Hax"
   * component averages abilities + hax. Absent = abilities alone. */
  hax?: number; }

export const WEIGHTS: Stats = { attack: 0.25, speed: 0.15, durability: 0.15, abilities: 0.20, intelligence: 0.10, experience: 0.15 };

export function overallRating(s: Stats): number {
  const v = s.attack * WEIGHTS.attack + s.speed * WEIGHTS.speed + s.durability * WEIGHTS.durability + s.abilities * WEIGHTS.abilities + s.intelligence * WEIGHTS.intelligence + s.experience * WEIGHTS.experience;
  return Math.round(v * 10) / 10;
}

export function ratingBreakdown(s: Stats) {
  return [
    { label: "Attack Power", value: s.attack, weight: "25%", contribution: Math.round(s.attack * 0.25 * 10) / 10 },
    { label: "Speed", value: s.speed, weight: "15%", contribution: Math.round(s.speed * 0.15 * 10) / 10 },
    { label: "Durability", value: s.durability, weight: "15%", contribution: Math.round(s.durability * 0.15 * 10) / 10 },
    { label: "Special Abilities", value: s.abilities, weight: "20%", contribution: Math.round(s.abilities * 0.20 * 10) / 10 },
    { label: "Intelligence", value: s.intelligence, weight: "10%", contribution: Math.round(s.intelligence * 0.10 * 10) / 10 },
    { label: "Battle Experience", value: s.experience, weight: "15%", contribution: Math.round(s.experience * 0.15 * 10) / 10 },
  ];
}

export function ratingTier(r: number): string {
  if (r >= 95) return "MYTHIC";
  if (r >= 90) return "LEGENDARY";
  if (r >= 85) return "EPIC";
  if (r >= 78) return "ELITE";
  if (r >= 70) return "STRONG";
  return "RISING";
}

// ---------- Collection rarity (collection-specific — NOT ratingTier) ----------
// Aligned with the $20 Draft Challenge price tiers below (same rating
// cutoffs, different labels). ratingTier() (MYTHIC/LEGENDARY/…) is untouched.
export type RarityLetter = "S" | "A" | "B" | "C";
export interface CollectionRarity { letter: RarityLetter; label: string; color: string; }
export function rarityOf(rating: number): CollectionRarity {
  if (rating >= 95) return { letter: "S", label: "Legend", color: "#F59E0B" };
  if (rating >= 92) return { letter: "A", label: "Epic", color: "#8B5CF6" };
  if (rating >= 90) return { letter: "B", label: "Rare", color: "#38BDF8" };
  return { letter: "C", label: "Common", color: "#9CA3AF" };
}

// ---------- $20 Draft Challenge pricing ----------
// Every character costs $2–$9 from their overall rating. The tiers are
// tuned so a 5-pick team always fits the $20 budget (cheapest 5 picks sum
// to $10) while stacking stars is impossible (priciest 5 sum to $45) —
// AND so multiplayer drafts cannot stall: the $2 pool is 26 deep, so even
// when all 5 players draft stars-first, enough affordable characters
// remain for everyone to complete their team. (With only 2 characters at
// $2, star-first drafts deadlocked in round 4 — both players needed the
// same two $2s to finish.) The same tiers live in SQL (migration 0008) —
// keep them in sync.
export const BUDGET_AMOUNT = 20;
export const BUDGET_TEAM_SIZE = 5;

export function priceOf(rating: number): number {
  if (rating >= 95) return 9;
  if (rating >= 92) return 7;
  if (rating >= 90) return 5;
  if (rating >= 87) return 4;
  if (rating >= 84) return 3;
  return 2;
}

export function priceOfStats(s: Stats): number {
  return priceOf(overallRating(s));
}

export function teamAverage(stats: Stats[]): number {
  if (!stats.length) return 0;
  return Math.round((stats.reduce((a, s) => a + overallRating(s), 0) / stats.length) * 10) / 10;
}

/** Team synergy: +bonus when teammates share a universe or complementary ability keywords. 0–10 scale. */
export function teamSynergy(universes: string[], abilityLists: string[][]): number {
  let score = 3;
  const counts: Record<string, number> = {};
  universes.forEach((u) => { counts[u] = (counts[u] || 0) + 1; });
  const maxSame = Math.max(...Object.values(counts), 0);
  score += Math.min(4, (maxSame - 1) * 2);
  const all = abilityLists.flat().join(" ").toLowerCase();
  const keywords = ["heal", "barrier", "support", "energy", "speed", "regen"];
  const hits = keywords.filter((k) => all.includes(k)).length;
  score += Math.min(3, hits);
  return Math.min(10, score);
}
