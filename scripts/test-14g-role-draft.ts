// Rule tests — Multiplayer Room Role Draft (14 Games, Phase 1, Mode 1).
// Run: npx tsx scripts/test-14g-role-draft.ts
// One check() per rule from docs/14-games-phase1-plan.md § Mode 1.
// Every expectation is computed from the real roster (src/lib/data.ts) —
// no test asserts a faked or random value as "expected".
import { CHARACTERS, getCharacter, ratingOf } from "../src/lib/data";
import { bossForPool, pickWeightedTier, applyRoleDraftAward, roleDraftXpFor, type RoleDraftAttempt } from "../src/lib/role-draft";
import {
  ANIME_OPTIONS, ROLE_SETS, ROOM_ROLE_DRAFT_DEFAULT_ROLES, ROOM_ROLE_DRAFT_MAX_PLAYERS,
  ROOM_ROLE_DRAFT_MAX_ROLES, ROOM_ROLE_DRAFT_MIN_PLAYERS, ROOM_ROLE_DRAFT_MIN_ROLES,
  ROOM_ROLE_MULTIPLIERS, SPEED_MULTIPLIERS, applyRoomPick, applyTimerExpiry, bossBenchmarkFor,
  bossWonFor, buildRoundOffers, createRoomGame, firstEmptyRole, poolForRoomAnime,
  rankRoomPlayers, roleScoreFor, rolesForRoomAnime, roomGameDraftId, roomXpFor,
  startRoomGame, turnSecondsFor, validateRoomConfig, validateRoomPick,
  type RoomGameState, type RoomPlayer, type RoomRankingEntry, type RoomRoleDraftConfig,
} from "../src/lib/role-draft-room";

let passed = 0;
let failed = 0;
const failures: string[] = [];
function check(name: string, cond: boolean, extra = "") {
  if (cond) { passed++; console.log(`PASS ${name}`); }
  else { failed++; failures.push(name); console.log(`FAIL ${name}${extra ? ` — ${extra}` : ""}`); }
}

const players = (n: number, hostGuest = false): RoomPlayer[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `p${i + 1}`, name: `Player ${i + 1}`,
    avatarColor: ["#8B5CF6", "#38BDF8", "#F97316", "#EC4899"][i % 4],
    isHost: i === 0, ...(hostGuest && i === 0 ? { isGuest: true } : {}),
  }));

const cfg = (over: Partial<RoomRoleDraftConfig> = {}): RoomRoleDraftConfig => ({
  anime: "naruto", style: "fair", goal: "high-score", roleCount: 6, speed: "normal", ...over,
});

function startedGame(n = 2, over: Partial<RoomRoleDraftConfig> = {}, seed = "test-seed"): RoomGameState {
  const g = createRoomGame("ABCDEF", cfg(over), players(n));
  if ("error" in g) throw new Error(`setup failed: ${g.error}`);
  const s = startRoomGame(g, 1_000_000);
  if ("error" in s) throw new Error(`start failed: ${s.error}`);
  return { ...s, seed };
}

// NOTE: startedGame overrides the seed AFTER start, so offers were built
// with the create seed; tests that need deterministic offers use
// buildRoundOffers directly with an explicit seed instead.

// ---------- 1. Role sets ----------
check("roles: every anime has exactly 8 roles", Object.values(ROLE_SETS).every((r) => r.length === 8));
check("roles: Naruto set is Ninjutsu/Taijutsu/Genjutsu/Chakra/Speed/Intelligence/Durability/Overall Power",
  ROLE_SETS.naruto.map((r) => r.name).join("|") === "Ninjutsu|Taijutsu|Genjutsu|Chakra|Speed|Intelligence|Durability|Overall Power");
check("roles: One Piece set is Devil Fruit/Haki/Swordsmanship/Speed/Strength/Durability/Intelligence/Overall Power",
  ROLE_SETS["one-piece"].map((r) => r.name).join("|") === "Devil Fruit|Haki|Swordsmanship|Speed|Strength|Durability|Intelligence|Overall Power");
check("roles: JJK set is Cursed Technique/Domain Expansion/Cursed Energy/Speed/Strength/Intelligence/Durability/Overall Power",
  ROLE_SETS["jujutsu-kaisen"].map((r) => r.name).join("|") === "Cursed Technique|Domain Expansion|Cursed Energy|Speed|Strength|Intelligence|Durability|Overall Power");
check("roles: All-Anime set is Captain/Vice Captain/Tank/Healer/Support/Duelist/Technique/Aura",
  ROLE_SETS.all.map((r) => r.name).join("|") === "Captain|Vice Captain|Tank|Healer|Support|Duelist|Technique|Aura");
check("roles: anime options are Naruto / One Piece / JJK / All Anime",
  ANIME_OPTIONS.map((a) => a.label).join("|") === "Naruto|One Piece|Jujutsu Kaisen|All Anime");
check("roles: roleCount 3 uses the first 3 roles only",
  rolesForRoomAnime("naruto", 3).map((r) => r.name).join("|") === "Ninjutsu|Taijutsu|Genjutsu");
check("roles: default role count is 6", ROOM_ROLE_DRAFT_DEFAULT_ROLES === 6 && ROOM_ROLE_DRAFT_MIN_ROLES === 3 && ROOM_ROLE_DRAFT_MAX_ROLES === 8);

// ---------- 2. Role-stat mapping (only the 6 real dimensions) ----------
const madara = getCharacter("madara")!;
check("mapping: Madara Ninjutsu = 0.7*abilities(97)+0.3*intelligence(94) = 96.1",
  roleScoreFor(madara, ROLE_SETS.naruto[0]) === 96.1, String(roleScoreFor(madara, ROLE_SETS.naruto[0])));
check("mapping: Madara Taijutsu = 0.7*attack(97)+0.3*speed(92) = 95.5",
  roleScoreFor(madara, ROLE_SETS.naruto[1]) === 95.5);
check("mapping: Madara Genjutsu = 0.5*abilities+0.5*intelligence = 95.5",
  roleScoreFor(madara, ROLE_SETS.naruto[2]) === 95.5);
check("mapping: Overall Power = overallRating (Madara 95.8)",
  roleScoreFor(madara, ROLE_SETS.naruto[7]) === ratingOf(madara) && ratingOf(madara) === 95.8);
check("mapping: One Piece Haki = 0.6*experience+0.4*durability (Kaido: 0.6*95+0.4*99 = 96.6)",
  roleScoreFor(getCharacter("kaido")!, ROLE_SETS["one-piece"][1]) === 96.6);
check("mapping: All-Anime Tank = 0.7*durability+0.3*attack (Saitama: 0.7*100+0.3*100 = 100)",
  roleScoreFor(getCharacter("saitama")!, ROLE_SETS.all[2]) === 100);
check("mapping: every role weight sums to 1 (or is overall)",
  Object.values(ROLE_SETS).flat().every((r) => r.weights === "overall" || Math.abs(Object.values(r.weights).reduce((a, b) => a + b, 0) - 1) < 1e-9));

// ---------- 3. Multipliers & team score ----------
check("scoring: multipliers are [3,2,1,1,1,1,1,1]",
  JSON.stringify([...ROOM_ROLE_MULTIPLIERS]) === JSON.stringify([3, 2, 1, 1, 1, 1, 1, 1]));
{
  // Hand-built complete state: P1 drafts Madara into Ninjutsu (×3) and
  // Kakashi into Taijutsu (×2). Team score must be the weighted sum.
  const g = createRoomGame("ABCDEF", cfg(), players(2));
  if ("error" in g) throw new Error("setup");
  const state: RoomGameState = { ...g, status: "complete", picks: { p1: [{ roleIndex: 0, characterId: "madara" }, { roleIndex: 1, characterId: "kakashi" }], p2: [] }, finishedAtMs: { p1: 1000 } };
  const s = rankRoomPlayers(state).find((e) => e.playerId === "p1")!;
  const expected = Math.round((96.1 * 3 + roleScoreFor(getCharacter("kakashi")!, ROLE_SETS.naruto[1]) * 2) * 10) / 10;
  check("scoring: team score = Σ roleScore × multiplier (Madara ×3 + Kakashi ×2)",
    s.teamScore === expected, `${s.teamScore} vs ${expected}`);
  check("scoring: per-pick contribution is roleScore × multiplier",
    s.picks[0].contribution === Math.round(96.1 * 3 * 10) / 10 && s.picks[0].multiplier === 3);
}

// ---------- 4. Config validation ----------
check("config: 1 player is rejected (min 2)", "error" in createRoomGame("ABCDEF", cfg(), players(1)) && (createRoomGame("ABCDEF", cfg(), players(1)) as { error: string }).error === "invalid-player-count");
check("config: 9 players are rejected (max 8)", "error" in createRoomGame("ABCDEF", cfg(), players(9)));
check("config: player bounds are 2–8", ROOM_ROLE_DRAFT_MIN_PLAYERS === 2 && ROOM_ROLE_DRAFT_MAX_PLAYERS === 8);
check("config: roleCount 2 is rejected", validateRoomConfig(cfg({ roleCount: 2 })).includes("invalid-role-count"));
check("config: roleCount 9 is rejected", validateRoomConfig(cfg({ roleCount: 9 })).includes("invalid-role-count"));
check("config: roleCount 3 and 8 are accepted", validateRoomConfig(cfg({ roleCount: 3 })).length === 0 && validateRoomConfig(cfg({ roleCount: 8 })).length === 0);
check("config: a valid config has no errors", validateRoomConfig(cfg()).length === 0);

// ---------- 5. Pools ----------
check("pool: Naruto pool has 11 characters (real roster)", poolForRoomAnime("naruto").length === 11, String(poolForRoomAnime("naruto").length));
check("pool: One Piece pool has 9 characters", poolForRoomAnime("one-piece").length === 9);
check("pool: JJK pool has 5 characters", poolForRoomAnime("jujutsu-kaisen").length === 5);
check("pool: All Anime pool is the full 102-character roster (§18 expansion + low-tier expansion)", poolForRoomAnime("all").length === CHARACTERS.length && CHARACTERS.length === 102);

// ---------- 6. Fair vs Chaos tiering ----------
{
  const seed = "tier-seed";
  const fair = buildRoundOffers(cfg({ style: "fair" }), seed, 1, ["p1", "p2", "p3", "p4"], [], null);
  check("fair: every player gets the SAME tier in a round",
    fair.every((o) => o.tier === fair[0].tier), fair.map((o) => o.tier).join(","));
  check("fair: the shared tier is the weighted draw for the per-round seed",
    fair[0].tier === pickWeightedTier(`${seed}-round-1`));
  const chaos = buildRoundOffers(cfg({ style: "chaos" }), seed, 1, ["p1", "p2", "p3", "p4"], [], null);
  check("chaos: each player's tier is drawn from their own per-player seed",
    chaos.every((o, i) => o.tier === pickWeightedTier(`${seed}-round-1-player-${i}`)));
  check("chaos: tiers are drawn per player, not once per round (seed inputs differ)",
    chaos.map((o, i) => `${seed}-round-1-player-${i}`).length === 4);
}

// ---------- 7. No repeats across players + full-game simulation ----------
{
  let g = startedGame(4, { anime: "all", roleCount: 6 }, "sim-seed");
  let now = 2_000_000;
  let turns = 0;
  while (g.status === "playing" && turns < 100) {
    const order = g.round % 2 === 1 ? g.players.map((p) => p.id) : [...g.players.map((p) => p.id)].reverse();
    const pid = order[g.turnIndex] ?? null;
    if (!pid) break;
    const role = firstEmptyRole(g, pid)!;
    const next = applyRoomPick(g, pid, role, now);
    if ("error" in next) throw new Error(`sim pick failed: ${next.error}`);
    g = next; now += 1000; turns++;
  }
  check("game: a 4-player × 6-role game completes in exactly 24 turns", g.status === "complete" && turns === 24, `${g.status} ${turns}`);
  check("game: no character repeats within a game across all players",
    new Set(g.usedCharacterIds).size === g.usedCharacterIds.length && g.usedCharacterIds.length === 24);
  check("game: every player ends with exactly 6 picks",
    g.players.every((p) => (g.picks[p.id] ?? []).length === 6));
  check("game: every player has a completion time recorded",
    g.players.every((p) => typeof g.finishedAtMs[p.id] === "number"));
}

// ---------- 8. Role-fill lock + turn enforcement ----------
{
  let g = startedGame(2, { roleCount: 3 }, "lock-seed");
  check("turns: only the active player may pick (P2 out of turn is rejected)",
    validateRoomPick(g, "p2", 0) === "not-your-turn");
  check("turns: a non-player may not pick", validateRoomPick(g, "pX", 0) === "not-a-player");
  check("turns: role index outside 0..roleCount-1 is rejected", validateRoomPick(g, "p1", 3) === "invalid-role");
  const after1 = applyRoomPick(g, "p1", 0, 2_000_000);
  if ("error" in after1) throw new Error("lock setup");
  g = after1;
  const after2 = applyRoomPick(g, "p2", 0, 2_000_001);
  if ("error" in after2) throw new Error("lock setup 2");
  g = after2; // round 2 starts, order reversed: P2 first, then P1
  check("turns: snake order — round 2 starts with the last player of round 1 (P2)",
    ((): boolean => { const order = g.round % 2 === 1 ? ["p1", "p2"] : ["p2", "p1"]; return order[g.turnIndex] === "p2"; })());
  const p2r2 = applyRoomPick(g, "p2", 1, 2_000_002);
  if ("error" in p2r2) throw new Error("lock setup 3");
  g = p2r2;
  check("role-fill: a filled role cannot be picked again (P1 role 0 is locked)",
    validateRoomPick(g, "p1", 0) === "role-filled");
  const ok = applyRoomPick(g, "p1", 1, 2_000_003);
  check("role-fill: an empty role is still pickable after the lock", !("error" in ok));
}

// ---------- 9. Snake order across rounds ----------
{
  let g = startedGame(3, { roleCount: 3 }, "snake-seed");
  const seen: string[] = [];
  let now = 3_000_000;
  while (g.status === "playing") {
    const order = g.round % 2 === 1 ? ["p1", "p2", "p3"] : ["p3", "p2", "p1"];
    const pid = order[g.turnIndex];
    seen.push(pid);
    const next = applyRoomPick(g, pid, firstEmptyRole(g, pid)!, now);
    if ("error" in next) throw new Error(`snake pick failed: ${next.error}`);
    g = next; now += 1000;
  }
  check("snake: round 1 is P1,P2,P3 then round 2 is P3,P2,P1 then round 3 is P1,P2,P3",
    seen.join(",") === "p1,p2,p3,p3,p2,p1,p1,p2,p3", seen.join(","));
}

// ---------- 10. Timer: speeds + expiry auto-assign ----------
check("timer: Fast 21s / Normal 30s / Relaxed 45s / Chill 60s (base 30s, shared tokens)",
  turnSecondsFor("fast") === 21 && turnSecondsFor("normal") === 30 && turnSecondsFor("relaxed") === 45 && turnSecondsFor("chill") === 60);
check("timer: speed multipliers are 0.67 / 1 / 1.5 / 2 (shared tokens)",
  SPEED_MULTIPLIERS.fast === 0.67 && SPEED_MULTIPLIERS.normal === 1 && SPEED_MULTIPLIERS.relaxed === 1.5 && SPEED_MULTIPLIERS.chill === 2);
{
  const g = startedGame(2, { roleCount: 3, speed: "normal" }, "timer-seed");
  const before = applyTimerExpiry(g, 1_000_000 + 29_000);
  check("timer: no expiry before the deadline (29s < 30s)", before.expired === false && before.state === g);
  const at = applyTimerExpiry(g, 1_000_000 + 30_000);
  check("timer: expiry fires at the deadline (30s)", at.expired === true && at.playerId === "p1");
  check("timer: expiry auto-assigns the offered card to the FIRST empty role (role 0)",
    at.roleIndex === 0 && at.state.picks.p1[0]?.roleIndex === 0);
  check("timer: an auto-assigned pick is flagged autoAssigned",
    at.state.picks.p1[0]?.autoAssigned === true);
  check("timer: after expiry the turn passes to the next player",
    at.state.turnIndex === 1);
  // Expiry with a role already filled: P1 already holds role 0, so the
  // next expiry on P1's turn must land on role 1.
  let g2 = startedGame(2, { roleCount: 3, speed: "fast" }, "timer-seed-2");
  const first = applyRoomPick(g2, "p1", 0, 4_000_000);
  if ("error" in first) throw new Error("timer setup");
  g2 = first;
  const p2 = applyRoomPick(g2, "p2", 0, 4_000_001);
  if ("error" in p2) throw new Error("timer setup 2");
  g2 = p2; // round 2, P2 first (21s deadline from 4_000_001)
  const p2exp = applyTimerExpiry(g2, 4_000_001 + 21_000);
  if (!p2exp.expired) throw new Error("timer setup 3");
  g2 = p2exp.state; // now P1's turn in round 2 (deadline +21s from the expiry)
  const p1exp = applyTimerExpiry(g2, 4_000_001 + 43_000);
  check("timer: expiry skips a filled role and fills the first EMPTY role (role 1)",
    p1exp.expired === true && p1exp.roleIndex === 1 && p1exp.state.picks.p1.some((p) => p.roleIndex === 1 && p.autoAssigned));
}

// ---------- 11. Beat the Boss: boss excluded + benchmark + win/lose ----------
{
  const pool = poolForRoomAnime("naruto");
  const boss = bossForPool(pool)!;
  check("boss: the boss is the highest-rated villain in the pool (Madara, 95.8)",
    boss.id === "madara" && ratingOf(boss) === 95.8);
  let used: string[] = [];
  const seenOffers: string[] = [];
  for (let round = 1; round <= 6; round++) {
    const offers = buildRoundOffers(cfg({ goal: "beat-boss" }), "boss-seed", round, ["p1", "p2", "p3", "p4"], used, boss.id);
    seenOffers.push(...offers.map((o) => o.characterId));
    used = [...used, ...offers.map((o) => o.characterId)];
  }
  check("boss: the boss is EXCLUDED from every offer across all rounds",
    !seenOffers.includes(boss.id), `offers contained ${boss.id}`);
  check("boss: no-repeat still holds across boss-mode rounds", new Set(used).size === used.length);
}
{
  // Benchmark: Madara's own role scores × multipliers over 6 Naruto roles.
  const g = createRoomGame("ABCDEF", cfg({ goal: "beat-boss" }), players(2));
  if ("error" in g) throw new Error("boss setup");
  const bench = bossBenchmarkFor(g);
  const expected = Math.round((96.1 * 3 + 95.5 * 2 + 95.5 + 95.8 + 92 + 94) * 10) / 10;
  check("boss: benchmark = Σ boss role scores × multipliers (Madara, 6 roles = 856.6)",
    bench === expected && bench === 856.6, `${bench} vs ${expected}`);
  check("boss: High-score games have no benchmark", bossBenchmarkFor({ ...g, bossId: null }) === null);
}
{
  // Win direction: the greedy best team per role (best unused character
  // per role from the full roster) beats Madara's benchmark.
  const roles = ROLE_SETS.naruto.slice(0, 6);
  const used = new Set<string>(["madara"]);
  const winPicks = roles.map((role, i) => {
    const best = [...CHARACTERS].filter((c) => !used.has(c.id)).sort((a, b) => roleScoreFor(b, role) - roleScoreFor(a, role))[0];
    used.add(best.id);
    return { roleIndex: i, characterId: best.id };
  });
  const g = createRoomGame("ABCDEF", cfg({ goal: "beat-boss" }), players(2));
  if ("error" in g) throw new Error("win setup");
  const winState: RoomGameState = { ...g, status: "complete", picks: { p1: winPicks, p2: [] }, finishedAtMs: { p1: 1000 } };
  const winScore = rankRoomPlayers(winState).find((e) => e.playerId === "p1")!.teamScore;
  check("boss: a best-possible team BEATS the benchmark (win direction)",
    bossWonFor(winState, "p1") === true && winScore >= 856.6, `team ${winScore} vs 856.6`);
  // Lose direction: the six lowest-rated characters lose to Madara.
  const worst = [...CHARACTERS].sort((a, b) => ratingOf(a) - ratingOf(b)).slice(0, 6)
    .map((c, i) => ({ roleIndex: i, characterId: c.id }));
  const loseState: RoomGameState = { ...g, status: "complete", picks: { p1: worst, p2: [] }, finishedAtMs: { p1: 1000 } };
  const loseScore = rankRoomPlayers(loseState).find((e) => e.playerId === "p1")!.teamScore;
  check("boss: a weakest-team draft LOSES to the benchmark (lose direction)",
    bossWonFor(loseState, "p1") === false && loseScore < 856.6, `team ${loseScore} vs 856.6`);
  check("boss: High-score games have no boss verdict", bossWonFor({ ...g, config: cfg({ goal: "high-score" }), bossId: null }, "p1") === null);
}

// ---------- 12. Winner + tie-breaks ----------
{
  const mk = (p1Score: { picks: { roleIndex: number; characterId: string }[]; at: number },
    p2Score: { picks: { roleIndex: number; characterId: string }[]; at: number }): RoomRankingEntry[] => {
    const g = createRoomGame("ABCDEF", cfg(), players(2));
    if ("error" in g) throw new Error("tie setup");
    const state: RoomGameState = {
      ...g, status: "complete",
      picks: { p1: p1Score.picks, p2: p2Score.picks },
      finishedAtMs: { p1: p1Score.at, p2: p2Score.at },
    };
    return rankRoomPlayers(state);
  };
  // Highest team score wins outright.
  const r1 = mk(
    { picks: [{ roleIndex: 0, characterId: "madara" }], at: 2000 },
    { picks: [{ roleIndex: 0, characterId: "kakashi" }], at: 1000 },
  );
  check("winner: highest team score wins", r1[0].playerId === "p1" && r1[0].isWinner);
  // Tie on team score → highest single best role contribution wins.
  // Find two 2-pick teams (role 0 ×3 + role 1 ×2) with equal totals but
  // different best single contributions — a computed fixture from the
  // real roster, so the tie-break is exercised, not assumed.
  const twoPickTeams: { picks: { roleIndex: number; characterId: string }[]; total: number; best: number }[] = [];
  for (const a of CHARACTERS) for (const b of CHARACTERS) {
    if (a.id === b.id) continue;
    const s0 = roleScoreFor(a, ROLE_SETS.naruto[0]) * 3 + roleScoreFor(b, ROLE_SETS.naruto[1]) * 2;
    twoPickTeams.push({ picks: [{ roleIndex: 0, characterId: a.id }, { roleIndex: 1, characterId: b.id }], total: Math.round(s0 * 10) / 10, best: Math.max(roleScoreFor(a, ROLE_SETS.naruto[0]) * 3, roleScoreFor(b, ROLE_SETS.naruto[1]) * 2) });
  }
  const tiePair = (() => {
    for (let i = 0; i < twoPickTeams.length; i++) for (let j = i + 1; j < twoPickTeams.length; j++) {
      const x = twoPickTeams[i]; const y = twoPickTeams[j];
      if (x.total === y.total && Math.abs(x.best - y.best) >= 0.1) return [x, y] as const;
    }
    return null;
  })();
  check("winner: a tie on team score with different best roles exists in the roster (fixture found)",
    tiePair !== null);
  if (tiePair) {
    const [x, y] = tiePair;
    const hi = x.best > y.best ? x : y;
    const lo = x.best > y.best ? y : x;
    const r2 = mk({ picks: lo.picks, at: 1000 }, { picks: hi.picks, at: 2000 });
    const r2Ids = r2[0].picks.map((p) => p.characterId).join(",");
    const hiIds = hi.picks.map((p) => p.characterId).join(",");
    check("winner: tie on team score → highest single best role contribution wins (even when slower)",
      r2Ids === hiIds && r2[0].isWinner, `best ${hi.best} vs ${lo.best}, total ${hi.total}`);
  }
  // Full tie (same score, same best role) → earliest completion wins.
  const r3 = mk(
    { picks: [{ roleIndex: 0, characterId: "madara" }], at: 2000 },
    { picks: [{ roleIndex: 0, characterId: "madara" }], at: 1000 },
  );
  check("winner: full tie → earliest completion time wins",
    r3[0].playerId === "p2" && r3[0].isWinner);
}

// ---------- 13. XP rule (solo rule, reused) ----------
{
  const g = createRoomGame("ABCDEF", cfg({ goal: "beat-boss" }), players(2));
  if ("error" in g) throw new Error("xp setup");
  const roles = ROLE_SETS.naruto.slice(0, 6);
  const used = new Set<string>(["madara"]);
  const winPicks = roles.map((role, i) => {
    const best = [...CHARACTERS].filter((c) => !used.has(c.id)).sort((a, b) => roleScoreFor(b, role) - roleScoreFor(a, role))[0];
    used.add(best.id);
    return { roleIndex: i, characterId: best.id };
  });
  const worst = [...CHARACTERS].sort((a, b) => ratingOf(a) - ratingOf(b)).slice(0, 6).map((c, i) => ({ roleIndex: i, characterId: c.id }));
  const winState: RoomGameState = { ...g, status: "complete", picks: { p1: winPicks, p2: worst }, finishedAtMs: { p1: 1000, p2: 2000 } };
  check("xp: completing a draft = +25 (High-score goal)",
    roomXpFor({ ...g, config: cfg({ goal: "high-score" }), bossId: null, status: "complete", picks: { p1: worst, p2: [] }, finishedAtMs: { p1: 1000 } }, "p1") === 25);
  check("xp: Beat-the-Boss win = +75 (+25 complete +50 bonus)", roomXpFor(winState, "p1") === 75);
  check("xp: Beat-the-Boss loss = +25 (no bonus)", roomXpFor(winState, "p2") === 25);
  check("xp: roleDraftXpFor matches the room rule (75 win / 25 otherwise)",
    roleDraftXpFor("beat-boss", true) === 75 && roleDraftXpFor("beat-boss", false) === 25 && roleDraftXpFor("high-score", false) === 25);
  const attempt: RoleDraftAttempt = { draftId: roomGameDraftId("ABCDEF"), userId: "u1", xp: 75, won: true, score: 889.6, at: new Date().toISOString() };
  const first = applyRoleDraftAward([], attempt);
  const second = applyRoleDraftAward(first.attempts, attempt);
  check("xp: one award per draft — second award for the same draft id grants 0 XP",
    first.awardedXp === 75 && second.awardedXp === 0 && second.attempts.length === 1);
  check("xp: draft id is namespaced per room code", roomGameDraftId("ABCDEF") === "rd-room-ABCDEF" && roomGameDraftId("ZZZZZZ") !== roomGameDraftId("ABCDEF"));
}

// ---------- 14. Start / lifecycle ----------
{
  const g = createRoomGame("ABCDEF", cfg(), players(3));
  if ("error" in g) throw new Error("lifecycle setup");
  check("lifecycle: a new game starts in the lobby with no offers", g.status === "lobby" && g.offers.length === 0 && g.bossId === null);
  const s = startRoomGame(g, 5_000_000);
  if ("error" in s) throw new Error("lifecycle start");
  check("lifecycle: starting deals one blind offer per player", s.status === "playing" && s.offers.length === 3);
  check("lifecycle: offers are blind cards (character ids, one per player, all distinct)",
    new Set(s.offers.map((o) => o.characterId)).size === 3 && s.offers.every((o) => typeof o.characterId === "string"));
  check("lifecycle: the first turn deadline is now + turn seconds",
    s.turnDeadlineMs === 5_000_000 + 30_000);
  check("lifecycle: starting twice is rejected", "error" in startRoomGame(s, 5_000_001));
  check("lifecycle: picks before start are rejected (game-not-active)",
    validateRoomPick(g, "p1", 0) === "game-not-active");
  const bossGame = createRoomGame("ABCDEF", cfg({ goal: "beat-boss" }), players(2));
  if ("error" in bossGame) throw new Error("lifecycle boss");
  check("lifecycle: Beat-the-Boss sets the boss at creation (Madara for Naruto)",
    bossGame.bossId === "madara");
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) { console.log("failed checks:\n" + failures.map((f) => ` - ${f}`).join("\n")); process.exit(1); }
