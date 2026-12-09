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
