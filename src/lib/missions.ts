// Daily Missions for the Sakura Eclipse dashboard — progress computed ONLY
// from real data: the player's battles (from the DB in Supabase mode, from
// localStorage in local mode) and today's Daily Draft attempt. Nothing is
// invented, nothing is stored client-side as "done".
//
// Reward claims are NOT implemented client-side: awarding XP from the
// browser would be an anti-cheat hole (the audit's finding #3). Claims go
// through the server RPC in supabase/migrations/0023_missions.sql — LIVE
// since 2026-12-09 (verified: the claim_mission RPC answers unauthenticated
// calls with its own 'not-signed-in' error). The client only names the
// mission and the date; the RPC recomputes progress server-side and pays
// XP exactly once. In local mode there is no server, so completed missions
// stay honestly locked and no XP is awarded anywhere.
import { dailyDateKey } from "./daily";
import type { BattleRecord } from "./store";

export interface MissionDef {
  id: string;
  title: string;
  desc: string;
  /** XP the server RPC pays on a successful claim (configurable here). */
  rewardXp: number;
  target: number;
}

export const MISSIONS: MissionDef[] = [
  { id: "play-1-battle", title: "Play 1 Battle", desc: "Start any draft battle.", rewardXp: 200, target: 1 },
  { id: "win-1-battle", title: "Win a Battle", desc: "Claim a victory in any mode.", rewardXp: 500, target: 1 },
  { id: "draft-5-characters", title: "Draft 5 Characters", desc: "Draft characters across battles.", rewardXp: 300, target: 5 },
  { id: "explore-universe", title: "Explore a Universe", desc: "Play today's Daily Draft.", rewardXp: 200, target: 1 },
];

export interface MissionProgress extends MissionDef {
  progress: number;
  done: boolean;
}

/**
 * Pure mission progress for one player on one local day. `todayKey` is the
 * "YYYY-MM-DD" local date key (dailyDateKey); `dailyPlayedToday` is whether
 * the player has a Daily Draft attempt for that date (DB row in Supabase
 * mode, local attempt in local mode).
 */
export function computeMissionProgress(
  battles: BattleRecord[],
  userId: string,
  todayKey: string,
  dailyPlayedToday: boolean,
): MissionProgress[] {
  const today = battles.filter(
    (b) =>
      [...b.teamA.playerIds, ...b.teamB.playerIds].includes(userId) &&
      dailyDateKey(new Date(b.createdAt)) === todayKey,
  );
  const wins = today.filter((b) => b.winner !== "D" && (b.winner === "A" ? b.teamA : b.teamB).playerIds.includes(userId)); // a draw is not a win
  const drafted = new Set<string>();
  for (const b of today) {
    const team = b.teamA.playerIds.includes(userId) ? b.teamA : b.teamB;
    team.characterIds.forEach((id) => drafted.add(id));
  }
  const values: Record<string, number> = {
    "play-1-battle": today.length,
    "win-1-battle": wins.length,
    "draft-5-characters": drafted.size,
    "explore-universe": dailyPlayedToday ? 1 : 0,
  };
  return MISSIONS.map((m) => {
    const progress = Math.min(m.target, values[m.id] ?? 0);
    return { ...m, progress, done: progress >= m.target };
  });
}

/** Milliseconds until local midnight — the daily mission reset. */
export function msUntilMidnight(now: Date = new Date()): number {
  const midnight = new Date(now);
  midnight.setHours(24, 0, 0, 0);
  return Math.max(0, midnight.getTime() - now.getTime());
}

export function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}
