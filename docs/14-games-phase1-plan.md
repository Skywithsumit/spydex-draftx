# SPYDEX DRAFTX — 14 Games, Phase 1 Plan (Audit + Architecture)

Date: 2026-12-09. Spec: `docs/14-games-master-prompt.md` (Sumit's master prompt,
reference collage `~/workspace/user/media_library/image/684f5dc5-ad27-40ea-8692-7dfb692937db.jpg`).
Sumit's emphasis: "games rule ko achee se implement karna" — every rule exactly
as specified; prove each rule with dedicated logic tests.

## STEP 0 — AUDIT: all 14 modes vs what exists

| # | Mode | Status before Phase 1 |
|---|------|-----------------------|
| 1 | Role Draft | EXISTS solo-only (`/solo-role-draft`, 6 roles, themes, Fair/Chaos, Beat the Boss, `src/lib/role-draft.ts`). Multiplayer room version: NOT built. |
| 2 | Mystery Auction | PARTIAL — Character Auction exists (2p, $20 fixed, $1 lots, 10 lots, OPEN names, 5-char teams, proven live, `src/lib/auction.ts`, migrations 0009/0017). Mystery/clue/troll/secret-theme layer: NOT built. |
| 3 | Build a Character | NOT built. |
| 4 | Perfect Anime Draft | NOT built. (Phase 2.) |
| 5 | Who Am I? | NOT built. (Phase 2.) |
| 6 | Anime Imposter | NOT built. |
| 7 | Closest Without Going Over | NOT built. BLOCKED on data: no real ranking datasets exist; spec forbids inventing rankings. (Phase 2, data work first.) |
| 8 | Anime Guess Who | NOT built. (Phase 2.) |
| 9 | Forehead | NOT built. (Phase 2.) |
| 10 | Keep 3, The Rest Hunt You | NOT built. (Phase 2.) |
| 11 | Anime Scale | NOT built. (Phase 2.) |
| 12 | Guess the Age | NOT built. BLOCKED on data: roster has NO ages / story periods; spec forbids inventing ages. (Phase 2, data work first.) |
| 13 | Name Chain | NOT built. (Phase 2.) |
| 14 | Daily Draft | EXISTS (`/daily`, Season 1, 9-card deck, 5 picks, Captain x3, Vice x2, one attempt/day, leaderboard). Spec's 8-role variant is NOT the live one — do not silently replace it. |

### Data gaps (honest, affect Phase 1 design)
- Roster (`src/lib/data.ts`, 83 chars, 22 universes) has 6 rating dimensions
  0–100 (attack/speed/durability/abilities/intelligence/experience) + abilities,
  strengths, weaknesses, description, universe, form, price. It has NO ages,
  NO story periods, NO 1–5 trait fields, NO per-anime per-role stats, NO canon
  group field.
- Consequence: every Phase 1 mechanic must derive ONLY from those real fields.
  Where the spec asks for a field that does not exist, the derivation (or the
  honest limitation) is documented per mode below. Nothing is invented.

### Existing platform to reuse (do NOT rebuild)
- Rooms: 6-char codes (keep — do NOT change to 5), `src/lib/store.ts` Room
  type (`mode: "draft" | "1v1" | "team" | "budget" | "auction"`), create/join
  pages, `src/lib/realtime.ts` (channels + presence), `src/lib/supabase.ts`
  (Auth/RPC wrappers), `src/lib/draft.ts` (snake draft), `src/lib/simulator.ts`
  (seeded battle), `src/lib/rating.ts` (overallRating, priceOf, teamSynergy),
  `src/lib/role-draft.ts` (solo engine — READ-ONLY, extend via new files),
  `src/lib/auction.ts` (Character Auction engine — READ-ONLY, do not change
  its rules), `src/lib/sound.ts` (synth SFX), `src/lib/missions.ts` /
  `src/lib/rank.ts` (patterns for computed progress).
- Logic baseline: `scripts/test-logic.ts` 398/0. Migrations live: 0001–0017,
  plus uncommitted drafts 0021 (join_room), 0022 (battle dedup), 0023 (missions).
- Uncommitted tree work (defect fixes, landing, footer, login-on-play, Sakura
  Eclipse dashboard) must NOT be touched.

## ARCHITECTURE (Phase 1)

### Routing — own routes per mode (do NOT edit /room/[code], /create, Navbar)
Each mode is a self-contained route under `/games/<mode>/` with its own
setup → lobby → play → results flow, keyed by a 6-char game code in the URL
(`?code=XXXXXX` or `/games/<mode>/<code>` — worker's choice, one pattern per
mode, documented). Entry point: a `/games` hub (built in the coordinator's
integration pass afterwards) listing the 4 playable modes and the other 10 as
visibly locked "Coming in Phase 2" cards — never clickable into fake screens.
Each mode page has Create Room + Join by Code. The coordinator wires the hub
into navigation afterwards; workers do NOT touch Navbar/ModeButtons/create.

### State — local mode first, Supabase mode via drafted migrations
- Local mode: fully working in this browser. Game state in localStorage under
  mode-owned keys (`sdx_game_<mode>_<code>`), same patterns as `store.ts`.
  Multiplayer in local mode = pass-and-play on one device (players act in
  turn; private info shown only on its owner's turn screen) — honest, matches
  the spec's pass-and-play allowance. No bots, no fake opponents.
- Supabase mode: each mode drafts ONE migration (numbered below, NOT run live)
  with its tables + RLS + SECURITY DEFINER RPCs, mirroring the existing
  0002/0009/0016 patterns (row locks, server-side validation, idempotency
  keys). Validate DDL with pg-mem statements (same precedent as the defect
  fixes); RPC bodies are NOT executed on real Postgres here — that is a
  documented gap, not a claim.
- Scoring is computed by pure functions in `src/lib/<mode>.ts` and re-checked
  server-side in the RPCs. Never trust client scores.

### File ownership (no two workers touch the same file)
| Mode | Lib (new) | Page (new) | E2E (new) | Rule tests (new) | Migration (new) |
|------|-----------|------------|-----------|------------------|-----------------|
| Role Draft (room) | `src/lib/role-draft-room.ts` | `src/app/games/role-draft/page.tsx` | `scripts/e2e-14g-role-draft.mjs` | `scripts/test-14g-role-draft.ts` | `0024_role_draft_rooms.sql` |
| Mystery Auction | `src/lib/mystery-auction.ts` | `src/app/games/mystery-auction/page.tsx` | `scripts/e2e-14g-mystery-auction.mjs` | `scripts/test-14g-mystery-auction.ts` | `0025_mystery_auction.sql` |
| Build a Character | `src/lib/build-a-character.ts` | `src/app/games/build-a-character/page.tsx` | `scripts/e2e-14g-build-a-character.mjs` | `scripts/test-14g-build-a-character.ts` | `0026_build_character.sql` |
| Anime Imposter | `src/lib/imposter.ts` | `src/app/games/imposter/page.tsx` | `scripts/e2e-14g-imposter.mjs` | `scripts/test-14g-imposter.ts` | `0027_imposter.sql` |

Shared files are READ-ONLY for workers: `scripts/test-logic.ts` (run it, do
not edit — the coordinator wires each mode's tests in afterwards),
`src/lib/store.ts`, `src/lib/mode.ts`, `src/lib/supabase.ts`,
`src/lib/realtime.ts`, `src/lib/role-draft.ts`, `src/lib/auction.ts`,
`src/lib/data.ts`, `src/lib/rating.ts`, `src/lib/simulator.ts`, all pages
outside the worker's own route, all other migrations and E2E scripts.
If a worker needs a helper that belongs in a shared file, it defines it in
its OWN lib file and notes it for the integration pass.
Screenshots/video per mode: `docs/live-preview/14-games/<mode>/`.

### Timers
Game speed (spec): Fast / Normal / Relaxed (1.5x) / Chill (2x) — a multiplier
on the mode's base timer. Every timed phase shows a live countdown; expiry
executes the spec'd consequence (auto-pick / auto-pass / round forfeit) —
never a dead stall. Base timers per mode are in the mode sections below.

## MODE 1 — ROLE DRAFT (multiplayer room version)
Existing solo engine is the reference, NOT the implementation: reuse its tier
function, offer builder shape, boss rule and XP rule where they match the
spec; the room version is a new engine because turns, fairness across
players, and boss comparison are multiplayer concerns.

### Rules (exact, from spec)
- Players 2–8 (1 player = solo page, unchanged). Anime select: Naruto /
  One Piece / JJK / All Anime (multi-universe mix allowed, same as solo).
- Roles to draft: host picks 3 up to all available roles (Naruto/One Piece/
  JJK have 8 roles each; All-Anime set has 8). Default 6.
- Each round: one blind character card per player (identity + stats hidden
  until drafted — UI shows "???" card), player assigns it to an available
  role; a filled role cannot be picked again; no character repeats within a
  game (across all players — a character drafted by anyone is gone).
- Fair Mode: every player receives characters from the SAME tier in the same
  round (reuse solo's weighted tier bag C15/B40/A30/S15 via `pickWeightedTier`
  with a per-round seed). Chaos Mode: tiers randomized per player.
- Beat the Boss Mode: the boss (highest-rated villain in the pool, per
  existing `bossForPool`) is EXCLUDED from every offer; each player's final
  team score is compared to the boss benchmark (see scoring). Win or Defeat
  per player.
- Solo weights: role 1 (first role) x3, role 2 x2, rest x1 — same as solo
  `ROLE_MULTIPLIERS`, extended to the selected role count ([3,2,1,1,1,1,1,1]).
- Turn order: snake across players per round (round 1: P1..Pn; round 2:
  Pn..P1; …) — same snake principle as `src/lib/draft.ts`. A player's turn
  has a timer (base 30s, speed multiplier); expiry = auto-assign the offered
  card to the first empty role (documented, tested).
- Result screen: per-player lineup, character cards, role compatibility per
  pick, total power, boss comparison (boss mode), winner announcement
  (highest team score; tie → highest single best role score; further tie →
  earliest completion time — documented tie rule).

### Role-stat mapping (HONEST — only the 6 real dimensions)
Role compatibility score for character C in role R = weighted blend of real
dimensions (rounded to 1dp). Overall Power = `overallRating`. Table:
- Naruto: Ninjutsu 0.7*abilities+0.3*intelligence; Taijutsu 0.7*attack+0.3*speed;
  Genjutsu 0.5*abilities+0.5*intelligence; Chakra 0.6*abilities+0.4*durability;
  Speed speed; Intelligence intelligence; Durability durability; Overall Power overall.
- One Piece: Devil Fruit 0.7*abilities+0.3*attack; Haki 0.6*experience+0.4*durability;
  Swordsmanship 0.7*attack+0.3*speed; Speed speed; Strength 0.7*attack+0.3*durability;
  Durability durability; Intelligence intelligence; Overall Power overall.
- JJK: Cursed Technique 0.7*abilities+0.3*intelligence; Domain Expansion
  0.6*abilities+0.4*experience; Cursed Energy 0.6*abilities+0.4*durability;
  Speed speed; Strength 0.7*attack+0.3*durability; Intelligence intelligence;
  Durability durability; Overall Power overall.
- All-Anime/Custom: Captain overall; Vice Captain overall; Tank
  0.7*durability+0.3*attack; Healer 0.6*abilities+0.4*intelligence; Support
  0.6*intelligence+0.4*experience; Duelist 0.6*attack+0.4*speed; Technique
  0.7*abilities+0.3*intelligence; Aura 0.6*experience+0.4*abilities.
- Team score = Σ roleScore × roleMultiplier (role 1 x3, role 2 x2, rest x1).
- Boss benchmark = Σ over the SELECTED roles of the boss's own role scores ×
  the same multipliers (the boss "drafted into every role"). Win iff team
  score >= benchmark. This is symmetric, hard-but-winnable with top-tier
  drafts (a perfect S-tier team can beat Madara; a typical team cannot) —
  prove both directions in tests.
- XP: same rule as solo (complete +25; Beat-the-Boss win +50 extra = +75;
  one award per draft, idempotent by draft id; guests earn none) — reuse
  `roleDraftXpFor` / `applyRoleDraftAward`.

### DB (migration 0024)
`role_draft_rooms` (code PK, host_id, anime/universe ids, style fair/chaos,
goal high-score/beat-boss, role_count, roles jsonb, status, seed, created_at)
+ `role_draft_picks` (room_code, player_id, role_index, character_id, UNIQUE
(room_code, character_id) — no repeats across players; UNIQUE (room_code,
player_id, role_index)) + RPCs: `create_role_draft_room`, `role_draft_pick`
(turn + role-empty + no-repeat checks under row lock), `role_draft_finish`
(computes scores server-side, idempotent). RLS: members read their room;
picks readable by members (cards are blind only until drafted — the pick row
itself IS the reveal, so no secrecy issue beyond turn order).

## MODE 2 — MYSTERY AUCTION
The existing Character Auction is UNTOUCHABLE: same 2 players, $20 fixed,
$1 lots, 10 lots, open names, 5-char teams. Mystery Auction is a SEPARATE
mode with its own engine (`src/lib/mystery-auction.ts`, NOT an edit to
`auction.ts`).

### Rules (exact, from spec)
- Players 2–8. Every player gets $20 virtual. Each team = 4 characters.
  Each character slot costs a MINIMUM of $5 (standard config) — so the
  minimum bid on any lot is $5, and a player who cannot afford $5 for a
  remaining slot is locked out of bidding for it.
- Pool: 4 × players + 4 spare lots (e.g. 2p → 12 lots, 8p → 36 lots), drawn
  from the Secret Theme pool (see below). Lots run one at a time; each lot
  runs 20s (base, speed multiplier applies); a bid in the last 5s extends
  by 5s (same anti-snipe rule as the existing auction — reuse the proven
  `auctionSecondsLeft`/`serverClockOffsetMs` shapes, do not re-derive).
- Lots are shown by CLUE, never by name/portrait (silhouette + "???" card).
  Clue modes (host picks one): Open Mode (real name shown — the only mode
  that names the character), Troll Mode (technically-true-but-misleading
  descriptions), Mixed Clues (per lot, one type chosen at random: stats /
  canon group / two traits / story clue).
- Clue derivation (all from real `data.ts` fields — document in code):
  - stats: "ATK n · SPD n · DUR n · Overall n.n" (real numbers).
  - canon group: from a curated `CLUE_GROUPS` map of well-established canon
    groups ONLY (e.g. Itachi → Akatsuki; Zoro → Straw Hat Pirates; Gojo →
    Tokyo Jujutsu High). Characters with no established group NEVER receive
    this clue type — Mixed Clues picks only from types available for that
    character. Never invent a group.
  - two traits: the character's first two `strengths[]` verbatim.
  - story clue: the character's `description` first sentence verbatim
    (it is a story fact, not a name reveal — names inside the description
    must be masked: replace the character's own name with "this character").
  - Troll Mode: true statements drawn from the character's `weaknesses[]`
    and lowest stat (e.g. "Vulnerable to sunlight", "Lowest stat: Speed 70"),
    framed to mislead. Every troll clue must be literally true of the
    character — prove in tests (troll clue generator is tested against the
    roster: no troll clue may assert a false stat).
- Bidding: a bid must be ≥ current high + $1 and ≥ $5 minimum, ≤ player's
  remaining budget, and the player must still need characters (wins < 4)
  AND must keep enough budget to fill remaining slots at $5 each
  (budget-protection rule: after this bid, remaining budget must be ≥ $5 ×
  remaining empty slots — a bid that would strand the player is rejected).
  Simultaneous bids: bids must strictly exceed the high, so equal bids can
  never both be valid; arrival order is the tie-break (row lock in the RPC
  makes it atomic) — same proven rule as the existing auction.
- Secret Theme: the pool is drawn from ONE hidden theme (a `THEMES` entry
  from `role-draft.ts` — Villains, Swordsmen, etc. — or a single universe).
  All lots share the theme. Each player may submit ONE theme guess per game
  (typed input, normalised: lowercase, trim, strip punctuation; matched
  against the theme title + defined aliases). A correct guess pays +$3
  immediately (usable in later lots). The theme is revealed to everyone at
  the end.
- Unsold lots: a lot with no bids goes unsold (same as existing auction).
  The auction ends when the pool is exhausted OR every player has 4
  characters. A player may finish with fewer than 4 (their team is what
  they won — stated honestly on the result screen).
- Result: simultaneous dramatic reveal of all characters, per player:
  characters, money spent, remaining budget, team strength, theme bonus
  (+$3 if guessed), winner. Team strength = Σ overall ratings of won
  characters (documented). Winner = highest team strength; tie → higher
  remaining budget; further tie → earliest final-lot win (documented).
- After the auction, teams may battle with the existing simulator (same as
  Character Auction) — reuse `simulateBattle` via the existing battle flow
  where it fits; if it does not fit cleanly, the result screen stands alone
  and the battle is deferred with an honest note (do NOT fake a battle).

### DB (migration 0025)
`mystery_auction_rooms` (code PK, host_id, clue_mode open/troll/mixed,
theme_id, status, seed) + `mystery_auction_lots` (room_code, lot_index,
character_id, clue_type, clue_text, status, ends_at, high_bidder_id,
high_bid_amount) + `mystery_auction_bids` (append-only) +
`mystery_auction_theme_guesses` (room_code, player_id, guess, correct,
UNIQUE (room_code, player_id) — one guess per player). RPCs:
`start_mystery_auction`, `place_mystery_bid` (all validations under row
lock, incl. $5-min + budget-protection + team-size), `close_mystery_lot`,
`guess_mystery_theme` (+$3, idempotent). RLS: lots/bids readable by members;
`character_id` on an OPEN lot must NOT be readable before the reveal —
enforce by storing the lot's character_id in a separate
`mystery_auction_secrets` table readable only via the close/reveal RPC
(same pattern as Imposter secrets), OR store lots with character_id hidden
behind a SECURITY DEFINER view. The worker picks one and documents it —
the invariant is: a client must not be able to read the hidden character
from the database or Realtime before the reveal.

## MODE 3 — BUILD A CHARACTER
### Rules (exact, from spec)
- Players 2–6. Starting budget $15. Four trait categories, in order:
  Strength, Speed, Intelligence, Durability. Each category offers FIVE
  choices priced $5, $4, $3, $2, $1. One choice per category. Total spend
  must never exceed $15 (a pick that would exceed the budget is rejected;
  the UI must also show remaining budget after every pick).
- Trait-option derivation (REAL roster data only, document in code):
  each option = a real character's real value in that category's dimension
  (Strength→attack, Speed→speed, Intelligence→intelligence,
  Durability→durability), labelled with the source character's name and
  value (e.g. "Ultra Strength — Saitama (ATK 100) — $5"). Price tiers by
  value percentile within the roster: $5 = top-decile value (≥95th pct),
  $4 = ≥80th, $3 = ≥60th, $2 = ≥40th, $1 = below 40th — computed from the
  real roster at runtime, never hardcoded per character. Each category
  offers 5 DISTINCT source characters (no repeats within a category). The
  same character MAY source options in different categories (documented).
- Ratings (computed from the 4 chosen values):
  - Overall power = weighted mean of the 4 chosen trait values using the
    rating weights renormalised over the 4 traits
    (attack .25, speed .15, durability .15, intelligence .10 → divide by
    .65), rounded to 1dp.
  - Synergy = `teamSynergy` from `rating.ts` over the 4 source characters'
    universes + ability lists (0–10 scale, reused, documented).
  - Weaknesses = the lowest chosen trait's named weakness: the source
    character's `weaknesses[0]` for that trait, shown verbatim.
  - Special ability compatibility = whether the 4 source characters share
    an ability keyword (from the `teamSynergy` keyword set) — shown as
    "Shared keywords: …" or "No shared ability keywords".
  - Final build score = min(100, overall power + synergy), rounded to 1dp.
- Scenarios (all 8, each a config, not a separate screen): Build Your Army,
  Take Out Your Best Friend, The Heist, Plan the Perfect Date, Break Out of
  Prison, Open a Ramen Shop, Kaiju Attack, The Road Trip. Each scenario
  defines: objective text; a restriction (e.g. "Budget $12, not $15",
  "No source character above 90 overall", "Must include a villain source",
  "Speed counts double in overall power"); a scoring tweak (one explicit
  multiplier or budget change, applied in the score function and tested).
  Restrictions are ENFORCED (an illegal pick is rejected), not decorative.
  The 8 scenario configs are a data table in the lib file with the rule
  attached to each — no scenario may be a reskin with identical rules.
- Flow: all players build SIMULTANEOUSLY (not turn-based) within a build
  timer (base 120s, speed multiplier; expiry = auto-complete with the
  cheapest remaining options — documented). Then the voting phase: all
  builds displayed side by side; each player votes for ONE best build;
  CANNOT vote for self; one vote per player; results shown; winner = most
  votes; tie → highest final build score; further tie → earliest build
  completion (documented). A player who did not finish building cannot vote
  and cannot win.
- Solo play: 1 player builds and sees the score breakdown (no voting —
  voting needs 2+ players; the UI says so honestly instead of faking votes).

### DB (migration 0026)
`build_character_rooms` (code PK, host_id, scenario_id, status, seed) +
`build_character_builds` (room_code, player_id, picks jsonb {strength,
speed, intelligence, durability: {source_id, value, price}}, spent,
overall, synergy, final_score, completed_at, UNIQUE (room_code, player_id))
+ `build_character_votes` (room_code, voter_id, choice_player_id,
UNIQUE (room_code, voter_id), CHECK voter != choice — no self-vote).
RPCs: `submit_build` (validates budget, one-per-category, scenario
restriction, recomputes scores server-side), `cast_build_vote`
(no-self-vote, one vote, voting open only after all builds complete).
RLS: builds hidden until the voting phase (a player reads only their own
build before then — same per-player secrecy pattern as Imposter).

## MODE 4 — ANIME IMPOSTER
### Rules (exact, from spec)
- Players 3–10. Host selects an anime (universe) or character pool (one
  universe, or All Anime). One secret character is drawn (seeded). ALL
  normal players receive the SAME secret character; ONE random player is
  the Imposter and receives ONLY the anime name (never the character).
- Rounds: host picks 1–5 rounds (default 3). Each round: new secret
  character + new random Imposter. Score = rounds won (group vs Imposter);
  final winner = most rounds won; tie → the side that won the LAST round
  (documented).
- Clue phase: in turn order (join order, snake not needed), each player
  submits ONE short written clue (max 140 chars, non-empty). All clues are
  revealed together. The Imposter's clue is theirs to invent — the game
  never writes clues for anyone.
- Discussion phase: timed (base 60s, speed multiplier), then the host (or
  any player after the timer) opens voting. In local pass-and-play the
  discussion happens out loud; the UI shows the timer + player list and a
  "Start vote" button — it does not fake a chat.
- Voting: each player votes for ONE suspected Imposter (cannot vote for
  self — consistent with the platform's no-self-vote rule, documented).
  Most votes = accused. Tie for most votes → the tied player who received
  the FIRST vote (earliest vote timestamp) is accused (documented tie rule).
- Resolution: if the accused IS the Imposter, the group wins the round —
  BUT the Imposter gets ONE final guess at the secret character (typed,
  autocomplete from the selected pool; one guess only). Correct guess =
  Imposter steals the round win. Wrong guess = group keeps the win. If the
  accused is NOT the Imposter, the Imposter wins the round immediately
  (no final guess).
- Private role cards: each player sees ONLY their own role card (normal =
  secret character with portrait + name; imposter = anime name only +
  "You are the Imposter").

### Secrecy design (the hard requirement — read carefully)
- Supabase mode: secrets live in `imposter_secrets` (session/room code,
  player_id, role 'player'|'imposter', character_id NULL for the imposter).
  RLS: `player_id = auth.uid()` is the ONLY readable row per player — a
  player can never SELECT another player's row, and the game session row
  itself carries NO secret columns. Role assignment happens in a SECURITY
  DEFINER RPC (`start_imposter_round`) that draws the secret + imposter
  with `pgcrypto` randomness (not client randomness) and inserts one secret
  row per player. The client reads its own role via a SECURITY DEFINER RPC
  `imposter_my_role(p_code)` (returns only the caller's row) — never via a
  direct table read, and NEVER via a Realtime broadcast (no secret may ever
  be broadcast on a shared channel; Realtime carries only phase changes and
  public clues/votes).
- Local mode: secrets live in memory + a localStorage key namespaced per
  player slot; the role card screen renders ONLY the current player's card
  (pass-and-play: each player views their card in turn, then hands the
  device on). The page must never render another player's secret — prove
  with an E2E check that the DOM contains no other player's character name
  on the role screen.
- Tests must include: two different players' role fetches return different
  views (imposter sees no character id; a normal player sees it); the
  shared game state object contains no secret fields (assert on the
  serialised public state).

### DB (migration 0027)
`imposter_rooms` (code PK, host_id, universe_id, rounds, status, seed) +
`imposter_rounds` (room_code, round_no, character_id, imposter_id, status,
clues jsonb, votes jsonb, result, UNIQUE (room_code, round_no)) +
`imposter_secrets` (room_code, round_no, player_id, role, character_id,
UNIQUE (room_code, round_no, player_id); RLS player_id = auth.uid()) +
RPCs: `start_imposter_round` (draws secret + imposter server-side),
`imposter_my_role`, `submit_imposter_clue`, `cast_imposter_vote`
(no self-vote, one vote per round), `imposter_final_guess`
(one guess, correct = steal). Votes/clues stored as jsonb on the round row
(they are public by design); secrets never in jsonb.

## VERIFICATION (per mode, before moving on)
1. Own rule-test file (`scripts/test-14g-<mode>.ts`, run with
   `npx tsx scripts/test-14g-<mode>.ts`): one `check()` per rule — budgets,
   caps, weights, multipliers, tie-breaks, vote rules, timer-expiry
   consequences, boss win/lose both directions, secrecy invariants. No test
   may assert a faked or random value as "expected".
2. `npm run test:logic` still 398/0 (run it; do not edit it).
3. `npm run lint` clean; `npx tsc --noEmit` clean.
4. `npm run build` local mode PASS + Supabase mode PASS (restore `.env.local`
   afterwards, no `.keep` files left, kill servers by PID before rebuilding).
5. Playwright E2E `scripts/e2e-14g-<mode>.mjs`: desktop 1440 + mobile 390,
   full playthrough with real data (create room → join → lobby → play →
   score/vote → result), 0 horizontal overflow, 0 console/page errors.
   For Imposter: include the DOM-secrecy check. For Mystery Auction: include
   a check that the hidden character id is absent from the page source/DOM
   before the reveal.
6. Screenshots + video under `docs/live-preview/14-games/<mode>/`.
7. Report back: files changed, rule-test counts, E2E counts, evidence, and
   any rule NOT implemented exactly + why (deferred with reason).

## STRICT REQUIREMENTS — Sumit approval (2026-12-09 12:15 IST: "Haan,
## approved. Ab implementation start karo.")
Implementation is APPROVED. These apply on top of everything above:
1. PIXEL-PERFECT, NOT SIMILAR: every one of the 6 reference panels — layout,
   typography, colour grading, gradients, glow effects, character placement,
   buttons, spacing, background — must match as accurately as technically
   possible. Do NOT simplify the reference layout or change it unnecessarily.
   Compare EVERY built screen side-by-side against its reference panel during
   verification and fix visual inconsistencies before reporting.
2. BRANDING: keep "SPYDEX DRAFTX" exactly as the reference shows (logo
   wordmark + SDX badge). (Sumit wrote "SPYDEX DRAFT" in one line — treated
   as shorthand; do NOT rename anything. DRAFTX everywhere.)
3. ARTWORK: original anime-style character portraits, high-quality and
   professionally designed. NO generic placeholder images. Use SPYDEX's
   existing original roster portraits where they fit; generate new original
   art via the media pipeline where a composition needs it (hero, lobby art,
   hidden-character card, mystery silhouette art). Never copy the reference's
   copyrighted characters.
4. MOTION: premium animations, hover effects, card reveal animations, smooth
   page transitions, interactive feedback on every interactive element.
5. DESIGN SYSTEM: one consistent design system across ALL 14 game modes —
   tokens in `src/lib/game-ui-tokens.ts` (colours, typography, cards,
   buttons, timers, panels, states). All 4 Phase 1 modes MUST use it. Later
   modes slot in — but build ONLY the Phase 1 four now.
6. GENUINELY FUNCTIONAL: lobby, room code, invite friends, ready status,
   live scoreboard, timer, bidding, character selection — all genuinely
   functional. Online players, leaderboard, game statistics from REAL backend
   data. Absolutely no fake data.
7. RESPONSIVE: fully responsive desktop, mobile, tablet. No overflow anywhere.
8. NO BREAKAGE: auth, database, XP, profiles, and all working features keep
   working. Full regression (logic suite + existing E2E suites stay green).
9. NO DUMMY BUTTONS: every button must do something real.
10. STATES: loading, empty, error, and disconnected states professionally
    designed for every screen — not blank screens or raw errors.
11. PERFORMANCE: fast, optimized, production-ready (image sizes, lazy
    loading, no unnecessary background work).
12. WORKFLOW: implement in the dev environment FIRST, then test actual
    multiplayer gameplay (real two-client flows — two pages in the SAME
    browser context for local mode, since localStorage is per-context;
    Supabase mode where feasible), responsiveness, and backend functionality
    — do not report a mode done until its live-flow test passes.
13. FINAL VERIFICATION PACKAGE (required before any deploy talk): (a) an
    actual screenshot of EVERY screen, (b) an implemented-features report,
    (c) a remaining-issues list — the coordinator writes these into
    `docs/14-games-phase1-report.md` plus the per-mode screenshot folders.
    NO deploy under any circumstances without Sumit's explicit approval
    afterwards.

## Integration pass (coordinator, after all 4 workers report)
- `/games` hub page + navigation wiring + create-page mode entries.
- Wire each mode's rule tests into `scripts/test-logic.ts` (imports +
  sections) so the full suite grows past 398.
- Full regression: logic suite, lint, tsc, both builds, all E2E suites
  (existing + 4 new), screenshots.
- Nothing is committed, pushed, deployed, or run live without Sumit's
  approval.

## UI — REFERENCE ANALYSIS (Sumit, 2026-12-09 11:53 IST: "ekdam aisa he ui
## karna", analyse the images inside the reference properly)
Reference collage: `~/workspace/user/media_library/image/684f5dc5-ad27-40ea-8692-7dfb692937db.jpg`
(6 panels). Match layout, components, colours, spacing per panel; ONLY the
artwork differs — SPYDEX's own original portraits in the same compositions
(the reference uses copyrighted Naruto/Kakashi/Itachi/Sasuke art — NEVER copy
those characters or the screenshot itself). Verify each built screen
side-by-side against its reference panel in E2E screenshots.

### OVERALL DESIGN LANGUAGE (all 6 panels)
- Near-black navy background (#0B0B1E-ish); dark glass panels (#151528 /
  #1A1A35) with thin glowing purple borders, radius ~12-16px.
- Primary buttons: purple gradient (#7C3AED → #A855F7) with glow.
- Gold (#F59E0B) for money / Host badges; green (#22C55E) for ready/online
  checks; red for Leave / Ultra selections.
- Bold white uppercase condensed-sans headlines; smaller grey-blue secondary text.
- Game screens share: back-arrow + title header left, "Round X / Y" + timer
  (clock icon) top-right, a right-side panel (Your Team / Players / Scoreboard).

### PANEL 1 — HOME (top-left) [games hub entry — coordinator integration pass]
Navbar: logo left (purple star mark + gradient SPYDEX DRAFTX wordmark), links
Home (active = purple pill) / Play Games / Multiplayer / Daily Challenge /
Leaderboard / Profile, settings gear + avatar right. Hero: huge bold "THE
ULTIMATE ANIME PARTY GAME", subtext "Play • Draft • Guess • Win", purple
gradient "Play Now ▶" button; right side large anime art (dark-haired
swordsman with purple lightning, character group behind, purple energy).
Below hero, two cards: "FEATURED GAME OF THE DAY — ROLE DRAFT — Build the
strongest anime team!" (character art left + Play Now button) and "ONLINE
PLAYERS — 24,582 — Online Now" with a line-chart sparkline. Then "ALL 14
GAME MODES" + "View All →": 2 rows x 6 tiles, each tile = small character-art
thumbnail + mode name below (Role Draft, Mystery Auction, Build a Character,
Perfect Anime Draft, Anime Imposter, Closest Without Going Over, Anime Guess
Who, Forehead, Keep 3 The Rest Hunt You, Anime Scale, Name Chain, Daily
Draft). NOTE: "24,582" is a fabricated number in the reference — SPYDEX must
show the REAL presence count or omit the number; never fake it. Keep SPYDEX's
6-char room codes (reference shows 5-char "Q7K3P" — do not switch to 5).

### PANEL 2 — MULTIPLAYER LOBBY (top-right) [ALL 4 Phase 1 modes]
Title "Multiplayer Lobby", subtitle "Get ready for an epic anime battle!",
"Copy Link" button top-right. Left column: "Room Code" card with BIG code +
copy icon + "Invite Friends" gradient button; below it "Game Settings" card —
icon rows: Game: Role Draft, Anime: Naruto, Mode: Fair, Rounds: 3, Speed:
Normal... Middle: "Players (4/8)" card — rows with avatar + name, gold "Host"
badge on the first, green check circles on the right; empty slots show "?"
avatar + "Waiting for player...". Right-side art: long-haired swordsman +
handwritten "Are you ready?" text. Bottom: "Leave Room" (dark red outline)
+ big purple gradient "Start Game ▶".

### PANEL 3 — ROLE DRAFT (middle-left) [Mode 1]
Header "Round 1 / 3" + timer "00:30". Left: "Select a role for this
character:" list — Ninjutsu, Taijutsu, Genjutsu, Chakra, Speed, Intelligence,
Durability, Overall Power, each with a small coloured icon. Centre: LARGE
character card with glowing purple border (hidden character, "???" below,
caption "Character is hidden until you draft!"). Right: "Your Team" panel
with 4 empty "+" slots. Background: dark blue/purple energy swirl.

### PANEL 4 — MYSTERY AUCTION (middle-right) [Mode 2]
Header "Round 1 / 4" + timer "00:45". Left: mystery silhouette art (black
"?" silhouette on orange/gold fiery background). Centre: "Clue:" card ("A
character who mastered the Sharingan..."), "Current Bid: $7" with gold coin
icon, bid stepper "− $8 +" with big amount, "Place Bid" gradient button.
Right: "Players" panel with avatar + name + remaining budget ($12/$15/$7/$9).

### PANEL 5 — BUILD A CHARACTER (bottom-left) [Mode 3]
Header "Budget: $15" (coin icon) + timer "01:20". "Choose a Strength
option:" — 5 option cards in a row: Ultra Strength $5 (RED, selected with
red glow, fist icon), Super Strength $4 (blue), Great Strength $3, Strong
Strength $2, Basic Strength $1 (mask icon); each card = icon top, name,
price. Below: "Next Category ▶" gradient button. Right: "Your Character"
panel — silhouette "???" + stat bars Power (red), Speed (orange),
Intelligence (green), Durability (blue).

### PANEL 6 — WHO AM I? (bottom-right) [Phase 2 mode — DESIGN LANGUAGE ONLY]
Header "Round 1 / 3" + timer "00:50". Left: portrait art. Centre: "Clue 1:"
card ("A legendary ninja from the Hidden Leaf Village..."), answer input
"Type your answer..." + purple "Submit" button (send icon). Right:
"Scoreboard" panel (avatar + name + points). Who Am I is NOT Phase 1 — use
this panel only for the shared design language (clue card, input+submit,
scoreboard panel), e.g. for Imposter's clue/vote screens.
