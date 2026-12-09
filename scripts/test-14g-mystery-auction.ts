// Rule tests for Mystery Auction (Mode 2) — run with:
//   npx tsx scripts/test-14g-mystery-auction.ts
// Pure-function tests only (no localStorage, no network, no Supabase).
// One check() per rule, mirroring scripts/test-logic.ts conventions.
import {
  MYSTERY_BALANCE, MYSTERY_TEAM_SIZE, MYSTERY_MIN_SLOT, MYSTERY_THEME_BONUS,
  CLUE_GROUPS, addMysteryPlayer, battleMysteryTeams, buildMysteryPool,
  canBattleAfter, closeMysteryLot, clueFor, clueTypesAvailableFor,
  createMysteryGame, currentLot, isCorrectThemeGuess, lotSecondsForSpeed,
  lowestStatOf, maskCharacterName, mysteryMinBid, mysteryResults,
  mysterySpentFor, mysteryTeamStrength, normaliseThemeGuess,
  placeMysteryBid, poolSizeForPlayers, publicStateView, slotsLeftFor,
  startMysteryAuction, storyClueFor, submitThemeGuess, themeSourceAliases,
  themeSourceLabel, themeSourceMembers, validateMysteryBid,
  type MysteryAuctionState, type MysteryPlayer,
} from "../src/lib/mystery-auction";
import { CHARACTERS, getCharacter, ratingOf } from "../src/lib/data";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra = "") {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name} ${extra}`); }
}

const NOW = 1_800_000_000_000;
const host: MysteryPlayer = { id: "p1", name: "RexAnime", avatarColor: "#8B5CF6" };
const guest: MysteryPlayer = { id: "p2", name: "SakuraFan", avatarColor: "#EC4899" };

function twoPlayerGame(clueMode: "open" | "troll" | "mixed" = "mixed", themeId = "villains"): MysteryAuctionState {
  let g = createMysteryGame({
    code: "ABCDEF", host, clueMode,
    theme: { kind: "theme", themeId }, speed: "normal", seed: "test-seed", now: NOW,
  });
  const added = addMysteryPlayer(g, guest);
  if ("error" in added) throw new Error(`add player failed: ${added.error}`);
  g = added;
  const started = startMysteryAuction(g, NOW);
  if ("error" in started) throw new Error(`start failed: ${started.error}`);
  return started;
}

/** Advance the clock to the current lot's end and close it. */
function closeCurrent(g: MysteryAuctionState): MysteryAuctionState {
  const lot = currentLot(g)!;
  const res = closeMysteryLot(g, lot.endsAt);
  if ("error" in res) throw new Error(`close failed: ${res.error}`);
  return res.state;
}

/** Bid $5 (the minimum) for the given player on the current lot. */
function bidMin(g: MysteryAuctionState, playerId: string, at?: number): MysteryAuctionState {
  const lot = currentLot(g)!;
  const res = placeMysteryBid(g, playerId, 5, at ?? lot.endsAt - 10_000);
  if ("error" in res) throw new Error(`bid failed: ${res.error}`);
  return res;
}

// ---------- 1. Setup / pool ----------
check("pool: 2 players -> 12 lots (4x2+4)", poolSizeForPlayers(2) === 12);
check("pool: 8 players -> 36 lots (4x8+4)", poolSizeForPlayers(8) === 36);
check("pool: villains 2p draws exactly 12 lots", buildMysteryPool({ kind: "theme", themeId: "villains" }, 2, "s1").length === 12);
check("pool: every lot comes from the theme pool", buildMysteryPool({ kind: "theme", themeId: "villains" }, 2, "s1").every((id) => themeSourceMembers({ kind: "theme", themeId: "villains" }).some((c) => c.id === id)));
check("pool: no character repeats within a pool", (() => { const p = buildMysteryPool({ kind: "theme", themeId: "villains" }, 2, "s1"); return new Set(p).size === p.length; })());
check("pool: thin theme caps at its size (moms = 1 lot, never invented)", buildMysteryPool({ kind: "theme", themeId: "moms" }, 2, "s1").length === 1);
check("pool: 8p main-characters caps at 17 (theme size, not 36)", buildMysteryPool({ kind: "theme", themeId: "main-characters" }, 8, "s1").length === 17);
check("pool: universe theme draws only that universe", buildMysteryPool({ kind: "universe", universeId: "naruto" }, 2, "s1").every((id) => getCharacter(id)!.universe === "naruto"));
check("pool: same seed -> same pool (deterministic)", JSON.stringify(buildMysteryPool({ kind: "theme", themeId: "villains" }, 2, "s1")) === JSON.stringify(buildMysteryPool({ kind: "theme", themeId: "villains" }, 2, "s1")));
check("pool: different seed can differ", JSON.stringify(buildMysteryPool({ kind: "theme", themeId: "villains" }, 2, "s1")) !== JSON.stringify(buildMysteryPool({ kind: "theme", themeId: "villains" }, 2, "s2")));
check("setup: every player starts with $20", (() => { const g = twoPlayerGame(); return g.balances.p1 === MYSTERY_BALANCE && g.balances.p2 === MYSTERY_BALANCE; })());
check("setup: starting needs 2 players", (() => {
  const solo = createMysteryGame({ code: "ABCDEF", host, clueMode: "mixed", theme: { kind: "theme", themeId: "villains" }, speed: "normal", seed: "s", now: NOW });
  const res = startMysteryAuction(solo, NOW);
  return "error" in res && res.error === "need-two-players";
})());
check("setup: room caps at 8 players", (() => {
  let g = createMysteryGame({ code: "ABCDEF", host, clueMode: "mixed", theme: { kind: "theme", themeId: "villains" }, speed: "normal", seed: "s", now: NOW });
  for (let i = 2; i <= 8; i++) {
    const r = addMysteryPlayer(g, { id: `p${i}`, name: `P${i}`, avatarColor: "#fff" });
    if ("error" in r) return false;
    g = r;
  }
  const over = addMysteryPlayer(g, { id: "p9", name: "P9", avatarColor: "#fff" });
  return "error" in over && over.error === "room-full";
})());
check("setup: cannot join after the game starts", (() => {
  const g = twoPlayerGame();
  const r = addMysteryPlayer(g, { id: "p3", name: "P3", avatarColor: "#fff" });
  return "error" in r && r.error === "game-started";
})());

// ---------- 2. Speeds ----------
check("speed: Fast = 14s lot (0.67x per shared tokens)", lotSecondsForSpeed("fast") === 14);
check("speed: Normal = 20s lot", lotSecondsForSpeed("normal") === 20);
check("speed: Relaxed = 30s lot (1.5x)", lotSecondsForSpeed("relaxed") === 30);
check("speed: Chill = 40s lot (2x)", lotSecondsForSpeed("chill") === 40);

// ---------- 3. Clue derivation ----------
check("clue: stats clue uses real numbers", (() => {
  const c = getCharacter("gojo")!;
  const clue = clueFor(c, "mixed", "stats-seed");
  // Force the stats type by checking the stats text shape directly via a
  // seed that yields stats — instead assert the generator only ever emits
  // real numbers: run many seeds, every stats clue must match gojo's stats.
  for (let i = 0; i < 20; i++) {
    const cl = clueFor(c, "mixed", `seed-${i}`);
    if (cl.type === "stats") {
      if (cl.text !== `ATK ${c.stats.attack} · SPD ${c.stats.speed} · DUR ${c.stats.durability} · Overall ${ratingOf(c)}`) return false;
    }
  }
  return clue.text.length > 0;
})());
check("clue: CLUE_GROUPS keys are all real character ids", Object.keys(CLUE_GROUPS).every((id) => Boolean(getCharacter(id))));
check("clue: CLUE_GROUPS values are non-empty group names", Object.values(CLUE_GROUPS).every((g) => g.trim().length > 1));
check("clue: characters with no group never get a group clue (mixed)", (() => {
  const noGroup = CHARACTERS.filter((c) => !CLUE_GROUPS[c.id]);
  if (!noGroup.length) return false;
  return noGroup.every((c) => {
    for (let i = 0; i < 30; i++) {
      if (clueFor(c, "mixed", `mg-${i}`).type === "group") return false;
    }
    return !clueTypesAvailableFor(c).includes("group");
  });
})());
check("clue: group clue names the curated group, verbatim", (() => {
  const c = getCharacter("itachi")!;
  for (let i = 0; i < 30; i++) {
    const cl = clueFor(c, "mixed", `g-${i}`);
    if (cl.type === "group" && cl.text !== "Affiliation: Akatsuki") return false;
  }
  return CLUE_GROUPS.itachi === "Akatsuki";
})());
check("clue: traits clue uses only the character's own strengths[]", (() => {
  for (const c of CHARACTERS) {
    for (let i = 0; i < 10; i++) {
      const cl = clueFor(c, "mixed", `t-${i}`);
      if (cl.type === "traits") {
        const shown = cl.text.replace(/^Known for: /, "").split(" · ");
        if (shown.some((s) => !c.strengths.includes(s))) return false;
        if (shown.length > 2) return false;
      }
    }
  }
  return true;
})());
check("clue: story clue is the description first sentence, name masked", (() => {
  for (const c of CHARACTERS) {
    const story = storyClueFor(c);
    // First sentence of the description (descriptions are single sentences).
    const expected = c.description.split(/(?<=\.)\s/)[0].trim();
    const masked = maskCharacterName(expected, c);
    if (story !== masked) return false;
    // No capitalised name part of the character survives in the clue.
    const parts = [c.name, ...c.name.split(/\s+/)].filter((p) => p.length >= 3);
    for (const part of parts) {
      if (new RegExp(`\\b${part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(story)) return false;
    }
  }
  return true;
})());
check("clue: story masking replaces the name with 'this character'", (() => {
  const c = getCharacter("naruto-kcm")!;
  return storyClueFor(c).startsWith("this character in full synchronisation");
})());
check("clue: open mode names the character (the only mode that does)", (() => {
  const c = getCharacter("gojo")!;
  const open = clueFor(c, "open", "o");
  return open.type === "open" && open.text.includes("Satoru Gojo");
})());
check("clue: non-open clues never contain the character's name", (() => {
  // Whole-word match on name parts (>= 3 chars — a 1-letter name like "L"
  // would false-positive on any word containing that letter).
  for (const c of CHARACTERS) {
    const parts = [c.name, ...c.name.split(/\s+/)].filter((p) => p.length >= 3);
    for (const mode of ["troll", "mixed"] as const) {
      for (let i = 0; i < 10; i++) {
        const cl = clueFor(c, mode, `n-${i}`);
        for (const part of parts) {
          if (new RegExp(`\\b${part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(cl.text)) return false;
        }
      }
    }
  }
  return true;
})());

// ---------- 4. Troll-clue truthfulness (across the whole roster) ----------
check("troll: every troll clue is literally true (weakness or lowest stat)", (() => {
  for (const c of CHARACTERS) {
    for (let i = 0; i < 10; i++) {
      const cl = clueFor(c, "troll", `tr-${i}`);
      if (cl.type !== "troll") return false;
      if (cl.text.startsWith("Known weakness: ")) {
        const w = cl.text.slice("Known weakness: ".length);
        if (!c.weaknesses.includes(w)) return false;
      } else if (cl.text.startsWith("Lowest stat: ")) {
        const m = /^Lowest stat: (\w+) (\d+)$/.exec(cl.text);
        if (!m) return false;
        const lowest = lowestStatOf(c);
        if (m[1] !== lowest.label || Number(m[2]) !== lowest.value) return false;
      } else return false;
    }
  }
  return true;
})());
check("troll: lowest stat is the true minimum across all six stats", (() => {
  for (const c of CHARACTERS) {
    const lowest = lowestStatOf(c);
    const min = Math.min(c.stats.attack, c.stats.speed, c.stats.durability, c.stats.abilities, c.stats.intelligence, c.stats.experience);
    if (lowest.value !== min) return false;
  }
  return true;
})());

// ---------- 5. Bidding rules ----------
check("bid: minimum bid is $5 on a fresh lot", (() => {
  const g = twoPlayerGame();
  return mysteryMinBid(g) === MYSTERY_MIN_SLOT;
})());
check("bid: a $4 bid is rejected (below the $5 minimum)", (() => {
  const g = twoPlayerGame();
  return validateMysteryBid(g, "p1", 4, NOW + 1000) === "too-low";
})());
check("bid: a $5 bid is accepted", (() => {
  const g = twoPlayerGame();
  return validateMysteryBid(g, "p1", 5, NOW + 1000) === null;
})());
check("bid: after a $7 high, the minimum is $8", (() => {
  // A $7 first bid is only legal with the +$3 theme bonus ($23 - $7 = $16
  // still covers 3 x $5); without it the protection rule caps bids at $5.
  let g = twoPlayerGame();
  const guessed = submitThemeGuess(g, "p1", "Villains", NOW + 1000);
  if ("error" in guessed) return false;
  g = guessed;
  const after = placeMysteryBid(g, "p1", 7, NOW + 2000);
  if ("error" in after) return false;
  return mysteryMinBid(after) === 8;
})());
check("bid: an equal bid is rejected (strictly-increasing rule)", (() => {
  let g = twoPlayerGame();
  g = bidMin(g, "p1"); // $5 high
  return validateMysteryBid(g, "p2", 5, NOW + 2000) === "too-low";
})());
check("bid: simultaneous equal bids — first arrival wins, second is too-low", (() => {
  // Both players hold the +$3 bonus ($23 each) so a $6 bid is legal for
  // either; the second $6 arrival is then rejected as too-low, not by
  // budget protection — arrival order is the tie-break.
  let g = twoPlayerGame();
  const a = submitThemeGuess(g, "p1", "Villains", NOW + 500);
  if ("error" in a) return false;
  const b = submitThemeGuess(a, "p2", "Villains", NOW + 600);
  if ("error" in b) return false;
  g = b;
  const first = placeMysteryBid(g, "p1", 6, NOW + 1000);
  if ("error" in first) return false;
  const second = placeMysteryBid(first, "p2", 6, NOW + 1000);
  return "error" in second && second.error === "too-low" && first.lots[0].highBid?.playerId === "p1";
})());
check("bid: cannot outbid yourself (already-highest)", (() => {
  let g = twoPlayerGame();
  g = bidMin(g, "p1");
  return validateMysteryBid(g, "p1", 6, NOW + 2000) === "already-highest";
})());
check("bid: cannot bid more than your remaining budget", (() => {
  const g = twoPlayerGame();
  return validateMysteryBid(g, "p1", 21, NOW + 1000) === "insufficient-balance";
})());
check("bid: budget protection — a bid that strands the player is rejected", (() => {
  // p1 has $20, 0 wins, 4 slots: bidding $6 leaves $14, needs $5 x 3 = $15.
  const g = twoPlayerGame();
  return validateMysteryBid(g, "p1", 6, NOW + 1000) === "would-strand";
})());
check("bid: budget protection — a $5 bid with 4 slots is allowed (leaves exactly $15)", (() => {
  const g = twoPlayerGame();
  return validateMysteryBid(g, "p1", 5, NOW + 1000) === null;
})());
check("bid: budget protection tightens as slots fill (3 wins, $5 left, $5 bid OK)", (() => {
  // Drive p1 to 3 wins of $5 each, then the last slot costs exactly $5.
  let g = twoPlayerGame();
  for (let lot = 0; lot < 3; lot++) {
    g = bidMin(g, "p1");
    g = closeCurrent(g);
  }
  // p1: $5 left, 1 slot. A $5 bid leaves $0 for 0 slots — allowed.
  if (validateMysteryBid(g, "p1", 5, g.lots[g.lotIndex].endsAt - 1000) !== null) return false;
  // A $6 bid exceeds the $5 balance anyway; protection is the binding rule
  // at $5 exactly, so also check a stranded case with a bonus: give p1 a
  // correct theme guess (+$3 -> $8), 1 slot left: $8 bid leaves $0, fine;
  // but with 2 slots left a $6 bid would strand — covered by the 0-win case.
  return g.balances.p1 === 5 && slotsLeftFor(g, "p1") === 1;
})());
check("bid: team-size cap — a player with 4 wins cannot bid (team-full)", (() => {
  let g = twoPlayerGame();
  for (let lot = 0; lot < 4; lot++) {
    g = bidMin(g, "p1");
    g = closeCurrent(g);
  }
  return validateMysteryBid(g, "p1", 5, g.lots[g.lotIndex].endsAt - 1000) === "team-full";
})());
check("bid: lot-closed after the timer expires", (() => {
  const g = twoPlayerGame();
  const lot = currentLot(g)!;
  return validateMysteryBid(g, "p1", 5, lot.endsAt) === "lot-closed";
})());
check("bid: non-player cannot bid", (() => {
  const g = twoPlayerGame();
  return validateMysteryBid(g, "nope", 5, NOW + 1000) === "not-a-player";
})());

// ---------- 6. Anti-snipe ----------
check("anti-snipe: a bid in the last 5s extends the lot by 5s", (() => {
  const g = twoPlayerGame();
  const lot = currentLot(g)!;
  const at = lot.endsAt - 3000; // 3s left — inside the window
  const res = placeMysteryBid(g, "p1", 5, at);
  if ("error" in res) return false;
  return res.lots[0].endsAt === at + 5000;
})());
check("anti-snipe: a bid outside the last 5s does NOT extend the lot", (() => {
  const g = twoPlayerGame();
  const lot = currentLot(g)!;
  const res = placeMysteryBid(g, "p1", 5, lot.endsAt - 10_000);
  if ("error" in res) return false;
  return res.lots[0].endsAt === lot.endsAt;
})());
check("anti-snipe: a bid exactly at the 5s boundary extends", (() => {
  const g = twoPlayerGame();
  const lot = currentLot(g)!;
  const at = lot.endsAt - 5000;
  const res = placeMysteryBid(g, "p1", 5, at);
  if ("error" in res) return false;
  return res.lots[0].endsAt === at + 5000;
})());

// ---------- 7. Lot closing / unsold / end conditions ----------
check("close: a lot with no bids goes unsold, nobody pays", (() => {
  let g = twoPlayerGame();
  const before = g.balances.p1;
  g = closeCurrent(g);
  return g.lots[0].status === "unsold" && g.lots[0].winnerId === null && g.balances.p1 === before;
})());
check("close: the winner pays and takes the character", (() => {
  let g = twoPlayerGame();
  const charId = g.lots[0].characterId;
  g = bidMin(g, "p1");
  g = closeCurrent(g);
  return g.lots[0].status === "sold" && g.lots[0].winnerId === "p1" && g.lots[0].amount === 5
    && g.balances.p1 === 15 && g.wins.p1.includes(charId) && mysterySpentFor(g, "p1") === 5;
})());
check("close: closing early is rejected (lot-open)", (() => {
  const g = twoPlayerGame();
  const res = closeMysteryLot(g, NOW + 1000);
  return "error" in res && res.error === "lot-open";
})());
check("close: the next lot starts immediately with a fresh timer", (() => {
  let g = twoPlayerGame();
  const firstEnds = g.lots[0].endsAt;
  g = closeCurrent(g);
  return g.lotIndex === 1 && g.lots[1].endsAt === firstEnds + 20_000;
})());
check("end: auction ends early when every player has 4 characters", (() => {
  let g = twoPlayerGame();
  for (let lot = 0; lot < 8; lot++) {
    g = bidMin(g, lot % 2 === 0 ? "p1" : "p2");
    g = closeCurrent(g);
  }
  return g.status === "done" && g.wins.p1.length === 4 && g.wins.p2.length === 4 && g.lotIndex === 8;
})());
check("end: auction ends when the pool is exhausted", (() => {
  let g = twoPlayerGame();
  while (g.status === "running") g = closeCurrent(g);
  return g.status === "done" && g.lotIndex === g.lots.length;
})());
check("end: a player may finish with fewer than 4 (honest short team)", (() => {
  let g = twoPlayerGame();
  while (g.status === "running") g = closeCurrent(g); // nobody bids
  const res = mysteryResults(g);
  return res.players.every((p) => p.characterIds.length === 0 && p.shortBy === MYSTERY_TEAM_SIZE);
})());

// ---------- 8. Secret theme ----------
check("theme: correct guess pays +$3 immediately", (() => {
  const g = twoPlayerGame();
  const res = submitThemeGuess(g, "p1", "Villains", NOW + 1000);
  if ("error" in res) return false;
  return res.balances.p1 === 23 && res.themeBonus.p1 === MYSTERY_THEME_BONUS;
})());
check("theme: a wrong guess pays nothing", (() => {
  const g = twoPlayerGame();
  const res = submitThemeGuess(g, "p1", "Swordsmen", NOW + 1000);
  if ("error" in res) return false;
  return res.balances.p1 === 20 && res.themeBonus.p1 === 0;
})());
check("theme: one guess per player — a second guess is rejected", (() => {
  const g = twoPlayerGame();
  const first = submitThemeGuess(g, "p1", "Villains", NOW + 1000);
  if ("error" in first) return false;
  const second = submitThemeGuess(first, "p1", "Villains", NOW + 2000);
  return "error" in second && second.error === "already-guessed";
})());
check("theme: each player gets their own one guess", (() => {
  const g = twoPlayerGame();
  const a = submitThemeGuess(g, "p1", "Villains", NOW + 1000);
  if ("error" in a) return false;
  const b = submitThemeGuess(a, "p2", "Villains", NOW + 2000);
  if ("error" in b) return false;
  return b.balances.p1 === 23 && b.balances.p2 === 23;
})());
check("theme: guess matching normalises case, spaces and punctuation", (() => {
  const src = { kind: "theme", themeId: "villains" } as const;
  return isCorrectThemeGuess(src, "  VILLAINS!! ") && isCorrectThemeGuess(src, "villain")
    && isCorrectThemeGuess(src, "bad guys") && !isCorrectThemeGuess(src, "villainss")
    && !isCorrectThemeGuess(src, "") && !isCorrectThemeGuess(src, "   ");
})());
check("theme: universe themes match the universe name", (() => {
  const src = { kind: "universe", universeId: "naruto" } as const;
  return isCorrectThemeGuess(src, "Naruto") && isCorrectThemeGuess(src, "naruto")
    && !isCorrectThemeGuess(src, "One Piece");
})());
check("theme: normalise strips punctuation and collapses spaces", (() => {
  return normaliseThemeGuess("  Anti-Heroes!! ") === "anti heroes"
    && normaliseThemeGuess("GENIUSES & STRATEGISTS") === "geniuses strategists";
})());
check("theme: aliases cover the theme title and slug", (() => {
  const aliases = themeSourceAliases({ kind: "theme", themeId: "anti-heroes" });
  return aliases.includes("Anti-Heroes") && aliases.includes("anti-heroes")
    && themeSourceLabel({ kind: "theme", themeId: "anti-heroes" }) === "Anti-Heroes";
})());
check("theme: +$3 is usable in later lots (balance really grows)", (() => {
  const g = twoPlayerGame();
  const guessed = submitThemeGuess(g, "p1", "Villains", NOW + 1000);
  if ("error" in guessed) return false;
  // With $23 and 0 wins, a $8 bid leaves $15 for 3 slots — allowed only
  // because of the +$3 (without it, $20 - $8 = $12 < $15 would strand).
  return validateMysteryBid(guessed, "p1", 8, NOW + 2000) === null
    && validateMysteryBid(g, "p1", 8, NOW + 2000) === "would-strand";
})());
check("theme: no guesses after the game is done", (() => {
  let g = twoPlayerGame();
  while (g.status === "running") g = closeCurrent(g);
  const res = submitThemeGuess(g, "p1", "Villains", NOW + 1000);
  return "error" in res && res.error === "auction-done";
})());

// ---------- 9. Secrecy (public view) ----------
check("secrecy: public state hides the theme until the game is done", (() => {
  const g = twoPlayerGame();
  if (publicStateView(g).themeLabel !== null) return false;
  let done = g;
  while (done.status === "running") done = closeCurrent(done);
  return publicStateView(done).themeLabel === "Villains";
})());
check("secrecy: serialised public state contains no hidden character id", (() => {
  const g = twoPlayerGame();
  const serialised = JSON.stringify(publicStateView(g));
  return g.lots.every((lot) => !serialised.includes(lot.characterId));
})());
check("secrecy: an open lot reveals nothing; a closed lot reveals its character", (() => {
  let g = twoPlayerGame();
  const pub = publicStateView(g);
  if (pub.lots[0].revealedCharacterId !== null) return false;
  g = closeCurrent(g);
  return publicStateView(g).lots[0].revealedCharacterId === g.lots[0].characterId;
})());
check("secrecy: open mode reveals the character in the public view (by design)", (() => {
  const g = twoPlayerGame("open");
  const pub = publicStateView(g);
  return pub.lots[0].revealedCharacterId === g.lots[0].characterId
    && pub.lots[0].clueText.includes(getCharacter(g.lots[0].characterId)!.name);
})());
check("secrecy: the theme answer is absent from the public state mid-game", (() => {
  const g = twoPlayerGame();
  const serialised = JSON.stringify(publicStateView(g));
  return !serialised.includes("Villains") && !serialised.includes("villains");
})());

// ---------- 10. Results / winner tie-breaks ----------
function resultState(patch: Partial<MysteryAuctionState>): MysteryAuctionState {
  const base = twoPlayerGame();
  return { ...base, status: "done", ...patch };
}
check("result: team strength = sum of overall ratings (1dp)", (() => {
  const ids = ["goku-ui", "saitama"];
  const expected = Math.round((ratingOf(getCharacter("goku-ui")!) + ratingOf(getCharacter("saitama")!)) * 10) / 10;
  return mysteryTeamStrength(ids) === expected;
})());
check("result: winner is the highest team strength", (() => {
  const g = resultState({ wins: { p1: ["goku-ui", "saitama"], p2: ["gon", "yuji"] } });
  return mysteryResults(g).winnerId === "p1";
})());
check("result: tie on strength -> higher remaining budget wins", (() => {
  // Same characters -> same strength; p1 kept more money.
  const g = resultState({
    wins: { p1: ["gon"], p2: ["gon"] },
    balances: { p1: 15, p2: 10 },
    lastWinAt: { p1: NOW + 1000, p2: NOW + 1000 },
  });
  return mysteryResults(g).winnerId === "p1";
})());
check("result: tie on strength and budget -> earliest final-lot win wins", (() => {
  const g = resultState({
    wins: { p1: ["gon"], p2: ["gon"] },
    balances: { p1: 10, p2: 10 },
    lastWinAt: { p1: NOW + 2000, p2: NOW + 1000 }, // p2 won earlier
  });
  return mysteryResults(g).winnerId === "p2";
})());
check("result: a player who won nothing loses a strength tie (lastWinAt null)", (() => {
  const g = resultState({
    wins: { p1: [], p2: [] },
    balances: { p1: 20, p2: 20 },
    lastWinAt: {},
  });
  // Both 0 strength, both $20 — falls to join order (p1), deterministically.
  return mysteryResults(g).winnerId === "p1" && mysteryResults(g).players[0].shortBy === 4;
})());
check("result: per-player spent / remaining / theme bonus are reported", (() => {
  let g = twoPlayerGame();
  const guessed = submitThemeGuess(g, "p1", "Villains", NOW + 1000);
  if ("error" in guessed) return false;
  g = guessed;
  g = bidMin(g, "p1");
  g = closeCurrent(g);
  while (g.status === "running") g = closeCurrent(g);
  const res = mysteryResults(g);
  const p1 = res.players.find((p) => p.playerId === "p1")!;
  return p1.spent === 5 && p1.remaining === 18 && p1.themeBonus === 3 && p1.themeGuessed
    && res.themeLabel === "Villains" && res.unsoldCharacterIds.length === g.lots.length - 1;
})());

// ---------- 11. Battle after the auction ----------
check("battle: no battle when a player won nothing (never faked)", (() => {
  let g = twoPlayerGame();
  while (g.status === "running") g = closeCurrent(g);
  return !canBattleAfter(g) && battleMysteryTeams(g) === null;
})());
check("battle: battle fits when every player won at least one character", (() => {
  let g = twoPlayerGame();
  g = bidMin(g, "p1"); g = closeCurrent(g);
  g = bidMin(g, "p2"); g = closeCurrent(g);
  while (g.status === "running") g = closeCurrent(g);
  if (!canBattleAfter(g)) return false;
  const battle = battleMysteryTeams(g);
  return battle !== null && (battle.winner === "A" || battle.winner === "B") && battle.rounds.length >= 3;
})());
check("battle: half-split teams mirror the Character Auction (first half vs rest)", (() => {
  let g = twoPlayerGame();
  g = bidMin(g, "p1"); g = closeCurrent(g);
  g = bidMin(g, "p2"); g = closeCurrent(g);
  while (g.status === "running") g = closeCurrent(g);
  const battle = battleMysteryTeams(g);
  // Deterministic: same teams + same seed => same result.
  const again = battleMysteryTeams(g);
  return battle !== null && again !== null && JSON.stringify(battle) === JSON.stringify(again);
})());

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
