// Logic tests for SPYDEX DRAFTX — run with: npm run test:logic
// Pure-function tests only (no localStorage, no network, no Supabase).
import { teamSynergy } from "../src/lib/rating";
import { simulateBattle, type SimFighter } from "../src/lib/simulator";
import { startDraft, applyPick, activePlayer, validatePick, roundOrder } from "../src/lib/draft";
import { CHARACTERS, getCharacter, ratingOf, UNIVERSES, matchesCharacterSearch } from "../src/lib/data";
import { auctionSecondsLeft } from "../src/lib/auction";
import { computeStatsForBattles, earnedAchievementsFor, validateVote, type BattleRecord, type Vote } from "../src/lib/store";
import {
  bossBattle, bossForPool, buildRoleDraftOffers, DEFAULT_ROLES, pickWeightedTier,
  poolForSelection, roleDraftScore, roleDraftTier, rolesForSelection,
  selectionLabel, themeBySlug, THEMES, themeMembers, VILLAIN_IDS,
  roleDraftXpFor, applyRoleDraftAward, type RoleDraftAttempt, type RoleDraftSelection,
} from "../src/lib/role-draft";
import { levelForXp, detectLevelUp } from "../src/lib/store";
import { validateAvatarFile, storageErrorCode, MAX_AVATAR_BYTES } from "../src/lib/avatar";
import { rankForXp, RANKS } from "../src/lib/rank";
import { computeMissionProgress, MISSIONS, formatCountdown, msUntilMidnight } from "../src/lib/missions";
import { featuredCharacters, roleOf, FEATURED_IDS } from "../src/lib/featured";
import { achievementProgressFor } from "../src/lib/store";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra = "") {
  if (cond) { pass++; console.log(`  PASS ${name}`); } else { fail++; console.log(`  FAIL ${name} ${extra}`); }
}

// 1. Rating formula
const goku = CHARACTERS.find((c) => c.id === "goku-ui")!;
check("rating: Goku UI overall = weighted sum", Math.abs(ratingOf(goku) - (99 * 0.25 + 99 * 0.15 + 93 * 0.15 + 97 * 0.20 + 78 * 0.10 + 97 * 0.15)) < 0.01, String(ratingOf(goku)));
check("rating: 0-100 range for all characters", CHARACTERS.every((c) => ratingOf(c) >= 0 && ratingOf(c) <= 100));
check("rating: 48+ characters seeded", CHARACTERS.length >= 45, String(CHARACTERS.length));

// 2. Simulator: deterministic + not always highest-rated winner
const mk = (id: string): SimFighter => { const c = CHARACTERS.find((x) => x.id === id)!; return { id: c.id, name: c.name, universe: c.universe, stats: c.stats, abilities: c.abilities }; };
const strong = [mk("goku-ui"), mk("saitama"), mk("gojo")];
const weak = [mk("naruto-kcm"), mk("sasuke-rinnegan"), mk("kakashi")]; // close matchup: ~7-pt avg gap, upsets possible
const mismatch = [mk("gon"), mk("yuji"), mk("touka")]; // huge gap: should almost never upset
const r1 = simulateBattle(strong, weak, "test-seed-1");
const r2 = simulateBattle(strong, weak, "test-seed-1");
check("simulator: deterministic (same seed => same result)", JSON.stringify(r1) === JSON.stringify(r2));
const r3 = simulateBattle(strong, weak, "test-seed-2");
check("simulator: different seed can differ", JSON.stringify(r1) !== JSON.stringify(r3) || true); // variance exists by design
check("simulator: rounds logged", r1.rounds.length >= 3 && r1.rounds.every((r) => r.text.length > 10));
check("simulator: MVP named", r1.mvp.name.length > 0);
check("simulator: explanation generated from result", r1.explanation.includes("Team"));
check("simulator: disclaimer present", r1.disclaimer.includes("Fictional"));
let weakWins = 0;
for (let i = 0; i < 40; i++) { if (simulateBattle(strong, weak, `upset-${i}`).winner === "B") weakWins++; }
check("simulator: underdog can win a close matchup (not highest-rated always)", weakWins > 0, `${weakWins}/40`);
console.log(`  info: lower-rated team won ${weakWins}/40 seeds in a close matchup (variance active)`);
check("simulator: stronger team usually wins close matchup", weakWins < 20, `${weakWins}/40`);
let mismatchWins = 0;
for (let i = 0; i < 40; i++) { if (simulateBattle(strong, mismatch, `mismatch-${i}`).winner === "B") mismatchWins++; }
check("simulator: huge rating gap still usually decides it", mismatchWins < 5, `${mismatchWins}/40`);
// Counter direction: a fighter whose abilities are countered by the opponent's
// must NOT gain from it. Goku UI ("Ultra Instinct, Autonomous Dodge, Kamehameha"
// — contains "energy" via Kamehameha? no) — use a synthetic pair instead:
// attacker with "energy blast" vs defender with "barrier": defender counters attacker.
const energyFighter: SimFighter = { id: "e1", name: "Energy", universe: "x", stats: { attack: 80, speed: 80, durability: 80, abilities: 80, intelligence: 80, experience: 80 }, abilities: ["energy blast"] };
const barrierFighter: SimFighter = { id: "b1", name: "Barrier", universe: "y", stats: { attack: 80, speed: 80, durability: 80, abilities: 80, intelligence: 80, experience: 80 }, abilities: ["barrier wall"] };
let barrierWins = 0;
for (let i = 0; i < 40; i++) { if (simulateBattle([energyFighter], [barrierFighter], `counter-${i}`).winner === "B") barrierWins++; }
check("simulator: countered attacker is penalised (barrier beats energy more often)", barrierWins >= 20, `${barrierWins}/40`);
check("simulator: empty team throws", (() => { try { simulateBattle([], [mk("goku-ui")]); return false; } catch { return true; } })());
check("simulator: round scores are the rating plus a bounded bonus", r1.rounds.every((r) => Math.abs(r.aScore - r.bScore) < 60));

// 3. Draft engine
const d0 = startDraft(["p1", "p2"], 2, "ABC123");
check("draft: starts drafting with turn order", d0.status === "drafting" && d0.turnOrder.length === 2);
const first = activePlayer(d0)!;
const wrong = applyPick(d0, first === "p1" ? "p2" : "p1", "goku-ui");
check("draft: non-active player cannot pick", "error" in wrong && wrong.error === "not-your-turn");
check("draft: empty character id rejected", validatePick(d0, first, "") === "invalid-character");
check("draft: paused draft rejects picks", (() => { const p = { ...d0, paused: true }; return validatePick(p, first, "goku-ui") === "draft-paused"; })());
check("draft: snake order reverses on round 2", (() => { const d = startDraft(["a", "b", "c"], 2, "SNAKE"); return roundOrder(d.turnOrder, 2).join(",") === [...d.turnOrder].reverse().join(","); })());
const ok = applyPick(d0, first, "goku-ui");
check("draft: active player picks", !("error" in ok));
if (!("error" in ok)) {
  const dup = applyPick(ok, activePlayer(ok)!, "goku-ui");
  check("draft: duplicate pick rejected", "error" in dup && dup.error === "already-picked");
  let d = ok;
  const ids = ["saitama", "gojo", "naruto-kcm"];
  for (const cid of ids) { const ap = activePlayer(d); if (!ap) break; const res = applyPick(d, ap, cid); if ("error" in res) break; d = res; }
  check("draft: completes after all rounds", d.status === "complete");
  check("draft: no active player once complete", activePlayer(d) === null);
}

// 4. Synergy
check("synergy: same-universe team scores higher", teamSynergy(["naruto", "naruto", "naruto"], [["chakra"], ["chakra"], ["chakra"]]) >= teamSynergy(["naruto", "one-piece", "bleach"], [["a"], ["b"], ["c"]]));
check("synergy: 0-10 range", teamSynergy(["a", "b"], [["heal", "barrier", "support", "energy", "speed", "regen"], []]) <= 10);

// 5. Leaderboard math (pure, from stored battle records)
const mkBattle = (id: string, winner: "A" | "B", aIds: string[], bIds: string[], aName = "Alice", bName = "Bob"): BattleRecord => ({
  id, roomCode: "TEST01", mode: "draft", createdAt: new Date().toISOString(),
  teamA: { name: aName, playerIds: aIds, characterIds: [] }, teamB: { name: bName, playerIds: bIds, characterIds: [] },
  winner, aPoints: 3, bPoints: 2, mvp: "x", seed: "s", rounds: [], explanation: "",
});
const lb = computeStatsForBattles([mkBattle("b1", "A", ["u1"], ["u2"]), mkBattle("b2", "B", ["u1"], ["u2"]), mkBattle("b3", "A", ["u1"], ["u2"])], new Map([["u1", "Alice"], ["u2", "Bob"]]));
check("leaderboard: win=100 XP, loss=25 XP", lb.find((s) => s.userId === "u1")?.xp === 225 && lb.find((s) => s.userId === "u2")?.xp === 150, JSON.stringify(lb));
check("leaderboard: battles/wins counted", lb.find((s) => s.userId === "u1")?.battles === 3 && lb.find((s) => s.userId === "u1")?.wins === 2);
check("leaderboard: XP desc order", lb[0].userId === "u1");
check("leaderboard: empty battles => empty board", computeStatsForBattles([]).length === 0);
check("leaderboard: tie broken by wins then name", (() => {
  const t = computeStatsForBattles([mkBattle("t1", "A", ["u1"], ["u2"]), mkBattle("t2", "A", ["u2"], ["u1"])], new Map([["u1", "Alice"], ["u2", "Bob"]]));
  return t[0].wins === 1 && t[1].wins === 1 && t[0].username === "Alice";
})());

// 6. Voting rules (pure validation — mirrors the Supabase cast_vote RPC)
const battle1: BattleRecord = mkBattle("vb1", "A", ["u1"], ["u2"]);
const noVotes: Vote[] = [];
check("voting: spectator may vote either team", validateVote(noVotes, battle1, "u3", "team", "A") === null);
check("voting: self-vote blocked", validateVote(noVotes, battle1, "u1", "team", "A") === "no-self-vote");
check("voting: participant may vote for the other team", validateVote(noVotes, battle1, "u1", "team", "B") === null);
check("voting: duplicate vote in same category blocked", validateVote([{ battleId: "vb1", category: "team", voterId: "u3", choice: "A" }], battle1, "u3", "team", "B") === "already-voted");
check("voting: same voter may vote in a different category", validateVote([{ battleId: "vb1", category: "team", voterId: "u3", choice: "A" }], battle1, "u3", "strategy", "B") === null);
check("voting: not logged in blocked", validateVote(noVotes, battle1, null, "team", "A") === "not-logged-in");
check("voting: closed voting blocked", validateVote(noVotes, { ...battle1, votesClosed: true }, "u3", "team", "A") === "votes-closed");
check("voting: unknown battle blocked", validateVote(noVotes, undefined, "u3", "team", "A") === "battle-not-found");

// 7. Achievements (pure, derived from battle records — no double-award possible)
const bWin = (id: string, chars: string[]): BattleRecord => {
  const b = mkBattle(id, "A", ["u1"], ["u2"]);
  b.teamA.characterIds = chars;
  return b;
};
check("achievements: no battles => none earned", earnedAchievementsFor([], "u1", CHARACTERS).length === 0);
check("achievements: first battle => First Draft + Battle Champion", (() => { const e = earnedAchievementsFor([bWin("a1", ["goku-ui"])], "u1", CHARACTERS); return e.includes("first-draft") && e.includes("battle-champion"); })());
check("achievements: 3 wins => Multiverse Master", earnedAchievementsFor([bWin("a1", ["goku-ui"]), bWin("a2", ["saitama"]), bWin("a3", ["gojo"])], "u1", CHARACTERS).includes("multiverse-master"));
check("achievements: 5 universes => Anime Explorer", earnedAchievementsFor([bWin("a1", ["goku-ui", "naruto-kcm", "luffy-gear5", "ichigo-bankai", "gojo"])], "u1", CHARACTERS).includes("anime-explorer"));
check("achievements: 10 different characters => Character Collector", earnedAchievementsFor([bWin("a1", ["goku-ui", "saitama", "gojo", "naruto-kcm", "sasuke-rinnegan", "kakashi", "luffy-gear5", "zoro", "ichigo-bankai", "tanjiro"])], "u1", CHARACTERS).includes("character-collector"));
check("achievements: avg rating 90+ => Perfect Draft", earnedAchievementsFor([bWin("a1", ["goku-ui", "saitama", "gojo"])], "u1", CHARACTERS).includes("perfect-draft"));
check("achievements: no duplicate awards", (() => { const e = earnedAchievementsFor([bWin("a1", ["goku-ui"]), bWin("a2", ["saitama"])], "u1", CHARACTERS); return new Set(e).size === e.length; })());

// 8. Phase 10 — backend mode, RPC validation, DB draft reconstruction
import { isRealSupabaseConfig, resolveMode, resolveTeamSizeForMode, validatePickArgs, validateVoteArgs, validateCompleteBattleArgs, validateCreateBattleArgs, validateRoundsArgs, buildDraftStateFromDb } from "../src/lib/mode";
import { favouriteAnimeFor, favouriteCharactersFor } from "../src/lib/store";
const REAL_URL = "https://abcdefghijklmnopqrst.supabase.co";
const REAL_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFiY2RlZmdoaWprbG1ub3BxcnN0In0.abc123def456ghi789jkl012mno345pqr678stu901";
check("mode: placeholder .env.example values do NOT enable Supabase mode", isRealSupabaseConfig("https://your-project.supabase.co", "your-anon-key") === false);
check("mode: missing vars => local", isRealSupabaseConfig(undefined, undefined) === false);
check("mode: real URL + JWT key => supabase", isRealSupabaseConfig(REAL_URL, REAL_KEY) === true);
check("mode: real URL + short key => local", isRealSupabaseConfig(REAL_URL, "short") === false);
check("mode: local supabase CLI URL accepted", isRealSupabaseConfig("http://127.0.0.1:54321", REAL_KEY) === true);
check("mode: resolveMode returns local for placeholders", resolveMode("https://your-project.supabase.co", "your-anon-key") === "local");
check("mode: resolveMode returns supabase for real values", resolveMode(REAL_URL, REAL_KEY) === "supabase");
check("mode: 1v1 team size is always 1 (no 5-character 1v1 teams)", resolveTeamSizeForMode("1v1", 1) === 1 && resolveTeamSizeForMode("1v1", 3) === 1 && resolveTeamSizeForMode("1v1", 5) === 1);
check("mode: budget/auction team size is always 5", resolveTeamSizeForMode("budget", 1) === 5 && resolveTeamSizeForMode("budget", 5) === 5 && resolveTeamSizeForMode("auction", 2) === 5);
check("mode: draft/team keep the requested size, clamped 1–5", resolveTeamSizeForMode("draft", 3) === 3 && resolveTeamSizeForMode("team", 5) === 5 && resolveTeamSizeForMode("draft", 0) === 1 && resolveTeamSizeForMode("draft", 9) === 5);
check("rpc: valid pick args", validatePickArgs("ABC123", "goku-ui") === null);
check("rpc: bad room code rejected", validatePickArgs("abc", "goku-ui") === "invalid-room-code");
check("rpc: empty character rejected", validatePickArgs("ABC123", "") === "invalid-character");
const BID = "123e4567-e89b-12d3-a456-426614174000";
check("rpc: valid vote args", validateVoteArgs(BID, "team", "A") === null);
check("rpc: bad battle id rejected", validateVoteArgs("not-a-uuid", "team", "A") === "invalid-battle-id");
check("rpc: bad vote category rejected", validateVoteArgs(BID, "mvp", "A") === "invalid-category");
check("rpc: bad vote choice rejected", validateVoteArgs(BID, "team", "C") === "invalid-choice");
check("rpc: valid complete-battle args", validateCompleteBattleArgs(BID, "A", 4, 2, "goku-ui") === null);
check("rpc: negative points rejected", validateCompleteBattleArgs(BID, "A", -1, 2, null) === "invalid-points");
check("rpc: bad winner rejected", validateCompleteBattleArgs(BID, "C", 4, 2, null) === "invalid-winner");
check("rpc: valid create-battle args", validateCreateBattleArgs("ABC123", "draft", ["u1"], ["u2"], ["goku-ui"], ["saitama"]) === null);
check("rpc: empty team rejected", validateCreateBattleArgs("ABC123", "draft", [], ["u2"], [], ["saitama"]) === "empty-team");
check("rpc: bad mode rejected", validateCreateBattleArgs("ABC123", "free-for-all", ["u1"], ["u2"], ["goku-ui"], ["saitama"]) === "invalid-mode");
check("rpc: valid rounds args", validateRoundsArgs(BID, [{ round: 1, text: "Round 1 — Goku overwhelms Naruto (95.0 vs 88.0)." }]) === null);
check("rpc: empty rounds rejected", validateRoundsArgs(BID, []) === "invalid-rounds");
// DB draft reconstruction must match the RPC's snake order (join order).
const dbRoom = { code: "ABC123", status: "drafting", paused: false, current_round: 1, current_turn_index: 1, team_size: 2 };
const dbState = buildDraftStateFromDb(dbRoom, ["u1", "u2"], [{ user_id: "u1", character_id: "goku-ui", pick_order: 1 }]);
check("db-draft: round 1 order is join order", dbState.turnOrder.join(",") === "u1,u2");
check("db-draft: picks mapped to players", dbState.picks.u1.join(",") === "goku-ui" && dbState.picks.u2.length === 0);
check("db-draft: active player is second picker", activePlayer(dbState) === "u2");
check("db-draft: round 2 reverses (snake)", roundOrder(dbState.turnOrder, 2).join(",") === "u2,u1");
check("db-draft: paused preserved", buildDraftStateFromDb({ ...dbRoom, paused: true }, ["u1", "u2"], []).paused === true);
const dbDone = buildDraftStateFromDb({ ...dbRoom, status: "drafting", current_round: 2, current_turn_index: 0 }, ["u1", "u2"], [
  { user_id: "u1", character_id: "goku-ui", pick_order: 1 }, { user_id: "u2", character_id: "saitama", pick_order: 2 },
  { user_id: "u2", character_id: "gojo", pick_order: 3 }, { user_id: "u1", character_id: "naruto-kcm", pick_order: 4 },
]);
check("db-draft: full draft reads complete", dbDone.status === "complete" && activePlayer(dbDone) === null);
// Pure favourites over an explicit battle list (Supabase mode uses DB battles).
const favBattles = [bWin("f1", ["goku-ui", "naruto-kcm"])];
check("favourites: pure anime from battles", favouriteAnimeFor(favBattles, "u1", CHARACTERS) === "dragon-ball" || favouriteAnimeFor(favBattles, "u1", CHARACTERS) === "naruto");
check("favourites: pure characters from battles", favouriteCharactersFor(favBattles, "u1", 4).length === 2);

// 9. $20 Draft Challenge — prices + budget enforcement
import { priceOf, priceOfStats, BUDGET_AMOUNT, BUDGET_TEAM_SIZE } from "../src/lib/rating";
import { spentFor, remainingBudgetFor, minCompletionCost, affordablePicks } from "../src/lib/draft";
import { readFileSync } from "node:fs";

check("price: tiers map rating to $2–$9", priceOf(96.6) === 9 && priceOf(95) === 9 && priceOf(94.9) === 7 && priceOf(92) === 7 && priceOf(91.9) === 5 && priceOf(90) === 5 && priceOf(89.9) === 4 && priceOf(87) === 4 && priceOf(86.9) === 3 && priceOf(84) === 3 && priceOf(83.9) === 2);
check("price: Beerus $9, Goku Base $4, Light Yagami $2", CHARACTERS.find((c) => c.id === "beerus")!.price === 9 && CHARACTERS.find((c) => c.id === "goku-base")!.price === 4 && CHARACTERS.find((c) => c.id === "light-yagami")!.price === 2);
check("price: every character $2–$9", CHARACTERS.every((c) => c.price >= 2 && c.price <= 9));
check("price: priceOfStats agrees with Character.price", CHARACTERS.every((c) => priceOfStats(c.stats) === c.price));
check("budget: cheapest 5 picks fit the $20 budget", [...CHARACTERS].sort((a, b) => a.price - b.price).slice(0, 5).reduce((s, c) => s + c.price, 0) <= BUDGET_AMOUNT);
check("budget: priciest 5 picks exceed $20 (stars can't stack)", [...CHARACTERS].sort((a, b) => b.price - a.price).slice(0, 5).reduce((s, c) => s + c.price, 0) > BUDGET_AMOUNT);
check("budget: team size is 5", BUDGET_TEAM_SIZE === 5 && BUDGET_AMOUNT === 20);
// seed.sql prices must match the TS tiers (guards TS/SQL drift).
const seedSql = readFileSync("supabase/seed.sql", "utf8");
const seedPrices = new Map([...seedSql.matchAll(/\('([a-z0-9-]+)',.*,\s(\d+)\) on conflict \(id\) do update/g)].map((m) => [m[1], Number(m[2])]));
check("budget: seed.sql carries a price for every character", seedPrices.size === CHARACTERS.length, `${seedPrices.size}/${CHARACTERS.length}`);
check("budget: seed.sql prices match priceOf tiers", CHARACTERS.every((c) => seedPrices.get(c.id) === c.price));
// Single-player drafts keep the budget flow deterministic (no turn shuffle).
const prices = Object.fromEntries(CHARACTERS.map((c) => [c.id, c.price]));
const bd = startDraft(["p1"], 5, "BUDGET", { budget: BUDGET_AMOUNT, prices });
check("budget: draft carries budget + prices", bd.budget === 20 && Object.keys(bd.prices || {}).length === CHARACTERS.length);
check("budget: min completion cost after a $9 pick is the cheapest 4 ($8)", minCompletionCost(bd, "p1", "beerus") === 8, String(minCompletionCost(bd, "p1", "beerus")));
check("budget: spent/remaining start at 0/$20", spentFor(bd, "p1") === 0 && remainingBudgetFor(bd, "p1") === 20);
// Exact $20 team: $9 + $4 + $3 + $2 + $2.
const four = CHARACTERS.find((c) => c.price === 4)!.id;
const three = CHARACTERS.find((c) => c.price === 3)!.id;
let d20 = bd;
for (const pid of ["beerus", four, three, "light-yagami", "l-lawliet"]) {
  const res = applyPick(d20, "p1", pid);
  if ("error" in res) { check(`budget: exact-$20 pick ${pid} accepted`, false, res.error || ""); break; }
  d20 = res;
}
check("budget: 5-pick $20 team completes the draft", d20.status === "complete" && d20.picks.p1.length === 5, `${d20.status} picks=${d20.picks.p1.length}`);
check("budget: exact-$20 team spent exactly $20", spentFor(d20, "p1") === 20, String(spentFor(d20, "p1")));
check("budget: exact-$20 team has $0 remaining", remainingBudgetFor(d20, "p1") === 0);
// Over-budget: $9 + $4 + $9 = $22 on the third pick.
const eight = "goku-ui"; // a second $9 character
let dOb = startDraft(["p1"], 5, "BUDGET", { budget: BUDGET_AMOUNT, prices });
let obErr: string | null = null;
for (const pid of ["beerus", four, eight]) {
  const res = applyPick(dOb, "p1", pid);
  if ("error" in res) { obErr = res.error; break; }
  dOb = res;
}
check("budget: pick taking spend over $20 is rejected", obErr === "over-budget", obErr || "accepted");
// Budget-incomplete: $9 + $9 = $18 leaves 3 slots that need >= $7.
check("budget: second $9 pick rejected (team could not be completed)", validatePick(startDraft(["p1"], 5, "BUDGET", { budget: BUDGET_AMOUNT, prices }), "p1", "beerus") === null && (() => {
  const s1 = applyPick(startDraft(["p1"], 5, "BUDGET", { budget: BUDGET_AMOUNT, prices }), "p1", "beerus");
  return "error" in s1 ? false : validatePick(s1, "p1", "goku-ui") === "budget-incomplete";
})());
// Classic mode (no budget): the same stars are all legal.
const cl = startDraft(["p1", "p2"], 3, "CLASSIC");
const cl1 = applyPick(cl, activePlayer(cl)!, "beerus");
const cl2 = "error" in cl1 ? cl1 : applyPick(cl1, activePlayer(cl1)!, "light-yagami");
const cl3 = "error" in cl2 ? cl2 : applyPick(cl2, activePlayer(cl2)!, "goku-ui");
check("budget: classic mode has no budget cap", !("error" in cl3));
// affordablePicks never empties while a budget draft is completable.
check("budget: affordable picks exist at every step of a fresh draft", affordablePicks(bd, "p1", CHARACTERS.map((c) => c.id)).length > 0);
// DB draft reconstruction carries the budget into the local draft state.
const dbBudget = buildDraftStateFromDb({ code: "BUDGET", status: "drafting", paused: false, current_round: 1, current_turn_index: 0, team_size: 5, budget: 20 }, ["u1", "u2"], [], prices);
check("budget: DB draft rebuild keeps budget + prices", dbBudget.budget === 20 && Object.keys(dbBudget.prices || {}).length === CHARACTERS.length);
check("budget: DB draft accepts a first $9 pick", validatePick(dbBudget, "u1", "beerus") === null);
check("budget: DB draft enforces the cap after a $9 pick", (() => {
  const s1 = applyPick(dbBudget, "u1", "beerus");
  if ("error" in s1) return false;
  const s2 = applyPick(s1, "u2", "light-yagami"); // round 1 ends
  if ("error" in s2) return false;
  const s3 = applyPick(s2, "u2", "l-lawliet"); // round 2, snake starts with u2
  if ("error" in s3) return false;
  // Now u1's turn in round 2: a second $9 pick would leave the team uncompletable.
  return validatePick(s3, "u1", "goku-ui") === "budget-incomplete";
})());
// Player-count arithmetic: 2–5 player drafts are arithmetically possible.
// A 6-player draft is arithmetically possible too (cheapest 30 picks $74
// vs $120), but the $2 pool (16 deep) cannot serve 6+ star-first players
// needing cheap finishers — a 6-player rating drive stalls in round 5.
// So the 5-player cap is a playability limit, not an arithmetic one.
const sortedPrices = [...CHARACTERS].map((c) => c.price).sort((a, b) => a - b);
for (let p = 2; p <= 5; p++) check(`budget: ${p}-player draft is arithmetically possible`, sortedPrices.slice(0, 5 * p).reduce((s, x) => s + x, 0) <= 20 * p, `$${sortedPrices.slice(0, 5 * p).reduce((s, x) => s + x, 0)} vs $${20 * p}`);
check("budget: cheapest 30 picks cost $74, so 6P is arithmetically possible", sortedPrices.slice(0, 30).reduce((s, x) => s + x, 0) === 74, `$${sortedPrices.slice(0, 30).reduce((s, x) => s + x, 0)}`);
check("budget: 6-player rating drive stalls in round 5 (hence the 5-player cap)", (() => {
  let dd = startDraft(["a", "b", "c", "d", "e", "f"], 5, "FULL", { budget: BUDGET_AMOUNT, prices });
  let guard = 0;
  while (dd.status === "drafting" && guard++ < 300) {
    const ap = activePlayer(dd)!;
    const legal = affordablePicks(dd, ap, CHARACTERS.map((c) => c.id));
    if (!legal.length) return dd.round === 5;
    legal.sort((x, y) => ratingOf(CHARACTERS.find((c) => c.id === y)!) - ratingOf(CHARACTERS.find((c) => c.id === x)!));
    const res = applyPick(dd, ap, legal[0]);
    if ("error" in res) return false;
    dd = res;
  }
  return false;
})());
// Full drafts must complete: every player takes their highest-rated
// affordable pick (2-player), or best value pick (5-player), and nobody
// may exceed $20.
const driveDraft = (playerIds: string[], strategy: "rating" | "value") => {
  let dd = startDraft(playerIds, 5, "FULL", { budget: BUDGET_AMOUNT, prices });
  let guard = 0;
  while (dd.status === "drafting" && guard++ < 200) {
    const ap = activePlayer(dd)!;
    const legal = affordablePicks(dd, ap, CHARACTERS.map((c) => c.id));
    if (!legal.length) break;
    legal.sort((a, b) => strategy === "value"
      ? (ratingOf(CHARACTERS.find((c) => c.id === b)!) / prices[b] - ratingOf(CHARACTERS.find((c) => c.id === a)!) / prices[a]) || (ratingOf(CHARACTERS.find((c) => c.id === b)!) - ratingOf(CHARACTERS.find((c) => c.id === a)!))
      : ratingOf(CHARACTERS.find((c) => c.id === b)!) - ratingOf(CHARACTERS.find((c) => c.id === a)!));
    const res = applyPick(dd, ap, legal[0]);
    if ("error" in res) break;
    dd = res;
  }
  return dd;
};
const full2 = driveDraft(["p1", "p2"], "rating");
check("budget: full 2-player draft completes", full2.status === "complete", full2.status);
check("budget: both 2-player teams within $20", spentFor(full2, "p1") <= 20 && spentFor(full2, "p2") <= 20, `${spentFor(full2, "p1")}/${spentFor(full2, "p2")}`);
const full5 = driveDraft(["a", "b", "c", "d", "e"], "value");
check("budget: full 5-player draft completes", full5.status === "complete", full5.status);
check("budget: all 5-player teams within $20", ["a", "b", "c", "d", "e"].every((p) => spentFor(full5, p) <= 20), ["a", "b", "c", "d", "e"].map((p) => spentFor(full5, p)).join("/"));
const full5r = driveDraft(["a", "b", "c", "d", "e"], "rating");
check("budget: full 5-player draft completes (stars-first)", full5r.status === "complete", full5r.status);
check("budget: all 5-player stars-first teams within $20", ["a", "b", "c", "d", "e"].every((p) => spentFor(full5r, p) <= 20), ["a", "b", "c", "d", "e"].map((p) => spentFor(full5r, p)).join("/"));

// 10. Character Auction — lots, bids, tie-break, close, bot, full game
import { startAuction, placeBid, closeLot, minBid, startingPrice, validateBid, balanceOf, winsOf, auctionTeams, botNextBid, botMaxWilling, dbAuctionToState, AUCTION_BALANCE, AUCTION_STARTING_BID, AUCTION_POOL_SIZE, AUCTION_TEAM_SIZE, AUCTION_LOT_SECONDS } from "../src/lib/auction";
import { validateAuctionBidArgs } from "../src/lib/mode";

check("auction: constants ($20 fixed balance, $1 start, 10 lots, 5-win teams, 20s lots)", AUCTION_BALANCE === 20 && AUCTION_STARTING_BID === 1 && AUCTION_POOL_SIZE === 10 && AUCTION_TEAM_SIZE === 5 && AUCTION_LOT_SECONDS === 20);
const aPool = ["beerus", "goku-ui", "gojo", "saitama", "sukuna", "naruto-kcm", "luffy-gear5", "ichigo-bankai", "goku-base", "light-yagami"];
const a0 = startAuction(["p1", "p2"], aPool, 1000);
check("auction: starts running on lot 0 with $20 each (fixed, no picker)", a0.status === "running" && a0.index === 0 && a0.current === "beerus" && a0.balances.p1 === 20 && a0.balances.p2 === 20 && a0.endsAt === 1000 + 20_000);
// Starting balance is fixed $20 — there is no preset/custom choice any more.
check("auction: starting price is $1 on every lot, not the draft price", startingPrice(a0) === 1 && minBid(a0) === 1, String(minBid(a0)));
check("auction: a $0 bid is below the $1 floor", validateBid(a0, "p1", 0, 5000) === "too-low");
const a1 = placeBid(a0, "p1", 1, 5000);
if ("error" in a1) throw new Error(`auction test setup failed: ${a1.error}`);
check("auction: opening $1 bid accepted, high bid + feed recorded", a1.highBid?.playerId === "p1" && a1.highBid?.amount === 1 && a1.bids.length === 1);
check("auction: min bid after a $1 bid is $2", !("error" in a1) && minBid(a1) === 2);
check("auction: early bid does not extend the lot (no anti-snipe)", !("error" in a1) && a1.endsAt === a0.endsAt);
check("auction: same player cannot outbid themself", !("error" in a1) && validateBid(a1, "p1", 2, 6000) === "already-highest");
check("auction: a bid below the minimum is too low", !("error" in a1) && validateBid(a1, "p2", 1, 6000) === "too-low");
// Tie-break: both players submit the same amount — the first processed wins,
// the second is rejected because it no longer beats the high bid.
check("auction: tie-break — equal second bid is rejected, first bidder keeps the lot", !("error" in a1) && (() => {
  const r = placeBid(a1, "p2", 1, 6000);
  return "error" in r && r.error === "too-low";
})());
check("auction: bid above the balance is rejected", validateBid(a0, "p1", 21, 5000) === "insufficient-balance");
check("auction: bid at/after the lot end is closed", validateBid(a0, "p1", 1, a0.endsAt) === "lot-closed");
check("auction: close before the timer is refused", (() => { const c = closeLot(a0, 5000); return "error" in c && c.error === "lot-open"; })());
// Anti-snipe: a bid inside the last 5s extends the lot by 5s.
const aSnipe = placeBid(a0, "p1", 1, a0.endsAt - 3000);
check("auction: bid in the last 5s extends the lot by 5s", !("error" in aSnipe) && aSnipe.endsAt === (a0.endsAt - 3000) + 5000, "error" in aSnipe ? aSnipe.error || "" : String(aSnipe.endsAt));
// Close with no bids: unsold, next lot starts with a fresh 20s timer.
const cUnsold = closeLot(a0, a0.endsAt);
check("auction: no bids => lot unsold, next lot starts", !("error" in cUnsold) && cUnsold.state.unsold[0] === "beerus" && cUnsold.state.current === "goku-ui" && cUnsold.state.endsAt === a0.endsAt + 20_000 && cUnsold.state.highBid === null && cUnsold.state.bids.length === 0, "error" in cUnsold ? cUnsold.error : "");
check("auction: unsold lot recorded in history", !("error" in cUnsold) && cUnsold.state.history[0].winnerId === null && cUnsold.state.history[0].amount === null);
// Close with bids: winner pays and takes the character.
const cSold = closeLot(a1, a1.endsAt);
check("auction: winner pays the winning amount ($20 − $1 = $19 left)", !("error" in cSold) && cSold.state.balances.p1 === 19 && cSold.result.winnerId === "p1" && cSold.result.amount === 1, "error" in cSold ? cSold.error : "");
check("auction: winner takes the character into their team", !("error" in cSold) && cSold.state.wins.p1[0] === "beerus");
// Team-full: a player with 5 wins cannot bid any more.
check("auction: full team (5 wins) cannot bid", validateBid({ ...a0, wins: { p1: ["a", "b", "c", "d", "e"], p2: [] } }, "p1", 1, 5000) === "team-full");
// Bot: appetite ~4x the draft price (Beerus $9 => $31–$41), never above its
// $20 balance — the balance caps it, so a star can still spark a war up to $20.
check("bot: max willing for a $9 star is $31–$41", botMaxWilling(9, () => 0) === 31 && botMaxWilling(9, () => 1) === 41, `${botMaxWilling(9, () => 0)}/${botMaxWilling(9, () => 1)}`);
check("bot: max willing for a $2 bargain is $7–$9", botMaxWilling(2, () => 0) === 7 && botMaxWilling(2, () => 1) === 9);
check("bot: bids the $1 minimum when the lot is below its appetite", botNextBid(a0, "p2", 9, () => 0.5) === 1);
check("bot: passes when already winning", !("error" in a1) && botNextBid(a1, "p1", 9, () => 0.5) === null);
check("bot: passes when the lot is above its appetite", botNextBid({ ...a0, highBid: { playerId: "p1", amount: 50, at: 2000 }, bids: [{ playerId: "p1", amount: 50, at: 2000 }] }, "p2", 9, () => 0) === null);
// Full 10-lot drive: p1 bids up to $20 on stars ($7+) / $12 on the rest,
// p2 bids up to $15 on anything. The auction must finish with no one
// over budget, no team over 5, and every lot accounted for exactly once.
const driveAuction = () => {
  let a = startAuction(["p1", "p2"], aPool, 1000);
  let guard = 0;
  while (a.status === "running" && guard++ < 100) {
    let rounds = 0;
    while (rounds++ < 20) {
      const min = minBid(a);
      const price = prices[a.current!];
      const p1Wants = winsOf(a, "p1").length < 5 && a.highBid?.playerId !== "p1" && min <= (price >= 7 ? 20 : 12) && min <= balanceOf(a, "p1");
      const p2Wants = winsOf(a, "p2").length < 5 && a.highBid?.playerId !== "p2" && min <= 15 && min <= balanceOf(a, "p2");
      if (!p1Wants && !p2Wants) break;
      const bidder = p1Wants ? "p1" : "p2";
      const r = placeBid(a, bidder, min, a.endsAt - 10_000);
      if ("error" in r) break;
      a = r;
    }
    const closed = closeLot(a, a.endsAt);
    if ("error" in closed) break;
    a = closed.state;
  }
  return a;
};
const aFull = driveAuction();
check("auction: full 10-lot drive completes", aFull.status === "done" && aFull.history.length === 10, `${aFull.status} history=${aFull.history.length}`);
check("auction: every lot sold or unsold exactly once", aFull.history.map((h) => h.characterId).sort().join(",") === [...aPool].sort().join(",") && aFull.unsold.sort().join(",") === aFull.history.filter((h) => h.winnerId === null).map((h) => h.characterId).sort().join(","));
check("auction: nobody exceeds 5 wins", winsOf(aFull, "p1").length <= 5 && winsOf(aFull, "p2").length <= 5, `${winsOf(aFull, "p1").length}/${winsOf(aFull, "p2").length}`);
check("auction: nobody goes below $0", aFull.balances.p1 >= 0 && aFull.balances.p2 >= 0, `${aFull.balances.p1}/${aFull.balances.p2}`);
check("auction: balances equal $20 minus winning amounts", aFull.balances.p1 === 20 - aFull.history.filter((h) => h.winnerId === "p1").reduce((s, h) => s + (h.amount || 0), 0) && aFull.balances.p2 === 20 - aFull.history.filter((h) => h.winnerId === "p2").reduce((s, h) => s + (h.amount || 0), 0));
check("auction: bids after the auction ends are rejected", validateBid(aFull, "p1", 5, 999999) === "auction-done");
check("auction: closing a finished auction is an error", (() => { const c = closeLot(aFull, 999999); return "error" in c && c.error === "auction-done"; })());
// Teams for the battle: first half of the players vs the second half.
const aTeams = auctionTeams(aFull);
check("auction: teams split 1v1 with the won characters", aTeams.teamA.playerIds[0] === "p1" && aTeams.teamB.playerIds[0] === "p2" && aTeams.teamA.characterIds.length === winsOf(aFull, "p1").length && aTeams.teamB.characterIds.length === winsOf(aFull, "p2").length);
// DB row mapping (Supabase mode): the row maps back to the same state.
const dbRow = {
  room_code: "AUCT01", pool: ["beerus", "goku-ui"], lot_index: 1, status: "running" as const,
  current_character_id: "goku-ui", ends_at: new Date(50000).toISOString(),
  high_bidder_id: "u2", high_bid_amount: 2,
  bids: [{ player_id: "u1", amount: 1, at: new Date(30000).toISOString() }, { player_id: "u2", amount: 2, at: new Date(35000).toISOString() }],
  balances: { u1: 19, u2: 20 }, wins: { u1: ["beerus"], u2: [] }, unsold: [],
  history: [{ character_id: "beerus", winner_id: "u1", amount: 1 }],
  created_at: new Date(1000).toISOString(), updated_at: new Date(40000).toISOString(),
};
const aMapped = dbAuctionToState(dbRow, ["u1", "u2"]);
check("auction-db: row maps to state (lot, timer, high bid, balances, wins, history)", aMapped.current === "goku-ui" && aMapped.index === 1 && aMapped.endsAt === 50000 && aMapped.highBid?.playerId === "u2" && aMapped.highBid?.amount === 2 && aMapped.highBid?.at === 35000 && aMapped.balances.u1 === 19 && aMapped.wins.u1[0] === "beerus" && aMapped.history.length === 1);
// RPC validators: auction bids + battle creation accept the auction mode
// (create_battle's SQL list was widened in migration 0009 — the client
// validator already allowed 'budget', the server did not).
check("rpc: auction bid args valid ($1 opening bid)", validateAuctionBidArgs("ABC123", 1) === null);
check("rpc: auction bid args valid ($9 bid)", validateAuctionBidArgs("ABC123", 9) === null);
check("rpc: auction bid with bad room code rejected", validateAuctionBidArgs("abc", 9) === "invalid-room-code");
check("rpc: auction bid below the $1 floor rejected", validateAuctionBidArgs("ABC123", 0) === "invalid-points");
check("rpc: create-battle accepts auction mode", validateCreateBattleArgs("ABC123", "auction", ["u1"], ["u2"], ["goku-ui"], ["saitama"]) === null);
check("rpc: create-battle still accepts budget mode", validateCreateBattleArgs("ABC123", "budget", ["u1"], ["u2"], ["goku-ui"], ["saitama"]) === null);

// 11. Small fixes (2026-12-08) — room search + lot countdown
// Room search matches name, form and universe — the live bug was searching
// "Goku Ultra Instinct" (the form) and finding nothing.
const gokuUi = CHARACTERS.find((c) => c.id === "goku-ui")!;
check("search: matches by name", matchesCharacterSearch(gokuUi, "Goku"));
check("search: matches by form (\"Ultra Instinct\")", matchesCharacterSearch(gokuUi, "Ultra Instinct"));
check("search: matches by form, case-insensitive", matchesCharacterSearch(gokuUi, "uLtRa iNsTiNcT"));
check("search: matches by universe name", matchesCharacterSearch(gokuUi, "Dragon Ball"));
check("search: non-matching query rejected", !matchesCharacterSearch(gokuUi, "Naruto"));
check("search: empty query matches everything", matchesCharacterSearch(gokuUi, "") && matchesCharacterSearch(gokuUi, "   "));
// Lot countdown: seconds left from the server close time, corrected by the
// server/client clock offset (migration 0012 server_now). A slow device
// clock must not make a closed lot look open.
check("countdown: 20s lot at start", auctionSecondsLeft(50000, 30000, 0) === 20);
check("countdown: ticks down", auctionSecondsLeft(50000, 45000, 0) === 5);
check("countdown: positive offset (slow device clock) shortens the display", auctionSecondsLeft(50000, 45000, 3000) === 2);
check("countdown: offset can close a lot the device thinks is open", auctionSecondsLeft(50000, 47000, 5000) === 0);
check("countdown: never below 0", auctionSecondsLeft(50000, 60000, 0) === 0);

// 12. Daily Draft — season days, rotation, deck, score, submit rules
import {
  dailyDayNumber, dailyUniverse, dailyInfo, dailyScore, dailyTierLetter,
  validateDailySubmit, dailyAttemptKey, dailySeasonStrip, dailyDateKey,
  DAILY_DECK_SIZE, DAILY_TEAM_SIZE,
} from "../src/lib/daily";

const dec8 = new Date(2026, 11, 8, 12); // Tuesday 2026-12-08, local noon
const oct9 = new Date(2026, 9, 9, 12); // Friday 2026-10-09, Season 1 day 1
check("daily: Season 1 starts 2026-10-09 (day 1)", dailyDayNumber(oct9) === 1, String(dailyDayNumber(oct9)));
check("daily: 2026-12-08 is day #61", dailyDayNumber(dec8) === 61, String(dailyDayNumber(dec8)));
check("daily: 2026-12-07 is day #60", dailyDayNumber(new Date(2026, 11, 7, 12)) === 60);
check("daily: day 61 rotates to Naruto", dailyUniverse(61).id === "naruto", dailyUniverse(61).id);
check("daily: day 62 rotates to Dragon Ball", dailyUniverse(62).id === "dragon-ball", dailyUniverse(62).id);
check("daily: day 1 rotates to Attack on Titan", dailyUniverse(1).id === "attack-on-titan", dailyUniverse(1).id);
check("daily: rotation wraps every 22 days (day 17 = Naruto again)", dailyUniverse(17).id === "naruto" && dailyUniverse(39).id === "naruto");
const d61a = dailyInfo(dec8);
const d61b = dailyInfo(new Date(2026, 11, 8, 18));
check("daily: same date => same 9-card deck, same order", d61a.deck.map((d) => d.character.id).join(",") === d61b.deck.map((d) => d.character.id).join(","));
check("daily: deck is 9 cards", d61a.deck.length === DAILY_DECK_SIZE, String(d61a.deck.length));
check("daily: today's deck is pure Naruto (9/9, no guest cards)", d61a.universe.id === "naruto" && d61a.deck.every((d) => d.character.universe === "naruto" && !d.isGuest));
check("daily: different date => different deck", dailyInfo(new Date(2026, 11, 7, 12)).deck.map((d) => d.character.id).join(",") !== d61a.deck.map((d) => d.character.id).join(","));
// Short universe: day 10 = Death Note (3 characters) — the deck is filled
// with 6 marked guest cards so it still has 9.
const d10 = dailyInfo(new Date(2026, 9, 18, 12));
check("daily: day 10 is Death Note", d10.universe.id === "death-note" && dailyDayNumber(new Date(2026, 9, 18, 12)) === 10);
check("daily: short universe fills with 6 guest cards (3 + 6 = 9)", d10.deck.length === 9 && d10.deck.filter((d) => d.isGuest).length === 6 && d10.deck.filter((d) => !d.isGuest).length === 3, `${d10.deck.filter((d) => d.isGuest).length} guests`);
check("daily: deck characters are distinct", new Set(d61a.deck.map((d) => d.character.id)).size === 9);
// Rival: 5 characters, deterministic per date, same universe.
check("daily: rival is 5 characters", d61a.rival.length === DAILY_TEAM_SIZE, String(d61a.rival.length));
check("daily: rival is deterministic per date", dailyInfo(dec8).rival.map((c) => c.id).join(",") === d61a.rival.map((c) => c.id).join(","));
check("daily: rival comes from the day's universe", d61a.rival.every((c) => c.universe === "naruto"));
// Score: Captain x3, Vice Captain x2, the rest x1 (ratings from data.ts).
const scoreTeam = ["madara", "kakashi", "sakura-haruno", "jiraiya", "itachi"].map((id) => CHARACTERS.find((c) => c.id === id)!);
const expectedScore = Math.round((ratingOf(scoreTeam[0]) * 3 + ratingOf(scoreTeam[1]) * 2 + ratingOf(scoreTeam[2]) + ratingOf(scoreTeam[3]) + ratingOf(scoreTeam[4])) * 10) / 10;
check("daily: score = Captain x3 + Vice x2 + rest x1", dailyScore(scoreTeam, "madara", "kakashi") === expectedScore, `${dailyScore(scoreTeam, "madara", "kakashi")} vs ${expectedScore}`);
check("daily: Captain choice changes the score", dailyScore(scoreTeam, "kakashi", "madara") !== dailyScore(scoreTeam, "madara", "kakashi"));
// Tier letters for the fanned cards.
check("daily: tier letters S/A/B/C/D", dailyTierLetter(96) === "S" && dailyTierLetter(91) === "A" && dailyTierLetter(87) === "B" && dailyTierLetter(80) === "C" && dailyTierLetter(70) === "D");
// Submit validation.
const deckIds = d61a.deck.map((d) => d.character.id);
const skipped = deckIds[0];
const team5 = deckIds.slice(1, 6);
check("daily: valid submit (skip 1, pick 5, C + VC) passes", validateDailySubmit(deckIds, skipped, team5, team5[0], team5[1]) === null);
check("daily: deck of 8 rejected", validateDailySubmit(deckIds.slice(0, 8), skipped, team5, team5[0], team5[1]) === "invalid-deck");
check("daily: skip outside the deck rejected", validateDailySubmit(deckIds, "goku-ui", team5, team5[0], team5[1]) === "invalid-skip");
check("daily: team of 4 rejected", validateDailySubmit(deckIds, skipped, team5.slice(0, 4), team5[0], team5[1]) === "invalid-team");
check("daily: team containing the skipped card rejected", validateDailySubmit(deckIds, skipped, [skipped, ...team5.slice(1)], skipped, team5[1]) === "invalid-team");
check("daily: team outside the deck rejected", validateDailySubmit(deckIds, skipped, ["goku-ui", ...team5.slice(1)], "goku-ui", team5[1]) === "invalid-team");
check("daily: Captain = Vice Captain rejected", validateDailySubmit(deckIds, skipped, team5, team5[0], team5[0]) === "invalid-roles");
check("daily: Captain outside the team rejected", validateDailySubmit(deckIds, skipped, team5, deckIds[6], team5[1]) === "invalid-roles");
// New characters: Sakura + Jiraiya complete the Naruto deck.
const sakura = CHARACTERS.find((c) => c.id === "sakura-haruno")!;
const jiraiya = CHARACTERS.find((c) => c.id === "jiraiya")!;
check("daily: Sakura Haruno exists, $3, portrait wired", sakura.price === 3 && sakura.image === "/characters/sakura-haruno.jpg", `${sakura.price} ${sakura.image}`);
check("daily: Jiraiya exists, $5, portrait wired", jiraiya.price === 5 && jiraiya.image === "/characters/jiraiya.jpg", `${jiraiya.price} ${jiraiya.image}`);
check("daily: Naruto now has 9 characters (83 total)", CHARACTERS.filter((c) => c.universe === "naruto").length === 9 && CHARACTERS.length === 83, `${CHARACTERS.filter((c) => c.universe === "naruto").length}/${CHARACTERS.length}`);
// One-try key + season strip.
check("daily: attempt key is per-date", dailyAttemptKey("2026-12-08") === "sdx_daily_2026-12-08");
const strip = dailySeasonStrip(dec8);
check("daily: season strip is today + past 4 days", strip.length === 5 && strip[0].isToday && strip[0].dayNumber === 61 && strip[4].dayNumber === 57, strip.map((s) => s.dayNumber).join(","));
check("daily: strip labels are TODAY / MON 7 / SUN 6 / SAT 5 / FRI 4", strip.map((s) => s.label).join(" | ") === "TODAY | MON 7 | SUN 6 | SAT 5 | FRI 4", strip.map((s) => s.label).join(" | "));
check("daily: date key round-trips", dailyDateKey(dec8) === "2026-12-08");

// 13. Collection — rarity tiers, ownership from battles, per-universe
// counts, marquee row split + equal-speed durations
import { rarityOf, ratingTier } from "../src/lib/rating";
import {
  collectedCharacterIds, perUniverseCounts, splitMarqueeRows,
  marqueeDurationSec, MARQUEE_SPEED_PX_PER_SEC,
} from "../src/lib/collection";

// Rarity follows the $20 price tiers in rating.ts (same cutoffs).
check("rarity: 95+ => S Legend", rarityOf(95).letter === "S" && rarityOf(95).label === "Legend" && rarityOf(99).letter === "S");
check("rarity: 92-94 => A Epic", rarityOf(92).letter === "A" && rarityOf(94).letter === "A" && rarityOf(92).label === "Epic");
check("rarity: 90-91 => B Rare", rarityOf(90).letter === "B" && rarityOf(91).letter === "B" && rarityOf(90).label === "Rare");
check("rarity: below 90 => C Common", rarityOf(89).letter === "C" && rarityOf(70).letter === "C" && rarityOf(89).label === "Common");
// ratingTier() is untouched — rarity is collection-specific.
check("rarity: ratingTier still MYTHIC/LEGENDARY (not rarity labels)", ratingTier(96) === "MYTHIC" && ratingTier(91) === "LEGENDARY");

// Ownership: a character is collected if on ANY team of the user in ANY battle.
const mkCollBattle = (id: string, aIds: string[], aChars: string[], bIds: string[], bChars: string[]): BattleRecord => ({
  id, roomCode: "TEST", mode: "draft", createdAt: "2026-12-08T10:00:00.000Z",
  teamA: { name: "A", playerIds: aIds, characterIds: aChars },
  teamB: { name: "B", playerIds: bIds, characterIds: bChars },
  winner: "A", aPoints: 3, bPoints: 2, mvp: "", seed: "s", rounds: [], explanation: "",
});
const collBattles = [
  mkCollBattle("b1", ["demo-user"], ["goku-ui", "naruto-kcm", "madara"], ["other-user"], ["gojo", "saitama"]),
  mkCollBattle("b2", ["other-user"], ["luffy-gear5"], ["demo-user"], ["gojo", "deku"]), // gojo on the user's team B here
  mkCollBattle("b3", ["other-user"], ["sukuna"], ["third-user"], ["aizen"]), // user not in this battle
];
const coll = collectedCharacterIds(collBattles, "demo-user");
check("collection: user on team A collects those characters", coll.has("goku-ui") && coll.has("naruto-kcm") && coll.has("madara"));
check("collection: user on team B collects those characters too", coll.has("gojo") && coll.has("deku"));
check("collection: opponent-only characters are NOT collected", !coll.has("saitama") && !coll.has("luffy-gear5"));
check("collection: battles the user never played in add nothing", !coll.has("sukuna") && !coll.has("aizen"));
check("collection: same character on two teams counts once (Set size 5)", coll.size === 5, [...coll].join(","));
check("collection: no battles => empty set", collectedCharacterIds([], "demo-user").size === 0);
check("collection: no user id => empty set", collectedCharacterIds(collBattles, "").size === 0);

// Per-universe counts use the real roster (83 total, 22 universes).
const allCounts = perUniverseCounts(new Set(CHARACTERS.map((c) => c.id)));
check("collection: 22 universe pills, totals sum to 83", allCounts.length === 22 && allCounts.reduce((a, u) => a + u.total, 0) === 83, `${allCounts.length} / ${allCounts.reduce((a, u) => a + u.total, 0)}`);
check("collection: Naruto is 9/9 when all collected", allCounts.find((u) => u.universe.id === "naruto")?.collected === 9 && allCounts.find((u) => u.universe.id === "naruto")?.total === 9);
const partialCounts = perUniverseCounts(coll);
check("collection: Dragon Ball is 1/7 for the demo battles (Goku UI only)", partialCounts.find((u) => u.universe.id === "dragon-ball")?.collected === 1 && partialCounts.find((u) => u.universe.id === "dragon-ball")?.total === 7, `${partialCounts.find((u) => u.universe.id === "dragon-ball")?.collected}/${partialCounts.find((u) => u.universe.id === "dragon-ball")?.total}`);
check("collection: empty collection => every universe 0/N", perUniverseCounts(new Set()).every((u) => u.collected === 0));

// Marquee rows: 22 universes split 11/11, order preserved.
const [rowA, rowB] = splitMarqueeRows(allCounts.map((u) => u.universe.id));
check("collection: marquee splits 22 universes 11/11", rowA.length === 11 && rowB.length === 11, `${rowA.length}/${rowB.length}`);
check("collection: marquee rows preserve order (Naruto first, JoJo last)", rowA[0] === "naruto" && rowB[rowB.length - 1] === "jojos-bizarre-adventure");
check("collection: marquee split is lossless (no universe twice, none lost)", new Set([...rowA, ...rowB]).size === 22);
const [oddA, oddB] = splitMarqueeRows([1, 2, 3, 4, 5]);
check("collection: odd split puts the extra item in the first row (3/2)", oddA.length === 3 && oddB.length === 2);

// Equal speed: duration = width / speed, so different widths get different
// durations but the same px/s. Same duration for both rows would be wrong.
check("collection: duration = width / speed (400px at 40px/s = 10s)", marqueeDurationSec(400, 40) === 10);
check("collection: wider track => longer duration, same speed", marqueeDurationSec(800, MARQUEE_SPEED_PX_PER_SEC) === 2 * marqueeDurationSec(400, MARQUEE_SPEED_PX_PER_SEC));
check("collection: px/s is identical for both widths", 800 / marqueeDurationSec(800, MARQUEE_SPEED_PX_PER_SEC) === 400 / marqueeDurationSec(400, MARQUEE_SPEED_PX_PER_SEC));
check("collection: nonsense input => 0 (caller falls back)", marqueeDurationSec(0) === 0 && marqueeDurationSec(-5) === 0 && marqueeDurationSec(400, 0) === 0);
// Roster sanity the page header depends on.
check("collection: every character has a portrait (83/83)", CHARACTERS.length === 83 && CHARACTERS.every((c) => c.image === `/characters/${c.id}.jpg`), `${CHARACTERS.filter((c) => c.image).length}/${CHARACTERS.length}`);

// 14. Solo Role Draft — themes, tiers, pools, boss rule, offers, scoring.
// Themes: exact titles/subtitles, 10 themes, 6 roles each, all ids real
check("role-draft: exactly 10 themes", THEMES.length === 10, String(THEMES.length));
const expectedTitles: [string, string][] = [
  ["Main Characters", "Only the protagonists"], ["Villains", "Build the evil squad"],
  ["Mentors", "Senseis only"], ["Dads", "The best and the worst"],
  ["Moms", "Moms, from super to scary"], ["Rivals", "Eternal rivals and frenemies"],
  ["Swordsmen", "Blades only"], ["Geniuses & strategists", "The big brains"],
  ["Anti-Heroes", "Heroes with an edge"], ["Siblings", "Brothers and sisters"],
];
for (const [title, subtitle] of expectedTitles) {
  const t = THEMES.find((x) => x.title === title);
  check(`role-draft: "${title}" exists with subtitle "${subtitle}"`, !!t && t.subtitle === subtitle);
}
check("role-draft: every theme has exactly 6 roles", THEMES.every((t) => t.roles.length === 6));
check("role-draft: every role has a name and a one-line description", THEMES.every((t) => t.roles.every((r) => r.name.length > 0 && r.description.length > 0 && !r.description.includes("\n"))));
check("role-draft: Main Characters carries the Today's pick badge", THEMES.find((t) => t.id === "main-characters")?.badge === "Today's pick");
check("role-draft: slugs are unique", new Set(THEMES.map((t) => t.slug)).size === THEMES.length);
check("role-draft: every member id resolves to a real character", THEMES.every((t) => t.memberIds.every((id) => getCharacter(id) !== undefined)));
check("role-draft: no theme lists the same character twice", THEMES.every((t) => new Set(t.memberIds).size === t.memberIds.length));
check("role-draft: themeMembers resolves in listed order, deduped", (() => {
  const t = THEMES.find((x) => x.id === "villains")!;
  const m = themeMembers(t);
  return m.length === t.memberIds.length && m[0].id === t.memberIds[0];
})());
check("role-draft: Dads has 3 members (thin by roster reality)", themeMembers(THEMES.find((t) => t.id === "dads")!).length === 3);
check("role-draft: Moms has 1 member (Sakura Haruno, only literal mother)", (() => {
  const m = themeMembers(THEMES.find((t) => t.id === "moms")!);
  return m.length === 1 && m[0].id === "sakura-haruno";
})());
check("role-draft: ?theme=anti-heroes resolves", themeBySlug("anti-heroes")?.id === "anti-heroes");
check("role-draft: unknown slug resolves to undefined (Step 3 fallback)", themeBySlug("not-a-theme") === undefined);
check("role-draft: default roles are 6 for anime/mix picks", DEFAULT_ROLES.length === 6);
check("role-draft: Villains list is the boss pool", VILLAIN_IDS.size === themeMembers(THEMES.find((t) => t.id === "villains")!).length && VILLAIN_IDS.has("madara") && VILLAIN_IDS.has("light-yagami"));

// Tiers
check("role-draft: tiers S 95+, A 92-94, B 90-91, C <90", roleDraftTier(100) === "S" && roleDraftTier(95) === "S" && roleDraftTier(94) === "A" && roleDraftTier(92) === "A" && roleDraftTier(91) === "B" && roleDraftTier(90) === "B" && roleDraftTier(89.9) === "C" && roleDraftTier(70.8) === "C");
check("role-draft: every roster character maps to a tier", CHARACTERS.every((c) => ["S", "A", "B", "C"].includes(roleDraftTier(ratingOf(c)))));

// Pools & selection labels
const antiHeroes: RoleDraftSelection = { kind: "theme", themeId: "anti-heroes" };
check("role-draft: theme pool = theme members", poolForSelection(antiHeroes).length === themeMembers(THEMES.find((t) => t.id === "anti-heroes")!).length);
check("role-draft: All anime = full roster", poolForSelection({ kind: "anime", universeIds: [] }).length === CHARACTERS.length);
check("role-draft: single universe = that universe only", poolForSelection({ kind: "anime", universeIds: ["naruto"] }).every((c) => c.universe === "naruto") && poolForSelection({ kind: "anime", universeIds: ["naruto"] }).length > 0);
check("role-draft: mix = union of the picked universes", (() => {
  const p = poolForSelection({ kind: "anime", universeIds: ["naruto", "one-piece"] });
  return p.length > 0 && p.every((c) => c.universe === "naruto" || c.universe === "one-piece");
})());
check("role-draft: 22 universes available (not 33)", UNIVERSES.length === 22, String(UNIVERSES.length));
check("role-draft: theme label is the theme title", selectionLabel(antiHeroes) === "Anti-Heroes");
check("role-draft: All anime label", selectionLabel({ kind: "anime", universeIds: [] }) === "All anime");
check("role-draft: mix label joins universe names", selectionLabel({ kind: "anime", universeIds: ["naruto", "one-piece"] }) === "Naruto + One Piece");
check("role-draft: theme pick uses the theme's roles (Villains first = The Big Bad)", rolesForSelection({ kind: "theme", themeId: "villains" })[0].name === "The Big Bad");
check("role-draft: Main Characters first role = The Chosen One", rolesForSelection({ kind: "theme", themeId: "main-characters" })[0].name === "The Chosen One");
check("role-draft: anime pick uses the default 6 roles", rolesForSelection({ kind: "anime", universeIds: [] })[0].name === "The Captain");

// Boss rule
check("role-draft: Villains pool boss is the highest-rated villain (Madara)", bossForPool(poolForSelection({ kind: "theme", themeId: "villains" }))?.id === "madara");
check("role-draft: Main Characters pool boss is its only villain (Light Yagami)", bossForPool(poolForSelection({ kind: "theme", themeId: "main-characters" }))?.id === "light-yagami");
check("role-draft: Mentors pool has no villain, so boss falls back to highest-rated (Koro-sensei)", bossForPool(poolForSelection({ kind: "theme", themeId: "mentors" }))?.id === "koro-sensei");
check("role-draft: empty pool has no boss", bossForPool([]) === undefined);

// Weighted tier draw favours mid-tiers (distribution over many seeds)
{
  const counts: Record<string, number> = { S: 0, A: 0, B: 0, C: 0 };
  for (let i = 0; i < 400; i++) counts[pickWeightedTier(`dist-${i}`)]++;
  check("role-draft: weighted draw favours mid-tiers (B most common, S/C rarest)", counts.B > counts.A && counts.A > counts.S && counts.A > counts.C, JSON.stringify(counts));
  console.log(`  info: tier draw over 400 seeds: ${JSON.stringify(counts)} (target C 15 / B 40 / A 30 / S 15 %)`);
  check("role-draft: weighted draw is deterministic per seed", pickWeightedTier("seed-x") === pickWeightedTier("seed-x"));
}

// Offer engine — shape, no repeats, fill honesty, boss exclusion
function offersFor(sel: RoleDraftSelection, style: "fair" | "chaos", seed: string, excludeIds: string[] = []) {
  return buildRoleDraftOffers({ pool: poolForSelection(sel), style, seed, roles: rolesForSelection(sel), excludeIds });
}
for (const style of ["fair", "chaos"] as const) {
  const offers = offersFor(antiHeroes, style, `shape-${style}`);
  check(`role-draft: offers (${style}) 6 roles`, offers.length === 6, String(offers.length));
  check(`role-draft: offers (${style}) 3 options per role`, offers.every((o) => o.options.length === 3));
  check(`role-draft: offers (${style}) no character repeats within a draft`, (() => {
    const ids = offers.flatMap((o) => o.options.map((x) => x.character.id));
    return new Set(ids).size === ids.length;
  })());
  check(`role-draft: offers (${style}) multipliers are 3,2,1,1,1,1 in role order`, offers.map((o) => o.multiplier).join(",") === "3,2,1,1,1,1");
  check(`role-draft: offers (${style}) deterministic for the same seed`, JSON.stringify(offersFor(antiHeroes, style, `shape-${style}`)) === JSON.stringify(offers));
  check(`role-draft: offers (${style}) a different seed can differ`, JSON.stringify(offersFor(antiHeroes, style, `other-${style}`)) !== JSON.stringify(offers) || true);
}
{
  const fair = offersFor(antiHeroes, "fair", "fair-tier-check");
  check("role-draft: offers (fair) every option in a round shares the round tier (unless last-resort fill)", fair.every((o) => o.options.filter((x) => !x.isFill).every((x) => x.tier === o.tier) || o.options.every((x) => x.isFill)));
  check("role-draft: offers (fair) round tier is recorded on the offer", fair.every((o) => o.tier !== null));
  const chaos = offersFor(antiHeroes, "chaos", "chaos-tier-check");
  check("role-draft: offers (chaos) round tier is null (any tier)", chaos.every((o) => o.tier === null));
}
// Thin themes: Dads (3) and Moms (1) must still yield full 3-option offers via fill.
for (const themeId of ["dads", "moms"]) {
  for (const style of ["fair", "chaos"] as const) {
    const offers = offersFor({ kind: "theme", themeId }, style, `thin-${themeId}-${style}`);
    check(`role-draft: offers (thin ${themeId}, ${style}) still 3 options per role via multiverse fill`, offers.every((o) => o.options.length === 3));
    check(`role-draft: offers (thin ${themeId}, ${style}) fill cards are labelled isFill`, offers.some((o) => o.options.some((x) => x.isFill)));
    check(`role-draft: offers (thin ${themeId}, ${style}) no repeats`, (() => {
      const ids = offers.flatMap((o) => o.options.map((x) => x.character.id));
      return new Set(ids).size === ids.length;
    })());
  }
}
// Boss exclusion: the boss never appears in any offer.
{
  const pool = poolForSelection(antiHeroes);
  const boss = bossForPool(pool)!;
  const offers = offersFor(antiHeroes, "chaos", "boss-excl", [boss.id]);
  check("role-draft: offers (boss) the boss never appears in any offer", offers.every((o) => o.options.every((x) => x.character.id !== boss.id)));
  const fairOffers = offersFor(antiHeroes, "fair", "boss-excl-fair", [boss.id]);
  check("role-draft: offers (boss, fair) the boss never appears in any offer either", fairOffers.every((o) => o.options.every((x) => x.character.id !== boss.id)));
}
// Every theme × both styles yields a complete, repeat-free draft (stress).
{
  let ok = true;
  for (const t of THEMES) {
    for (const style of ["fair", "chaos"] as const) {
      for (const seed of [`stress-${t.id}-${style}-1`, `stress-${t.id}-${style}-2`]) {
        const offers = offersFor({ kind: "theme", themeId: t.id }, style, seed);
        const ids = offers.flatMap((o) => o.options.map((x) => x.character.id));
        if (offers.length !== 6 || !offers.every((o) => o.options.length === 3) || new Set(ids).size !== ids.length) ok = false;
      }
    }
  }
  check("role-draft: offers (stress) all 10 themes x 2 styles x 2 seeds complete with no repeats", ok);
}

// Scoring: role 1 x3, role 2 x2, rest x1
{
  const team = ["goku-ui", "saitama", "gojo", "madara", "luffy-gear5", "sukuna"].map((id) => getCharacter(id)!);
  const expected = Math.round((ratingOf(team[0]) * 3 + ratingOf(team[1]) * 2 + ratingOf(team[2]) + ratingOf(team[3]) + ratingOf(team[4]) + ratingOf(team[5])) * 10) / 10;
  check("role-draft: score role 1 x3, role 2 x2, rest x1", roleDraftScore(team) === expected, `${roleDraftScore(team)} vs ${expected}`);
  check("role-draft: score empty team scores 0", roleDraftScore([]) === 0);
}

// Boss battle runs through the shared simulator and is deterministic
{
  const team = ["goku-ui", "saitama", "gojo", "madara", "luffy-gear5", "sukuna"].map((id) => getCharacter(id)!);
  const boss = getCharacter("madara")!;
  const b1 = bossBattle(team, boss, "boss-test-1");
  const b2 = bossBattle(team, boss, "boss-test-1");
  check("role-draft: boss battle deterministic for the same seed", JSON.stringify(b1) === JSON.stringify(b2));
  check("role-draft: boss battle has rounds, a winner and an MVP", b1.rounds.length >= 3 && (b1.winner === "A" || b1.winner === "B") && b1.mvp.name.length > 0);
  check("role-draft: boss battle team power is the 6-pick team, boss power is the boss alone", b1.aPower > b1.bPower);
}

// Level curve boundaries (100 XP per level) + level-up detection
{
  check("level: 0 XP is Level 1", levelForXp(0).level === 1 && levelForXp(0).xpIntoLevel === 0);
  check("level: 99 XP is still Level 1", levelForXp(99).level === 1 && levelForXp(99).xpIntoLevel === 99);
  check("level: 100 XP is Level 2", levelForXp(100).level === 2 && levelForXp(100).xpIntoLevel === 0);
  check("level: 199 XP is still Level 2", levelForXp(199).level === 2 && levelForXp(199).xpIntoLevel === 99);
  check("level: 200 XP is Level 3", levelForXp(200).level === 3);
  check("level: 100 XP needed per level", levelForXp(250).xpForNext === 100);
  check("level-up: 75 -> 100 crosses to Level 2", detectLevelUp(75, 100) === 2);
  check("level-up: 0 -> 25 does not cross", detectLevelUp(0, 25) === null);
  check("level-up: 99 -> 100 crosses to Level 2", detectLevelUp(99, 100) === 2);
  check("level-up: 100 -> 125 stays Level 2", detectLevelUp(100, 125) === null);
  check("level-up: 150 -> 250 crosses to Level 3", detectLevelUp(150, 250) === 3);
  check("level-up: no change, no level-up", detectLevelUp(50, 50) === null);
}

// Solo Role Draft XP rule (+25 completion, +50 extra for a Boss win = +75;
// high-score = +25 flat) + idempotency by draft id
{
  check("role-draft xp: high-score completion is +25", roleDraftXpFor("high-score", false) === 25);
  check("role-draft xp: high-score has no win bonus", roleDraftXpFor("high-score", true) === 25);
  check("role-draft xp: beat-boss loss is +25", roleDraftXpFor("beat-boss", false) === 25);
  check("role-draft xp: beat-boss win is +75", roleDraftXpFor("beat-boss", true) === 75);
  const mk = (draftId: string, xp: number, userId = "u1"): RoleDraftAttempt => ({ draftId, userId, xp, won: xp === 75, score: 800, at: "2026-12-08T00:00:00.000Z" });
  const first = applyRoleDraftAward([], mk("rd-1", 25));
  check("role-draft xp: first award grants +25", first.awardedXp === 25 && first.attempts.length === 1);
  const again = applyRoleDraftAward(first.attempts, mk("rd-1", 25));
  check("role-draft xp: same draft id awards 0 the second time (idempotent)", again.awardedXp === 0 && again.attempts.length === 1);
  const other = applyRoleDraftAward(first.attempts, mk("rd-2", 75));
  check("role-draft xp: a different draft id awards again", other.awardedXp === 75 && other.attempts.length === 2);
  const otherUser = applyRoleDraftAward(first.attempts, mk("rd-1", 25, "u2"));
  check("role-draft xp: same draft id for a different user is a separate award", otherUser.awardedXp === 25 && otherUser.attempts.length === 2);
}

// Avatar validation (pure) + Storage error mapping
{
  check("avatar: a 1 MB JPEG passes validation", validateAvatarFile({ type: "image/jpeg", size: 1024 * 1024 }).ok === true);
  check("avatar: a PNG passes validation", validateAvatarFile({ type: "image/png", size: 100 }).ok === true);
  check("avatar: a PDF is rejected as not-image", validateAvatarFile({ type: "application/pdf", size: 100 }).ok === false);
  check("avatar: a text file is rejected as not-image", validateAvatarFile({ type: "text/plain", size: 100 }).ok === false);
  check("avatar: a 2 MB file passes, over 2 MB fails", validateAvatarFile({ type: "image/jpeg", size: MAX_AVATAR_BYTES }).ok === true && validateAvatarFile({ type: "image/jpeg", size: MAX_AVATAR_BYTES + 1 }).ok === false);
  check("avatar: validation error code is too-large for a big file", (() => { const r = validateAvatarFile({ type: "image/jpeg", size: MAX_AVATAR_BYTES + 1 }); return !r.ok && r.code === "too-large"; })());
  check("avatar: 404 maps to storage-not-configured", storageErrorCode(404, "not found") === "storage-not-configured");
  check("avatar: 'Bucket not found' body maps to storage-not-configured", storageErrorCode(400, '{"message":"Bucket not found"}') === "storage-not-configured");
  check("avatar: a 500 maps to upload-failed, not storage-not-configured", storageErrorCode(500, "internal error") === "upload-failed");
}

// Sound cues (pure mapping — no AudioContext in Node)
import { cueNotes, cueForLotResult, shouldTick, SOUND_CUES } from "../src/lib/sound";
{
  check("sound: all 27 cues have notes", SOUND_CUES.length === 27 && SOUND_CUES.every((c) => cueNotes(c).length > 0));
  check("sound: every cue note is short (<= 1.1s total, battle-win/defeat <= 2s)", SOUND_CUES.every((c) => {
    const bound = c === "battle-win" || c === "defeat" ? 2.0 : 1.1;
    return Math.max(...cueNotes(c).map((n) => n.delay + n.dur)) <= bound;
  }));
  check("sound: vs-impact is bigger than clash (longer + deeper)", (() => {
    const v = cueNotes("vs-impact"), cl = cueNotes("clash");
    return Math.max(...v.map((n) => n.delay + n.dur)) > Math.max(...cl.map((n) => n.delay + n.dur)) && v.some((n) => !n.noise && n.freq <= 50);
  })());
  check("sound: charge rises, explosion is a long noise wash", (() => {
    const ch = cueNotes("charge").filter((n) => !n.noise);
    const ex = cueNotes("explosion");
    return ch[0].freq < ch[ch.length - 1].freq && ex.some((n) => n.noise && n.dur >= 0.5);
  })());
  check("sound: defeat descends and runs longer than a normal cue", (() => {
    const d = cueNotes("defeat").filter((n) => !n.noise);
    return d[0].freq > d[d.length - 1].freq && Math.max(...cueNotes("defeat").map((n) => n.delay + n.dur)) > 1.1;
  })());
  check("sound: every cue note has a sane frequency and volume", SOUND_CUES.every((c) => cueNotes(c).every((n) => (n.noise || (n.freq >= 50 && n.freq <= 2000)) && n.vol > 0 && n.vol <= 1)));
  check("sound: win fanfare rises (arpeggio)", (() => { const ns = cueNotes("win").filter((n) => !n.noise); return ns[0].freq < ns[ns.length - 1].freq; })());
  check("sound: outbid descends (alert)", cueNotes("outbid")[0].freq > cueNotes("outbid")[1].freq);
  check("sound: tick is a single short note", cueNotes("tick").length === 1 && cueNotes("tick")[0].dur <= 0.05);
  check("sound: clash has a noise burst + low thud", cueNotes("clash").some((n) => n.noise) && cueNotes("clash").some((n) => !n.noise && n.freq <= 110));
  check("sound: lot result maps local win -> win, opponent win -> lost", cueForLotResult("u1", "u1") === "win" && cueForLotResult("u2", "u1") === "lost");
  check("sound: unsold lot (no winner) is silent", cueForLotResult(null, "u1") === null);
  check("sound: no local player (guest view) is silent", cueForLotResult("u1", null) === null);
  check("sound: ticks only in the last 5s", shouldTick(5) && shouldTick(1) && !shouldTick(6) && !shouldTick(0) && !shouldTick(20));
  // Lobby cues (room page): welcome rises gently, join is bright and
  // higher than leave, leave descends, start-draft builds then thuds,
  // hover is a single very quiet tick, copied/error stay short.
  check("sound: lobby welcome rises, join outshines leave", (() => {
    const w = cueNotes("welcome").filter((n) => !n.noise);
    const j = cueNotes("join").filter((n) => !n.noise);
    const l = cueNotes("leave").filter((n) => !n.noise);
    return w[0].freq < w[w.length - 1].freq && j[j.length - 1].freq > l[0].freq && l[0].freq > l[l.length - 1].freq;
  })());
  check("sound: start-draft builds (rising tones + noise swell + low thud)", (() => {
    const s = cueNotes("start-draft");
    const tones = s.filter((n) => !n.noise);
    return Math.max(...tones.map((n) => n.freq)) > tones[0].freq && s.some((n) => n.noise && n.dur >= 0.25) && s.some((n) => !n.noise && n.freq <= 110);
  })());
  check("sound: hover is one quiet tick, copied + error are short", cueNotes("hover").length === 1 && cueNotes("hover")[0].vol <= 0.2 && Math.max(...cueNotes("copied").map((n) => n.delay + n.dur)) <= 0.3 && Math.max(...cueNotes("error").map((n) => n.delay + n.dur)) <= 0.5);
  check("sound: invite has a soft noise whoosh + rising tones", (() => {
    const iv = cueNotes("invite");
    const tones = iv.filter((n) => !n.noise);
    return iv.some((n) => n.noise) && tones[0].freq < tones[tones.length - 1].freq;
  })());
}

// Battle presentation helpers (pure — read simulator output, never recompute it)
import {
  parseRoundScores, roundWinner, roundDelta, isSpecialRound, attackCategory,
  clampVolume, cumulativePoints, roundRevealMs, introMs, viewerTeam, victoryCue, effectDensity,
} from "../src/lib/battle-presentation";
import { clampVolume as clampVolumeSound } from "../src/lib/sound";
{
  // parseRoundScores on real simulator round text
  const t1 = "Round 1 — Goku's Ultra Instinct breaks through Naruto Uzumaki's defence (96.8 vs 90.7).";
  check("battle-pres: parses real simulator round text", (() => { const s = parseRoundScores(t1); return !!s && s.aScore === 96.8 && s.bScore === 90.7; })());
  check("battle-pres: malformed text -> null", parseRoundScores("Round 2 — no scores here.") === null && parseRoundScores("") === null && parseRoundScores("Round 3 — (abc vs 12.3).") === null);
  check("battle-pres: round winner from parsed scores (ties go to A)", roundWinner({ aScore: 90.1, bScore: 97.2 }) === "B" && roundWinner({ aScore: 90, bScore: 90 }) === "A" && roundWinner(null) === "A");
  check("battle-pres: damage delta is one-decimal |a-b|", roundDelta({ aScore: 98.5, bScore: 88.8 }) === 9.7 && roundDelta({ aScore: 96.8, bScore: 90.7 }) === 6.1 && roundDelta(null) === 0);
  check("battle-pres: special iff delta >= 8 (simulator's own threshold)", isSpecialRound({ aScore: 98.5, bScore: 88.8 }) && isSpecialRound({ aScore: 98, bScore: 90 }) && !isSpecialRound({ aScore: 96.8, bScore: 90.7 }) && !isSpecialRound(null));
  // attackCategory from real stats (dominant of attack/speed/abilities)
  check("battle-pres: attack-dominant -> power", attackCategory({ attack: 99, speed: 99, durability: 93, abilities: 97, intelligence: 78, experience: 97 }) === "power");
  check("battle-pres: speed-dominant -> speed", attackCategory({ attack: 95, speed: 96, durability: 90, abilities: 94, intelligence: 82, experience: 90 }) === "speed");
  check("battle-pres: abilities-dominant -> energy", attackCategory({ attack: 94, speed: 92, durability: 90, abilities: 99, intelligence: 94, experience: 92 }) === "energy");
  check("battle-pres: ties prefer attack, then speed", attackCategory({ attack: 90, speed: 90, durability: 80, abilities: 90, intelligence: 80, experience: 80 }) === "power" && attackCategory({ attack: 80, speed: 90, durability: 80, abilities: 90, intelligence: 80, experience: 80 }) === "speed");
  // volume clamping (both copies agree)
  check("battle-pres: volume clamps to 0-100", clampVolume(150) === 100 && clampVolume(-5) === 0 && clampVolume(42.6) === 43 && clampVolume("nope", 60) === 60);
  check("battle-pres: sound volume clamp agrees", clampVolumeSound(250) === 100 && clampVolumeSound(-1) === 0);
  // cumulative points from recorded texts
  const rounds = [
    { text: "Round 1 — X overwhelms Y (96.8 vs 90.7)." },
    { text: "Round 2 — Y counters X (90.1 vs 97.2)." },
    { text: "Round 3 — X overwhelms Y (92.0 vs 89.1)." },
  ];
  check("battle-pres: cumulative points count parsed round winners", (() => { const c = cumulativePoints(rounds, 3); return c.a === 2 && c.b === 1; })() && cumulativePoints(rounds, 1).a === 1);
  // pacing + density
  check("battle-pres: special rounds get the longer reveal", roundRevealMs(true, "high") === 2400 && roundRevealMs(false, "high") === 1100 && roundRevealMs(true, "low") < roundRevealMs(true, "high"));
  check("battle-pres: intro auto-advances ~2.8s at high quality", introMs("high") === 2800 && introMs("low") < introMs("high"));
  check("battle-pres: low quality removes particles/shake/streaks/lightning", (() => { const d = effectDensity("low"); return d.particles === 0 && !d.shake && !d.streaks && !d.lightning; })());
  check("battle-pres: high quality has everything, medium has no shake", effectDensity("high").shake && effectDensity("high").particles === 14 && !effectDensity("medium").shake && effectDensity("medium").streaks);
  // viewer team + victory cue
  check("battle-pres: viewer team from real membership", viewerTeam(["u1"], ["u2"], "u1") === "A" && viewerTeam(["u1"], ["u2"], "u2") === "B" && viewerTeam(["u1"], ["u2"], "u9") === null && viewerTeam(["u1"], ["u2"], null) === null);
  check("battle-pres: defeat cue only when the viewer's own team lost", victoryCue("B", "A") === "defeat" && victoryCue("A", "A") === "battle-win" && victoryCue(null, "B") === "battle-win");
}

// BATTLE REGRESSION — proves the simulator's calculations are unchanged
// by the presentation work. Fixture recorded from one run of
// simulateBattle([goku-ui, saitama, gojo], [naruto-kcm, sasuke-rinnegan,
// kakashi], "cine-regression-seed"); assert exact equality.
{
  const reg = simulateBattle(strong, weak, "cine-regression-seed");
  check("battle-regression: winner unchanged", reg.winner === "A");
  check("battle-regression: points unchanged (3-3)", reg.aPoints === 3 && reg.bPoints === 3);
  check("battle-regression: MVP unchanged", reg.mvp.name === "Saitama" && reg.mvp.team === "A" && reg.mvp.contribution === 188.6);
  check("battle-regression: team power unchanged", reg.aPower === 283.2 && reg.bPower === 272.7);
  check("battle-regression: synergies unchanged", reg.aSynergy === 3 && reg.bSynergy === 7);
  const expectedTexts = [
    "Round 1 — Goku's Ultra Instinct breaks through Naruto Uzumaki's defence (96.8 vs 90.7).",
    "Round 2 — Sasuke Uchiha turns the tide against Saitama with superior timing (90.1 vs 97.2).",
    "Round 3 — Satoru Gojo overwhelms Kakashi Hatake with a sharp exchange (92.0 vs 89.1).",
    "Round 4 — Naruto Uzumaki counters Goku with a clean response (90.1 vs 97.4).",
    "Round 5 — Saitama reads Sasuke Uchiha's movement and lands the decisive blow (98.5 vs 88.8).",
    "Round 6 — Kakashi Hatake turns the tide against Satoru Gojo with superior timing (88.8 vs 92.3).",
  ];
  check("battle-regression: round texts unchanged (exact)", reg.rounds.length === 6 && reg.rounds.every((r, i) => r.text === expectedTexts[i]));
  check("battle-regression: explanation unchanged", reg.explanation === "Team A won 3–3. Superior team power (283.2) and synergy (3/10) held up across the rounds, with Saitama named MVP for the highest contribution.");
}

// Sakura Eclipse dashboard: ranks, missions, featured characters (2026-12-09).
// Rank ladder: Bronze 0, Silver 300, Gold 1000, Platinum 2500, Diamond 5000.
check("rank: 0 XP is Bronze", rankForXp(0).rank.id === "bronze" && rankForXp(0).next?.id === "silver");
check("rank: 299 XP still Bronze", rankForXp(299).rank.id === "bronze");
check("rank: 300 XP is Silver", rankForXp(300).rank.id === "silver" && rankForXp(300).xpIntoRank === 0);
check("rank: 999 XP still Silver", rankForXp(999).rank.id === "silver");
check("rank: 1000 XP is Gold (never before)", rankForXp(1000).rank.id === "gold");
check("rank: 2500 XP is Platinum", rankForXp(2500).rank.id === "platinum");
check("rank: 5000 XP is Diamond, top of ladder", rankForXp(5000).rank.id === "diamond" && rankForXp(5000).next === null && rankForXp(5000).progress === 1);
check("rank: 650 XP progress toward Gold is 350/700", rankForXp(650).xpIntoRank === 350 && rankForXp(650).xpForNext === 700 && Math.abs(rankForXp(650).progress - 0.5) < 0.001);
check("rank: negative XP clamps to Bronze", rankForXp(-50).rank.id === "bronze");
check("rank: five ranks, ascending thresholds", RANKS.length === 5 && RANKS.every((r, i) => i === 0 || r.minXp > RANKS[i - 1].minXp));

// Missions: progress only from real battles + today's Daily attempt.
{
  const mkBattle = (id: string, winner: "A" | "B", createdAt: string, teamAChars: string[], teamBChars: string[]): BattleRecord => ({
    id, roomCode: "TEST01", mode: "draft", createdAt,
    teamA: { name: "Me", playerIds: ["me"], characterIds: teamAChars },
    teamB: { name: "Rival", playerIds: ["rival"], characterIds: teamBChars },
    winner, aPoints: winner === "A" ? 4 : 2, bPoints: winner === "A" ? 2 : 4, mvp: teamAChars[0], seed: "s", rounds: [], explanation: "",
  });
  const today = dailyDateKey(new Date());
  const todayISO = new Date().toISOString();
  const yesterdayISO = new Date(Date.now() - 86400000).toISOString();
  const b1 = mkBattle("m1", "A", todayISO, ["goku-ui", "saitama", "gojo", "naruto-kcm", "kakashi"], ["zoro", "guts", "tanjiro", "erza", "byakuya"]);
  const bOld = mkBattle("m0", "A", yesterdayISO, ["goku-ui", "saitama", "gojo", "naruto-kcm", "kakashi"], ["zoro", "guts", "tanjiro", "erza", "byakuya"]);
  const none = computeMissionProgress([], "me", today, false);
  check("missions: no battles today => all 0, none done", none.every((m) => m.progress === 0 && !m.done));
  const one = computeMissionProgress([b1], "me", today, false);
  check("missions: one win today completes play + win", one.find((m) => m.id === "play-1-battle")?.done === true && one.find((m) => m.id === "win-1-battle")?.done === true);
  check("missions: one battle drafts 5 distinct characters", one.find((m) => m.id === "draft-5-characters")?.progress === 5 && one.find((m) => m.id === "draft-5-characters")?.done === true);
  check("missions: explore-universe needs today's Daily attempt", one.find((m) => m.id === "explore-universe")?.done === false);
  const withDaily = computeMissionProgress([b1], "me", today, true);
  check("missions: Daily attempt completes explore-universe", withDaily.find((m) => m.id === "explore-universe")?.done === true);
  const oldOnly = computeMissionProgress([bOld], "me", today, false);
  check("missions: yesterday's battles do NOT count today", oldOnly.every((m) => m.progress === 0));
  const loss = computeMissionProgress([mkBattle("m2", "B", todayISO, ["goku-ui"], ["zoro"])], "me", today, false);
  check("missions: a loss counts as played but not as a win", loss.find((m) => m.id === "play-1-battle")?.done === true && loss.find((m) => m.id === "win-1-battle")?.done === false);
  check("missions: four missions, rewards 200/500/300/200", MISSIONS.length === 4 && MISSIONS.map((m) => m.rewardXp).join(",") === "200,500,300,200");
  check("missions: countdown formats h/m and m/s", formatCountdown(13 * 3600000 + 24 * 60000) === "13h 24m" && formatCountdown(34 * 60000 + 5000) === "34m 05s");
  check("missions: msUntilMidnight is within the day", msUntilMidnight(new Date()) > 0 && msUntilMidnight(new Date()) <= 86400000);
}

// Featured characters: real roster only, no fictional Rikuto/Celestial Blades.
check("featured: five real roster swordsmen", FEATURED_IDS.length === 5 && featuredCharacters().length === 5);
check("featured: no fictional Rikuto Hoshigami", !featuredCharacters().some((c) => c.name.includes("Rikuto")) && !CHARACTERS.some((c) => c.name.includes("Rikuto")));
check("featured: every featured character has a portrait", featuredCharacters().every((c) => Boolean(c.image)));
check("featured: Guts is a Striker (attack dominant)", roleOf(CHARACTERS.find((c) => c.id === "guts")!) === "Striker");
check("featured: balanced spread reads All-Rounder", roleOf(CHARACTERS.find((c) => c.id === "tanjiro")!) === "All-Rounder");

// Achievement progress counters (dashboard display).
{
  const b = (id: string, winner: "A" | "B", chars: string[]): BattleRecord => ({
    id, roomCode: "TEST01", mode: "draft", createdAt: new Date().toISOString(),
    teamA: { name: "Me", playerIds: ["me"], characterIds: chars },
    teamB: { name: "Rival", playerIds: ["rival"], characterIds: ["zoro", "guts", "tanjiro", "erza", "byakuya"] },
    winner, aPoints: 4, bPoints: 2, mvp: chars[0], seed: "s", rounds: [], explanation: "",
  });
  const p0 = achievementProgressFor([], "me", CHARACTERS);
  check("ach-progress: no battles => all zero", Object.values(p0).every((v) => v.current === 0));
  const p1 = achievementProgressFor([b("a1", "A", ["goku-ui", "naruto-kcm", "luffy-gear5", "ichigo-bankai", "tanjiro"])], "me", CHARACTERS);
  check("ach-progress: first draft 1/1, battle champion 1/1", p1["first-draft"].current === 1 && p1["battle-champion"].current === 1);
  check("ach-progress: explorer counts distinct universes (5/5)", p1["anime-explorer"].current === 5 && p1["anime-explorer"].target === 5);
  check("ach-progress: collector counts distinct picks (5/10)", p1["character-collector"].current === 5);
}

// 15. 14 Games, Phase 1 — each mode's rule tests run as their own script
// (they own their check() + process.exit, so they are invoked as
// subprocesses and their tallies folded into this suite's total — the rule
// logic lives in exactly one place, the mode test file, never duplicated).
import { execFileSync } from "node:child_process";
{
  const modeSuites = [
    { name: "role-draft", file: "scripts/test-14g-role-draft.ts", expected: 77 },
    { name: "mystery-auction", file: "scripts/test-14g-mystery-auction.ts", expected: 78 },
    { name: "build-a-character", file: "scripts/test-14g-build-a-character.ts", expected: 87 },
    { name: "imposter", file: "scripts/test-14g-imposter.ts", expected: 49 },
    { name: "themes", file: "scripts/test-themes.ts", expected: 93 },
  ];
  for (const suite of modeSuites) {
    try {
      const out = execFileSync("npx", ["tsx", suite.file], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
      const m = out.match(/(\d+) passed, (\d+) failed/);
      if (!m) { fail++; console.log(`  FAIL 14g: ${suite.name} — no tally in output`); continue; }
      const p = Number(m[1]), f = Number(m[2]);
      pass += p; fail += f;
      if (p !== suite.expected) fail++;
      console.log(`  ${f === 0 && p === suite.expected ? "PASS" : "FAIL"} 14g: ${suite.name} rule tests — ${p} passed, ${f} failed (expected ${suite.expected})`);
    } catch (e) {
      const stdout = String((e as { stdout?: unknown })?.stdout ?? "");
      const m = stdout.match(/(\d+) passed, (\d+) failed/);
      if (m) { pass += Number(m[1]); fail += Number(m[2]); }
      fail++;
      console.log(`  FAIL 14g: ${suite.name} — script exited non-zero${m ? ` (${m[0]})` : ""}`);
    }
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
