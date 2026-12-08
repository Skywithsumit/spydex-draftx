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
  Daily Draft, Collection, friend-play) + sound check by ear: PENDING —
  browser run to follow; results to be added here.
