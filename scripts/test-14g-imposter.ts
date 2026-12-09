// Anime Imposter rule tests — run with: npx tsx scripts/test-14g-imposter.ts
// One check() per rule (see src/lib/imposter.ts + docs/14-games-phase1-plan.md §Mode 4).
import {
  DISCUSSION_BASE_SECONDS, SPEED_MULTIPLIERS,
  validateConfig, validatePlayerCount, poolForUniverse, poolLabel,
  drawRound, roleViewForPlayer, validateClue, validateVote, tallyVotes,
  validateFinalGuess, guessCandidates, discussionSecondsFor,
  createImposterGame, addImposterPlayer, startImposterRound, submitImposterClue,
  allCluesIn, revealedClues, castImposterVote, allVotesIn, resolveImposterVote,
  submitImposterFinalGuess, finishImposterRound, roundWins, finalWinner,
  publicImposterState, characterForRoleView,
  type ImposterGameState, type ImposterPlayer,
} from "../src/lib/imposter";
import { CHARACTERS, getCharacter } from "../src/lib/data";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra = "") {
  if (cond) { pass++; console.log(`  PASS ${name}`); } else { fail++; console.log(`  FAIL ${name} ${extra}`); }
}

const mkPlayer = (id: string, name: string): ImposterPlayer => ({ id, name, avatarColor: "#8B5CF6" });
const players3 = [mkPlayer("p1", "Asha"), mkPlayer("p2", "Ravi"), mkPlayer("p3", "Mina")];
const players4 = [...players3, mkPlayer("p4", "Kiran")];

function gameWith(n = 3, universeId = "naruto", rounds = 3, speed: "normal" | "fast" | "relaxed" | "chill" = "normal"): ImposterGameState {
  let g = createImposterGame("ABCDEF", mkPlayer("p1", "Asha"), { universeId, rounds, speed });
  const all = [players4, [mkPlayer("p1", "A"), mkPlayer("p2", "B"), mkPlayer("p3", "C"), mkPlayer("p4", "D"), mkPlayer("p5", "E"), mkPlayer("p6", "F"), mkPlayer("p7", "G"), mkPlayer("p8", "H"), mkPlayer("p9", "I"), mkPlayer("p10", "J")]][n === 3 ? 0 : 1].slice(0, n);
  for (const p of all.slice(1)) { const r = addImposterPlayer(g, p); if (!("error" in r)) g = r; }
  return g;
}
function started(n = 3, universeId = "naruto", rounds = 3): ImposterGameState {
  return startImposterRound(gameWith(n, universeId, rounds));
}
function cluePhase(n = 3): ImposterGameState {
  const g = started(n);
  return { ...g, phase: "clue" };
}
function votePhase(n = 3): ImposterGameState {
  const g0 = cluePhase(n);
  let g = g0;
  for (const p of g.players) { const r = submitImposterClue(g, p.id, `clue from ${p.name}`); if (!("error" in r)) g = r; }
  return { ...g, phase: "vote" };
}
function playRoundToResult(g: ImposterGameState, votes: [string, string][], finalGuessId?: string): ImposterGameState {
  let s: ImposterGameState = { ...g, phase: "vote" };
  for (const [voter, choice] of votes) { const r = castImposterVote(s, voter, choice, 1000 + votes.indexOf([voter, choice]) * 10); if (!("error" in r)) s = r; }
  s = resolveImposterVote(s);
  if (s.phase === "final-guess" && finalGuessId) {
    const r = submitImposterFinalGuess(s, s.round!.imposterId, finalGuessId);
    if (!("error" in r)) s = r;
  }
  return s;
}

// --- 1. Player-count bounds ---
check("imposter: 3-10 players enforced (2 rejected)", validatePlayerCount(2) === "too-few-players");
check("imposter: 3-10 players enforced (11 rejected)", validatePlayerCount(11) === "too-many-players");
check("imposter: 3 and 10 players accepted", validatePlayerCount(3) === null && validatePlayerCount(10) === null);
check("imposter: lobby caps at 10 players", (() => {
  const g = gameWith(10);
  return "error" in addImposterPlayer(g, mkPlayer("p11", "Extra")) && g.players.length === 10;
})());

// --- 2. Config bounds ---
check("imposter: rounds 1-5 enforced (0 and 6 rejected)", validateConfig({ universeId: "naruto", rounds: 0, speed: "normal" }) === "invalid-rounds" && validateConfig({ universeId: "naruto", rounds: 6, speed: "normal" }) === "invalid-rounds");
check("imposter: default 3 rounds valid, unknown universe rejected", validateConfig({ universeId: "naruto", rounds: 3, speed: "normal" }) === null && validateConfig({ universeId: "nope", rounds: 3, speed: "normal" }) === "invalid-universe");

// --- 3. Pool ---
check("imposter: single-universe pool only has that universe", poolForUniverse("naruto").every((c) => c.universe === "naruto") && poolForUniverse("naruto").length >= 3);
check("imposter: All Anime pool is the whole roster", poolForUniverse("all").length === CHARACTERS.length);
check("imposter: pool label is the anime name (All Anime for all)", poolLabel("naruto") === "Naruto" && poolLabel("all") === "All Anime");

// --- 4. Exactly one imposter per round ---
check("imposter: exactly one imposter per round", (() => {
  const g = started(4);
  const imposters = g.players.filter((p) => roleViewForPlayer({ characterId: g.round!.characterId, imposterId: g.round!.imposterId }, p.id, "naruto").role === "imposter");
  return imposters.length === 1 && g.round!.imposterId === imposters[0].id;
})());
check("imposter: draw is deterministic for same seed+round", (() => {
  const d1 = drawRound(players4, poolForUniverse("naruto"), 1, "seed-x");
  const d2 = drawRound(players4, poolForUniverse("naruto"), 1, "seed-x");
  return d1.characterId === d2.characterId && d1.imposterId === d2.imposterId;
})());
check("imposter: different rounds draw (seed varies by round)", (() => {
  const seen = new Set<string>();
  for (let r = 1; r <= 5; r++) seen.add(drawRound(players4, poolForUniverse("naruto"), r, "seed-y").characterId + "|" + drawRound(players4, poolForUniverse("naruto"), r, "seed-y").imposterId);
  return seen.size > 1;
})());

// --- 5. Normals share the secret; imposter gets anime name only ---
check("imposter: all normal players receive the SAME secret character", (() => {
  const g = started(4);
  const normals = g.players.filter((p) => p.id !== g.round!.imposterId);
  return normals.every((p) => {
    const v = roleViewForPlayer({ characterId: g.round!.characterId, imposterId: g.round!.imposterId }, p.id, "naruto");
    return v.role === "player" && v.characterId === g.round!.characterId;
  });
})());
check("imposter: imposter view has NO character id, only the anime name", (() => {
  const g = started(4);
  const v = roleViewForPlayer({ characterId: g.round!.characterId, imposterId: g.round!.imposterId }, g.round!.imposterId, "naruto");
  return v.role === "imposter" && v.characterId === null && v.animeName === "Naruto";
})());
check("imposter: two players' role fetches return different views", (() => {
  const g = started(4);
  const imp = g.round!.imposterId;
  const normal = g.players.find((p) => p.id !== imp)!;
  const vImp = roleViewForPlayer({ characterId: g.round!.characterId, imposterId: imp }, imp, "naruto");
  const vNorm = roleViewForPlayer({ characterId: g.round!.characterId, imposterId: imp }, normal.id, "naruto");
  return vImp.role === "imposter" && vImp.characterId === null && vNorm.role === "player" && typeof vNorm.characterId === "string" && vNorm.characterId.length > 0;
})());

// --- 6. New secret each round (no repeat while pool has unused chars) ---
check("imposter: each round draws a NEW secret character", (() => {
  const g = started(3, "naruto", 3);
  const first = g.round!.characterId;
  // Play round 1 out (group wins: accuse the imposter, wrong final guess).
  const imp = g.round!.imposterId;
  let s = playRoundToResult({ ...g, phase: "clue" }, g.players.map((p) => [p.id, imp] as [string, string]), poolForUniverse("naruto").find((c) => c.id !== first)!.id);
  s = finishImposterRound(s);
  const g2 = startImposterRound(s);
  return g2.round!.characterId !== first;
})());

// --- 7. Clue rules ---
check("imposter: one clue per player (second rejected)", (() => {
  const g = cluePhase(3);
  const r1 = submitImposterClue(g, "p1", "first clue");
  if ("error" in r1) return false;
  const r2 = submitImposterClue(r1, "p1", "second clue");
  return "error" in r2 && r2.error === "already-submitted-clue";
})());
check("imposter: empty clue rejected", validateClue("   ", false, true) === "empty-clue");
check("imposter: clue over 140 chars rejected", validateClue("x".repeat(141), false, true) === "clue-too-long");
check("imposter: clue of exactly 140 chars accepted", validateClue("x".repeat(140), false, true) === null);
check("imposter: clue from a non-player rejected", validateClue("hi", false, false) === "not-a-player");
check("imposter: clues revealed together in join order (not arrival order)", (() => {
  let g = cluePhase(3);
  for (const id of ["p3", "p1", "p2"]) { const r = submitImposterClue(g, id, `clue-${id}`); if (!("error" in r)) g = r; }
  const revealed = revealedClues(g);
  return revealed.map((c) => c.playerId).join(",") === "p1,p2,p3" && allCluesIn(g);
})());

// --- 8. Discussion timer ---
check("imposter: discussion base is 60s, Fast 41 / Normal 60 / Relaxed 90 / Chill 120 (shared tokens)", discussionSecondsFor("fast") === 41 && discussionSecondsFor("normal") === 60 && discussionSecondsFor("relaxed") === 90 && discussionSecondsFor("chill") === 120);
check("imposter: speed multipliers are 0.67 / 1 / 1.5 / 2 (shared tokens)", SPEED_MULTIPLIERS.fast === 0.67 && SPEED_MULTIPLIERS.normal === 1 && SPEED_MULTIPLIERS.relaxed === 1.5 && SPEED_MULTIPLIERS.chill === 2 && DISCUSSION_BASE_SECONDS === 60);

// --- 9. Voting rules ---
check("imposter: cannot vote for self", validateVote([], "p1", "p1", ["p1", "p2", "p3"]) === "no-self-vote");
check("imposter: one vote per player (second rejected)", (() => {
  const g = votePhase(3);
  const r1 = castImposterVote(g, "p1", "p2", 1000);
  if ("error" in r1) return false;
  const r2 = castImposterVote(r1, "p1", "p3", 1001);
  return "error" in r2 && r2.error === "already-voted";
})());
check("imposter: vote for a non-player rejected", validateVote([], "p1", "ghost", ["p1", "p2", "p3"]) === "invalid-choice");
check("imposter: most votes wins the accusation", tallyVotes([
  { voterId: "p1", choiceId: "p2", at: 1000 }, { voterId: "p2", choiceId: "p3", at: 1001 }, { voterId: "p3", choiceId: "p2", at: 1002 },
]) === "p2");
check("imposter: vote tie -> tied player who got the FIRST vote is accused", tallyVotes([
  { voterId: "p1", choiceId: "p3", at: 2000 }, { voterId: "p2", choiceId: "p2", at: 1000 }, { voterId: "p3", choiceId: "p3", at: 3000 }, { voterId: "p4", choiceId: "p2", at: 4000 },
]) === "p2"); // p2 and p3 both have 2 votes; p2's first vote (t=1000) came before p3's (t=2000)
check("imposter: no votes -> no accused", tallyVotes([]) === null);
check("imposter: all votes in only when every player voted", (() => {
  const g = votePhase(3);
  const r1 = castImposterVote(g, "p1", "p2", 1000);
  if ("error" in r1) return false;
  return !allVotesIn(r1);
})());

// --- 10. Resolution: wrong accusation = imposter wins immediately, no final guess ---
check("imposter: wrong accusation -> imposter wins immediately (no final guess)", (() => {
  const g = votePhase(3);
  const imp = g.round!.imposterId;
  const innocent = g.players.find((p) => p.id !== imp)!;
  const s = playRoundToResult(g, g.players.map((p) => [p.id, p.id === imp ? innocent.id : innocent.id] as [string, string]));
  return s.phase === "round-result" && s.round!.winner === "imposter" && s.round!.finalGuess === null && s.round!.accusedId === innocent.id;
})());

// --- 11. Resolution: group catches imposter -> final guess ---
check("imposter: correct accusation opens the final guess (not an instant group win)", (() => {
  const g = votePhase(3);
  const imp = g.round!.imposterId;
  const s = playRoundToResult(g, g.players.map((p) => [p.id, imp] as [string, string]));
  return s.phase === "final-guess" && s.round!.accusedId === imp && s.round!.winner === null;
})());
check("imposter: correct final guess STEALS the round win for the imposter", (() => {
  const g = votePhase(3);
  const imp = g.round!.imposterId;
  const s = playRoundToResult(g, g.players.map((p) => [p.id, imp] as [string, string]), g.round!.characterId);
  return s.phase === "round-result" && s.round!.winner === "imposter" && s.round!.finalGuess?.correct === true;
})());
check("imposter: wrong final guess -> group keeps the win", (() => {
  const g = votePhase(3);
  const imp = g.round!.imposterId;
  const wrong = poolForUniverse("naruto").find((c) => c.id !== g.round!.characterId)!;
  const s = playRoundToResult(g, g.players.map((p) => [p.id, imp] as [string, string]), wrong.id);
  return s.phase === "round-result" && s.round!.winner === "group" && s.round!.finalGuess?.correct === false;
})());
check("imposter: only the imposter may make the final guess", (() => {
  const g = votePhase(3);
  const imp = g.round!.imposterId;
  const normal = g.players.find((p) => p.id !== imp)!;
  const s = playRoundToResult(g, g.players.map((p) => [p.id, imp] as [string, string]));
  const r = submitImposterFinalGuess(s, normal.id, g.round!.characterId);
  return "error" in r && r.error === "not-the-imposter";
})());
check("imposter: only ONE final guess (second rejected)", (() => {
  const g = votePhase(3);
  const imp = g.round!.imposterId;
  const wrong = poolForUniverse("naruto").find((c) => c.id !== g.round!.characterId)!;
  const s = playRoundToResult(g, g.players.map((p) => [p.id, imp] as [string, string]), wrong.id);
  // s is already round-result; a fresh final-guess attempt must fail.
  const r = submitImposterFinalGuess(s, imp, g.round!.characterId);
  return "error" in r;
})());
check("imposter: final guess outside the selected pool rejected", validateFinalGuess("p2", "p2", false, "goku-base", poolForUniverse("naruto")) === "invalid-character");
check("imposter: final-guess autocomplete searches the pool by name", (() => {
  const cands = guessCandidates(poolForUniverse("naruto"), "naruto");
  return cands.length >= 1 && cands.every((c) => c.name.toLowerCase().includes("naruto") || c.form.toLowerCase().includes("naruto"));
})());

// --- 12. Round scoring + final tie -> last-round winner ---
check("imposter: round wins counted per side", (() => {
  const results = [
    { roundNo: 1, winner: "group" as const, accusedId: "p2", imposterId: "p2", characterId: "x", stolenByFinalGuess: false, finalGuessMade: true, finalGuessCorrect: false },
    { roundNo: 2, winner: "imposter" as const, accusedId: "p3", imposterId: "p2", characterId: "y", stolenByFinalGuess: false, finalGuessMade: false, finalGuessCorrect: null },
  ];
  const w = roundWins(results);
  return w.group === 1 && w.imposter === 1;
})());
check("imposter: final winner = most rounds won", finalWinner([
  { roundNo: 1, winner: "group" as const, accusedId: "p2", imposterId: "p2", characterId: "x", stolenByFinalGuess: false, finalGuessMade: true, finalGuessCorrect: false },
  { roundNo: 2, winner: "group" as const, accusedId: "p2", imposterId: "p2", characterId: "y", stolenByFinalGuess: false, finalGuessMade: false, finalGuessCorrect: null },
]) === "group");
check("imposter: tied rounds -> side that won the LAST round wins", (() => {
  const mk = (roundNo: number, winner: "group" | "imposter") => ({ roundNo, winner, accusedId: "p2", imposterId: "p2", characterId: "x", stolenByFinalGuess: false, finalGuessMade: false, finalGuessCorrect: null as boolean | null });
  return finalWinner([mk(1, "group"), mk(2, "imposter")]) === "imposter" && finalWinner([mk(1, "imposter"), mk(2, "group")]) === "group";
})());
check("imposter: no rounds played -> no final winner yet", finalWinner([]) === null);
check("imposter: finishing a round records the result and advances", (() => {
  const g = votePhase(3);
  const imp = g.round!.imposterId;
  const s = finishImposterRound(playRoundToResult(g, g.players.map((p) => [p.id, imp] as [string, string]), poolForUniverse("naruto").find((c) => c.id !== g.round!.characterId)!.id));
  return s.results.length === 1 && s.results[0].winner === "group" && s.phase === "between-rounds" && s.roundNo === 1;
})());
check("imposter: stolen round is recorded as stolen by the final guess", (() => {
  const g = votePhase(3);
  const imp = g.round!.imposterId;
  const s = finishImposterRound(playRoundToResult(g, g.players.map((p) => [p.id, imp] as [string, string]), g.round!.characterId));
  return s.results[0].winner === "imposter" && s.results[0].stolenByFinalGuess === true && s.results[0].finalGuessCorrect === true;
})());

// --- 13. SECRECY invariants ---
check("imposter secrecy: public state mid-round contains NO secret fields", (() => {
  const g = votePhase(4);
  const pub = publicImposterState(g);
  const serialised = JSON.stringify(pub);
  const secretName = getCharacter(g.round!.characterId)?.name ?? "";
  // The serialised public state must not name the secret character or the
  // imposter as such; the round view carries nulls for both secrets.
  return pub.round!.characterId === null && pub.round!.imposterId === null
    && !serialised.includes(`"characterId":"${g.round!.characterId}"`)
    && !serialised.includes(`"imposterId":"${g.round!.imposterId}"`)
    && !serialised.includes(secretName + '"')
    && !/imposterId/.test(serialised.replace(/"imposterWins"/g, "").replace(/"imposterId":null/g, ""));
})());
check("imposter secrecy: public state never exposes a per-player role", (() => {
  const g = votePhase(4);
  const serialised = JSON.stringify(publicImposterState(g));
  return !serialised.includes('"role"');
})());
check("imposter secrecy: after resolution the reveal IS public (character + imposter)", (() => {
  const g = votePhase(3);
  const imp = g.round!.imposterId;
  const s = playRoundToResult(g, g.players.map((p) => [p.id, imp] as [string, string]), poolForUniverse("naruto").find((c) => c.id !== g.round!.characterId)!.id);
  const pub = publicImposterState(s);
  return pub.round!.characterId === g.round!.characterId && pub.round!.imposterId === imp;
})());
check("imposter secrecy: role view for a normal player resolves to a real character", (() => {
  const g = started(3);
  const normal = g.players.find((p) => p.id !== g.round!.imposterId)!;
  const view = roleViewForPlayer({ characterId: g.round!.characterId, imposterId: g.round!.imposterId }, normal.id, "naruto");
  const ch = characterForRoleView(view);
  return ch?.id === g.round!.characterId && characterForRoleView({ role: "imposter", characterId: null, animeName: "Naruto" }) === undefined;
})());

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
