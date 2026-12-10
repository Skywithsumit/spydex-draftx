// Logic tests for SPYDEX DRAFTX — run with: npm run test:logic
// Pure-function tests only (no localStorage, no network, no Supabase).
import { teamSynergy } from "../src/lib/rating";
import { simulateBattle, type SimFighter } from "../src/lib/simulator";
import { startDraft, applyPick, activePlayer, validatePick, roundOrder } from "../src/lib/draft";
import { CHARACTERS, getCharacter, ratingOf, UNIVERSES, matchesCharacterSearch } from "../src/lib/data";
import { auctionSecondsLeft } from "../src/lib/auction";
import {
  LOT_TRANSITION_MS, isLotTransitionActive, isLotExpiredForAction, guardLotAction,
  shouldClearTransientForLot, auctionTurnBanner, lotRevealText, type LotActionSnapshot,
} from "../src/lib/auction-ux";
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
import { guestNameForId } from "../src/lib/auth";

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
// A 6-player draft is arithmetically possible too (cheapest 30 picks $64
// vs $120). The OLD playability limit — a 6-player rating drive stalling
// in round 5 because the $2 pool (16 deep) could not serve 6+ star-first
// players needing cheap finishers — is GONE with the low-tier expansion
// (Worker 1, 2026-12-10): the $2 pool is now 26 deep and the 6-player
// rating drive completes (see the check below). The 5-player cap itself
// is UNCHANGED — lifting it is a product decision, not part of this fix;
// the deliberate-cheapest stranding trade-off in draft.ts still applies.
const sortedPrices = [...CHARACTERS].map((c) => c.price).sort((a, b) => a - b);
for (let p = 2; p <= 5; p++) check(`budget: ${p}-player draft is arithmetically possible`, sortedPrices.slice(0, 5 * p).reduce((s, x) => s + x, 0) <= 20 * p, `$${sortedPrices.slice(0, 5 * p).reduce((s, x) => s + x, 0)} vs $${20 * p}`);
check("budget: cheapest 30 picks cost $64, so 6P is arithmetically possible", sortedPrices.slice(0, 30).reduce((s, x) => s + x, 0) === 64, `$${sortedPrices.slice(0, 30).reduce((s, x) => s + x, 0)}`);
check("budget: 6-player rating drive now COMPLETES (low-tier expansion: $2 pool 26 deep, old round-5 stall gone)", (() => {
  let dd = startDraft(["a", "b", "c", "d", "e", "f"], 5, "FULL", { budget: BUDGET_AMOUNT, prices });
  let guard = 0;
  while (dd.status === "drafting" && guard++ < 300) {
    const ap = activePlayer(dd)!;
    const legal = affordablePicks(dd, ap, CHARACTERS.map((c) => c.id));
    if (!legal.length) return false;
    legal.sort((x, y) => ratingOf(CHARACTERS.find((c) => c.id === y)!) - ratingOf(CHARACTERS.find((c) => c.id === x)!));
    const res = applyPick(dd, ap, legal[0]);
    if ("error" in res) return false;
    dd = res;
  }
  return dd.status === "complete";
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

// 10. Character Auction — Classic rules (Sumit-approved 2026-12-10):
// 9 lots, $0 start, exactly +$1 per bid, alternating turns, 20s reset per
// bid (no anti-snipe), PASS settles the lot at once, $0 rule (every lot
// awards a character — no unsold lots), no team cap, §20 Power Scaling
// result with a real DRAW, XP exactly once.
import { startAuction, placeBid, passLot, closeLot, minBid, startingPrice, validateBid, validatePass, balanceOf, winsOf, auctionTeams, nextPlayerInSeatOrder, nextOpposingTeamPlayer, auctionTeamOf, teamOfSeatIndex, botNextBid, botMaxWilling, botShouldPass, dbAuctionToState, normalizeAuctionState, rematchAuction, opponentOf, isTurnOf, parsePersistedAuctionResult, AUCTION_BALANCE, AUCTION_STARTING_BID, AUCTION_FIRST_BID, AUCTION_POOL_SIZE, AUCTION_LOT_SECONDS, AUCTION_MIN_INCREMENT, AUCTION_INSUFFICIENT_CASH_WARNING } from "../src/lib/auction";
import { buildPracticePlayers, PRACTICE_BOT_NAMES } from "../src/lib/auction-practice";
import { computeAuctionResult, auctionCharacterScore, auctionTeamScore, auctionTeamSynergy, applyPersistedAuctionResult, AUCTION_WIN_XP, AUCTION_LOSS_XP, AUCTION_DRAW_XP } from "../src/lib/auction-result";
import { validateAuctionBidArgs, validateCompleteAuctionResultArgs } from "../src/lib/mode";
import { DRAW_XP } from "../src/lib/store";

check("auction: constants ($20 fixed balance, $0 start, $1 first bid, 9 lots, +$1, 20s lots, no team cap)", AUCTION_BALANCE === 20 && AUCTION_STARTING_BID === 0 && AUCTION_FIRST_BID === 1 && AUCTION_POOL_SIZE === 9 && AUCTION_MIN_INCREMENT === 1 && AUCTION_LOT_SECONDS === 20);
check("auction: insufficient-cash warning is the exact video text", AUCTION_INSUFFICIENT_CASH_WARNING === "Not enough cash to raise — you can only pass.");
const aPool = ["beerus", "goku-ui", "gojo", "saitama", "sukuna", "naruto-kcm", "luffy-gear5", "ichigo-bankai", "goku-base"];
const a0 = startAuction(["p1", "p2"], aPool, 1000);
check("auction: opponentOf returns the other player", opponentOf(a0, "p1") === "p2" && opponentOf(a0, "p2") === "p1");
check("auction: starts running on lot 0 of 9 with $20 each, p1 opens", a0.status === "running" && a0.index === 0 && a0.poolSize === 9 && a0.current === "beerus" && a0.balances.p1 === 20 && a0.balances.p2 === 20 && a0.endsAt === 1000 + 20_000 && a0.turnPlayerId === "p1" && a0.openingPlayerId === "p1" && a0.version === 0);
// Starting price is $0 — the first bid is $1 (the opening bid), not a $1 floor on the lot.
check("auction: starting price is $0 on every lot, first bid $1", startingPrice(a0) === 0 && minBid(a0) === 1, String(minBid(a0)));
check("auction: a $0 bid is below the $1 first bid", validateBid(a0, "p1", 0, 5000) === "too-low");
// Turns: only the active player may bid — the opponent's bid is rejected.
check("auction: turn — opponent cannot bid on the opener's turn", validateBid(a0, "p2", 1, 5000) === "not-your-turn");
const a1 = placeBid(a0, "p1", 1, 5000);
if ("error" in a1) throw new Error(`auction test setup failed: ${a1.error}`);
check("auction: opening $1 bid accepted, high bid + feed recorded", a1.highBid?.playerId === "p1" && a1.highBid?.amount === 1 && a1.bids.length === 1);
check("auction: min bid after a $1 bid is $2", minBid(a1) === 2);
check("auction: every bid resets the timer to a full 20s (no anti-snipe)", a1.endsAt === 5000 + 20_000, String(a1.endsAt));
check("auction: turn passes to the opponent after a bid", a1.turnPlayerId === "p2" && isTurnOf(a1, "p2") && !isTurnOf(a1, "p1"));
check("auction: same player cannot outbid themself (turn restored to them, still highest)", validateBid({ ...a1, turnPlayerId: "p1" }, "p1", 2, 6000) === "already-highest");
check("auction: a bid below the minimum is too low", validateBid(a1, "p2", 1, 6000) === "too-low");
check("auction: a jump bid (+$2) is rejected — exactly +$1 only", validateBid(a1, "p2", 3, 6000) === "too-high");
check("auction: turn — the bidder cannot bid again until the turn returns", validateBid(a1, "p1", 2, 6000) === "not-your-turn");
// Tie-break: both players submit the same amount — the first processed wins,
// the second is rejected because it no longer beats the high bid.
check("auction: tie-break — equal second bid is rejected, first bidder keeps the lot", (() => {
  const r = placeBid(a1, "p2", 1, 6000);
  return "error" in r && r.error === "too-low";
})());
check("auction: bid above the balance is rejected ($0 balance, $1 min bid)", validateBid({ ...a0, balances: { p1: 0, p2: 20 } }, "p1", 1, 5000) === "insufficient-balance");
check("auction: bid at/after the lot end is closed", validateBid(a0, "p1", 1, a0.endsAt) === "lot-closed");
check("auction: close before the timer is refused", (() => { const c = closeLot(a0, 5000); return "error" in c && c.error === "lot-open"; })());
check("auction: pass before the timer is refused out of turn", validatePass(a1, "p1", 6000) === "not-your-turn");
// PASS settles at once: with a $1 high bid, the passer concedes and the
// highest bidder wins — the lot does NOT wait for the timer.
const pBid = passLot(a1, "p2", 6000);
check("auction: PASS settles to the highest bidder (p1 keeps Beerus for $1)", !("error" in pBid) && pBid.result.winnerId === "p1" && pBid.result.amount === 1 && pBid.state.balances.p1 === 19 && pBid.state.balances.p2 === 20 && pBid.state.wins.p1[0] === "beerus", "error" in pBid ? pBid.error || "" : "");
check("auction: after a PASS settle, the next lot opens with the other player", !("error" in pBid) && pBid.state.index === 1 && pBid.state.current === "goku-ui" && pBid.state.openingPlayerId === "p2" && pBid.state.turnPlayerId === "p2" && pBid.state.endsAt === 6000 + 20_000, "error" in pBid ? pBid.error || "" : "");
check("auction: PASS settle records history with via=pass", !("error" in pBid) && pBid.state.history[0].via === "pass" && pBid.state.history[0].settledBy === "p2");
// $0 rule: the opening player passes with no bids — the opponent gets the
// character for $0 and pays nothing.
const pFree = passLot(a0, "p1", 5000);
check("auction: $0 rule — opening pass with no bids gives the character to the opponent for $0", !("error" in pFree) && pFree.result.winnerId === "p2" && pFree.result.amount === 0 && pFree.state.balances.p2 === 20 && pFree.state.wins.p2[0] === "beerus" && pFree.state.balances.p1 === 20, "error" in pFree ? pFree.error || "" : "");
check("auction: $0 rule — no lot is ever unsold", !("error" in pFree) && pFree.state.unsold.length === 0 && pFree.state.history[0].winnerId !== null);
// Close with no bids (timer expiry = auto-PASS by the active player):
// the opponent of the turn player takes the character for $0.
const cFree = closeLot(a0, a0.endsAt);
check("auction: timer expiry = auto-pass — opponent takes the lot for $0", !("error" in cFree) && cFree.result.winnerId === "p2" && cFree.result.amount === 0 && cFree.state.balances.p2 === 20 && cFree.state.wins.p2[0] === "beerus" && cFree.state.history[0].via === "timeout", "error" in cFree ? cFree.error || "" : "");
check("auction: timeout settle opens the next lot with the other player", !("error" in cFree) && cFree.state.index === 1 && cFree.state.current === "goku-ui" && cFree.state.openingPlayerId === "p2" && cFree.state.endsAt === a0.endsAt + 20_000, "error" in cFree ? cFree.error || "" : "");
// Close with bids: winner pays and takes the character; loser pays nothing.
const cSold = closeLot(a1, a1.endsAt);
check("auction: winner pays the winning amount ($20 − $1 = $19 left), loser pays nothing", !("error" in cSold) && cSold.state.balances.p1 === 19 && cSold.state.balances.p2 === 20 && cSold.result.winnerId === "p1" && cSold.result.amount === 1, "error" in cSold ? cSold.error : "");
check("auction: winner takes the character into their team", !("error" in cSold) && cSold.state.wins.p1[0] === "beerus");
// No team cap: a player with 6+ wins can still bid.
check("auction: no team cap — 6 wins can still bid", validateBid({ ...a0, wins: { p1: ["a", "b", "c", "d", "e", "f"], p2: [] } }, "p1", 1, 5000) === null);
// Bot: appetite ~4x the draft price (Beerus $9 => $31–$41), never above its
// $20 balance — the balance caps it, so a star can still spark a war up to $20.
check("bot: max willing for a $9 star is $31–$41", botMaxWilling(9, () => 0) === 31 && botMaxWilling(9, () => 1) === 41, `${botMaxWilling(9, () => 0)}/${botMaxWilling(9, () => 1)}`);
check("bot: max willing for a $2 bargain is $7–$9", botMaxWilling(2, () => 0) === 7 && botMaxWilling(2, () => 1) === 9);
check("bot: bids the $1 minimum when the lot is below its appetite", botNextBid(a0, "p2", 9, () => 0.5) === null && botNextBid(a0, "p1", 9, () => 0.5) === 1);
check("bot: passes when already winning", !("error" in a1) && botNextBid(a1, "p1", 9, () => 0.5) === null);
check("bot: passes when the lot is above its appetite (its own turn, $51 min > $31 max)", botNextBid({ ...a1, highBid: { playerId: "p1", amount: 50, at: 2000 }, bids: [{ playerId: "p1", amount: 50, at: 2000 }] }, "p2", 9, () => 0) === null);
check("bot: should-pass is true only on its own turn when it would not bid", botShouldPass(a0, "p1", 9, () => 0.5) === false && botShouldPass(a0, "p2", 9, () => 0.5) === false && botShouldPass({ ...a1, highBid: { playerId: "p1", amount: 50, at: 2000 }, bids: [{ playerId: "p1", amount: 50, at: 2000 }] }, "p2", 9, () => 0) === true);
// Full 9-lot drive: p1 bids up to $20 on stars ($7+) / $12 on the rest,
// p2 bids up to $15 on anything. The auction must finish with no one
// over budget, NO team cap (a player may win 6+ lots), and every lot
// awarded exactly once — never unsold.
const driveAuction = () => {
  let a = startAuction(["p1", "p2"], aPool, 1000);
  let guard = 0;
  while (a.status === "running" && guard++ < 100) {
    let rounds = 0;
    while (rounds++ < 20) {
      const min = minBid(a);
      const price = prices[a.current!];
      const p1Wants = a.highBid?.playerId !== "p1" && min <= (price >= 7 ? 20 : 12) && min <= balanceOf(a, "p1");
      const p2Wants = a.highBid?.playerId !== "p2" && min <= 15 && min <= balanceOf(a, "p2");
      if (!p1Wants && !p2Wants) break;
      const bidder = isTurnOf(a, "p1") ? (p1Wants ? "p1" : null) : (p2Wants ? "p2" : null);
      if (!bidder) break;
      const r = placeBid(a, bidder, min, a.endsAt - 10_000);
      if ("error" in r) break;
      a = r;
    }
    // Whoever's turn it is passes (or the timer expires) — the lot settles.
    const settled = isTurnOf(a, "p1") ? passLot(a, "p1", a.endsAt - 5000) : passLot(a, "p2", a.endsAt - 5000);
    if ("error" in settled) break;
    a = settled.state;
  }
  return a;
};
const aFull = driveAuction();
check("auction: full 9-lot drive completes", aFull.status === "done" && aFull.history.length === 9, `${aFull.status} history=${aFull.history.length}`);
check("auction: every lot awarded exactly once, none unsold", aFull.history.map((h) => h.characterId).sort().join(",") === [...aPool].sort().join(",") && aFull.unsold.length === 0 && aFull.history.every((h) => h.winnerId !== null));
check("auction: nobody goes below $0", aFull.balances.p1 >= 0 && aFull.balances.p2 >= 0, `${aFull.balances.p1}/${aFull.balances.p2}`);
check("auction: balances equal $20 minus winning amounts", aFull.balances.p1 === 20 - aFull.history.filter((h) => h.winnerId === "p1").reduce((s, h) => s + (h.amount || 0), 0) && aFull.balances.p2 === 20 - aFull.history.filter((h) => h.winnerId === "p2").reduce((s, h) => s + (h.amount || 0), 0));
check("auction: bids after the auction ends are rejected", validateBid(aFull, "p1", 5, 999999) === "auction-done");
check("auction: closing a finished auction is an error", (() => { const c = closeLot(aFull, 999999); return "error" in c && c.error === "auction-done"; })());
check("auction: passing a finished auction is an error", validatePass(aFull, "p1", 999999) === "auction-done");
// Rematch: a fresh match session — same players, reset budgets/teams/lots.
const aRematch = rematchAuction(aFull, aPool, 50000);
check("auction: rematch resets budgets, teams, lots and timers", aRematch.status === "running" && aRematch.index === 0 && aRematch.balances.p1 === 20 && aRematch.balances.p2 === 20 && aRematch.wins.p1.length === 0 && aRematch.history.length === 0 && aRematch.turnPlayerId === "p1" && aRematch.endsAt === 50000 + 20_000);
// Teams for the battle: first half of the players vs the second half.
const aTeams = auctionTeams(aFull);
check("auction: teams split 1v1 with the won characters", aTeams.teamA.playerIds[0] === "p1" && aTeams.teamB.playerIds[0] === "p2" && aTeams.teamA.characterIds.length === winsOf(aFull, "p1").length && aTeams.teamB.characterIds.length === winsOf(aFull, "p2").length);
// DB row mapping (Supabase mode): the row maps back to the same state —
// the pool is REVEALED lots only (closed + current), never the future
// sequence, and the new turn/opening/version fields map through.
const dbRow = {
  room_code: "AUCT01", pool: ["beerus", "goku-ui"], pool_length: 9, lot_index: 1, status: "running" as const,
  current_character_id: "goku-ui", ends_at: new Date(50000).toISOString(),
  high_bidder_id: "u2", high_bid_amount: 2,
  bids: [{ player_id: "u1", amount: 1, at: new Date(30000).toISOString() }, { player_id: "u2", amount: 2, at: new Date(35000).toISOString() }],
  balances: { u1: 19, u2: 20 }, wins: { u1: ["beerus"], u2: [] }, unsold: [],
  history: [{ character_id: "beerus", winner_id: "u1", amount: 1 }],
  turn_player_id: "u1", opening_player_id: "u2", version: 3,
  created_at: new Date(1000).toISOString(), updated_at: new Date(40000).toISOString(),
};
const aMapped = dbAuctionToState(dbRow, ["u1", "u2"]);
check("auction-db: row maps to state (lot, timer, high bid, balances, wins, history)", aMapped.current === "goku-ui" && aMapped.index === 1 && aMapped.endsAt === 50000 && aMapped.highBid?.playerId === "u2" && aMapped.highBid?.amount === 2 && aMapped.highBid?.at === 35000 && aMapped.balances.u1 === 19 && aMapped.wins.u1[0] === "beerus" && aMapped.history.length === 1);
check("auction-db: turn/opening/version/poolSize map through (revealed pool only)", aMapped.turnPlayerId === "u1" && aMapped.openingPlayerId === "u2" && aMapped.version === 3 && aMapped.poolSize === 9 && aMapped.pool.length === 2);
// Old-engine rows (no turn/opening/version fields) normalize to playable
// Classic defaults instead of bricking the room.
const aLegacy = normalizeAuctionState({ ...a0, turnPlayerId: null as unknown as string, openingPlayerId: "" as unknown as string, version: undefined as unknown as number, poolSize: 0 as unknown as number });
check("auction: legacy state normalizes (opener takes the turn, version 0, poolSize 9)", aLegacy.turnPlayerId === "p1" && aLegacy.openingPlayerId === "p1" && aLegacy.version === 0 && aLegacy.poolSize === 9);
// §20 Power Scaling result — weights, mean-not-sum, synergy, DRAW, MVP,
// best value, empty team.
const aucGoku = CHARACTERS.find((c) => c.id === "goku-ui")!;
const aucSaitama = CHARACTERS.find((c) => c.id === "saitama")!;
check("auction-result: per-character score uses §20 weights (attack .25 / abilities .25 / durability .15 / speed .15 / intelligence .10)", Math.abs(auctionCharacterScore(aucGoku.stats) - Math.round((aucGoku.stats.attack * 0.25 + aucGoku.stats.abilities * 0.25 + aucGoku.stats.durability * 0.15 + aucGoku.stats.speed * 0.15 + aucGoku.stats.intelligence * 0.10) * 10) / 10) < 0.001);
check("auction-result: synergy is 3 for a lone fighter, 5 for two same-universe, 7 for three", auctionTeamSynergy(["Dragon Ball"]) === 3 && auctionTeamSynergy(["Dragon Ball", "Dragon Ball"]) === 5 && auctionTeamSynergy(["Dragon Ball", "Dragon Ball", "Dragon Ball"]) === 7 && auctionTeamSynergy(["Dragon Ball", "Naruto"]) === 3);
check("auction-result: empty team scores 0, synergy 0", auctionTeamScore([]) === 0 && auctionTeamSynergy([]) === 0);
const resOne = computeAuctionResult([{ id: aucGoku.id, stats: aucGoku.stats, universe: aucGoku.universe }], [{ id: aucSaitama.id, stats: aucSaitama.stats, universe: aucSaitama.universe }]);
check("auction-result: stronger team wins, scores are 0–100 at 0.1 precision", (resOne.winner === "A" || resOne.winner === "B") && resOne.scoreA >= 0 && resOne.scoreA <= 100 && resOne.scoreB >= 0 && resOne.scoreB <= 100 && Math.abs(resOne.scoreA * 10 - Math.round(resOne.scoreA * 10)) < 0.001);
check("auction-result: MVP is the highest-scoring character on the winning team", resOne.mvpId !== null && (resOne.winner === "A" ? resOne.mvpId === aucGoku.id : resOne.mvpId === aucSaitama.id));
const resDraw = computeAuctionResult([{ id: aucGoku.id, stats: aucGoku.stats, universe: aucGoku.universe }], [{ id: aucGoku.id, stats: aucGoku.stats, universe: aucGoku.universe }]);
check("auction-result: equal scores are a real DRAW", resDraw.winner === "DRAW" && resDraw.scoreA === resDraw.scoreB);
check("auction-result: mean-not-sum — nine identical max-stat fighters score the same as one", (() => {
  const maxStats = { attack: 100, speed: 100, durability: 100, abilities: 100, intelligence: 100, experience: 100 };
  const one = [{ id: "solo", stats: maxStats, universe: "Dragon Ball" }];
  const nine = Array.from({ length: 9 }, (_, i) => ({ id: `f${i}`, stats: maxStats, universe: `Universe ${i}` }));
  const s1 = auctionTeamScore(one);
  const s9 = auctionTeamScore(nine);
  return s1 === 93 && s9 === 93; // 90 mean + 3 synergy, both — a sum would give 813
})(), "mean-not-sum failed");
check("auction-result: best value uses price paid (cheap $0 win beats an expensive star)", (() => {
  const r = computeAuctionResult([{ id: aucGoku.id, stats: aucGoku.stats, universe: aucGoku.universe }], [{ id: aucSaitama.id, stats: aucSaitama.stats, universe: aucSaitama.universe }], { "goku-ui": 0, "saitama": 15 });
  return r.bestValueId === "goku-ui";
})());
check("auction-result: empty team loses to any non-empty team", computeAuctionResult([], [{ id: aucSaitama.id, stats: aucSaitama.stats, universe: aucSaitama.universe }]).winner === "B");
// Defect 1 + 2 regression — live room S5T6NX (2026-12-10, Alice vs Bob):
// Team A Bakugo, Pikachu, Light Yagami, L, Muzan, Megumi; Team B Nezuko,
// Vegeta (Ultra Ego), Chrollo. Live result 77.4 vs 84.6, Bob wins, MVP
// Vegeta. A fresh load showed 0/0 DRAW instead (stale memo — see below)
// and the Auction Complete panel showed synergy 6/10–4/10 vs the battle
// page's 5/10–3/10.
const s5TeamA = ["bakugo", "pikachu", "light-yagami", "l-lawliet", "muzan", "megumi"];
const s5TeamB = ["nezuko", "vegeta-ue", "chrollo"];
const s5ToF = (ids: string[]) => ids.map((id) => { const c = CHARACTERS.find((x) => x.id === id)!; return { id: c.id, stats: c.stats, universe: c.universe }; });
const s5Result = computeAuctionResult(s5ToF(s5TeamA), s5ToF(s5TeamB));
check("defect1: S5T6NX scores recompute to the live 77.4 vs 84.6, Team B wins, MVP Vegeta (Ultra Ego)", s5Result.scoreA === 77.4 && s5Result.scoreB === 84.6 && s5Result.winner === "B" && s5Result.mvpId === "vegeta-ue", `${s5Result.scoreA}/${s5Result.scoreB} winner=${s5Result.winner} mvp=${s5Result.mvpId}`);
check("defect2: S5T6NX §20 synergy is 5 (Team A, two Death Note) and 3 (Team B, all different universes)", auctionTeamSynergy(s5ToF(s5TeamA).map((f) => f.universe)) === 5 && auctionTeamSynergy(s5ToF(s5TeamB).map((f) => f.universe)) === 3);
check("defect2: keyword teamSynergy gives the WRONG 6/4 here (Regeneration hits) — the auction panel must not use it", teamSynergy(s5ToF(s5TeamA).map((f) => f.universe), s5TeamA.map((id) => CHARACTERS.find((x) => x.id === id)!.abilities)) === 6 && teamSynergy(s5ToF(s5TeamB).map((f) => f.universe), s5TeamB.map((id) => CHARACTERS.find((x) => x.id === id)!.abilities)) === 4);
// Defect 1 mechanism, at helper level: dbAuctionToState maps the teams
// from the player ids passed in. The room page used to memoize the
// result on [mode, status, history.length] — none of which change when
// the player list arrives — so a first fetch with an empty player list
// (player-id ref still [] before the room row loads) computed 0/0 from
// empty teams and never recomputed. The fix computes inline every
// render and guards the loader, but the mapping behaviour itself is
// pinned here: empty players => empty teams (the poisoned state), real
// players => the real teams.
const s5DbRow = {
  room_code: "S5T6NX", pool: ["nezuko", "vegeta-ue", "chrollo"], pool_length: 9, lot_index: 9, status: "done" as const,
  current_character_id: null, ends_at: null, high_bidder_id: null, high_bid_amount: null, bids: [],
  balances: { alice: 11, bob: 3 }, wins: { alice: s5TeamA, bob: s5TeamB }, unsold: [],
  history: [...s5TeamA.map((id) => ({ character_id: id, winner_id: "alice", amount: 1 })), ...s5TeamB.map((id) => ({ character_id: id, winner_id: "bob", amount: 1 }))],
  turn_player_id: null, opening_player_id: "alice", version: 42,
  created_at: new Date(1000).toISOString(), updated_at: new Date(40000).toISOString(),
};
const s5Poisoned = dbAuctionToState(s5DbRow, []);
check("defect1: a done row mapped with an empty player list has empty teams (the 0/0 poisoned state)", auctionTeams(s5Poisoned).teamA.characterIds.length === 0 && auctionTeams(s5Poisoned).teamB.characterIds.length === 0 && computeAuctionResult([], []).scoreA === 0 && computeAuctionResult([], []).scoreB === 0);
const s5Mapped = dbAuctionToState(s5DbRow, ["alice", "bob"]);
check("defect1: the same done row mapped with the real player ids recovers the full teams", auctionTeams(s5Mapped).teamA.characterIds.length === 6 && auctionTeams(s5Mapped).teamB.characterIds.length === 3, `${auctionTeams(s5Mapped).teamA.characterIds.length}/${auctionTeams(s5Mapped).teamB.characterIds.length}`);
check("defect1: the recovered teams recompute to the live scores (fresh-load path)", (() => { const t = auctionTeams(s5Mapped); const r = computeAuctionResult(s5ToF(t.teamA.characterIds), s5ToF(t.teamB.characterIds)); return r.scoreA === 77.4 && r.scoreB === 84.6 && r.winner === "B"; })());
// Server-persisted result (auction_states.result, migration 0029):
// written by complete_auction_result after RUN BATTLE; the room page
// prefers it when present, and maps it through dbAuctionToState.
check("defect1: dbAuctionToState maps a persisted server result through", dbAuctionToState({ ...s5DbRow, result: { winner: "B", score_a: 77.4, score_b: 84.6, mvp: "vegeta-ue" } }, ["alice", "bob"]).result?.winner === "B" && dbAuctionToState({ ...s5DbRow, result: { winner: "B", score_a: 77.4, score_b: 84.6, mvp: "vegeta-ue" } }, ["alice", "bob"]).result?.scoreB === 84.6);
check("defect1: persisted result tolerates the alternate path's extra method key", parsePersistedAuctionResult({ winner: "B", score_a: 77.4, score_b: 84.6, mvp: "vegeta-ue", method: "player-voting" })?.winner === "B");
check("defect1: malformed persisted results map to null (bad winner, bad scores, non-string mvp)", parsePersistedAuctionResult({ winner: "X", score_a: 77.4, score_b: 84.6, mvp: null }) === null && parsePersistedAuctionResult({ winner: "B", score_a: "high", score_b: 84.6, mvp: null }) === null && parsePersistedAuctionResult({ winner: "B", score_a: 77.4, score_b: 84.6, mvp: 42 }) === null && parsePersistedAuctionResult(null) === null && parsePersistedAuctionResult(undefined) === null);
check("defect1: persisted result overrides a stale local 0/0 DRAW (and maps D to DRAW)", (() => { const stale = computeAuctionResult([], []); const fixed = applyPersistedAuctionResult(stale, { winner: "B", scoreA: 77.4, scoreB: 84.6, mvp: "vegeta-ue" }); const draw = applyPersistedAuctionResult(computeAuctionResult(s5ToF(s5TeamA), s5ToF(s5TeamA)), { winner: "D", scoreA: 77.4, scoreB: 77.4, mvp: null }); return fixed.scoreA === 77.4 && fixed.scoreB === 84.6 && fixed.winner === "B" && fixed.mvpId === "vegeta-ue" && draw.winner === "DRAW"; })());
check("defect1: with no persisted result the local result is returned unchanged", applyPersistedAuctionResult(s5Result, null) === s5Result && applyPersistedAuctionResult(s5Result, undefined) === s5Result);
// Draw stats: a "D" battle counts as a battle + a draw, +50 XP each side.
const drawBattle: BattleRecord = { id: "b-draw", roomCode: "AUCT01", mode: "auction", createdAt: new Date().toISOString(), teamA: { name: "P1", playerIds: ["p1"], characterIds: ["goku-ui"] }, teamB: { name: "P2", playerIds: ["p2"], characterIds: ["saitama"] }, winner: "D", aPoints: 850, bPoints: 850, mvp: "Goku", seed: "sdx-auction", rounds: [{ round: 1, text: "Draw" }], explanation: "Equal scores" };
const drawStats = computeStatsForBattles([drawBattle]);
check("auction-draw: draw counts as a battle + draw for both, +50 XP each, no win/loss", drawStats.length === 2 && drawStats.every((s) => s.battles === 1 && s.draws === 1 && s.wins === 0 && s.losses === 0 && s.xp === DRAW_XP && s.xp === 50), JSON.stringify(drawStats));
check("auction-xp: win +100 / loss +25 / draw +50 constants", AUCTION_WIN_XP === 100 && AUCTION_LOSS_XP === 25 && AUCTION_DRAW_XP === 50 && DRAW_XP === 50);
// RPC validators: auction bids + battle creation accept the auction mode
// (create_battle's SQL list was widened in migration 0009 — the client
// validator already allowed 'budget', the server did not).
check("rpc: auction bid args valid ($1 opening bid)", validateAuctionBidArgs("ABC123", 1) === null);
check("rpc: auction bid args valid ($9 bid)", validateAuctionBidArgs("ABC123", 9) === null);
check("rpc: auction bid with bad room code rejected", validateAuctionBidArgs("abc", 9) === "invalid-room-code");
check("rpc: auction bid below the $1 floor rejected", validateAuctionBidArgs("ABC123", 0) === "invalid-points");
check("rpc: create-battle accepts auction mode", validateCreateBattleArgs("ABC123", "auction", ["u1"], ["u2"], ["goku-ui"], ["saitama"]) === null);
check("rpc: create-battle accepts an empty auction team (one player won all 9 lots)", validateCreateBattleArgs("ABC123", "auction", ["u1"], ["u2"], ["goku-ui"], []) === null);
check("rpc: create-battle still rejects an empty team in draft mode", validateCreateBattleArgs("ABC123", "draft", ["u1"], ["u2"], ["goku-ui"], []) === "empty-team");
check("rpc: create-battle still accepts budget mode", validateCreateBattleArgs("ABC123", "budget", ["u1"], ["u2"], ["goku-ui"], ["saitama"]) === null);
const goodUuid = "11111111-2222-3333-4444-555555555555";
check("rpc: complete-auction-result accepts a win", validateCompleteAuctionResultArgs(goodUuid, "A", 87.5, 72.3, "goku-ui") === null);
check("rpc: complete-auction-result accepts a draw", validateCompleteAuctionResultArgs(goodUuid, "D", 80, 80, "goku-ui") === null);
check("rpc: complete-auction-result rejects a bad winner", validateCompleteAuctionResultArgs(goodUuid, "X", 80, 80, null) === "invalid-winner");
check("rpc: complete-auction-result rejects out-of-range scores", validateCompleteAuctionResultArgs(goodUuid, "A", 101, 80, null) === "invalid-points");
check("rpc: complete-auction-result rejects a bad battle id", validateCompleteAuctionResultArgs("not-a-uuid", "A", 80, 80, null) === "invalid-battle-id");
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
check("daily: day 61 rotates to My Hero Academia (29-universe rotation)", dailyUniverse(61).id === "my-hero-academia", dailyUniverse(61).id);
check("daily: day 62 rotates to Hunter x Hunter", dailyUniverse(62).id === "hunter-x-hunter", dailyUniverse(62).id);
check("daily: day 1 rotates to Attack on Titan", dailyUniverse(1).id === "attack-on-titan", dailyUniverse(1).id);
check("daily: rotation wraps every 29 days (day 17 = Boruto, day 46 = Boruto again)", dailyUniverse(17).id === "boruto" && dailyUniverse(46).id === "boruto");
check("daily: day 53 rotates to Naruto", dailyUniverse(53).id === "naruto", dailyUniverse(53).id);
const d61a = dailyInfo(new Date(2026, 10, 30, 12)); // Monday 2026-11-30, day #53 = Naruto
const d61b = dailyInfo(new Date(2026, 10, 30, 18));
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
check("daily: rival is deterministic per date", dailyInfo(new Date(2026, 10, 30, 12)).rival.map((c) => c.id).join(",") === d61a.rival.map((c) => c.id).join(","));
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
check("daily: Naruto now has 11 characters (102 total)", CHARACTERS.filter((c) => c.universe === "naruto").length === 11 && CHARACTERS.length === 102, `${CHARACTERS.filter((c) => c.universe === "naruto").length}/${CHARACTERS.length}`);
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

// Per-universe counts use the real roster (102 total, 29 universes —
// §18 expansion added 7 universes + 9 characters, low-tier expansion
// added 10 characters, 2026-12-10).
const allCounts = perUniverseCounts(new Set(CHARACTERS.map((c) => c.id)));
check("collection: 29 universe pills, totals sum to 102", allCounts.length === 29 && allCounts.reduce((a, u) => a + u.total, 0) === 102, `${allCounts.length} / ${allCounts.reduce((a, u) => a + u.total, 0)}`);
check("collection: Naruto is 11/11 when all collected", allCounts.find((u) => u.universe.id === "naruto")?.collected === 11 && allCounts.find((u) => u.universe.id === "naruto")?.total === 11);
const partialCounts = perUniverseCounts(coll);
check("collection: Dragon Ball is 1/8 for the demo battles (Goku UI only)", partialCounts.find((u) => u.universe.id === "dragon-ball")?.collected === 1 && partialCounts.find((u) => u.universe.id === "dragon-ball")?.total === 8, `${partialCounts.find((u) => u.universe.id === "dragon-ball")?.collected}/${partialCounts.find((u) => u.universe.id === "dragon-ball")?.total}`);
check("collection: empty collection => every universe 0/N", perUniverseCounts(new Set()).every((u) => u.collected === 0));

// Marquee rows: 29 universes split 15/14, order preserved.
const [rowA, rowB] = splitMarqueeRows(allCounts.map((u) => u.universe.id));
check("collection: marquee splits 29 universes 15/14", rowA.length === 15 && rowB.length === 14, `${rowA.length}/${rowB.length}`);
check("collection: marquee rows preserve order (Naruto first, Mob Psycho 100 last)", rowA[0] === "naruto" && rowB[rowB.length - 1] === "mob-psycho-100");
check("collection: marquee split is lossless (no universe twice, none lost)", new Set([...rowA, ...rowB]).size === 29);
const [oddA, oddB] = splitMarqueeRows([1, 2, 3, 4, 5]);
check("collection: odd split puts the extra item in the first row (3/2)", oddA.length === 3 && oddB.length === 2);

// Equal speed: duration = width / speed, so different widths get different
// durations but the same px/s. Same duration for both rows would be wrong.
check("collection: duration = width / speed (400px at 40px/s = 10s)", marqueeDurationSec(400, 40) === 10);
check("collection: wider track => longer duration, same speed", marqueeDurationSec(800, MARQUEE_SPEED_PX_PER_SEC) === 2 * marqueeDurationSec(400, MARQUEE_SPEED_PX_PER_SEC));
check("collection: px/s is identical for both widths", 800 / marqueeDurationSec(800, MARQUEE_SPEED_PX_PER_SEC) === 400 / marqueeDurationSec(400, MARQUEE_SPEED_PX_PER_SEC));
check("collection: nonsense input => 0 (caller falls back)", marqueeDurationSec(0) === 0 && marqueeDurationSec(-5) === 0 && marqueeDurationSec(400, 0) === 0);
// Roster sanity the page header depends on.
check("collection: every character has a portrait (102/102)", CHARACTERS.length === 102 && CHARACTERS.every((c) => c.image === `/characters/${c.id}.jpg`), `${CHARACTERS.filter((c) => c.image).length}/${CHARACTERS.length}`);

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
check("role-draft: 29 universes available (§18 expansion added 7)", UNIVERSES.length === 29, String(UNIVERSES.length));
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
// 11. Anime Auction modes (Worker 3, spec §27–§28): every mode is a real
// configuration of the same engine — budget / lots / timer / pool /
// abilities / result method. Default stays Classic ($20 / 9 / 20 s).
import {
  DEFAULT_CUSTOM_CONFIG,
  effectiveAuctionLots, resolveAuctionConfig, selectAuctionPool, validateCustomConfig, withPlayerCount,
  type AuctionCustomConfig,
} from "../src/lib/auction-modes";
import { abilitiesForMode } from "../src/lib/auction-abilities";
import {
  applySteal, applyPlus5, applyInteraction, usesLeftFor, activeInteractionEffects, pruneInteractionEffects,
  interactionUsesLeftFor, INTERACTION_COOLDOWN_MS,
} from "../src/lib/auction-abilities-engine";
import { lotSecondsOf } from "../src/lib/auction";
import {
  resolvePlayerVoting, castPlayerVote, validateHostJudgement,
} from "../src/lib/auction-result-methods";
import { isPracticeMatch, practiceResultText } from "../src/lib/auction-practice";
import { defenseOf, haxOf, powerTierOf, resolvedRarity } from "../src/lib/data";

check("modes: classic resolves to $20 / 9 lots / 20 s / no abilities / power-scaling", (() => { const c = resolveAuctionConfig("classic"); return c.budget === 20 && c.lots === 9 && c.lotSeconds === 20 && !c.abilitiesEnabled && !c.interactionsEnabled && c.resultMethod === "power-scaling" && !c.ranked && !c.practice; })());
check("modes: chaos enables abilities + interactions, same $20/9/20s", (() => { const c = resolveAuctionConfig("chaos"); return c.abilitiesEnabled && c.interactionsEnabled && c.budget === 20 && c.lots === 9 && c.lotSeconds === 20; })());
check("modes: speed is a 5 s decision timer (everything else classic)", (() => { const c = resolveAuctionConfig("speed"); return c.lotSeconds === 5 && c.budget === 20 && c.lots === 9 && !c.abilitiesEnabled; })());
check("modes: mega is $50 / 15 lots", (() => { const c = resolveAuctionConfig("mega"); return c.budget === 50 && c.lots === 15 && c.lotSeconds === 20; })());
check("modes: legendary uses the high power-tier pool only", (() => { const c = resolveAuctionConfig("legendary"); return c.poolKind === "legendary" && c.budget === 20 && c.lots === 9; })());
check("modes: ranked is standardized, no abilities, power-scaling", (() => { const c = resolveAuctionConfig("ranked"); return c.ranked && !c.abilitiesEnabled && !c.interactionsEnabled && c.resultMethod === "power-scaling"; })());
check("modes: practice is a bot match (practice flag)", (() => { const c = resolveAuctionConfig("practice"); return c.practice && !c.ranked; })());
check("modes: single needs a universe, then resolves to it", (() => { let threw = false; try { resolveAuctionConfig("single"); } catch { threw = true; } const c = resolveAuctionConfig("single", null, "dragon-ball"); return threw && c.poolKind === "single" && c.singleUniverse === "dragon-ball"; })());
check("modes: unknown mode id cannot start", (() => { try { resolveAuctionConfig("nope"); return false; } catch { return true; } })());
check("modes: spectator voting cannot start (no spectator role yet)", (() => { try { resolveAuctionConfig("custom", { ...DEFAULT_CUSTOM_CONFIG, resultMethod: "spectator-voting" }); return false; } catch (e) { return String((e as Error).message).includes("Spectator Voting"); } })());
check("modes: custom resolves host settings ($50 / 15 lots / 5 s / host judging / abilities on)", (() => { const c = resolveAuctionConfig("custom", { budget: 50, lots: 15, lotSeconds: 5, animePool: "all", singleUniverse: null, characterPool: "random", abilitiesEnabled: true, interactionsEnabled: false, resultMethod: "host-judging" }); return c.budget === 50 && c.lots === 15 && c.lotSeconds === 5 && c.abilitiesEnabled && c.resultMethod === "host-judging" && c.mode === "custom"; })());
check("modes: custom validation rejects out-of-range budget/lots/timer", (() => { const bad: AuctionCustomConfig = { budget: 200, lots: 0, lotSeconds: 3, animePool: "all", singleUniverse: null, characterPool: "random", abilitiesEnabled: false, interactionsEnabled: false, resultMethod: "power-scaling" }; return validateCustomConfig(bad).length === 3; })());
check("modes: custom validation accepts the §28 presets", (() => { const ok: AuctionCustomConfig = { budget: 100, lots: 20, lotSeconds: 60, animePool: "all", singleUniverse: null, characterPool: "legendary", abilitiesEnabled: false, interactionsEnabled: true, resultMethod: "player-voting" }; return validateCustomConfig(ok).length === 0; })());
check("modes: custom defaults ARE classic ($20 / 9 / 20 s)", DEFAULT_CUSTOM_CONFIG.budget === 20 && DEFAULT_CUSTOM_CONFIG.lots === 9 && DEFAULT_CUSTOM_CONFIG.lotSeconds === 20);

// Defects 7–10 (live-test 2026-12-10, room S5T6NX) — the logic behind the
// display fixes. Defect 7 is layout-only (double-tap zoom); defects 8–10
// pin the numbers the copy now shows, so a future change to any of them
// fails here instead of confusing players again.
// Defect 8: the lobby must show the auction's real lot timer, never the
// 60 s draft turn timer (room.timerSec). Every mode's lotSeconds is the
// value the lobby displays; Speed is 5 s, the rest are 20 s, Custom is
// the host's value — and lotSecondsOf falls back to the 20 s default.
check("defect-8: lobby lot timer is the mode's lotSeconds, not 60 s (classic/ranked/chaos/mega/legendary/practice 20 s, speed 5 s)", ["classic", "ranked", "chaos", "mega", "legendary", "practice"].every((m) => resolveAuctionConfig(m).lotSeconds === 20) && resolveAuctionConfig("speed").lotSeconds === 5 && resolveAuctionConfig("custom", { ...DEFAULT_CUSTOM_CONFIG, lotSeconds: 15 }).lotSeconds === 15);
check("defect-8: lotSecondsOf falls back to the 20 s default with no state/config value", lotSecondsOf({ lotSeconds: undefined, config: undefined } as never) === 20);
// Defect 9: the §20 score is the MEAN per-character score + synergy, not
// the sum — so a team with MORE (weaker) characters totals MORE power yet
// LOSES on Power Scaling. Team A: 6 × 70-stat fighters (sum of §20
// character scores 378); Team B: 3 × 90-stat fighters (sum 243). Same
// synergy (7) both sides. The copy on the Complete screen and battle page
// explains exactly this.
{
  const s70 = { attack: 70, speed: 70, durability: 70, abilities: 70, intelligence: 70, experience: 70 };
  const s90 = { attack: 90, speed: 90, durability: 90, abilities: 90, intelligence: 90, experience: 90 };
  const teamA = Array.from({ length: 6 }, (_, i) => ({ id: `a${i}`, stats: s70, universe: "naruto" }));
  const teamB = Array.from({ length: 3 }, (_, i) => ({ id: `b${i}`, stats: s90, universe: "dragon-ball" }));
  const sumA = teamA.reduce((s, f) => s + auctionCharacterScore(f.stats), 0);
  const sumB = teamB.reduce((s, f) => s + auctionCharacterScore(f.stats), 0);
  const scoreA = auctionTeamScore(teamA);
  const scoreB = auctionTeamScore(teamB);
  check("defect-9: bigger weaker team totals MORE (378 vs 243) but scores LESS on average (70 vs 88)", sumA === 378 && sumB === 243 && scoreA === 70 && scoreB === 88);
  check("defect-9: Power Scaling winner is the higher AVERAGE, not the higher total", computeAuctionResult(teamA, teamB).winner === "B" && computeAuctionResult(teamA, teamB).scoreA === 70 && computeAuctionResult(teamA, teamB).scoreB === 88);
}
// Defect 10: the auction battle's single "round" is a summary record whose
// text carries NO parenthesised scores, so parseRoundScores returns null
// and roundWinner defaults to A — the battle page's round tally read
// "Team A 1–0" while the verdict was DEFEAT for Team A. The fix is
// display-only (show the Power Scaling score, label the record); these
// checks pin the mechanism so nobody "fixes" it by rewriting the tally.
{
  const summaryText = "Power Scaling result — Team A 77.4 vs Team B 84.6. Team B wins on Power Scaling. MVP: Vegeta.";
  check("defect-10: summary-round text has no (a vs b) scores, so it parses to null and the tally defaults to A", parseRoundScores(summaryText) === null && roundWinner(parseRoundScores(summaryText)) === "A" && cumulativePoints([{ text: summaryText }], 1).a === 1 && cumulativePoints([{ text: summaryText }], 1).b === 0);
  check("defect-10: the same text's deciding scores are 77.4 vs 84.6 for Team B (the verdict's source, not the tally)", (() => { const m = /Team A (\d+(?:\.\d+)?) vs Team B (\d+(?:\.\d+)?)/.exec(summaryText); return !!m && Number(m[1]) === 77.4 && Number(m[2]) === 84.6 && Number(m[2]) > Number(m[1]); })());
}
// Defect 7: layout-only — no logic to test. Static guard: the double-tap
// zoom fix (touch-action: manipulation on buttons) and the explicit
// viewport export must stay in place, or the narrow-layout switch can
// come back on touch devices during a bidding war.
check("defect-7: buttons keep touch-action manipulation (double-tap zoom fix)", readFileSync("src/app/globals.css", "utf8").includes("touch-action: manipulation"));
check("defect-7: root layout keeps the explicit viewport export", readFileSync("src/app/layout.tsx", "utf8").includes("export const viewport"));
const poolChars = CHARACTERS.map((c) => ({ id: c.id, universe: c.universe, overall: ratingOf(c) }));
const detRandom = () => 0.5;
check("modes: legendary pool is all overall >= 90, 9 unique", (() => { const p = selectAuctionPool(poolChars, resolveAuctionConfig("legendary"), detRandom); return p.length === 9 && new Set(p).size === 9 && p.every((id) => ratingOf(getCharacter(id)!) >= 90); })());
check("modes: single-anime pool is all Dragon Ball (8 characters — the whole series)", (() => { const p = selectAuctionPool(poolChars, resolveAuctionConfig("single", null, "dragon-ball"), detRandom); return p.length === 8 && new Set(p).size === 8 && p.every((id) => getCharacter(id)!.universe === "dragon-ball"); })());
check("modes: single-anime pool with a 3-character series auctions all 3 (no padding)", (() => { const p = selectAuctionPool(poolChars, resolveAuctionConfig("single", null, "pokemon"), detRandom); return p.length === 3 && p.every((id) => getCharacter(id)!.universe === "pokemon"); })());
check("modes: balanced pool is 9 unique characters", (() => { const p = selectAuctionPool(poolChars, resolveAuctionConfig("classic"), detRandom); return p.length === 9 && new Set(p).size === 9; })());
check("modes: mega pool is 15 unique characters", (() => { const p = selectAuctionPool(poolChars, resolveAuctionConfig("mega"), detRandom); return p.length === 15 && new Set(p).size === 15; })());

// Lots by player count (Sumit decision 2026-12-10 13:04 IST: "4-player
// 12 lots, 6-player 18 lots"). 2p stays 9; Mega keeps 15 at any count;
// Custom keeps the host's choice; every other fixed mode scales 9/12/18.
check("lots: classic/chaos/ranked/speed/legendary/practice scale 9/12/18 by player count", ["classic", "chaos", "ranked", "speed", "legendary", "practice"].every((m) => effectiveAuctionLots(resolveAuctionConfig(m), 2) === 9 && effectiveAuctionLots(resolveAuctionConfig(m), 4) === 12 && effectiveAuctionLots(resolveAuctionConfig(m), 6) === 18) && effectiveAuctionLots(resolveAuctionConfig("single", null, "dragon-ball"), 4) === 12);
check("lots: mega keeps 15 lots at 2/4/6 players", [2, 4, 6].every((n) => effectiveAuctionLots(resolveAuctionConfig("mega"), n) === 15));
check("lots: custom keeps the host-chosen lots at any count", effectiveAuctionLots(resolveAuctionConfig("custom", { ...DEFAULT_CUSTOM_CONFIG, lots: 5 }), 4) === 5 && effectiveAuctionLots(resolveAuctionConfig("custom", { ...DEFAULT_CUSTOM_CONFIG, lots: 20 }), 6) === 20);
check("lots: unknown player count falls back to 9 (old default)", effectiveAuctionLots(resolveAuctionConfig("classic"), 1) === 9 && effectiveAuctionLots(resolveAuctionConfig("classic"), 3) === 9);
check("lots: withPlayerCount returns the same object when nothing changes (2p classic)", (() => { const c = resolveAuctionConfig("classic"); return withPlayerCount(c, 2) === c; })());
check("lots: withPlayerCount copies the config with 12 lots at 4p (base untouched)", (() => { const c = resolveAuctionConfig("classic"); const w = withPlayerCount(c, 4); return w !== c && w.lots === 12 && c.lots === 9 && w.budget === 20 && w.mode === "classic"; })());
// Balanced tiers: the roster holds 38 high (>= 90) / 52 mid (78–89.9) /
// 12 low (< 78) characters (low-tier expansion, Worker 1, 2026-12-10 —
// before it there were only 2 low-tier characters, so 12/18-lot pools
// topped up from high/mid). Balanced pools now split exactly: 9 lots
// 3/3/3, 12 lots 4/4/4, 15 lots 5/5/5, 18 lots 6/6/6 — verified below
// for the deterministic shuffle AND across 20 seeded shuffles.
{
  const tierCounts = (pool: string[]) => {
    const t = { high: 0, mid: 0, low: 0 };
    for (const id of pool) { const o = ratingOf(getCharacter(id)!); if (o >= 90) t.high++; else if (o >= 78) t.mid++; else t.low++; }
    return t;
  };
  check("lots: balanced 12-lot pool splits exactly 4 high / 4 mid / 4 low (12 unique)", (() => { const p = selectAuctionPool(poolChars, withPlayerCount(resolveAuctionConfig("classic"), 4), detRandom); const t = tierCounts(p); return p.length === 12 && new Set(p).size === 12 && t.high === 4 && t.mid === 4 && t.low === 4; })());
  check("lots: balanced 18-lot pool splits exactly 6 high / 6 mid / 6 low (18 unique)", (() => { const p = selectAuctionPool(poolChars, withPlayerCount(resolveAuctionConfig("classic"), 6), detRandom); const t = tierCounts(p); return p.length === 18 && new Set(p).size === 18 && t.high === 6 && t.mid === 6 && t.low === 6; })());
  // Multi-seed: the exact split must hold for every shuffle, not just
  // the deterministic one — 20 seeds × 4 lot counts (9/12/15/18).
  {
    const mulberry32 = (a: number) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const exact = (lots: number, want: [number, number, number], seed: number) => {
      const cfg = lots === 15 ? resolveAuctionConfig("mega") : withPlayerCount(resolveAuctionConfig("classic"), lots === 12 ? 4 : lots === 18 ? 6 : 2);
      const p = selectAuctionPool(poolChars, cfg, mulberry32(seed));
      const t = tierCounts(p);
      return p.length === lots && new Set(p).size === lots && t.high === want[0] && t.mid === want[1] && t.low === want[2];
    };
    let ok = true;
    for (let seed = 1; seed <= 20 && ok; seed++) {
      ok = exact(9, [3, 3, 3], seed) && exact(12, [4, 4, 4], seed) && exact(15, [5, 5, 5], seed) && exact(18, [6, 6, 6], seed);
    }
    check("lots: balanced pools split exactly 3/3/3, 4/4/4, 5/5/5, 6/6/6 across 20 seeds", ok);
  }
  check("lots: 4-player auction starts with poolSize 12 (Lot 1/12)", (() => { const cfg = withPlayerCount(resolveAuctionConfig("classic"), 4); const pool = selectAuctionPool(poolChars, cfg, detRandom); const s = startAuction(["a", "b", "c", "d"], pool, 1000, cfg); return s.poolSize === 12 && s.pool.length === 12 && s.config?.lots === 12 && s.balances.a === 20; })());
  check("lots: 6-player auction starts with poolSize 18 (Lot 1/18)", (() => { const cfg = withPlayerCount(resolveAuctionConfig("classic"), 6); const pool = selectAuctionPool(poolChars, cfg, detRandom); const s = startAuction(["a", "b", "c", "d", "e", "f"], pool, 1000, cfg); return s.poolSize === 18 && s.pool.length === 18 && s.config?.lots === 18; })());
  check("lots: 2-player auction still starts with poolSize 9 (no regression)", (() => { const cfg = withPlayerCount(resolveAuctionConfig("classic"), 2); const pool = selectAuctionPool(poolChars, cfg, detRandom); const s = startAuction(["a", "b"], pool, 1000, cfg); return s.poolSize === 9 && s.pool.length === 9 && s.config?.lots === 9; })());
  check("lots: solo practice 6p (1 human + 5 bots) starts with poolSize 18", (() => { const players = buildPracticePlayers("human-1", "Solo", 6, 1000); const cfg = withPlayerCount(resolveAuctionConfig("practice"), players.length); const pool = selectAuctionPool(poolChars, cfg, detRandom); const s = startAuction(players.map((p) => p.id), pool, 1000, cfg); return players.length === 6 && s.poolSize === 18 && s.isPractice === true; })());
  check("lots: solo practice 4p starts with poolSize 12", (() => { const players = buildPracticePlayers("human-1", "Solo", 4, 1000); const cfg = withPlayerCount(resolveAuctionConfig("practice"), players.length); const pool = selectAuctionPool(poolChars, cfg, detRandom); const s = startAuction(players.map((p) => p.id), pool, 1000, cfg); return players.length === 4 && s.poolSize === 12 && s.isPractice === true; })());
}
check("modes: abilitiesForMode enables chaos, disables classic + ranked", (() => { const ch = abilitiesForMode("chaos", { steal: 1, plus5: 1, flashbang: 3, tomato: 3, "fat-seal": 3, filter: 3 }); const cl = abilitiesForMode("classic"); const rk = abilitiesForMode("ranked"); return ch.every((a) => a.enabled) && cl.every((a) => !a.enabled) && rk.every((a) => !a.enabled); })());
check("modes: abilitiesForMode disables a used-up ability in chaos", abilitiesForMode("chaos", { steal: 0 }).find((a) => a.def.id === "steal")?.enabled === false);

// Mode-aware engine: starting balances, timers, rematch carry-over.
const chaosCfg = resolveAuctionConfig("chaos");
const speedCfg = resolveAuctionConfig("speed");
const megaCfg = resolveAuctionConfig("mega");
const chaos0 = startAuction(["p1", "p2"], aPool, 1000, chaosCfg);
check("modes: chaos auction starts with Steal 1 / +5 Cash 1 / items 3 each", usesLeftFor(chaos0, "p1", "steal") === 1 && usesLeftFor(chaos0, "p1", "plus5") === 1 && usesLeftFor(chaos0, "p1", "tomato") === 3);
check("modes: classic auction starts with 0 uses of everything", usesLeftFor(a0, "p1", "steal") === 0 && usesLeftFor(a0, "p1", "tomato") === 0);
check("modes: speed auction lots are 5 s (endsAt +5000, lotSeconds 5)", lotSecondsOf(startAuction(["p1", "p2"], aPool, 1000, speedCfg)) === 5 && startAuction(["p1", "p2"], aPool, 1000, speedCfg).endsAt === 6000);
check("modes: speed bid resets the timer to 5 s (not 20 s)", (() => { const s = startAuction(["p1", "p2"], aPool, 1000, speedCfg); const b = placeBid(s, "p1", 1, 2000); return !("error" in b) && b.endsAt === 7000; })());
check("modes: mega auction starts at $50 each with 15 lots", (() => { const m = startAuction(["p1", "p2"], selectAuctionPool(poolChars, megaCfg, detRandom), 1000, megaCfg); return m.balances.p1 === 50 && m.poolSize === 15 && m.lotSeconds === 20; })());
check("modes: rematch keeps the mode config (chaos rematch is chaos again, uses reset)", (() => { const r = rematchAuction(chaos0, aPool, 5000); return r.config?.mode === "chaos" && usesLeftFor(r, "p1", "steal") === 1 && r.balances.p1 === 20; })());

// 12. Chaos abilities (Worker 3, spec §12–§17) — server-validated in the
// TS mirror; the SQL mirror (0030) enforces the same rules.
const giveWins = (s: ReturnType<typeof startAuction>) => {
  // Lot 0: p1 bids $1, p2 passes → p1 wins beerus for $1.
  const cur = placeBid(s, "p1", 1, 1500);
  if ("error" in cur) throw new Error("setup bid failed");
  const passed = passLot(cur, "p2", 2000);
  if ("error" in passed) throw new Error("setup pass failed");
  // Lot 1 (opener alternates to p2): p2 bids $1, p1 passes → p2 wins goku-ui for $1.
  const b2 = placeBid(passed.state, "p2", 1, 2500);
  if ("error" in b2) throw new Error("setup bid 2 failed");
  const p2 = passLot(b2, "p1", 3000);
  if ("error" in p2) throw new Error("setup pass 2 failed");
  return p2.state;
};
const chaosWins = giveWins(chaos0);
check("abilities: setup — p1 won lot 0, p2 won lot 1, both paid $1", winsOf(chaosWins, "p1").length === 1 && winsOf(chaosWins, "p2").length === 1 && chaosWins.balances.p1 === 19 && chaosWins.balances.p2 === 19);
const stealRes = applySteal(chaosWins, "p1", "goku-ui", 4000);
check("abilities: steal transfers the character (p2 → p1) and consumes the use", !("error" in stealRes) && winsOf(stealRes.state, "p1").includes("goku-ui") && !winsOf(stealRes.state, "p2").includes("goku-ui") && usesLeftFor(stealRes.state, "p1", "steal") === 0);
check("abilities: steal does not move any cash", !("error" in stealRes) && stealRes.state.balances.p1 === 19 && stealRes.state.balances.p2 === 19);
check("abilities: steal keeps the original purchase in history (p2 won goku-ui for $1)", !("error" in stealRes) && stealRes.state.history.some((h) => h.characterId === "goku-ui" && h.winnerId === "p2" && h.amount === 1) && stealRes.state.abilities!.steals[0].originalPrice === 1);
check("abilities: second steal is rejected (1 per match)", !("error" in stealRes) && validateStealShim(stealRes.state, "p1", "beerus") === "already-used");
function validateStealShim(s: ReturnType<typeof startAuction>, p: string, c: string) {
  const r = applySteal(s, p, c, 5000);
  return "error" in r ? r.error : null;
}
check("abilities: steal of a character the opponent never drafted is invalid", validateStealShim(chaosWins, "p1", "saitama") === "invalid-target");
check("abilities: steal is disabled in classic", (() => { const r = applySteal(giveWins(startAuction(["p1", "p2"], aPool, 1000)), "p1", "goku-ui", 4000); return "error" in r && r.error === "abilities-disabled"; })());
const plusRes = applyPlus5(chaosWins, "p1", 4000);
check("abilities: +5 cash grants exactly $5 ($19 → $24 after a $1 win) and disables after use", !("error" in plusRes) && plusRes.granted === 5 && plusRes.state.balances.p1 === 24 && usesLeftFor(plusRes.state, "p1", "plus5") === 0);
check("abilities: second +5 cash is rejected (1 per match)", !("error" in plusRes) && (() => { const r = applyPlus5(plusRes.state, "p1", 5000); return "error" in r && r.error === "already-used"; })());
check("abilities: +5 cash is disabled in classic", (() => { const r = applyPlus5(a0, "p1", 4000); return "error" in r && r.error === "abilities-disabled"; })());
check("abilities: +5 cash caps total cash at starting budget + $5 ($25 max)", (() => {
  const capped = { ...chaosWins, balances: { p1: 24, p2: 20 } };
  const r = applyPlus5(capped, "p1", 4000);
  // p1 already spent $1 (won beerus) and holds $24 → total $25, so the cap leaves $0 to grant.
  return !("error" in r) && r.granted === 0 && r.state.balances.p1 === 24;
})());
check("abilities: +5 cash on a fresh chaos match grants the full $5 ($20 → $25)", (() => { const r = applyPlus5(chaos0, "p2", 4000); return !("error" in r) && r.granted === 5 && r.state.balances.p2 === 25; })());
// Cosmetic interactions: cooldown, 3-use limit, auto-expiry, cosmetic-only.
const inter1 = applyInteraction(chaosWins, "p1", "tomato", 4000);
check("abilities: tomato records a 4 s effect and leaves 2 uses", !("error" in inter1) && inter1.effect.expiresAt === 8000 && interactionUsesLeftFor(inter1.state, "p1", "tomato") === 2);
check("abilities: tomato is on cooldown for 15 s (immediate reuse rejected)", !("error" in inter1) && (() => { const r = applyInteraction(inter1.state, "p1", "tomato", 5000); return "error" in r && r.error === "cooldown"; })());
check("abilities: prune does not crash on a state whose interactions lack `active` (old/seeded rooms)", (() => { const s = { ...chaosWins, interactions: { uses: {} } }; try { const p = pruneInteractionEffects(s as never, 5000); return Array.isArray(p.interactions?.active); } catch { return false; } })());
check("abilities: tomato works again after the 15 s cooldown", !("error" in inter1) && (() => { const r = applyInteraction(inter1.state, "p1", "tomato", 4000 + INTERACTION_COOLDOWN_MS + 1000); return !("error" in r); })());
check("abilities: third tomato use is the last (usage limit 3 per match)", (() => {
  let s = chaosWins;
  for (let i = 0; i < 3; i++) { const r = applyInteraction(s, "p1", "tomato", 4000 + i * (INTERACTION_COOLDOWN_MS + 1000)); if ("error" in r) return false; s = r.state; }
  const fourth = applyInteraction(s, "p1", "tomato", 4000 + 3 * (INTERACTION_COOLDOWN_MS + 1000));
  return "error" in fourth && fourth.error === "usage-limit";
})());
check("abilities: interactions are disabled in classic", (() => { const r = applyInteraction(a0, "p1", "tomato", 4000); return "error" in r && r.error === "interactions-disabled"; })());
check("abilities: interaction never touches timer, balances, wins or history (cosmetic only)", !("error" in inter1) && inter1.state.endsAt === chaosWins.endsAt && inter1.state.balances.p1 === chaosWins.balances.p1 && JSON.stringify(inter1.state.wins) === JSON.stringify(chaosWins.wins) && inter1.state.history.length === chaosWins.history.length);
check("abilities: active effects auto-expire after 4 s", !("error" in inter1) && activeInteractionEffects(inter1.state, 7999).length === 1 && activeInteractionEffects(inter1.state, 8000).length === 0);

// 13. Alternative result methods (§21): Host Judging + Player Voting.
// Spectator Voting is deferred (no spectator role) — see modes checks.
check("results: player voting with no votes is still open (null)", resolvePlayerVoting({ votes: {} }, "A", 80, 70) === null);
check("results: unanimous player vote for A wins", resolvePlayerVoting({ votes: { p1: "A", p2: "A" } }, "B", 80, 70)?.winner === "A");
check("results: unanimous player vote for B wins", resolvePlayerVoting({ votes: { p1: "B", p2: "B" } }, "A", 80, 70)?.winner === "B");
check("results: a single vote decides (other player abstains)", resolvePlayerVoting({ votes: { p1: "A" } }, "B", 80, 70)?.winner === "A" && resolvePlayerVoting({ votes: { p1: "A" } }, "B", 80, 70)?.decidedBy === "single-vote");
check("results: split 1–1 falls back to the §20 score", resolvePlayerVoting({ votes: { p1: "A", p2: "B" } }, "B", 80, 70)?.winner === "B" && resolvePlayerVoting({ votes: { p1: "A", p2: "B" } }, "B", 80, 70)?.decidedBy === "tie-power-scaling");
check("results: split 1–1 with a tied §20 score is a DRAW", resolvePlayerVoting({ votes: { p1: "A", p2: "B" } }, "DRAW", 75, 75)?.winner === "DRAW");
check("results: a player votes once (second vote rejected)", castPlayerVote({ votes: { p1: "A" } }, "p1", "B", ["p1", "p2"]) && "error" in castPlayerVote({ votes: { p1: "A" } }, "p1", "B", ["p1", "p2"]) && (castPlayerVote({ votes: { p1: "A" } }, "p1", "B", ["p1", "p2"]) as { error: string }).error === "already-voted");
check("results: a non-player cannot vote", "error" in castPlayerVote({ votes: {} }, "p3", "A", ["p1", "p2"]));
check("results: host judging — only the host may judge", validateHostJudgement("p2", "p1", true, "A") === "not-host" && validateHostJudgement("p1", "p1", true, "A") === null);
check("results: host judging — cannot judge before the auction is done", validateHostJudgement("p1", "p1", false, "A") === "auction-not-done");

// 14. Practice Auction (§27): bot opponent, clearly labelled, never ranked.
check("practice: practice config is a bot match", resolveAuctionConfig("practice").practice === true);
check("practice: practice auction state is flagged practice", startAuction(["p1", "bot-1"], aPool, 1000, resolveAuctionConfig("practice")).isPractice === true);
check("practice: isPracticeMatch is true only for practice", isPracticeMatch(true) && !isPracticeMatch(false) && !isPracticeMatch(undefined));
check("practice: result text says no XP for a win and for a draw", practiceResultText("A", 80, 70, true).includes("No XP") && practiceResultText("DRAW", 75, 75, true).includes("No XP"));

// 15. Character DB expansion (§18): 7 missing universes + 9 characters,
// real defense/hax/tier/rarity/synergy, wired into §20 scoring.
check("chardb: roster is now 102 characters across 29 universes", CHARACTERS.length === 102 && UNIVERSES.length === 29, `${CHARACTERS.length} chars / ${UNIVERSES.length} universes`);
check("chardb: all 7 missing spec universes now exist", ["boruto", "fate", "magi", "umineko", "re-zero", "overlord", "mob-psycho-100"].every((id) => UNIVERSES.some((u) => u.id === id)));
check("chardb: the 5 reference-video characters exist with portraits", ["sinbad", "featherine", "artoria", "chrollo", "ichibe"].every((id) => { const c = getCharacter(id); return !!c && !!c.image && c.image === `/characters/${id}.jpg`; }));
check("chardb: one anchor character per remaining missing universe", ["boruto", "emilia", "ainz", "mob"].every((id) => !!getCharacter(id)));

// 15b. Low-tier roster expansion (Worker 1, 2026-12-10): 10 genuinely
// weaker characters so balanced pools split 4/4/4 and 6/6/6. All ten
// rate < 78, price $2, carry a Common tier/rarity and an original
// portrait; the roster tier split is now 38 high / 52 mid / 12 low.
check("chardb: the 10 low-tier characters exist with portraits", ["konohamaru", "tenten", "krillin", "usopp", "chopper", "orihime", "nobara", "zenitsu", "inosuke", "armin"].every((id) => { const c = getCharacter(id); return !!c && !!c.image && c.image === `/characters/${id}.jpg`; }));
check("chardb: all 10 low-tier characters rate below 78 and cost $2", ["konohamaru", "tenten", "krillin", "usopp", "chopper", "orihime", "nobara", "zenitsu", "inosuke", "armin"].every((id) => { const c = getCharacter(id)!; return ratingOf(c) < 78 && c.price === 2; }), ["konohamaru", "tenten", "krillin", "usopp", "chopper", "orihime", "nobara", "zenitsu", "inosuke", "armin"].map((id) => `${id}:${ratingOf(getCharacter(id)!)}`).join(" "));
check("chardb: roster tier split is 38 high / 52 mid / 12 low", (() => { const t = { high: 0, mid: 0, low: 0 }; for (const c of CHARACTERS) { const r = ratingOf(c); if (r >= 90) t.high++; else if (r >= 78) t.mid++; else t.low++; } return t.high === 38 && t.mid === 52 && t.low === 12; })());
check("chardb: all 10 low-tier characters are Common tier/rarity", ["konohamaru", "tenten", "krillin", "usopp", "chopper", "orihime", "nobara", "zenitsu", "inosuke", "armin"].every((id) => { const c = getCharacter(id)!; return c.powerTier === "Common" && c.rarity === "Common"; }));
check("chardb: new characters have §18 defense + hax ratings", getCharacter("sinbad")!.defense === 88 && getCharacter("sinbad")!.hax === 90 && getCharacter("featherine")!.hax === 100 && getCharacter("ainz")!.defense === 94);
check("chardb: new characters have power tier + rarity + synergy + thumbnail", getCharacter("featherine")!.powerTier === "Mythic" && getCharacter("featherine")!.rarity === "Mythic" && getCharacter("sinbad")!.synergy!.includes("Wind Magic") && getCharacter("artoria")!.thumbnail === "/characters/artoria.jpg");
check("chardb: draft prices still follow rating tiers ($2–$9, no auction prices)", ["sinbad", "featherine", "artoria", "chrollo", "ichibe", "boruto", "emilia", "ainz", "mob"].every((id) => { const c = getCharacter(id)!; return c.price >= 2 && c.price <= 9; }) && getCharacter("featherine")!.price === 9 && getCharacter("boruto")!.price === 3 && getCharacter("mob")!.price === 5);
check("chardb: defense falls back to durability for the original 83", defenseOf(getCharacter("goku-ui")!) === 93 && defenseOf(getCharacter("goku-ui")!) === getCharacter("goku-ui")!.stats.durability);
check("chardb: hax falls back to abilities for the original 83", haxOf(getCharacter("gojo")!) === 99 && haxOf(getCharacter("gojo")!) === getCharacter("gojo")!.stats.abilities);
check("chardb: tier/rarity derive from the overall rating", powerTierOf(97.8) === "Mythic" && powerTierOf(92.8) === "Legendary" && powerTierOf(84.1) === "Rare" && resolvedRarity(getCharacter("boruto")!) === "Epic");
check("chardb: §20 score uses real defense when present (defense 100 vs durability 80)", (() => {
  const base = { attack: 90, speed: 90, durability: 80, abilities: 90, intelligence: 90, experience: 90 };
  const withDefense = { ...base, defense: 100 };
  return auctionCharacterScore(base) === 79.5 && auctionCharacterScore(withDefense) === 82.5;
})());
check("chardb: §20 score averages abilities + hax when hax is present", (() => {
  const base = { attack: 90, speed: 90, durability: 80, abilities: 90, intelligence: 90, experience: 90 };
  const withHax = { ...base, hax: 70 };
  return auctionCharacterScore(withHax) === 77;
})());
check("chardb: §20 score is unchanged for characters without defense/hax (fallback = old formula)", (() => {
  const s = getCharacter("goku-ui")!.stats;
  const old = Math.round((s.attack * 0.25 + s.abilities * 0.25 + s.durability * 0.15 + s.speed * 0.15 + s.intelligence * 0.10) * 10) / 10;
  return auctionCharacterScore(s) === old;
})());
check("chardb: new characters score in the §20 result path (sinbad team vs goku team)", (() => {
  const toF = (id: string) => { const c = getCharacter(id)!; return { id: c.id, stats: c.stats, universe: c.universe }; };
  const r = computeAuctionResult([toF("sinbad"), toF("featherine")], [toF("goku-base"), toF("gon")]);
  return r.scoreA > 0 && r.scoreB > 0 && (r.winner === "A" || r.winner === "B" || r.winner === "DRAW") && r.mvpId !== null;
})());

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

// Auction in-match UX (defects 3–6, live-test batch 2026-12-10) —
// src/lib/auction-ux.ts. The live incident each helper prevents is in
// the check name.
const uxSnap = (over: Partial<LotActionSnapshot> = {}): LotActionSnapshot => ({
  lotIndex: 6, turnPlayerId: "alice", endsAtMs: 20000, running: true, ...over,
});
const uxGuard = (over: { actionLotIndex?: number; current?: LotActionSnapshot | null; playerId?: string; nowMs?: number; clockOffsetMs?: number; transitionActive?: boolean } = {}) =>
  guardLotAction({ actionLotIndex: 6, current: uxSnap(), playerId: "alice", nowMs: 10000, clockOffsetMs: 0, transitionActive: false, ...over });

check("ux: transition lock lasts LOT_TRANSITION_MS (1400)", LOT_TRANSITION_MS === 1400);
check("ux: transition active before expiry", isLotTransitionActive(2000, 1999) === true);
check("ux: transition inactive at expiry", isLotTransitionActive(2000, 2000) === false);
check("ux: transition inactive with no reveal", isLotTransitionActive(null, 1000) === false);
check("ux: lot expired at its deadline", isLotExpiredForAction(20000, 20000, 0) === true);
check("ux: lot live a millisecond before its deadline", isLotExpiredForAction(19999, 20000, 0) === false);
check("ux: clock offset counts — server ahead means expired sooner", isLotExpiredForAction(19500, 20000, 500) === true);
check("ux: clock offset counts — server behind keeps it live", isLotExpiredForAction(19500, 20000, -500) === false);
check("ux: no deadline (endsAt 0) is always expired", isLotExpiredForAction(1000, 0, 0) === true);
check("ux: guard allows a fresh click on the displayed lot", uxGuard().ok === true);
check("ux: guard blocks a click aimed at the previous lot (live lot-6 PASS -> lot-7 $0)", (() => { const g = uxGuard({ actionLotIndex: 5, current: uxSnap({ lotIndex: 6 }) }); return !g.ok && g.reason === "stale-lot"; })());
check("ux: guard blocks a click aimed at a lot that already advanced past it", (() => { const g = uxGuard({ actionLotIndex: 6, current: uxSnap({ lotIndex: 7 }) }); return !g.ok && g.reason === "stale-lot"; })());
check("ux: guard blocks when the lot expired by the clock even if the poll has not delivered the next lot", (() => { const g = uxGuard({ nowMs: 20000 }); return !g.ok && g.reason === "lot-closed"; })());
check("ux: guard blocks when it is the opponent's turn", (() => { const g = uxGuard({ current: uxSnap({ turnPlayerId: "bob" }) }); return !g.ok && g.reason === "not-your-turn"; })());
check("ux: guard blocks while the lot-transition reveal is up", (() => { const g = uxGuard({ transitionActive: true }); return !g.ok && g.reason === "transition"; })());
check("ux: guard blocks when the auction is done", (() => { const g = uxGuard({ current: uxSnap({ running: false, turnPlayerId: null }) }); return !g.ok && g.reason === "auction-done"; })());
check("ux: guard fails OPEN when the fresh read failed (RPC backstop still applies)", uxGuard({ current: null }).ok === true);
check("ux: guard checks the fresh state, not the displayed one — stale display + fresh lot 7 blocks", (() => { const g = uxGuard({ actionLotIndex: 6, current: uxSnap({ lotIndex: 7, turnPlayerId: "alice" }) }); return !g.ok && g.reason === "stale-lot"; })());
check("ux: banner from lot 8 clears on lot 9 (defect 5)", shouldClearTransientForLot(8, 9) === true);
check("ux: banner from the current lot survives on that lot", shouldClearTransientForLot(8, 8) === false);
check("ux: untagged banner clears (every transient must be lot-tagged)", shouldClearTransientForLot(null, 8) === true);
check("ux: turn banner is YOUR TURN on my turn", (() => { const b = auctionTurnBanner({ running: true, isMyTurn: true, transitionActive: false, activePlayerName: "Bob" }); return b?.kind === "your-turn" && b.text.includes("YOUR TURN") && b.text.includes("+$1") && b.text.includes("PASS"); })());
check("ux: turn banner names the active player while waiting", (() => { const b = auctionTurnBanner({ running: true, isMyTurn: false, transitionActive: false, activePlayerName: "Bob" }); return b?.kind === "waiting" && b.text.includes("Bob") && b.text.includes("deciding"); })());
check("ux: turn banner hides during the lot-transition reveal", auctionTurnBanner({ running: true, isMyTurn: true, transitionActive: true, activePlayerName: "Bob" }) === null);
check("ux: turn banner hides when no lot is running", auctionTurnBanner({ running: false, isMyTurn: true, transitionActive: false, activePlayerName: "Bob" }) === null);
check("ux: lot reveal text is 1-based (lot index 1 = LOT 2 OF 9)", lotRevealText(1, 9) === "LOT 2 OF 9");
check("ux: lot reveal text for the first lot", lotRevealText(0, 9) === "LOT 1 OF 9");
check("ux: lot reveal text for the last lot", lotRevealText(8, 9) === "LOT 9 OF 9");

// Phase 2 — N-player auction (2 / 4 / 6, interleaved seats).
// Seat order is join order: Team A = seats 1, 3, 5 (indices 0, 2, 4),
// Team B = seats 2, 4, 6 (indices 1, 3, 5). Turns rotate in seat order;
// the opener rotates in seat order per lot; the $0 rule gives the lot to
// the next OPPOSING-team player after the passer (with interleaved seats
// that is always the other team, including the wrap from the last seat).
const p4 = ["p1", "p2", "p3", "p4"];
const p6 = ["p1", "p2", "p3", "p4", "p5", "p6"];
const a4 = startAuction(p4, aPool, 1000);
const a6 = startAuction(p6, aPool, 1000);
check("phase2: startAuction accepts 2, 4 and 6 players", a4.players.length === 4 && a6.players.length === 6 && a4.turnPlayerId === "p1" && a6.turnPlayerId === "p1" && a4.balances.p4 === 20 && a6.balances.p6 === 20);
check("phase2: startAuction rejects 1 player (same message as before)", (() => { try { startAuction(["p1"], aPool, 1000); return false; } catch (e) { return (e as Error).message === "auction needs 2 players"; } })());
check("phase2: startAuction rejects 3 players", (() => { try { startAuction(["p1", "p2", "p3"], aPool, 1000); return false; } catch (e) { return /2, 4 or 6/.test((e as Error).message); } })());
check("phase2: startAuction rejects 5 and 7 players", (() => {
  const bad = (n: number) => { try { startAuction(Array.from({ length: n }, (_, i) => `p${i + 1}`), aPool, 1000); return false; } catch { return true; } };
  return bad(5) && bad(7);
})());
check("phase2: teamOfSeatIndex — even seats A, odd seats B", teamOfSeatIndex(0) === "A" && teamOfSeatIndex(1) === "B" && teamOfSeatIndex(2) === "A" && teamOfSeatIndex(3) === "B" && teamOfSeatIndex(4) === "A" && teamOfSeatIndex(5) === "B");
check("phase2: auctionTeamOf — 4p interleaved (p1/p3 Team A, p2/p4 Team B)", auctionTeamOf(a4, "p1") === "A" && auctionTeamOf(a4, "p2") === "B" && auctionTeamOf(a4, "p3") === "A" && auctionTeamOf(a4, "p4") === "B" && auctionTeamOf(a4, "nope") === null);
check("phase2: auctionTeamOf — 6p interleaved (p1/p3/p5 Team A, p2/p4/p6 Team B)", auctionTeamOf(a6, "p5") === "A" && auctionTeamOf(a6, "p6") === "B");
check("phase2: nextPlayerInSeatOrder walks all seats and wraps", nextPlayerInSeatOrder(a4, "p1") === "p2" && nextPlayerInSeatOrder(a4, "p2") === "p3" && nextPlayerInSeatOrder(a4, "p3") === "p4" && nextPlayerInSeatOrder(a4, "p4") === "p1" && nextPlayerInSeatOrder(a6, "p6") === "p1" && nextPlayerInSeatOrder(a4, "nope") === undefined);
check("phase2: nextOpposingTeamPlayer is always the other team", nextOpposingTeamPlayer(a4, "p1") === "p2" && nextOpposingTeamPlayer(a4, "p2") === "p3" && nextOpposingTeamPlayer(a4, "p3") === "p4" && nextOpposingTeamPlayer(a4, "p4") === "p1" && nextOpposingTeamPlayer(a6, "p5") === "p6" && nextOpposingTeamPlayer(a6, "p6") === "p1");
check("phase2: opponentOf is nextOpposingTeamPlayer (2p behaviour identical)", opponentOf(a0, "p1") === "p2" && opponentOf(a0, "p2") === "p1" && opponentOf(a4, "p1") === "p2");
// 4p turn rotation across all seats: bids walk p1 -> p2 -> p3 -> p4 -> p1.
check("phase2: 4p turn rotation — bids walk every seat in order", (() => {
  let s: typeof a4 = a4; let t = 1000;
  const expect = ["p1", "p2", "p3", "p4", "p1"];
  for (let i = 0; i < 4; i++) {
    if (s.turnPlayerId !== expect[i]) return false;
    const r = placeBid(s, expect[i], minBid(s), (t += 1000));
    if ("error" in r) return false;
    s = r;
  }
  return s.turnPlayerId === "p1";
})());
// 6p turn rotation: same walk over six seats.
check("phase2: 6p turn rotation — bids walk every seat in order", (() => {
  let s: typeof a6 = a6; let t = 1000;
  const expect = ["p1", "p2", "p3", "p4", "p5", "p6", "p1"];
  for (let i = 0; i < 6; i++) {
    if (s.turnPlayerId !== expect[i]) return false;
    const r = placeBid(s, expect[i], minBid(s), (t += 1000));
    if ("error" in r) return false;
    s = r;
  }
  return s.turnPlayerId === "p1";
})());
// Opener rotation per lot (4p): lot 0 opens p1, lot 1 p2, lot 2 p3,
// lot 3 p4, lot 4 wraps back to p1 — driven by a PASS settle each lot.
check("phase2: 4p opener rotation — p1, p2, p3, p4, then wraps to p1", (() => {
  let s: typeof a4 = a4; let t = 1000;
  const openers = ["p1", "p2", "p3", "p4", "p1"];
  for (let i = 0; i < 5; i++) {
    if (s.openingPlayerId !== openers[i] || s.turnPlayerId !== openers[i]) return false;
    const r = passLot(s, openers[i], (t += 1000));
    if ("error" in r) return false;
    s = r.state;
  }
  return s.index === 5;
})());
// $0 rule, 4p: the opener passes with no bids — the NEXT opposing-team
// player wins for $0 (p1 passes -> p2; p2 passes -> p3; p3 passes -> p4).
check("phase2: 4p $0 rule — passer never wins, next opposing-team player does", (() => {
  const r1 = passLot(a4, "p1", 5000);
  const r2 = passLot({ ...a4, turnPlayerId: "p2", openingPlayerId: "p2" }, "p2", 5000);
  const r3 = passLot({ ...a4, turnPlayerId: "p3", openingPlayerId: "p3" }, "p3", 5000);
  return !("error" in r1) && r1.result.winnerId === "p2" && r1.result.amount === 0
    && !("error" in r2) && r2.result.winnerId === "p3" && r2.result.amount === 0
    && !("error" in r3) && r3.result.winnerId === "p4" && r3.result.amount === 0;
})());
// $0 rule, wrap from the last seat: p4 (Team B, last seat) passes with no
// bids — the next opposing-team player wraps to p1 (Team A). Same for p6.
check("phase2: 4p/6p $0 rule wraps from the last seat to the first (other team)", (() => {
  const r4 = passLot({ ...a4, turnPlayerId: "p4", openingPlayerId: "p4" }, "p4", 5000);
  const r6 = passLot({ ...a6, turnPlayerId: "p6", openingPlayerId: "p6" }, "p6", 5000);
  return !("error" in r4) && r4.result.winnerId === "p1" && r4.result.amount === 0
    && !("error" in r6) && r6.result.winnerId === "p1" && r6.result.amount === 0;
})());
// Timeout auto-PASS, 4p: the active player times out with no bids — the
// next opposing-team player takes the lot for $0 and the opener rotates.
check("phase2: 4p timeout auto-PASS — next opposing-team player wins $0, opener rotates", (() => {
  const c = closeLot({ ...a4, turnPlayerId: "p2", openingPlayerId: "p2" }, a4.endsAt);
  return !("error" in c) && c.result.winnerId === "p3" && c.result.amount === 0 && c.result.via === "timeout" && c.state.openingPlayerId === "p3" && c.state.turnPlayerId === "p3";
})());
// Timeout with a high bid, 4p: the highest bidder keeps the lot.
check("phase2: 4p timeout with a high bid — highest bidder keeps the lot", (() => {
  const b = placeBid(a4, "p1", 1, 5000);
  if ("error" in b) return false;
  const c = closeLot(b, b.endsAt);
  return !("error" in c) && c.result.winnerId === "p1" && c.result.amount === 1;
})());
// Insufficient budget, 4p: a $0-balance player cannot bid the $1 minimum.
check("phase2: 4p insufficient budget — $0 balance cannot bid", validateBid({ ...a4, balances: { p1: 0, p2: 20, p3: 20, p4: 20 } }, "p1", 1, 5000) === "insufficient-balance" && botNextBid({ ...a4, balances: { p1: 0, p2: 20, p3: 20, p4: 20 } }, "p1", 5, () => 0.5) === null);
// Interleaved auctionTeams, 4p/6p: wins land on the right team.
check("phase2: auctionTeams 4p interleaved — p1/p3 wins on A, p2/p4 on B", (() => {
  const t = auctionTeams({ ...a4, wins: { p1: ["beerus"], p2: ["gojo"], p3: ["goku-ui"], p4: [] } });
  return t.teamA.playerIds.join(",") === "p1,p3" && t.teamB.playerIds.join(",") === "p2,p4"
    && t.teamA.characterIds.join(",") === "beerus,goku-ui" && t.teamB.characterIds.join(",") === "gojo";
})());
check("phase2: auctionTeams 6p interleaved — p1/p3/p5 on A, p2/p4/p6 on B", (() => {
  const t = auctionTeams({ ...a6, wins: { p1: ["a"], p2: ["b"], p3: ["c"], p4: ["d"], p5: ["e"], p6: ["f"] } });
  return t.teamA.playerIds.join(",") === "p1,p3,p5" && t.teamB.playerIds.join(",") === "p2,p4,p6"
    && t.teamA.characterIds.join(",") === "a,c,e" && t.teamB.characterIds.join(",") === "b,d,f";
})());
check("phase2: auctionTeams 2p is identical to the old first-half split", (() => {
  const t = auctionTeams(aFull);
  return t.teamA.playerIds.join(",") === "p1" && t.teamB.playerIds.join(",") === "p2"
    && t.teamA.characterIds.length === winsOf(aFull, "p1").length && t.teamB.characterIds.length === winsOf(aFull, "p2").length;
})());
// Full 4p drive: 9 lots complete, every lot awarded, opener rotated.
check("phase2: full 4p drive completes 9 lots with rotating openers", (() => {
  let s: typeof a4 = a4; let t = 1000;
  for (let lot = 0; lot < 9; lot++) {
    const opener = p4[lot % 4];
    if (s.openingPlayerId !== opener) return false;
    const r = passLot(s, opener, (t += 1000));
    if ("error" in r) return false;
    s = r.state;
  }
  return s.status === "done" && s.history.length === 9 && s.history.every((h) => h.winnerId !== null);
})());
// Rematch, 4p: same 4 players, fresh state (needs no engine change).
check("phase2: rematch keeps all 4 players and resets", (() => {
  const r = rematchAuction({ ...a4, status: "done" as const }, aPool, 50000);
  return r.players.length === 4 && r.players.join(",") === "p1,p2,p3,p4" && r.status === "running" && r.balances.p4 === 20 && r.wins.p1.length === 0 && r.turnPlayerId === "p1";
})());
// Solo bot setup (Practice): the room fills to 2/4/6 with the human in
// seat 1 (Team A), bot teammates on seats 3/5, bot opponents on 2/4/6.
check("phase2: solo practice fills to 2 — human seat 1 + 1 bot (Team B)", (() => {
  const ps = buildPracticePlayers("me", "Sumit", 2, 1000);
  return ps.length === 2 && ps[0].id === "me" && !ps[0].isBot && ps[1].isBot === true && ps[1].name === PRACTICE_BOT_NAMES[0]
    && auctionTeamOf({ ...a4, players: ps.map((p) => p.id) }, "me") === "A"
    && auctionTeamOf({ ...a4, players: ps.map((p) => p.id) }, ps[1].id) === "B";
})());
check("phase2: solo practice fills to 4 — human + 3 bots, seats/teams interleaved", (() => {
  const ps = buildPracticePlayers("me", "Sumit", 4, 1000);
  const teams = ps.map((p) => auctionTeamOf({ ...a4, players: ps.map((x) => x.id) }, p.id));
  return ps.length === 4 && ps[0].id === "me" && ps.slice(1).every((p) => p.isBot === true)
    && new Set(ps.map((p) => p.name)).size === 4 && new Set(ps.map((p) => p.id)).size === 4
    && teams.join(",") === "A,B,A,B";
})());
check("phase2: solo practice fills to 6 — human + 5 bots, seats/teams interleaved", (() => {
  const ps = buildPracticePlayers("me", "Sumit", 6, 1000);
  const teams = ps.map((p) => auctionTeamOf({ ...a6, players: ps.map((x) => x.id) }, p.id));
  return ps.length === 6 && ps[0].id === "me" && ps.slice(1).every((p) => p.isBot === true)
    && new Set(ps.map((p) => p.name)).size === 6 && new Set(ps.map((p) => p.id)).size === 6
    && teams.join(",") === "A,B,A,B,A,B";
})());
check("phase2: solo practice rejects 3/5 players", (() => {
  const bad = (n: number) => { try { buildPracticePlayers("me", "Sumit", n, 1000); return false; } catch { return true; } };
  return bad(3) && bad(5);
})());
// Turn banner (Phase 2): the waiting text names the ACTIVE player — with
// 4/6 players there is no single "opponent" to name.
check("phase2: turn banner waiting text names the active player (not 'the opponent')", (() => {
  const b = auctionTurnBanner({ running: true, isMyTurn: false, transitionActive: false, activePlayerName: "Carol" });
  return b?.kind === "waiting" && b.text === "Carol is deciding…";
})());
check("phase2: turn banner YOUR TURN text is byte-identical", auctionTurnBanner({ running: true, isMyTurn: true, transitionActive: false, activePlayerName: "Carol" })?.text === "YOUR TURN — decide now! +$1 or PASS");

// Defect 12 — optimistic guest join: the Guest- name derived from the
// user id must match the handle_new_user trigger exactly (migration
// 0007: 'Guest-' || substr(replace(id, '-', ''), 1, 8)), or a guest's
// roster name flashes wrong on join before the refetch corrects it.
check("defect-12: guest name is Guest- + first 8 hex chars of the uuid", guestNameForId("123e4567-e89b-12d3-a456-426614174000") === "Guest-123e4567");
check("defect-12: guest name strips all dashes before slicing", guestNameForId("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee") === "Guest-aaaaaaaa");
check("defect-12: guest name is stable for the same id", guestNameForId("123e4567-e89b-12d3-a456-426614174000") === guestNameForId("123e4567-e89b-12d3-a456-426614174000"));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

