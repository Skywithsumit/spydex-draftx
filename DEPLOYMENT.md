# SPYDEX DRAFTX — Deployment Readiness Report (Phases 7–10)

## Live status — 2026-12-08 (Phase 0 addendum)

**Live site:** https://spydex-draftx.vercel.app/ — GitHub `Skywithsumit/spydex-draftx`
(`main`, pushes auto-deploy on Vercel). **Supabase project:** `spydex-draftx`
(`wdmuueaqulukpvsgwcly`), region `ap-south-1` (Mumbai), Free plan.

**What is live:** homepage redesign, Daily Draft (Season 1), Collection,
Solo Role Draft, Settings/themes, $20 Draft Challenge, Character Auction,
friend play (private rooms + codes), Google sign-in (provider enabled;
re-test after callback fix `90461c2` still pending Sumit). Apple sign-in is
still disabled (needs an Apple Developer account decision).

**Migrations live:** `0001`–`0014` (run 2026-12-07/08). `0015_avatar_storage`,
`0016_role_draft_xp`, `0017_auction_fixed_20_start_1` run live in Phase 0
(2026-12-08) — **the code in this tree must NOT deploy before 0017 runs**:
the live RPCs still enforce the OLD auction rules ($100 default, $10–$100
presets, starting bid = draft price $2–$9) until then. Roster: **83
characters / 22 universes**.

**Live tests:** proven live 2026-12-08 — friend play (rooms QVGRAR, PEDW8Q,
2/2 join by code), $20 Challenge (room VCDT2Q, both teams exactly $20),
auction (rooms SB7EV3, RSK4J9, Realtime bid sync), Daily Draft #61 (guest,
score 750.1). Full log: `docs/live-tests.md`.

**Known open defects (live):** (1) guest Daily Draft "View full battle"
links to a synthetic battle URL → "Battle not found" (guests' battles are
not saved); fix awaits Sumit's answer. (2) Presence counter lag — a 2/2
room showed "1 online" (join itself passed).

**Note on the rest of this file:** the sections below are the Phase 7–10
report dated 2026-12-06 (pre-live). Figures like "57 characters / 15
universes" and "no live test yet" are that snapshot and are superseded by
this addendum.

Date: 2026-12-06. Status: **READY WITH CAVEATS — local build only, Supabase code wired but NOT yet connected to a live project.**
**Do NOT deploy to production until Sumit approves.** Nothing has been pushed
to GitHub and no Vercel project has been created.

Phase 10 (2026-12-06) wired the real backend into the code: Supabase Auth
(signup/login/logout/password reset/session persistence), RPC calls for draft
picks/votes/battle creation/rounds/completion/close-voting, Realtime room +
battle + rooms-list subscriptions with presence and polling fallback, and
`profiles.is_admin` gating (demo admin switch removed in Supabase mode).
Migrations 0001–0003 + seed.sql were **executed and verified on a local
PostgreSQL 16** (throwaway DB, auth stub) — see `docs/migration-validation-local-pg16.txt`.
They have still NOT been executed against a live Supabase project: no
project, no credentials, no `.env.local` exist yet. Live two-browser
Realtime/Auth testing is still pending credentials.

## Verification (all run locally, verbatim outputs in `docs/`)

| Check | Result | Evidence |
|---|---|---|
| `npm run build` | ✅ PASS, exit 0 | `docs/phase10-build-output.txt` — Next.js 16.5.0, TypeScript clean, 18 routes |
| `npm run test:logic` | ✅ 76 passed, 0 failed (was 46; +30 Phase 10 checks) | `docs/phase10-test-output.txt` |
| `npm run lint` | ✅ 0 errors, 0 warnings | `docs/phase10-lint-output.txt` |
| E2E (headless Chromium, real prod build, local mode) | ✅ 19 passed, 0 failed | `docs/phase10-e2e-log.txt` — signup → login → create room → draft → battle → vote → leaderboard/history/profile/admin |
| Migrations on local PostgreSQL 16 | ✅ PASS — 0001+0002+0003+seed exit 0, first run AND re-run | `docs/migration-validation-local-pg16.txt` — 16 tables, RLS on all 16, 29 policies, 8 functions, 57 characters / 15 universes seeded, Goku UI overall 95.3 |
| RPC functional tests on local PostgreSQL 16 | ✅ 26 checks (T1–T26) all as expected | `docs/migration-validation-local-pg16.txt` + `scripts/validate-rpc-tests.sql` — turn order, duplicates, snake reversal, team-full, not-a-member, self-vote, duplicate vote, votes-closed, idempotent complete_battle (XP once), is_admin trigger block |
| RLS tests on local PostgreSQL 16 | ✅ Direct writes denied by RLS; RPC works as `authenticated` | `docs/migration-validation-local-pg16.txt` + `scripts/validate-rls-tests.sql` — draft_picks/votes/player_statistics direct inserts denied even with insert privilege; profile is_admin insert denied; own-profile update allowed |
| pg-mem migration validation (secondary check) | ✅ 0 real failures (157 OK, 153 pg-mem limitations) | `docs/migration-validation-pgmem.txt` — pg-mem cannot run RLS/PL-pgSQL/triggers/generated columns; local PG16 run is authoritative |
| Screenshots (desktop 1280px + mobile 375px) | ✅ 12 shots, all HTTP 200, 0px horizontal overflow, 0 console/page errors | `docs/screenshots/`, `docs/screenshot-log.txt` (Phases 7–9; UI unchanged in Phase 10 except mode banners) |
| Production server smoke test | ✅ HTTP 200 on `/`, `/characters`, `/leaderboard` (and all 12 screenshot routes) | `docs/screenshot-log.txt` |

Route table (from `npm run build`): `/`, `/admin`, `/anime`, `/characters`,
`/create`, `/dashboard`, `/history`, `/how-to-play`, `/join`, `/leaderboard`,
`/login`, `/settings`, `/signup` (static); `/battle/[id]`, `/character/[id]`,
`/profile/[id]`, `/results/[id]`, `/room/[code]` (dynamic).

## 1. Completed features

- **Phase 10 — Supabase Auth wired:** `src/lib/auth.ts` (`useAuth`) + `src/lib/supabase.ts` (signUp/signIn/signOut/resetPassword/getSession, profile fetch/ensure/update). In Supabase mode login/signup use Supabase Auth (passwords hashed server-side, never in localStorage), sessions persist via supabase-js + `onAuthStateChange`, password reset sends a real reset email, and the `handle_new_user` trigger (migration 0003) auto-creates `profiles` on signup. Local mode is unchanged and clearly labelled with a demo-only plaintext-password warning.
- **Phase 10 — RPCs wired:** draft picks → `make_draft_pick`, votes → `cast_vote`, close voting → `close_voting` (new, migration 0003), battle creation → `create_battle`, round log → `record_battle_rounds` (new, migration 0003), completion/XP → `complete_battle`. All RPC calls are validated client-side first (pure validators in `src/lib/mode.ts`, unit-tested) and enforced server-side by the RPC/RLS. Room/battle/results pages call the RPCs in Supabase mode and fall back to the local pure functions in local mode.
- **Phase 10 — Realtime wired:** `src/lib/realtime.ts` — room channels (`postgres_changes` on rooms/room_players/draft_picks + presence), battle channels (battles/results/votes), public-rooms list channel. Every subscription has a polling fallback (5–15 s) if Realtime is unavailable. Presence shows who is online in a room.
- **Phase 10 — Permissions server-side:** admin gating reads `profiles.is_admin` from the DB in Supabase mode (demo admin switch removed there; it stays local-mode-only, labelled). Draft/vote/XP/admin enforcement is RPC + RLS; the app never trusts client state in Supabase mode.
- **Phase 10 — Mode safety:** `src/lib/mode.ts` — Supabase mode activates ONLY for real-looking env values; copying `.env.example` verbatim (placeholders) stays in local mode. Navbar shows a "● Live" / "Local demo" pill.
- **Phase 10 — Migrations validated on real PostgreSQL 16:** see §3. New migration `0003_phase10.sql` (`close_voting`, `record_battle_rounds`, `handle_new_user` trigger, rooms index, **API-role grants** — see S16). `npm run seed:sql` generates idempotent `supabase/seed.sql` (15 universes, 57 characters, 186 inserts). Reproducible validation: `npm run validate:migrations` (pg-mem, secondary) and `bash scripts/validate-local-postgres.sh` (real PG16, authoritative).
- **Phase 10 bug found by E2E:** the Create page redirected logged-in local users to /login before hydration (it checked `!user` while `useBrowserValue` was still null). Fixed to check `getSession()` directly in local mode; E2E now passes 19/19 again.
- **Voting (Phase 7):** best team / best strategy / best pick. Rules enforced in
  `src/lib/store.ts` (`validateVote`/`castVote`, unit-tested) and mirrored in
  the Supabase `cast_vote` RPC: no self-vote, one vote per category per user
  per battle, no duplicates, results hidden until voting closes, votes kept
  separate from the simulator winner. Closing voting is restricted to a
  logged-in participant.
- **Leaderboard (Phase 7):** global / weekly / monthly / per-universe, all
  computed from stored battle records via `computeStatsForBattles` (win 100 XP,
  loss 25 XP). Fixed in Phase 7: usernames previously came from team names
  (wrong for multi-player teams); ties are now deterministic (XP → wins →
  battles → name); the per-universe board previously ignored the time tab —
  now both filters combine. Empty states handled; 0-battle users included.
- **Achievements (Phase 7):** all 7 (First Draft, Anime Explorer, Team
  Strategist, Battle Champion, Perfect Draft, Multiverse Master, Character
  Collector). Derived from stored records on every render, so double-award is
  impossible; XP is non-purchasable and computed only from battles. Unit tests
  cover each condition plus the no-battles case.
- **Dashboard (Phase 7):** username/avatar, battles/wins/losses/XP/win%,
  favourite anime + favourite characters (new — previously missing), recent
  battles, achievements, activity history (new — previously missing), working
  Create/Join shortcuts.
- **Admin (Phase 8):** add/edit/delete characters, add/delete universes,
  duplicate-name validation, Zod rating validation (0–100), view users/battles/
  platform stats. All admin actions persist to localStorage and visibly confirm
  or show an error — no silent failures.
- **Simulator audit (Phase 9):** two real bugs fixed — (a) the ability-counter
  bonus was **inverted** (a countered attacker was rewarded); (b) bonuses were
  applied at double strength (full bonus to A *and* subtracted from B), so the
  documented ±12 variance was actually ±24. Bonuses are now a true
  differential (halved per side). Empty teams now throw instead of crashing.
  Verified: deterministic for the same seed; underdog won 8/40 close matchups;
  huge rating gaps still usually decide it; a barrier holder beats an
  energy attacker more often than not (counter test).
- **Draft/multiplayer audit (Phase 9):** snake order, only-active-player picks,
  duplicate rejection, pause/resume, invalid-character rejection — all covered
  by unit tests. **Timer bug fixed:** the turn timer previously never fired
  (countdown interval was recreated by the 1.5s room poll, so it ticked at
  ~⅔ real time and the initial value was 0, causing an instant spurious
  auto-pick); it now counts in real seconds and auto-picks the highest-rated
  available character on expiry. **Hooks bugs fixed:** the Results page called
  `useState` after an early return (React rules-of-hooks violation — it would
  crash when a battle loaded) and the Room page called `useMemo` after an
  early return; both are fixed.
- **Hydration (Phase 9):** the first screenshot run exposed React error #418
  (hydration mismatch) on every page — lazy `useState` initializers read
  localStorage during hydration. Fixed properly with a `useBrowserValue`
  hook (`useSyncExternalStore`, server snapshot = empty fallback) in
  `src/lib/store.ts`; the second screenshot run shows **zero** console/page
  errors on all 12 pages.
- **Lint:** baseline was 19 errors / 7 warnings; now **0 errors, 0 warnings**.
  One genuine TypeScript error found by the build after the lint fixes
  (room page `getRoom()` returning `undefined`) was fixed.
- **Performance/cleanup:** production static assets 1.2 MB total
  (~1 MB JS chunks across all routes, code-split per route); no images to
  optimise (gradient/initial avatars only); unused default Next.js SVGs removed.

## 2. Features requiring Supabase credentials

Everything below is **not live** and cannot be made live without a Supabase
project + the two env vars. The UI says so wherever it matters. **Phase 10
wired the code for all of these — the code paths exist and are unit-tested
where testable without a DB — but none of it has run against a real Supabase
project yet.**

- Supabase Auth: email signup/login backed by `auth.users`, password reset,
  session persistence across devices, profile pictures. (Code wired in Phase
  10; live test pending credentials.)
- Cross-device realtime multiplayer: rooms, draft turns, picks, presence and
  battle results via Supabase Realtime. Local mode is single-browser; friends
  on other devices cannot see local rooms. (Code wired in Phase 10, with
  polling fallback; live two-browser test pending credentials.)
- Server-enforced draft/vote/battle: the RPCs in the migrations
  (`make_draft_pick`, `cast_vote`, `complete_battle`, `create_battle`,
  `close_voting`, `record_battle_rounds`) only run against a live database.
  (Code wired in Phase 10; RPC *logic* verified on local PostgreSQL 16 —
  see §3 — but not yet against Supabase's hosted Postgres + Auth.)
- Admin roles: `profiles.is_admin` gating (local admin is a demo switch).
  (Code wired in Phase 10.)
- Password hashing: local accounts store passwords in **plaintext in
  localStorage** (see § Security, item S1). This must never be used beyond a
  local demo; Supabase Auth replaces it entirely in Supabase mode.

## 3. Database migrations required

Run in order in the Supabase SQL editor (or `supabase db push`):

1. `supabase/migrations/0001_initial_schema.sql` — 16 tables, PKs/FKs/unique
   constraints/indexes, RLS enabled on every table, seed achievements, RPCs
   `make_draft_pick` / `cast_vote` / `complete_battle`.
2. `supabase/migrations/0002_security_hardening.sql` — Phase 8 fixes (see §5):
   turn-order enforcement in `make_draft_pick`, idempotent
   `complete_battle`, `votes_closed` column + closed-vote rejection,
   `is_admin` escalation protection (insert check + trigger), admin write
   policy for achievements, host room-delete policy, `create_battle` RPC,
   extra indexes.
3. `supabase/migrations/0003_phase10.sql` — **new in Phase 10**: `close_voting`
   RPC (participant-only, idempotent), `record_battle_rounds` RPC
   (participant-only, once per battle), `handle_new_user` trigger
   (auto-creates `profiles` on Auth signup), rooms index, and **grants for
   the `anon`/`authenticated` API roles** (see S16).
4. `supabase/seed.sql` — generated by `npm run seed:sql` from `src/lib/data.ts`
   (15 universes, 57 characters, ratings, forms; idempotent, safe to re-run).

**Validation status (Phase 10):** all four files were executed on a local
PostgreSQL 16.15 throwaway database (auth schema stubbed as Supabase
provides it), first run AND re-run, all exit 0 — see
`docs/migration-validation-local-pg16.txt` (reproducible via
`bash scripts/validate-local-postgres.sh`). Schema checks: 16 tables, RLS on
all 16, 29 policies, 8 functions, 57 characters / 15 universes, Goku UI
overall 95.3 (generated column correct). RPC tests T1–T26 and RLS tests
R1–R7/R2b–R4b all behaved as specified. **They have NOT been executed
against a live Supabase project yet** — run them in the Supabase SQL editor
and confirm zero errors before deploying; if a statement fails, fix it
there and back-port it to the file.

## 4. Missing environment variables

Only two, both in `.env.local` (local) and in Vercel → Project Settings →
Environment Variables (production). Values in `.env.example` are
**placeholders only — not real credentials**:

| Variable | Where | Value |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `.env.local` + Vercel | `https://your-project.supabase.co` (from Supabase project settings → API) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `.env.local` + Vercel | `your-anon-key` (Supabase project settings → API → anon/public key) |

**Never** add a service-role key to this repo, `.env.local`, or Vercel for
this frontend — the anon key is the only key the app uses. `.env.local`
does not exist in this repo and is gitignored (`.env*`).

## 5. Security issues found in the Phase 8 audit

| # | Issue | Severity | Fixed in Phases 7–9? |
|---|---|---|---|
| S1 | **Plaintext passwords in localStorage** (local auth stores `password` as typed). Anyone with browser access can read them; they are also synced nowhere. | High (local-only) | NOT fixable locally — **requires Supabase Auth**. Documented in README + this report. Do not use local accounts with real passwords. |
| S2 | **`is_admin` self-escalation**: 0001 let any user insert/update their profile with `is_admin=true`. | High | ✅ FIXED in 0002: insert policy requires `is_admin = false`; trigger `prevent_is_admin_escalation` blocks changes by non-admins (service role / dashboard SQL still allowed so the first admin can be promoted). |
| S3 | **`make_draft_pick` did not enforce turn order** (0001 comment admitted it); a client could pick out of turn. | High | ✅ FIXED in 0002: snake order computed from `room_players` join order + pick count, under a row lock; also checks room membership and character existence. |
| S4 | **`complete_battle` paid XP on every call** — replaying it farmed XP. | High | ✅ FIXED in 0002: guard on existing `battle_results` / `status='complete'`; validates winner/points/MVP; teams checked before inserting. |
| S5 | **No `votes_closed` state in SQL** — votes could be cast after closing. | Medium | ✅ FIXED in 0002: `battles.votes_closed` column; `cast_vote` rejects closed battles. Local `closeVoting` is participant-only. |
| S6 | **No server path to create a battle** (no insert policy, no RPC). | Medium | ✅ FIXED in 0002: `create_battle` RPC validates membership, mode, non-empty teams and character existence. |
| S7 | **Achievements had no write policy; `user_achievements` had no insert path** (awards impossible via API). | Low | ✅ FIXED in 0002: admin write policy for `achievements`, admin insert for `user_achievements`. |
| S8 | **Local admin is a demo switch** — anyone can click "Enable local admin". | Medium (local-only) | NOT fixable locally — by design; labelled "demo only" in the UI and README. Real gating is `profiles.is_admin` + RLS (0001/0002). |
| S9 | **Client-trusted game state in local mode** — draft picks, votes and battle results live in localStorage and can be edited by the browser owner. | Medium (local-only) | NOT fixable locally — by design; production enforcement is the RPCs + RLS. Local mode must never be presented as secure multiplayer. |
| S10 | **No secret exposure found**: grep confirmed no service-role key, no `.env.local` committed, `.env*` gitignored; `supabase.ts` uses only the anon key. | — | ✅ Verified, no action needed. |
| S11 | **Simulator counter bonus inverted + double-strength bonuses** (see §1). | Medium (game fairness) | ✅ FIXED in `src/lib/simulator.ts`, covered by unit tests. |
| S12 | **Results page hooks-order violation + Room page conditional `useMemo`** (would crash / misbehave at runtime). | High | ✅ FIXED; verified by lint (0 errors) + E2E. |
| S13 | **Voting close was open to anyone** (including logged-out visitors). | Medium | ✅ FIXED: `closeVoting` requires a logged-in participant (local); SQL side will use `votes_closed` + RLS. |
| S14 | **Leaderboard usernames came from team names** (multi-player teams all shared one name). | Low | ✅ FIXED: resolved from registered users first (`playerName`). |
| S15 | **Turn timer never fired in real time** (interval recreated by the room poll). | Medium | ✅ FIXED: countdown keyed to a stable turn key; auto-pick on expiry. |
| S16 | **Missing API-role grants (found in Phase 10):** the migrations had RLS policies but no `GRANT`s to the `anon`/`authenticated` roles, so on a fresh Supabase project the API roles would get "permission denied for table" before RLS was even evaluated — reads and RPC-adjacent writes would fail. | High | ✅ FIXED in 0003: `grant usage/select` on schema + tables, insert/update/delete on rooms/room_players/profiles, sequence usage, `execute` on functions, to `anon`/`authenticated`. Verified on local PG16: with grants, direct writes to draft_picks/votes/player_statistics are denied by **RLS policy violations** (not privilege errors), while the RPCs succeed as `authenticated`. |
| S17 | **Phase 10 — local-mode plaintext passwords remain** in local mode (S1) and the local admin demo switch remains (S8) — both by design, only in local mode. In Supabase mode both are gone: passwords go only to Supabase Auth, admin comes only from `profiles.is_admin`. | High (local-only) | ✅ FIXED in Supabase mode; local mode unchanged by design, with prominent demo-only warnings added to login/signup. |

RLS status after 0001+0002+0003 (verified on real PostgreSQL 16 in Phase 10,
not just hand-reviewed): RLS enabled on all 16 tables (29 policies). Direct writes to
`draft_picks`, `battles`, `battle_teams`, `battle_results`, `battle_rounds`,
`votes` and `player_statistics` are denied by default (no insert/update/
delete policies) — the RPCs are the only write path, proven by RLS tests
R2b–R4b (direct inserts denied even with insert privilege granted).
Profiles are readable by all, editable only by their owner (with the S2 backstop). Reference data
(universes/characters/forms/ratings/achievements) is public-read, admin-write.

## 6. Exact Supabase setup steps

1. Create a project at https://supabase.com (free tier works). Note the
   project URL and anon key from **Project Settings → API**.
2. In the Supabase dashboard, open the **SQL Editor** and run
   `supabase/migrations/0001_initial_schema.sql` in full. Confirm it
   completes with no errors.
3. In the same SQL Editor, run
   `supabase/migrations/0002_security_hardening.sql`. Confirm no errors.
4. In the same SQL Editor, run
   `supabase/migrations/0003_phase10.sql`. Confirm no errors.
5. In the same SQL Editor, run `supabase/seed.sql` (regenerate first with
   `npm run seed:sql` if the character data changed). Confirm 15 universes
   and 57 characters are present.
6. Copy `.env.example` to `.env.local` and set the two variables in §4 with
   your real project values. Restart `npm run dev`.
7. In **Authentication → Providers**, enable Email. Password reset and
   email confirmation then work through Supabase Auth (already wired in the
   login/signup pages — Phase 10).
8. Promote the first admin: in the SQL Editor run
   `update public.profiles set is_admin = true where username = '<you>';`
   (service-role/SQL path — the S2 trigger allows it when `auth.uid()` is null).
9. Verify in the dashboard: Table Editor shows the 16 tables; Authentication
   shows your user; the Settings page in the app shows "Supabase: Configured"
   and the navbar shows "● Live". Then test with two browsers: sign up as
   two users, create a room in one, join by code in the other, draft (turns
   must alternate server-side), battle, vote — see §7 U7.

## 7. Unfinished features (stated plainly)

- **U1 — Supabase Auth wired in code, NOT tested live.** Login/signup/logout/
  password reset/session persistence call Supabase Auth when env vars are
  set (Phase 10). No live test yet — needs credentials + a real project.
- **U2 — Password reset wired in code, NOT tested live.** The login page has
  a working "Forgot password?" flow via `resetPasswordForEmail` (Phase 10);
  the email itself must be verified against a real project.
- **U3 — Realtime wired in code, NOT tested live.** Room/battle/rooms-list
  subscriptions + presence exist (Phase 10) with polling fallback, but no
  live Realtime traffic has been observed — needs a real project.
- **U4 — RPCs wired in code, logic verified on local PostgreSQL 16, NOT
  tested live.** `make_draft_pick`, `cast_vote`, `complete_battle`,
  `create_battle`, `close_voting`, `record_battle_rounds` are called from
  the UI in Supabase mode (Phase 10); their bodies passed 26 functional
  tests on local PG16 but not yet on Supabase's hosted Postgres.
- **U5 — Migrations executed on local PostgreSQL 16, NOT on live Supabase.**
  (Phase 10 validation; see §3.)
- **U6 — No GitHub repo, no Vercel project, no production deployment.**
  Deliberately not done — awaiting Sumit's approval.
- **U7 — Two-browser concurrent-play test NOT done.** Impossible without a
  live Supabase project. The SQL turn-order + row lock is proven on local
  PG16 (RPC tests T3–T12) but cross-browser Realtime sync is unproven until
  §6 step 9 is run.
- **U8 — No automated tests for the SQL *against Supabase*.** Local PG16
  tests exist now (`scripts/validate-rpc-tests.sql`,
  `scripts/validate-rls-tests.sql`, `bash scripts/validate-local-postgres.sh`).
- **U9 — No rate limiting, no CAPTCHA, no abuse controls** beyond RLS +
  Zod validation. A production launch should add Supabase rate limits and
  consider abuse controls on room creation/voting.
- **U10 — Accessibility is basic** (semantic HTML, labels on most inputs,
  but no full keyboard/ARIA audit was done).
- **U11 — DB character abilities/strengths/weaknesses lists are not stored.**
  The DB schema has no column for them; `fetchDbCharacters` returns empty
  lists (ratings carry the power). Seed characters shown from `src/lib/data.ts`
  keep their full lists. Admin-added DB characters show ratings only.
- **U12 — Turn order differs between modes.** Local mode uses a seeded
  shuffle; the `make_draft_pick` RPC uses join order with snake reversal.
  `buildDraftStateFromDb` reproduces the RPC order in Supabase mode, so the
  UI and server agree — but a room's turn order will look different in the
  two modes.

## 8. Remaining bugs

| # | Bug | Severity | Blocks deployment? |
|---|---|---|---|
| B1 | **Migrations unexecuted on live Supabase** (U5) — local PG16 run passed, but a Supabase-specific difference (e.g. `auth` schema behaviour) would only surface there. | Medium | Yes — must run §6 steps 2–5 on the live project before any production deploy. |
| B2 | **Local-mode plaintext passwords** (S1) — still present in local mode by design. Gone in Supabase mode (Phase 10). | High (local-only) | Yes — for any public use; local demo only. Deploying with Supabase mode removes it. |
| B3 | **Cross-device play untested live** (U7). Code is wired; two-browser test still pending credentials. | High (expectation) | Yes — for the advertised multiplayer promise; no for a local-only preview deploy. |
| B4 | **Hydration error #418 — FIXED**, verified 0 errors on the second screenshot run. | — | No. |
| B5 | **Timer tick — FIXED** (see §1). | — | No. |
| B6 | Minor: home-page "1 battles" grammar — fixed to "1 battle" in Phase 9. | — | No. |
| B7 | **Create-page pre-hydration redirect (found in Phase 10 E2E):** logged-in local users were bounced to /login before hydration loaded the session. | Medium | No — fixed in Phase 10 (redirect now reads `getSession()` directly in local mode); E2E 19/19 again. |

No other failing tests or known runtime errors remain: build 0 errors,
tests 76/76, lint 0/0, E2E 19/19, migrations + RPC + RLS tests pass on
local PostgreSQL 16.

## 9. Deployment readiness

**READY WITH CAVEATS — local preview + Supabase-ready code; NOT ready for a
public multiplayer launch until a live Supabase project is connected and
two-browser tested.**

- ✅ The codebase builds cleanly, passes all logic/E2E tests, and is
  verified responsive at 1280px and 375px with no horizontal overflow.
- ✅ Migrations + RPCs + RLS are proven on real PostgreSQL 16 (local).
- ✅ It can be deployed to Vercel **as a local-mode demo** (no env vars
  needed) — but that deployment would be single-browser play only, with
  plaintext local passwords and no realtime multiplayer.
- ❌ It is **not** ready as the advertised multiplayer platform until:
  Sumit supplies Supabase credentials (§4), migrations 0001+0002+0003 and
  seed are run on the live project (§6 steps 2–5), and the two-browser
  concurrent-play test passes (§6 step 9, U7).

### Deploy steps (only after Sumit's approval)

```bash
git init && git add . && git commit -m "SPYDEX DRAFTX — Phases 1-10"
git remote add origin https://github.com/<you>/spydex-draftx.git
git push -u origin main
# Vercel: import the repo, add NEXT_PUBLIC_SUPABASE_URL and
# NEXT_PUBLIC_SUPABASE_ANON_KEY, deploy. `npm run build` must pass first.
```

### Files changed in Phase 10

- `src/lib/mode.ts` — new: strict Supabase-config check (placeholders never
  enable Supabase mode), RPC argument validators, `buildDraftStateFromDb`
  (rebuilds local DraftState from DB rows in the RPC's turn order).
- `src/lib/supabase.ts` — rewritten: Auth (signUp/signIn/signOut/reset/
  session/profile), all 6 RPC wrappers, room/battle/vote/stats/character
  queries, admin CRUD against the DB. Anon key only; no service-role key.
- `src/lib/realtime.ts` — new: room/battle/rooms-list Realtime channels +
  presence.
- `src/lib/auth.ts` — new: `useAuth()` unifying local + Supabase sessions.
- `src/lib/store.ts` — pure `favouriteAnimeFor`/`favouriteCharactersFor`
  (Supabase mode derives favourites from DB battles).
- `src/app/login`, `signup`, `create`, `join`, `room/[code]`, `results/[id]`,
  `battle/[id]`, `dashboard`, `leaderboard`, `history`, `profile/[id]`,
  `admin`, `settings` — Supabase-mode branches (RPC/Realtime/DB reads),
  local mode preserved; demo admin switch + plaintext-password handling
  removed in Supabase mode; local-mode demo warnings added.
- `src/components/Navbar.tsx` — `useAuth`, "● Live" / "Local demo" pill.
- `supabase/migrations/0003_phase10.sql` — new: `close_voting`,
  `record_battle_rounds`, `handle_new_user` trigger, rooms index, API-role
  grants (S16).
- `supabase/migrations/0001_initial_schema.sql`, `0002_security_hardening.sql`
  — idempotency guards (`DROP POLICY IF EXISTS` before every `CREATE POLICY`;
  one duplicate drop removed from 0002).
- `supabase/seed.sql` — new, generated by `npm run seed:sql`.
- `scripts/generate-seed-sql.ts`, `scripts/validate-migrations.ts`,
  `scripts/validate-rpc-tests.sql`, `scripts/validate-rls-tests.sql`,
  `scripts/validate-local-postgres.sh` — new (seed + validation tooling).
- `scripts/test-logic.ts` — 46 → 76 checks (mode, RPC validation, DB draft
  reconstruction, pure favourites).
- `docs/phase10-build-output.txt`, `docs/phase10-test-output.txt`,
  `docs/phase10-lint-output.txt`, `docs/phase10-e2e-log.txt`,
  `docs/migration-validation-local-pg16.txt`,
  `docs/migration-validation-pgmem.txt` — new.
- `package.json` / `package-lock.json` — `pg-mem@3.0.14` added as a
  devDependency (migration validation tooling only); new scripts `seed:sql`
  and `validate:migrations`.

### Files changed in Phases 7–9

- `src/lib/store.ts` — `useBrowserValue`/`refreshStore`, `computeStatsForBattles`
  (correct usernames, tie-breaks), `validateVote`/`castVote`/`closeVoting`,
  `earnedAchievementsFor` (pure), `favouriteAnime`/`favouriteCharacters`.
- `src/lib/simulator.ts` — counter direction, true-differential bonuses,
  empty-team guard.
- `src/lib/draft.ts` — `invalid-character` rejection.
- `scripts/test-logic.ts` — 18 → 46 checks (simulator counters, draft,
  leaderboard, voting, achievements).
- `src/app/results/[id]/page.tsx` — hooks-order fix, `castVote`, participant-only
  close, inline errors (no `alert()`).
- `src/app/leaderboard/page.tsx` — combined time+universe filtering, shared
  leaderboard math.
- `src/app/dashboard/page.tsx` — favourites + activity history.
- `src/app/admin/page.tsx` — edit/delete characters & universes, duplicate checks.
- `src/app/room/[code]/page.tsx` — hooks-order fix, real-time timer + auto-pick.
- All other pages + `src/components/Navbar.tsx` — `useBrowserValue`
  (hydration fix), lint fixes.
- `supabase/migrations/0002_security_hardening.sql` — new (see §3/§5).
- `.env.example` — placeholder warning strengthened.
- `scripts/screenshots.mjs`, `scripts/e2e.mjs` — new (Playwright verification).
- `docs/build-output.txt`, `docs/test-output.txt`, `docs/lint-output.txt`,
  `docs/screenshot-log.txt`, `docs/e2e-log.txt`, `docs/screenshots/*.png` — new.
- `public/file.svg`, `public/globe.svg`, `public/next.svg`,
  `public/vercel.svg`, `public/window.svg` — removed (unused defaults).
- `package.json` / `package-lock.json` — `playwright-core@1.55.0` added as a
  devDependency (screenshots/E2E tooling only; not shipped to users).
