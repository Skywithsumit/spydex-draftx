# SPYDEX DRAFTX — Live Test Log

Every live (production) test gets an entry here: date, what was tested, room
codes, browsers used, and PASS/FAIL. The repo previously held almost no
live-test evidence — this log fixes that (audit Phase 0, 2026-12-08).

Rules for entries: record the room code, the exact result, and any defect
found (with its status). Never claim a live test passed unless it ran against
https://spydex-draftx.vercel.app/ in a real browser. Do not use Sumit's own
account for tests without his say-so.

## 2026-12-07 — Live activation

- Live site deployed: https://spydex-draftx.vercel.app/ (Vercel, build Ready
  in 36 s). GitHub `Skywithsumit/spydex-draftx` (public, `main`).
- Supabase project `spydex-draftx` created (`wdmuueaqulukpvsgwcly`),
  region `ap-south-1` Mumbai, Free plan.
- Migrations `0001`/`0002`/`0003` + seed run live via SQL Editor. Email
  provider enabled; anonymous sign-ins enabled for guest friend play.
- Auth proven live: signup, confirmation email, profile auto-create, login,
  session persistence, logout with token revocation, password-reset request
  acceptance. Password-reset completion remains untested.

## 2026-12-08 — $20 Challenge + Auction (migrations 0008/0009 live 14:52–14:58 IST)

- **$20 Draft Challenge — PASS.** Room VCDT2Q: host team Beerus $9 + Goku
  Base $4 + Gon $2 + Natsu $3 + Denji $2 = $20; guest team Madara $9 +
  Frieza $5 + Naruto $2 + Megumi $2 + Karma $2 = $20. Battle: host won 4–3,
  MVP Madara Uchiha. Over-budget blocking and budget-completion logic proven.
  Battle: https://spydex-draftx.vercel.app/battle/c28240cf-daf7-4a0a-b08e-7ae7fa7594a9
- **Character Auction — PASS.** Room SB7EV3: 1 sold, 9 unsold; joiner won
  Tomura Shigaraki for $6 (same-lot sync, winner payment, unsold
  auto-advance, empty-team battle guard all proven). Room RSK4J9: 4 sold,
  6 unsold; host won Asuka Langley Soryu ($3) + Saitama ($8); joiner won
  Kenpachi Zaraki ($5) + Gon Freecss ($3). Both browsers saw the same lots
  in the same order; Realtime bid sync observed. Auction battle 2–2 tie,
  host won on team power, MVP Saitama.
  Battle: https://spydex-draftx.vercel.app/battle/498bbd1a-15bd-4461-89a3-71bd657ecb72
- **Friend play — PASS.** Room QVGRAR: guest created a public classic room,
  second guest joined by code across browsers, no error.

## 2026-12-08 — Deploy (migrations 0013/0014 live 19:34–19:39 IST)

- Migrations `0013` (Daily Draft) + `0014` (Sakura Haruno, Jiraiya) ran live:
  "Success. No rows returned." Verified: 83 characters, `daily_draft_attempts`
  + `submit_daily_attempt` exist.
- Commits `d548ac9` (Daily Draft), `f7a9382` (Settings), `bf66dbb`
  (homepage + Collection/Solo Role Draft merge) pushed `da834ae..bf66dbb`.
- Vercel deployment `dpl_C3tnBCjLDUdRVjw2RZtXtYujzbsB` (commit `bf66dbb`)
  reached READY. HTTP 200 on `/`, `/collection`, `/daily`,
  `/solo-role-draft`, `/settings`.

## 2026-12-08 19:45–19:49 IST — Live tests after deploy

- **Daily Draft #61 (Naruto) guest — PASS with defect.** 9-card deck
  (Kakashi, Naruto KCM, Sasuke Rinnegan, Sakura, Itachi, Naruto Base,
  Sasuke Base, Madara, Jiraiya). Guest skipped Sakura, picked Naruto KCM,
  Sasuke Rinnegan, Itachi, Madara, Jiraiya; Captain Madara, Vice Captain
  Sasuke Rinnegan. Result: Daily Rival won, score 750.1, loss, Rank #1.
  - **DEFECT (OPEN):** "View full battle" links to a synthetic battle URL
    (`/battle/battle-daily-2026-12-08-…`) → "Battle not found" (guest
    battles are not saved to Supabase). Fix + redeploy awaits Sumit's answer.
- **Collection — PASS.** Guest saw 0 of 83 unlocked; universe pills and
  locked grid loaded; Naruto tile modal opened (C · Common, "Win a game
  with them on your team to unlock").
- **Solo Role Draft — PASS.** Villains theme → Ready → 6 rounds → result
  TOTAL SCORE 835 with the full six-character team.
- **Friend play — PASS with minor observation.** Room PEDW8Q: host guest
  `Guest-0ec23362` + joiner guest `Guest-d850b7bb` (different
  browser/profile), room showed Players (2/2). Observation: live-status
  line still said "1 online" and the host chip lacked an online label
  (presence display lag; join itself passed).

## 2026-12-08 — Google sign-in

- Google Cloud project "SPYDEX DRAFTX", OAuth client enabled, Supabase
  Google provider ENABLED, consent screen published to Production. One
  end-to-end sign-in succeeded live (`sumitsaroj8017598500@gmail.com`
  reached the dashboard; display name SUMIT SAROJ).
- Callback PKCE double-exchange bug fixed (commit `90461c2`). **Full
  re-test after the fix is still pending Sumit.**

## 2026-12-08 — Phase 0 deploy (migrations live 21:31–21:47 IST, deploy 21:47–21:58 IST)

- Migrations `0015_avatar_storage` + `0016_role_draft_xp` ran live
  21:31–21:36 IST ("Success. No rows returned", verified: `avatars` bucket
  + 4 policies; `role_draft_attempts` 0 rows + `award_role_draft_xp`
  exists). Migration `0017_auction_fixed_20_start_1` initially FAILED
  (check constraint violated by 2 legacy rooms rows with
  `auction_balance = 30`); rows fixed 30 → 20, 0017 re-run 21:42–21:47 IST
  "Success. No rows returned", verified: constraint `= 20`,
  `place_auction_bid` `v_min := 1`, `start_auction` `v_balance := 20`,
  83 characters.
- Commits `795d628` (petals/branch), `1a9d269` (profile photo + XP),
  `3a4771b` (animated auction + $20 fixed/$1 start), `4b952ac` (Phase 0
  fixes + docs) pushed `bf66dbb..4b952ac`. NOTE: the Vercel GitHub webhook
  did not fire for this push — deployment
  `dpl_7MTgCr3N2at6wRAMsEcXizVvzdH4` (commit `4b952ac`) was created
  manually via the Vercel API and reached READY. Logo work
  (logo-emblem/logo-banner, `Logo.tsx`, favicon) was NOT committed — Sumit
  has not approved the new logo.
- HTTP 200 on `/`, `/daily`, `/collection`, `/solo-role-draft`,
  `/settings`. Live `/anime` now renders "22 universes" (stale "Fifteen
  universes" copy gone) — new code confirmed serving on production.
- Live interactive tests (photo upload, Solo Role Draft XP, auction $1/$20,
  Daily Draft, Collection, friend-play) + sound check by ear: results below
  (22:00–22:35 IST).

## 2026-12-08 22:00–22:35 IST — Phase 0 live tests (after deploy)

- Test account throughout: `TestDrafter1208`
  (`sumitsaroj8017598500+spydextest1208@gmail.com`, confirmed in Supabase
  via SQL because Gmail is not connected). No Sumit account was used.
  Extra test accounts created via the dashboard for a second player:
  `spydextest1208b@gmail.com`, `spydextest1208c@gmail.com`.
- **Test 1 — Photo upload: PASS, except the leaderboard leg.** Upload in
  Settings → ACCOUNT succeeded ("Profile photo updated.", stored in
  Supabase `avatars`). Photo appeared in navbar, dashboard welcome card
  and profile page. Removal PASS ("Photo removed — your colour avatar is
  showing again"). **Leaderboard leg NOT VERIFIED:** with 125 XP the user
  never appeared on the Global leaderboard (battle-based entries only),
  despite the page stating solo drafts add XP there. Side findings:
  `/profile` is a 404; `/profile/<username>` says "Player not found"
  (profiles resolve only by UUID); dashboard briefly shows 0 XP / Level 1
  on every load before real values arrive.
- **Test 2 — Solo Role Draft XP: PASS on XP, FAIL on the modal.** First
  draft +25 XP; Beat-the-Boss loss +25; Boss win +75 total (XP 50 → 125),
  Level 1 → Level 2. No level-up modal appeared on the solo path — but
  the modal DOES fire after auction battles (see Test 3), so the failure
  is specific to the solo-draft XP award path.
- **Test 3 — Auction: PASS IN FULL (room KZUJGN).** Fresh room
  https://spydex-draftx.vercel.app/room/KZUJGN (host TestDrafter1208 +
  guest `Guest-b373fd19`, exactly 2/2) started cleanly. Verified: fixed
  $20 balance with no balance picker; first lot Genos opened at $1; $1
  bid won Genos and paid $1 (balance $20 → $19); outbid flow verified
  (guest outbid $1 → $2 on Makima/Asuka; $1 below the $2 minimum
  rejected; late $3 on a closed lot rejected); team-full lock verified
  ("Your team is full"); 2 lots unsold (Portgas D. Ace, Dio Brando).
  Battle simulation: host team won 5–2, MVP Makima.
  Battle: https://spydex-draftx.vercel.app/battle/3ba00487-f263-4dc3-ac75-86849625ad91
  (guest's view: https://spydex-draftx.vercel.app/battle/a78561e9-e273-4038-a0f7-e312a94de0fb).
  - **DEFECT (OPEN, serious): the same battle appears TWICE in Battle
    History** (two identical rows, same timestamp) and the dashboard
    counts 2 battles / 2 wins, with XP jumping 125 → 325 (+200 from ONE
    simulation) — contradicting "recorded in Supabase and XP awarded
    server-side, exactly once".
  - **DEFECT (OPEN): first room ZA5GGE could never start** — auction
    rooms let more than 2 players join (went 2/2 → 3/2 → 4/2) while
    `start_auction` requires exactly 2 ("need-two-players").
  - **DEFECTS (OPEN, minor):** bid registration lag (page shows "No
    bids yet" for seconds after BID; easy to double-bid into the next
    lot — caused one accidental $1 win); stale "SOLD" toast lingers over
    the new lot's bid controls; signed-out room page shows no guest-join
    button (must go via /login "KEEP PLAYING AS A GUEST"); lot timer
    observed ~60 s per lot vs designed 20 s (needs checking).
- **Test 4 — Daily Draft: PASS with notes.** `/daily` loads; Daily Draft
  #61 (Naruto) shows a completed result for the test account (score
  750.1, "THE DAILY RIVAL WON") — identical to the earlier guest test's
  score, and the host could not confirm when/by whom it was played.
  **DEFECT (OPEN):** "TODAY'S LEADERBOARD — Loading board…" spinner
  stayed stuck across a reload.
- **Test 4 — Collection: PASS.** "5 of 83 characters, 6% collected" —
  the 5 auction-team characters unlocked. Solo-draft picks do not count
  toward the collection.
- **Friend-play join by code: PASS (22:37 IST).** Guest `Guest-b373fd19`
  created room BFRKMM (Anime Power Draft, 2 players); second guest
  `Guest-ea316861` joined by entering the code in /join — room showed
  Players (2/2), "Waiting for the host to start the draft…". Note: the
  joiner browser first held a duplicated guest identity (same as the
  host), which re-entered the room without adding a player; a fresh guest
  identity fixed it. Minor cosmetics: JOIN click has a few-second delay
  with no loading indicator; header shows guest chip + "Log in" link
  together; presence line still reads "1 online" with 2 players listed.
- **Sound check by ear: NOT VERIFIED.** Every listen attempt returned
  "The browser could not read this page's audio" — no agent browser
  could capture page audio. Settings "Sound effects" is ON and cues were
  triggered (bids, wins, battle) but not heard by a human.

## 2026-12-09 — Live-test defect fixes (LOCAL ONLY, not deployed, no live SQL)

Sumit said "Pehle live-test defects fix karo" (09:23 IST). All 12 defects
from the 22:00–22:37 IST live tests were fixed locally (uncommitted).
Nothing below has run live; the live site is still the Phase 0 deploy.

- **Defect 1 (double battle + double XP) — FIXED (server).** Root cause:
  `create_battle` inserted unconditionally; the room page shows RUN BATTLE
  SIMULATION to every player, so host + guest each created a battle (two
  different UUIDs, +200 XP). Fix: migration `0022_battle_dedup.sql` —
  partial unique index on `battles(room_code)`, `create_battle` returns
  the existing battle (`already_exists:true`) under a row lock,
  `record_battle_rounds`/`complete_battle` race-safe, XP awarded only
  when the result row is actually inserted. Client wiring: `runBattle`
  reuses the returned `battle_id` and treats
  `rounds-already-recorded` / `already-complete` as success.
- **Defect 2 (auction over-join 4/2) — FIXED (server).** Root cause: raw
  `room_players` insert, limit only in /join UI. Fix: migration
  `0021_join_room.sql` — new `join_room` RPC (row lock, `room-full` /
  `room-not-lobby` / `already_member` semantics, `auth.uid()` only) +
  trigger backstop on every insert path. Both /join and room-page join
  now call it. Direct INSERT policy deliberately NOT dropped yet:
  `createRoomInDb` still inserts the host directly (follow-up after
  wiring + live test).
- **Defect 3 (solo XP not on leaderboard) — FIXED (global tab).** Global
  tab now uses `fetchLeaderboard()` (`player_statistics` Top 100);
  TestDrafter1208: 325 XP (was 200 battle-derived). Weekly/monthly NOT
  fully fixed: RLS blocks client-side windowed solo XP; needs audit
  Phase 1.2 migration (new RPC) — UI now honestly says weekly/monthly
  are battle-XP-only.
- **Defect 4 (solo level-up modal) — FIXED.** Solo page trusted a
  re-read of XP after the award; a stale/null read hid the crossing.
  Fix: `after = max(afterFetch ?? before, before + xp)` (0016 adds
  exactly `p_xp`). Verified by mock-Supabase E2E that reproduces the
  live failure (failed 1/15 unfixed, 18/18 fixed) + local E2E 28/28.
- **Defect 5 (stuck Daily spinner) — FIXED.** Load effect depended on
  the `user` object identity (cleanup cancelled the load, ref guard
  skipped the re-run); throws rejected before the flag cleared. Fix:
  primitive effect deps, ref guard removed, `try/finally`, honest
  error + retry UI.
- **Defect 6 (profile by username) — FIXED.** New
  `fetchProfileByUsername()` (exact, then escaped case-insensitive
  `ilike`); `/profile` page added (redirects signed-in users to
  `/profile/<username>`). UUID lookup still works.
- **Defect 7 (bid lag) — FIXED.** Optimistic UI (bid merged into the
  lot's high bid + feed on click, keyed to the lot; rollback on
  rejection), separate `bidBusy` flag with "BIDDING…" label, auction
  poll 5 s → 2 s.
- **Defect 8 (stale SOLD toast) — FIXED.** Root cause: the toast's
  auto-dismiss timer was reset forever because the room page passed a
  new inline `onClose` every render (re-renders every 500 ms while a
  lot ticks). Fix: one stable dismiss callback + lot-index gate.
- **Defect 9 (no guest-join on room page) — FIXED.** Signed-out visitors
  now see "Play as Guest" in the lobby (same anonymous sign-in as
  /login), then `join_room`.
- **Defect 10 (lot timer ~60 s vs 20 s) — BUG, FIXED.** Design really is
  20 s (`AUCTION_LOT_SECONDS = 20`; `ends_at = now() + 20 s`). The
  ~60 s was the close path: the old one-shot close effect never
  re-fired after one failed close (clock-offset measured
  post-round-trip, underestimating by ~RTT). Fix: retry close every 2 s
  until the lot advances; clock offset measured at round-trip midpoint
  (`serverClockOffsetMs`). Seeded 8 s lots now advance in ~6–7 s.
- **Defect 11 (dashboard XP flash) — FIXED.** `sbStatsLoading` gate:
  skeleton bars + "Loading your XP…" instead of 0 XP / Level 1.
- **Defect 12 (join delay + presence "1 online") — FIXED.** Join buttons
  now show "Joining…" + disabled state. Presence now tracks from the
  `SUBSCRIBED` callback (re-tracks on re-subscribe), channel kept in a
  module map, re-track on tab-visible/online; displayed count is the
  union of presence-tracked users and the room's member list, so it
  cannot undercount the listed players. Verified "2 online" with
  Players (2/2).

Verification (combined tree, run by coordinator 2026-12-09): logic
tests **369/0**; lint clean; `tsc --noEmit` clean; Supabase-mode build
PASS; local-mode build PASS (scratch copy); migration validator **325
OK / 0 real failures** (validator's hardcoded list covers 0001–0017 +
seed only — 0021/0022 were checked by pg-mem DDL statements, and their
RPC bodies have NOT been executed anywhere: no PostgreSQL exists in
this sandbox). E2E per group: board 21/21 local + 5/5 Supabase-mode
(Node-verified; sandbox browser has no external network), solo 28/28
local + 18/18 mock-Supabase, room 44/44 local. Evidence:
`docs/live-preview/defect-fixes/` (board-*, solo-*, room-* PNGs);
scripts `e2e-defect-fixes-board.mjs`, `e2e-defect-fixes-solo.mjs`,
`e2e-defect-fixes-solo-supabase.mjs`, `e2e-defect-fixes-room.mjs`.

**STILL NEEDED (Sumit's approval, before any of this goes live):**
1. Live-data cleanup FIRST (0022's unique index fails while the
   duplicate KZUJGN rows exist): inspect, reverse the duplicate
   battle's XP (TestDrafter1208 325 → 225, guest −25), delete the
   guest battle `a78561e9-e273-4038-a0f7-e312a94de0fb` rows, verify —
   exact SQL is in the server agent's report; nothing executed.
   ZA5GGE: delete all but the earliest 2 members by `joined_at`.
2. Run migrations 0021 + 0022 live (in that order) + a real-Postgres
   check of the RPC bodies (extend validate-rpc-tests T13–T15/T23–T25).
3. Live 2-player auction re-test (join limit, no double record, bid
   immediacy, lot timing) + live solo level-up re-test + logged-in
   dashboard-load check + Supabase-mode browser re-check of the
   board/profile fixes (sandbox browser had no external network).
4. Deploy approval for the combined tree (defect fixes + overhaul +
   logo/buttons/clean-homepage-v2/sage background/cinematic battle)
   — still open; PLAY → /dashboard vs in-place homepage also still
   open. Sound check by ear still open.
