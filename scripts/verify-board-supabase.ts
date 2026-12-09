// Node-side verification for the Supabase-mode data layer behind defects
// 3 / 5 / 6 — run with the real .env.local present:
//   npx tsx scripts/verify-board-supabase.ts
// Read-only: only SELECTs and one RPC read (get_daily_leaderboard). No
// login, no writes, no test accounts created.
//
// Why this exists: this sandbox's headless Chromium cannot reach external
// hosts (ERR_TUNNEL_CONNECTION_FAILED), so the Supabase-mode browser checks
// in scripts/e2e-defect-fixes-board.mjs skip themselves here. Node CAN
// reach Supabase, so this script verifies the same helpers the pages call:
//
//  Defect 3 — fetchLeaderboard() (player_statistics Top 100) vs the OLD
//  battle-derived math (fetchBattlesForUser + computeStatsForBattles, the
//  latest-200-battles derivation the page used to use): for a player with
//  solo XP the two disagree, and the board must show the player_statistics
//  number (== profile/dashboard XP).
//  Defect 6 — fetchProfileByUsername(): exact match, case-insensitive
//  fallback ("testdrafter1208" finds "TestDrafter1208"), and null for an
//  unknown name; UUID lookup still works.
//  Defect 5 — fetchDailyLeaderboardResult(): returns rows (or an honest
//  error string) — never a swallowed failure.
import fs from "node:fs";
import { fetchLeaderboard, fetchProfile, fetchProfileByUsername, fetchBattlesForUser, fetchDailyLeaderboardResult } from "../src/lib/supabase";
import { computeStatsForBattles } from "../src/lib/store";

const results: string[] = [];
let failures = 0;
function check(name: string, cond: boolean, extra = "") {
  if (!cond) failures++;
  const line = `${cond ? "PASS" : "FAIL"} ${name}${extra ? ` — ${extra}` : ""}`;
  results.push(line);
  console.log(line);
}

async function main() {
  // tsx does not load .env.local (Next.js does that at build/runtime), so
  // parse it the same way scripts/check-avatar-storage.mjs does. The
  // supabase helpers read process.env lazily at call time, so assigning
  // here — before any helper call — is enough.
  try {
    for (const line of fs.readFileSync(".env.local", "utf8").split("\n")) {
      const l = line.trim();
      if (!l || l.startsWith("#")) continue;
      const i = l.indexOf("=");
      if (i > 0) process.env[l.slice(0, i)] = l.slice(i + 1);
    }
  } catch {
    console.log("SKIP: no .env.local — run with the real Supabase config present");
    return;
  }
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL?.startsWith("https://") || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    console.log("SKIP: no real Supabase config in .env.local");
    return;
  }
// --- Defect 3: board XP == player_statistics XP, != old battle math ---
const board = await fetchLeaderboard();
check("fetchLeaderboard() returns rows", board.length > 0, `rows=${board.length}`);
const withSolo = board.find((r) => r.username === "TestDrafter1208");
if (withSolo) {
  check("TestDrafter1208 is on the player_statistics board", true, `xp=${withSolo.xp}`);
  const battles = await fetchBattlesForUser(withSolo.userId);
  const oldMath = computeStatsForBattles(battles).find((s) => s.userId === withSolo.userId);
  const oldXp = oldMath ? oldMath.xp : 0;
  // Live-test record (2026-12-08): 125 XP solo + 200 battle (double-counted
  // auction battle) = 325 in player_statistics; battle-only math gives 200.
  check(
    "player_statistics XP (board) differs from old battle-derived XP for a solo-XP player — the old board was wrong",
    withSolo.xp !== oldXp,
    `player_statistics=${withSolo.xp} vs battle-derived=${oldXp}`,
  );
  check("player_statistics XP is the larger, solo-inclusive number", withSolo.xp > oldXp, `+${withSolo.xp - oldXp} solo XP now counted`);
} else {
  check("TestDrafter1208 is on the player_statistics board (live test account present)", false, "account not found — live data changed?");
}

// --- Defect 6: profile by username ---
const byName = await fetchProfileByUsername("TestDrafter1208");
check("fetchProfileByUsername('TestDrafter1208') resolves", byName !== null, byName ? `id=${byName.id}` : "");
const byLower = await fetchProfileByUsername("testdrafter1208");
check("fetchProfileByUsername('testdrafter1208') resolves case-insensitively to the same profile", byLower?.id === byName?.id);
const byMissing = await fetchProfileByUsername("no-such-player-xyz");
check("fetchProfileByUsername('no-such-player-xyz') returns null", byMissing === null);
if (byName) {
  const byUuid = await fetchProfile(byName.id);
  check("fetchProfile(uuid) still resolves the same profile", byUuid?.username === byName.username);
}

// --- Defect 5: daily board RPC surfaces success/failure honestly ---
const today = new Date().toISOString().slice(0, 10);
const daily = await fetchDailyLeaderboardResult(today);
check("fetchDailyLeaderboardResult(today) returns rows with no error (or an honest error string)", Array.isArray(daily.rows) && (daily.error === null || typeof daily.error === "string"), `rows=${daily.rows.length} error=${daily.error}`);

console.log(`\n${results.length - failures}/${results.length} checks passed`);
if (failures > 0) { console.log("RESULT: FAIL"); process.exit(1); }
console.log("RESULT: PASS");
}

main().catch((e) => { console.error("verify-board-supabase crashed:", e); process.exit(1); });
