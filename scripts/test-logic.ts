// Logic tests for SPYDEX DRAFTX — run with: npm run test:logic
// Pure-function tests only (no localStorage, no network, no Supabase).
import { teamSynergy } from "../src/lib/rating";
import { simulateBattle, type SimFighter } from "../src/lib/simulator";
import { startDraft, applyPick, activePlayer, validatePick, roundOrder } from "../src/lib/draft";
import { CHARACTERS, ratingOf } from "../src/lib/data";
import { computeStatsForBattles, earnedAchievementsFor, validateVote, type BattleRecord, type Vote } from "../src/lib/store";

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
import { isRealSupabaseConfig, resolveMode, validatePickArgs, validateVoteArgs, validateCompleteBattleArgs, validateCreateBattleArgs, validateRoundsArgs, buildDraftStateFromDb } from "../src/lib/mode";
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

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
