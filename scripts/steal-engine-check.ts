// Diagnostic only: does the LOCAL steal engine agree with migration
// 0032's generalized server Steal? 4p Chaos, seats Alice(1,A) Bob(2,B)
// Carol(3,A) Dave(4,B); wins: Alice goku-ui, Bob gojo, Carol saitama,
// Dave sukuna. Server (0032): owner lookup + seat-parity check, so ANY
// opposing-team player's character must be stealable and ANY teammate's
// must FAIL with invalid-target. Also covers 2-player equivalence (the
// only other player IS the opponent, so behaviour is unchanged there).
import { applySteal } from "../src/lib/auction-abilities-engine";
import { startAuction } from "../src/lib/auction";
import { AUCTION_MODE_CONFIGS } from "../src/lib/auction-modes";

const POOL = ["beerus", "goku-ui", "gojo", "saitama", "sukuna", "naruto-kcm", "luffy-gear5", "ichigo-bankai", "goku-base"];
const players = ["alice-1", "bob-1", "carol-1", "dave-1"];
let s = startAuction(players, POOL, 1000, AUCTION_MODE_CONFIGS.chaos);
s = {
  ...s,
  wins: { "alice-1": ["goku-ui"], "bob-1": ["gojo"], "carol-1": ["saitama"], "dave-1": ["sukuna"] },
  history: [
    { characterId: "goku-ui", winnerId: "alice-1", amount: 5, settledBy: "bob-1", via: "pass" },
    { characterId: "gojo", winnerId: "bob-1", amount: 4, settledBy: "alice-1", via: "pass" },
    { characterId: "saitama", winnerId: "carol-1", amount: 3, settledBy: "dave-1", via: "pass" },
    { characterId: "sukuna", winnerId: "dave-1", amount: 2, settledBy: "carol-1", via: "pass" },
  ],
};

let passed = 0;
let failed = 0;
const check = (name: string, ok: boolean, detail: string) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name} — ${detail}`);
  if (ok) passed++; else failed++;
};
const trySteal = (who: string, char: string) => {
  const r = applySteal(s, who, char, 2000);
  if ("error" in r) return { ok: false, error: r.error as string };
  return { ok: true, from: r.record.fromPlayerId };
};

// Opponent steals (must succeed) — every seat × both opponents where
// the target is a non-earliest opponent for at least one seat.
const oppCases: [string, string, string, string][] = [
  ["alice-1", "gojo", "bob-1", "Alice(1,A) -> Bob's gojo (opponent, earliest-other)"],
  ["alice-1", "sukuna", "dave-1", "Alice(1,A) -> Dave's sukuna (opponent, NON-earliest)"],
  ["bob-1", "goku-ui", "alice-1", "Bob(2,B) -> Alice's goku-ui (opponent, earliest-other)"],
  ["bob-1", "saitama", "carol-1", "Bob(2,B) -> Carol's saitama (opponent, NON-earliest)"],
  ["carol-1", "gojo", "bob-1", "Carol(3,A) -> Bob's gojo (opponent, NON-earliest; earliest-other is teammate Alice)"],
  ["carol-1", "sukuna", "dave-1", "Carol(3,A) -> Dave's sukuna (opponent, NON-earliest)"],
  ["dave-1", "goku-ui", "alice-1", "Dave(4,B) -> Alice's goku-ui (opponent, NON-earliest)"],
  ["dave-1", "saitama", "carol-1", "Dave(4,B) -> Carol's saitama (opponent, NON-earliest)"],
];
for (const [who, char, from, name] of oppCases) {
  const r = trySteal(who, char);
  check(name, r.ok && r.from === from, r.ok ? `OK, moved from ${r.from}` : `ERROR ${r.error}`);
}

// Teammate steals (must fail with invalid-target) — every seat.
const teamCases: [string, string, string][] = [
  ["alice-1", "saitama", "Alice(1,A) -> Carol's saitama (TEAMMATE)"],
  ["bob-1", "sukuna", "Bob(2,B) -> Dave's sukuna (TEAMMATE)"],
  ["carol-1", "goku-ui", "Carol(3,A) -> Alice's goku-ui (TEAMMATE, earliest-other)"],
  ["dave-1", "gojo", "Dave(4,B) -> Bob's gojo (TEAMMATE)"],
];
for (const [who, char, name] of teamCases) {
  const r = trySteal(who, char);
  check(name, !r.ok && r.error === "invalid-target", r.ok ? "WRONGLY SUCCEEDED" : `ERROR ${r.error}`);
}

// Undrafted character: invalid-target.
const undrafted = trySteal("alice-1", "beerus");
check("Alice -> beerus (nobody drafted it)", !undrafted.ok && undrafted.error === "invalid-target", undrafted.ok ? "WRONGLY SUCCEEDED" : `ERROR ${undrafted.error}`);

// 2-player equivalence: only one opponent exists, behaviour unchanged.
let s2 = startAuction(["p1", "p2"], POOL, 1000, AUCTION_MODE_CONFIGS.chaos);
s2 = { ...s2, wins: { p1: ["goku-ui"], p2: ["gojo"] }, history: [{ characterId: "gojo", winnerId: "p2", amount: 4, settledBy: "p1", via: "pass" }] };
const r2 = applySteal(s2, "p1", "gojo", 2000);
check("2p: p1 steals p2's gojo (only opponent)", !("error" in r2) && r2.record.fromPlayerId === "p2", "error" in r2 ? `ERROR ${r2.error}` : `OK, from ${r2.record.fromPlayerId}`);
const r2b = applySteal(s2, "p1", "goku-ui", 2000);
check("2p: p1 steals own goku-ui (invalid-target, nobody else owns it)", "error" in r2b && r2b.error === "invalid-target", "error" in r2b ? `ERROR ${r2b.error}` : "WRONGLY SUCCEEDED");

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
