# SPYDEX DRAFTX — Anime Auction Rules Audit (Phase 0)

Date: 2026-12-10. Status: READ-ONLY audit, no code changed.
Spec: `docs/auction-complete-rules.md` (38 sections, Sumit 2026-12-10 02:45 IST).
Ground truths: reference video analysis (`docs/references/auction/video-analysis.md`,
67.3 s Roblox recording, lots 1–6 of 9 — verifies spec §4–§11 as actually played);
supplied demo (`docs/references/auction/` — local bot practice page, not production);
existing code at HEAD `5824c00`.

Auditors: backend/realtime, character-DB/power-scaling, demo-source (three read-only agents).
This file synthesizes their reports. File:line evidence is cited throughout.

---

## 0. Executive summary

The current Character Auction is a **materially different game** from the spec.
It is a 10-lot, $1-start, free-bid-amount, no-turns, no-Pass auction where no-bid
lots go unsold, teams are capped at 5, the winner is computed in the browser,
and a Draw is impossible end-to-end. The spec wants a 9-lot, $0-start,
strictly-alternating-turns, exactly-+$1, Pass-settles, $0-rule auction with
server-authoritative state and a Power Scaling result with Victory/Defeat/Draw.

What is already solid and must be preserved: $20 fixed budget, settlement-only
deduction, row-locked server bid validation (min/balance/team-full/already-highest/
lot-open), +5 s anti-snipe, server-stored 20 s deadline with clock-offset-corrected
display, no-duplicate pool, server-enforced join limits (0021), host-only start,
full auction-state restore on refresh, battle + XP exactly once per room (0022,
+100/+25), insufficient-budget warning text verbatim, YOU GOT!/SOLD celebrations.

Biggest gaps (one line each):
1. No turns / no opening-player alternation — the spec's core mechanic (§4–§6, §9) is absent.
2. No Pass at all (button, RPC, settlement) — and the $0 rule with it; no-bid lots go unsold.
3. Starting price $1, not $0; bids may jump by more than $1 (+$5/+$10 chips, free input).
4. 10 lots, fixed 5-team, no Draw, no dedicated Victory/Defeat/Draw screens, no rematch.
5. Pool is client-chosen and fully readable — upcoming characters are not hidden (§3, §19, §32).
6. Winner is computed in the browser and trusted by the server (§20, §32).
7. Timer expiry depends on a client being online; no grace period / forfeit (§9, §30).
8. No ready confirmations; no Steal/+5/items/modes/custom settings (§2, §12–§17, §27–§28).
9. No bid rate limiting / idempotency / version checks (§32).
10. Tests are local-mode, single-browser, bot-based; nothing exercises two authenticated
    Supabase sessions, $0, Pass, turns, reconnect, Draw, or rematch (§36).

## 1. Current auction — how it actually works (repo state)

Engine: `src/lib/auction.ts` (pure functions; local-mode mirror). Server: RPCs in
`supabase/migrations/0009_character_auction.sql`, tightened by `0017_auction_fixed_20_start_1.sql`.
Room flow: `src/app/room/[code]/page.tsx` (~1,495 lines). State: single
`auction_states` row per room (pool text[], lot_index, ends_at, high bidder/amount,
bids jsonb, balances jsonb, wins jsonb, unsold, history). Sync: Realtime
`postgres_changes` + 2 s poll fallback (`src/lib/realtime.ts`, `src/lib/supabase.ts`).

Approved design (header comment, `auction.ts`, updated 2026-12-08):
- 2 players, fixed $20 balance. No picker, no presets, no custom amount.
- Shuffled pool of **10** characters, one lot at a time. A player may win at most
  **5** (their team), then cannot bid any more.
- Starting bid **$1** (not the character's draft price). Later bids must beat the
  high bid by at least $1 (any amount ≥ min — not exactly +$1).
- Each lot 20 s. A bid inside the last 5 s extends the lot by 5 s (anti-snipe).
- Timer end → highest bidder wins, amount deducted, character joins team.
  **No bids → character goes unsold.** Next lot starts immediately.
- After all 10 lots, both teams battle with the existing simulator (`auctionTeams()`).

**Live-DB caveat:** `0017:4` is headed "LOCAL FILE ONLY — not run live yet", and
`docs/audit-next-update.md` says the live DB still enforces the old 0009 rules
($100 default balance, $10–$100 presets, starting bid = character draft price $2–$9)
until 0017 runs. Project records say 0017 ran live successfully on 2026-12-08
21:42–21:47 IST — the file header appears stale. **Verify live DB state before
relying on either claim.** Everything below describes the repo state.

## 2. Section-by-section verdict table (§1–§38)

| § | Verdict | Evidence (short form) |
|---|---|---|
| §1 Default config | Partial / conflicts | $20 ✓, 2 players ✓, 20 s ✓, +$1 min ✓ — but **10 lots not 9**, **starting price $1 not $0**, **fixed team size 5** vs "no fixed limit", no modes/settings (create-page `timerSec` ignored by auction; `start_auction` hardcodes 20 s) |
| §2 Starting process | Partial | Create/join/invite/QR ✓, host start ✓, $20 each ✓, one-at-a-time reveal ✓, compare + result ✓ — but **no ready confirmations**, **pool client-shuffled not server-selected**, **10 lots not 9**, **no Draw result** |
| §3 Auction rules | Partial / conflicts | One at a time ✓, same character both sides ✓ (shared DB row + Realtime/poll), no duplicates ✓ — but **$0 start ✗ ($1)**, **upcoming characters NOT hidden** (full `pool` in openly-readable `auction_states`, RLS `select using (true)`, `supabase.ts:323` `select("*")`); "active player status" n/a (no turns); card shows image/name/anime/timer/lot/price/high bidder ✓, aura ✓ (`page.tsx:571`); animated border — aura glow only, no per-state border change |
| §4 Bidding system | Conflicts (core) | No alternation ✗, no exactly-+$1 ✗ (any ≥ min; +$5/+$10 chips), no turn transfer ✗, simultaneous bidding effectively allowed ✗ (only self-outbid blocked); settlement-only deduction ✓, loser pays nothing ✓, highest bidder wins ✓, server validates every bid ✓, budget cap ✓ |
| §5 +$1 button | Missing as specified | No +$1 button — BID + numeric input + Min/+$5/+$10 chips (`page.tsx:1369–1375`); turn check ✗, active check ✓, cash check ✓, +$1 increment ✗, set high bidder ✓, turn transfer ✗, **timer reset to 20 s ✗** (only +5 s anti-snipe in last 5 s), instant update ✓ (Realtime + 2 s poll + optimistic bid); duplicate clicks blocked client-only (`bidBusy`), no server idempotency |
| §6 Pass button | Missing | No Pass button, no pass RPC, no server settlement-on-pass. `canPass` computed (`page.tsx:625`) but **never rendered**; `passedLotIndex` state is dead (setter never called with a lot index). Passing today = waiting out the 20 s timer |
| §7 $0 rule | Missing (direct conflict) | No-bid lot → `unsold`, nobody gets the character (`0009 close_auction_lot`; `auction.ts:183–185`); no $0 award, no "You bought it for $0!" message; $0-balance players cannot win further lots (min bid $1) |
| §8 Insufficient budget | Mostly complies | Server rejects over-budget bids ✓; BID disabled when min > balance ✓; **exact video warning text present** (`page.tsx:1429–1430`: "⚠ Not enough cash to raise — you can only pass.") — but its promise is false: there is no Pass to use. Negative balances prevented by construction ✓ (no DB CHECK constraint; relies on RPC logic) |
| §9 Decision timer | Partial / conflicts | 20 s ✓, server-stored `ends_at` ✓, refresh does not reset ✓, ≤5 s highlight ✓, expiry → lot closes ✓ (via client-driven close) — but **no reset after each bid** (only +5 s anti-snipe), **no opening-player alternation**, **no server-side expiry enforcement** (stalls if both clients offline); warning sound tick ✓ |
| §10 Player information | Partial | Balance, team count, team thumbnails/names/prices, spent, highest bid, min bid shown ✓ (both sides); **latest-bid/leading figures computed but never rendered** (`myLatestBid`/`oppLatestBid`, `page.tsx:615–616`); no turn/leading status (no turns); layout is stacked panels, not left/right player panels; 5-cap display ("Your team (n/5)") contradicts "no fixed team size" |
| §11 Purchase animation | Partial | YOU GOT! modal ✓ (`YouGotModal.tsx:80,91` "YOU GOT! … won for $X") and SOLD stamp ✓ (auto-dismiss 2,600 ms) with sounds, winner highlight, balance deduction at close ✓, team count updates ✓, next lot starts (immediately on close, not after a 2–3 s display — celebration overlays the already-advanced lot) — but **message wording differs from the video** ("won for $X" vs "You bought it for $X!"), and there is no 2–3 s result hold before the next reveal |
| §12 Steal | Missing (by design in Classic) | No Steal anywhere in auction code. Spec: disabled in Classic/Ranked by default; enabled only in Chaos/custom — which don't exist yet (§27/§28). Demo Steal: steals opponent's most recently drafted char only, confirm() dialog, no target choice, free, one-use, no animation; bot never steals |
| §13 +5 Draft Cash | Missing (by design in Classic) | No such ability. Spec: disabled in Classic/Ranked by default. Demo: one-use +$5, free, no animation; `bonus` field write-only; bot never uses it |
| §14–§17 Interactions | Missing (by design in Classic) | Flashbang/Tomato/Fat Seal/Filter do not exist in Character Auction. Demo: all four are hard-disabled ×0 buttons with no handlers, no cooldowns, no effects. Video: items show 0/9 the whole time, never used |
| §18 Character DB | Partial | 83 chars / 22 universes; id/name/universe/form/desc/6 stats/abilities/strengths/weaknesses/image/price present in code (`data.ts`) and mirrored in DB tables `characters`/`character_ratings`/`character_forms` (`0001`, `0014`). **Missing:** defense rating, hax rating, thumbnail, per-character power tier, rarity (both only runtime-derived from overall rating), team synergy attributes, character-specific animation/border. Version/transformation only via `form`. 7 spec universes absent (Boruto, Fate, Magi, Umineko, Re:Zero, Overlord, Mob Psycho 100). Extras not in spec list: Death Note, Fullmetal Alchemist, Pokémon, Evangelion, Assassination Classroom, Berserk, JoJo's |
| §19 Randomization | Partial + conflict | Random unique 10-char pool, hidden sequence stored server-side, same for both players ✅ — **but 10 lots vs spec 9; pool shuffled client-side** (server only validates length/distinctness/existence); **no balanced-tier mixing** (tier-weighted draws exist only in Role Draft) |
| §20 Power scaling | Conflict | Weights differ (Abilities 20% vs 25%, Experience 15% vs 0%, no Defense/Hax/Synergy in rating). Winner is **not** the weighted score — it is the seeded round simulator with ±12 variance, speed/counter/synergy bonuses and a comeback mechanic, and **no draw is possible** (round-points tie → higher total power wins; power tie → A). No team-size balancing; team power is a raw sum |
| §21 Alternative winner systems | Missing | Only simulator-based Power Scaling exists. No spectator voting, player voting, or host judging result method for auction. (A generic `votes` system exists but never decides a battle winner.) |
| §22 Final comparison | Partial | Panel shows usernames, teams, ratings, total power, avg rating, synergy/10, spent $X/$20, stat bars (`page.tsx:1449`). **Missing:** weighted team score, team abilities aggregate, explicit remaining cash, per-character purchase prices in the panel, winner/MVP on the same screen, cinematic transition |
| §23 Victory screen | Partial (UI in progress) | Generic battle-page winner panel only; no dedicated Victory screen with trophy/both teams/MVP/best value/XP/match 9/9. Presentation is owned by the parallel UI coordinator (gameplay + victory screens in the room page) |
| §24 Defeat screen | Missing | No dedicated Defeat screen; the same generic winner panel is shown to both players (loser sees the winner's victory, not their own Defeat screen) |
| §25 Draw screen | Missing | Draw impossible end-to-end (see §5 below); no Draw screen, no +50 XP path |
| §26 Rewards | Partial | Win +100 / loss +25 match spec; exactly-once ✅ (0022 dedup; local reuse check); match history recorded once ✅. **Missing:** draw +50 (draw impossible), abandoned 0 (no abandonment concept), win streaks, best streak, win rate, draws — none tracked in `player_statistics` or `PlayerStats` |
| §27 Modes | Missing | Only one Character Auction exists. None of Classic/Chaos/Speed/Mega/Legendary/Single/Custom/Ranked/Practice |
| §28 Custom settings | Missing / conflict | Everything fixed: $20, 10 lots, 20 s, all-anime pool, no abilities, simulator-only result. No host-configurable budget/lots/timer/pool/abilities/result method |
| §29 Real-time multiplayer | Partial | Single source of truth = `auction_states` row ✓; Realtime `postgres_changes` + presence + 2 s poll ✓; all listed fields sync (character, lot no., time, bid, high bidder, cash, teams, purchase results) — **except turn/active player and special abilities/interactions, which don't exist**; no fake players in Supabase mode (bots are local-mode only) |
| §30 Reconnect | Partial | Full state restore on refresh ✓ (lot, bid, budgets, teams, timer deadline, history); rejoin for existing members ✓ (`0021`) — but **no grace period, no timeout/forfeit/abandon rule** |
| §31 Rematch | Missing | Only a "Rematch — New Room" link to `/create` (`battle/[id]/page.tsx:350`); no in-room rematch, no accept flow, no automatic reset/fresh sequence within a room; fresh pool/budgets only incidentally via manual new-room creation; one-battle-per-room (`0022`) structurally blocks a second match in the same room |
| §32 Anti-cheat / security | Partial — material holes remain | Server-enforced: bid min/balance/team-full/already-highest/lot-open via row-locked RPCs ✓; join limits ✓ (`0021`); battle/XP dedup ✓ (`0022`); no direct table writes ✓ — but holes (see §4): pool client-chosen; full future pool readable; **battle winner/points/MVP computed client-side and trusted**; no turn enforcement; no bid rate limiting, idempotency keys, or version checks; lot closing client-driven; local mode fully client-trusted |
| §33 UI / theme | In progress (UI coordinator) | Default Sakura tokens match spec §33 exactly (demo `:root`: --bg #3b5541, --panel #344e3be8, --pink #f09cba, --pink-light #ffd0df, --cream #f6f0df, --green #4b9556, --red #ca5a78, --gold #f7d57d). Theme system (16 themes) is live; gameplay must bind to theme tokens, not hard-code |
| §34 Responsive | Partial (UI coordinator) | Desktop 3-column exists in demo CSS; mobile portrait/landscape behaviour is the UI coordinator's scope; existing E2E checks mobile overflow |
| §35 Complete game flow | Partial | Create → Invite → (no Ready) → Start → $20 → Reveal → Bid → Award → Deduct → Next → 9 lots ✗ (10) → Compare → Winner → Victory/Defeat/Draw ✗ (no Draw; no dedicated screens) → XP ✓ (win/loss only) → Rematch/Return ✗ (rematch is "new room" link only) |
| §36 Mandatory testing | Not met as specified | Both E2E suites are **local-mode only, single-browser, seeded localStorage rooms, bot opponent** — not two separate authenticated browser sessions against Supabase. `e2e-auction.mjs`: 28 checks; `e2e-animated-auction.mjs`: 31 checks. Covered: create-page locks, $20, $1 start, lot display, human $1 bid wins, bot bid + too-low rejection, balance $20→$19, history, auction-complete → battle, YOU GOT!/SOLD/outbid, sounds, overflow. **Not covered:** $0 rule, Pass, turn alternation, exact-+$1, timer-expiry pass, refresh/reconnect mid-auction, Draw, rematch, two-player Supabase sync, rate/idempotency, or any server RPC behaviour (no test hits `place_auction_bid`/`close_auction_lot`/`start_auction` against a real DB) |
| §37 Strict instructions | Standing rules apply | No existing functionality may break; no static placeholders or non-functional buttons; no destructive migrations without approval; do not deploy incomplete/untested changes |
| §38 Reference verification | Confirmed | Video verifies §4–§11 mechanics as played; lots 7–9, result screen, Steal/+5/items, timer expiry, reconnect, rematch NOT shown — use spec + victory image for those; special-ability/timeout/winner/XP/interaction rules are configurable defaults, not verified originals |

## 3. Video-verified behaviours (§4–§11 as actually played) — has vs lacks

Source: `docs/references/auction/video-analysis.md` (lots 1–6 of 9: Sinbad, Ichibe,
Chrollo, Featherine, Ichigo, Artoria). Lots 7–9 and the result screen are NOT in
the video — do not treat §20–§26 as video-verified.

| Video-verified behaviour | Current implementation |
|---|---|
| $20 starting budget; 9 lots; 20 s timer | $20 ✓; **10 lots ✗**; 20 s ✓ |
| Timer resets to 20 after every bid | **✗ — only +5 s anti-snipe inside last 5 s** |
| Bids increase by exactly +$1; turns alternate; only active player acts ("kinon_118 is deciding…" / "Price is $N — your call" / "Opening bid — your call") | **✗ — any amount ≥ min accepted; no turns; no status texts** |
| Settlement-only deduction (budget stays $20 while "leading $8") | **✓ — has** |
| $0 rule: opening pass, no bids → opponent gets it for $0 ("You bought it for $0", Chrollo) | **✗ — no-bid lot goes unsold** |
| Insufficient budget: exact red warning "Not enough cash to raise — you can only pass.", +$1 grey/disabled, Pass available | **Warning text ✓ verbatim** (`page.tsx:1429–1430`); BID disabled ✓; **Pass available ✗** (no Pass button); no +$1 button to grey out (BID + input instead) |
| Pass settles the lot; next lot auto-reveals | **✗ — no pass; lots end only on timer** |
| Purchase messages "You bought it for $X!" / "kinon_118 bought it for $X" | **✗ verbatim — "YOU GOT! … won for $X" and "SOLD / Character → Winner $X" stamp instead** |
| Drafted lists both sides: thumbnail + name + price, count, budget, latest bid ("bid $N" / "leading $N") | **Partial — thumbnails/names/prices/count/budget ✓; latest-bid figures computed but never rendered** (`page.tsx:615–616`) |
| Character card: image, name, anime, lot number, timer above card | **✓ — has** |
| Card border changes: gold at reveal, red/pink while opponent leads | **Partial — aura glow on portrait (`page.tsx:571`) + lot-pop animation; no gold-at-reveal / red-while-opponent-leads border state** |
| Gold starburst character-reveal animation | **Partial — lot reveal slides/fades in; no starburst** |
| "HA" laugh/taunt when opponent wins a lot | **✗ — no taunt effect** |
| Status texts "UP FOR AUCTION / NO BIDS", "Raising…" | **✗ — "No bids yet — the opening bid is $1." only; no "UP FOR AUCTION / NO BIDS" or "Raising…" text** |
| Items show 0/9, never used; Steal / +5 Cash visible, never used | **N/A — no Steal, +5 Cash, Flashbang, Tomato, Fat Seal, or Filter exists in Character Auction** (absence is a gap only for Chaos/custom modes, which also don't exist) |
| Chat badge 1→5 (Roblox chat exists) | **Correctly absent — SPYDEX has no chat; do not fake one** |

## 4. Anti-cheat holes (client trusted where the server should own it)

1. **Pool selection:** host client shuffles and submits the 10-character pool
   (`page.tsx:703`); server validates only length/distinctness/existence. Host can
   stack the pool and knows the full order in advance.
2. **Future lots readable:** `auction_states` RLS `select using (true)` +
   `select("*")` exposes `pool`, `balances`, `wins`, `history` to anyone with the
   room code, including anonymous callers.
3. **Match result computed in the browser:** `simulateBattle` runs client-side
   (`page.tsx:822`); `create_battle`/`complete_battle` accept the client's
   winner/points/MVP without re-simulation. XP (+100/+25) is exactly-once *per
   submitted result*, but the result itself is client-asserted.
4. **No turn enforcement:** any player can bid any time; the server has no turn
   state to enforce.
5. **Bid sizing:** any amount ≥ min is legal; +$5/+$10 chips and free input let a
   client jump the price, contrary to the exactly-+$1 rule.
6. **No bid rate limiting, idempotency keys, or version checks;** duplicate
   protection is a single-client `bidBusy` flag. A retried bid can place a second,
   unintended bid.
7. **Lot closing is client-driven:** if both clients go offline the auction stalls
   indefinitely; a client can withhold the close call (it cannot close early —
   the RPC rejects `lot-open`).
8. **Local mode is fully client-trusted** (rooms, auction state, balances in
   localStorage). By design for demo mode; local-mode results/XP must never be
   treated as authoritative.

## 5. The Draw problem — why it is a cross-cutting change, not a flag

- `SimResult.winner` is `"A" | "B"` only (`simulator.ts:12`); the tiebreak always
  picks a side (A on equal power). `BattleRecord.winner` (`store.ts:25`), DB
  `battle_results.winner CHECK (winner IN ('A','B'))`, and `complete_battle`
  (re-issued in 0022) all reject anything else.
- `simulateBattle` is shared by every battle path: room `runBattle` for all modes
  (draft, 1v1, team, budget, auction), character-page 1v1 preview, Daily Draft,
  Role Draft boss battle, Mystery Auction post-auction battle. Changing round math,
  variance, tie-breaking, or adding a Draw return changes outcomes everywhere.
- `overallRating`/`WEIGHTS` are shared: `priceOfStats` ($2–$9 draft prices),
  `ratingTier`, `rarityOf` (collection), `teamAverage`, Daily Draft decks, auction
  panel power sums. Changing weights to the §20 set (remove Experience, add
  Synergy) would re-price characters, re-tier rarities, and change every displayed
  rating/power value across draft, auction, daily, and collection.
- `computeStatsForBattles` (`store.ts`) credits WIN_XP/LOSS_XP per battle record;
  `player_statistics` has no draws column. A draw needs new accounting in both
  local derived stats and the Supabase `complete_battle` RPC, plus missions
  (win counting), leaderboard math, and battle-page UI.
- **Precedent for a safe path:** Mystery Auction (`0025`, `mystery-auction.ts`)
  already has a divergent winner rule (team-strength sum + budget tiebreak) that
  is independent of the simulator — an auction-specific result method can coexist
  without touching `simulator.ts`, but only as a **separate path**, never by editing
  the shared simulator.

## 6. Demo source — what is portable vs demo-only

Demo: `docs/references/auction/` — local single-player practice page vs a scripted
bot; plain HTML/CSS/JS; no server, no auth, no room/lobby, no persistence, no
network calls. README: "not-for-production", "do not deploy directly over production".

Portable (verified in demo + video): $20 budget, 9 lots, 20 s timer with
reset-on-bid and timeout-as-pass, +$1 alternating bids, settlement-only deduction,
$0 award on no-bid pass, insufficient-funds disable with the exact warning string,
3-column layout, `:root` theme tokens (§33 exact).

Demo-only / not portable: bot opponent (bids +$1 iff next price ≤ min(budget,
per-character cap); caps Goku 8, Gojo 5, Luffy 4, Featherine 7, Ichigo 5, Artoria 3,
Naruto 4, Jinwoo 4, Sinbad 6; deterministic, never steals/uses cash); Steal
(steals opponent's most recently drafted char only, confirm() dialog, no target
choice, free, one-use, no animation); +5 Draft Cash (one-use +$5, free, no
animation, `bonus` field write-only); four interaction items are hard-disabled ×0
buttons with no handlers; winner = plain power-sum (no §20 weights); MVP = highest
power on winner's team; Best Value = highest power/(price+1); no numeric XP
("XP Practice only"), no coins; Return to Lobby restarts a match + opens the guide;
chat is local-only ("LIVE CHAT" label, `• Local preview` tag); staged lot-4 preview
is an impossible game state (opponent drafted nobody in 3 completed lots);
"TOTAL SPENT" is roster value, not cash paid (diverges after a Steal);
README's "all assets inline" is false (separate files).

Demo inconsistencies (mockup vs code): mockup showed $5 remaining after 8+5+4
(code correctly shows $3); mockup showed 8 drafted cards for 9 lots (code preview
has 5+4=9, budgets reconcile exactly). Bot valuation incoherent: Featherine power
99 / cap $7 vs Goku power 98 / cap $8.

Assets (12 files): 9 copyrighted anime character portraits (8 tiny 49–116 px crops,
only Featherine 440×265 near-usable; Sinbad 49×43 effectively a thumbnail), generic
sakura garden crop (dead green centre, not full-bleed), logo + trophy reusable.
**Do not ship the character crops as production art** — spec §18 requires original
or appropriately licensed artwork; use SPYDEX's own roster portraits.

## 7. What already complies (preserve these)

$20 fixed budget; settlement-only deduction; server-side bid validation
(min/balance/team-full/already-highest/lot-open) under row lock; +5 s anti-snipe;
server-stored 20 s deadline with clock-offset-corrected display; no-duplicate pool;
2-player cap + server-enforced join limits (0021); host-only start; full
auction-state restore on refresh (no timer/money reset); battle + XP exactly once
per room (0022, +100/+25, no draw path); insufficient-budget warning text verbatim;
YOU GOT!/SOLD celebrations; E2E coverage of the happy path in local mode
(28 + 31 checks).

## 8. Conflicts with existing behaviour — decisions needed from Sumit (do not silently override)

1. **10 lots → 9 lots, team cap 5 → no cap, $1 start → $0 start.** This changes
   the live game for everyone and invalidates the existing E2E assertions
   ("Lot 1/10", team 1/5). The auction is Sumit-confirmed design (2026-12-08);
   the spec redefines it. Confirm before rebuilding the engine.
2. **Turn alternation + timer reset to 20 s after every bid** replaces the current
   free-bidding + anti-snipe-only model. This is a core engine redesign, and the
   anti-snipe rule then becomes redundant (timer resets on every bid anyway) —
   confirm whether anti-snipe stays, goes, or applies only to Pass/timeout.
3. **$0 rule / unsold → $0 award** changes lot outcomes: every lot now always
   awards a character (to someone), so there are no unsold lots and a $0-balance
   player keeps receiving characters. Confirm.
4. **Winner via §20 weighted score vs simulator.** Two options: (a) auction-only
   result path (separate from `simulateBattle`, like Mystery Auction) that
   computes the §20 score and can Draw; (b) keep the simulator for the battle
   presentation but decide the winner by the §20 score. Either way the simulator
   itself must not change. Needs Sumit's pick — and note the video never shows
   the result screen, so §20–§22 are spec-only, not video-verified.
5. **Draw end-to-end.** Adding Draw touches simulator types, DB CHECK,
   `complete_battle` XP logic, local derived stats, missions, leaderboard, battle
   UI. Alternatively, keep the simulator's tiebreak for the battle result and
   treat "Draw" as a display-only outcome when §20 scores tie (with +50 XP each
   via a separate award path). Needs a decision before implementation.
6. **Pool secrecy.** Hiding future lots requires either a secrets-table pattern
   (like 0025 Mystery Auction: no-policy table) or server-side sequence generation
   with per-lot reveal. Both are new server work; the current open `pool` column
   cannot be fixed by UI alone.
7. **Server-side lot expiry.** No pg_cron/job exists; closing is client-driven.
   Options: pg_cron job, or lazy close (any read/bid after deadline auto-closes
   server-side). Needs a decision (and a live-DB check: does the Supabase project
   have pg_cron available?).
8. **Modes (§27) and custom settings (§28).** Nine modes + host configuration is
   a large surface (room schema, create page, validation, matchmaking-adjacent
   rules). Phase order and scope need Sumit's pick — recommended: Classic first,
   then Speed (timer-only change), then Chaos (abilities), then the rest.
9. **Character DB expansion (§18).** 7 missing universes (Boruto, Fate, Magi,
   Umineko, Re:Zero, Overlord, Mob Psycho 100) need new characters with original
   portraits (all 83 existing portraits are original AI art — new ones need
   generation). New ratings (Defense, Hax, synergy attributes, thumbnails) need
   a data migration + rating work. Scope: how many new characters, and which
   universes first?
10. **Live DB state.** 0017's file header says "not run live yet" but project
    records say it ran live 2026-12-08. Verify live before any new migration is
    written against 0017's RPCs.

## 9. Phase plan (implementation order)

- **Phase 1 — Classic core compliance.** New turn-based auction engine (server
  RPCs + TS mirror): 9 lots, $0 start, exactly +$1, alternating turns with
  opening-player alternation, Pass RPC (settles immediately), $0 rule,
  settlement-only deduction, insufficient-budget disable + exact warning,
  timer reset to 20 s per bid + timeout-as-pass, purchase messages
  ("You bought it for $X!"), status texts, latest-bid/leading display, card
  border states, starburst reveal, "HA" taunt. Classic: NO abilities, NO
  interactions. Requires decisions 1–3 above before starting.
- **Phase 2 — Results.** Victory/Defeat/Draw screens with REAL data (both teams,
  prices, totals, remaining cash, team scores, MVP, best value if computable,
  XP +100/+25/+50 awarded EXACTLY ONCE, match history once, rematch = fresh
  match/session/sequence). Requires decisions 4–5. Presentation is the parallel
  UI coordinator's scope — rules/backend first, integrate with its UI last.
- **Phase 3 — Modes + custom settings.** Chaos (Steal + +5 Cash + interactions,
  one-use each, server-validated), Speed (5 s timer), Mega ($50/15 lots),
  Legendary (high-tier pool only), Single Anime, Custom (host-configured
  budget/lots/timer/pool/abilities/result method), Ranked (standard rules +
  anti-cheat), Practice (clearly-labelled bot, never ranked). Default stays
  $20 / 9 lots / 20 s. Requires decision 8.
- **Phase 4 — Character DB expansion + power scaling.** Missing ratings (Defense,
  Hax, synergy attributes, thumbnails) as configurable balancing values; §20
  weights as the auction's result method (separate path, simulator untouched);
  alternative result methods (spectator voting, player voting, host judging)
  with Power Scaling default. Requires decisions 6, 9.
- **Phase 5 — Hardening.** Reconnect grace period + forfeit rules, server-side
  lot expiry (decision 7), anti-cheat (§32: server validation, transactions,
  version checks, idempotency keys, rate limiting), two-browser verification
  per §36 (two authenticated sessions; current E2E is local-mode single-browser).

## 10. Deploy status

Deploy is APPROVED by Sumit (2026-12-10 02:49 IST: "Tum kam karo sab kuchh hone
ke baad deploy kar dena") — but only once everything is complete and verified,
as ONE combined deploy with the UI coordinator's presentation part, after the
combined tree is verified. Do NOT deploy on your own. If the rules work finishes
first, report completion and wait.
