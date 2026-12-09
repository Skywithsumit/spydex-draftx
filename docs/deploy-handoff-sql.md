# SPYDEX DRAFTX — Deploy handoff: live SQL steps (browser SQL editor)

Date: 2026-12-09 ~13:30 IST. Status: **STEP 1 DONE. STEPS 2–4 BLOCKED — need a
browser run of the Supabase dashboard SQL editor** (GitHub sign-in as
Skywithsumit). No shell in this sandbox can run privileged SQL: no `psql`, no
Supabase CLI, no Supabase Management API token, no DB password, no Supabase
connector. The anon key (`.env.local`) is read-only under RLS — it was enough
for Step 1 verification, not for UPDATE/DELETE/DDL. Do NOT request, use, or
expose the service-role key.

Live site is on the last good state: commit `8bfafc8`, `https://spydex-draftx.vercel.app/`
HTTP 200 (re-checked during this run). Local tree is deploy-ready from a code
standpoint: `npm run test:logic` re-run this session = **689 passed, 0 failed**.
`gh` is authenticated as Skywithsumit (`repo` scope) and Vercel is connected,
so Steps 5–7 can run immediately after the SQL below is done.

Supabase project: `spydex-draftx` (`wdmuueaqulukpvsgwcly`, ap-south-1).
SQL Editor: https://supabase.com/dashboard/project/wdmuueaqulukpvsgwcly/sql/new

## STEP 1 — Verification (DONE 2026-12-09 ~13:25 IST via PostgREST, anon key)

All values match the expected values exactly. Proceed to Step 2.

| Check | Result |
|---|---|
| `battles` where `room_code='KZUJGN'` | 2 rows: `3ba00487-f263-4dc3-ac75-86849625ad91` (host, 17:03:01.052Z) and `a78561e9-e273-4038-a0f7-e312a94de0fb` (guest duplicate, 17:03:01.148Z), both mode `auction`, status `complete` |
| `battle_results` for both | winner `A`, 5–2, both |
| `battle_teams` for both | side A = `0ef22f22-8e5c-40b4-a999-016775171c6e` (TestDrafter1208), side B = `b373fd19-e2b2-40d5-8ffb-3a5ec9041825` (guest) |
| `battle_rounds` for both | rounds 1–7 each, no duplicate `(battle_id, round_no)` |
| `player_statistics` TestDrafter1208 | battles 2, wins 2, losses 0, **XP 325** |
| `player_statistics` guest `b373fd19…` | battles 2, wins 0, losses 2, **XP 50** |
| `user_achievements` | 0 rows (derived, not stored — as expected) |
| `room_players` ZA5GGE | 4 members: `0ef22f22…` 16:43:07, `26d94031…` 16:46:20, `d850b7bb…` 16:46:26, `052f08a6…` 16:53:40 |
| `votes` on duplicate battle | 0 rows |
| `daily_draft_attempts` referencing duplicate battle | 0 rows (safe to delete) |

## STEP 2 — Live cleanup (EXACT SQL shown to Sumit 2026-12-09 10:00 IST — do not improvise)

Run as ONE paste in the SQL editor (single transaction). It reverses the
duplicate battle's XP for BOTH players (host −100 XP/−1 win, guest −25 XP/−1
loss), deletes the duplicate battle row (cascades teams/results/rounds/votes),
and trims ZA5GGE to its earliest 2 members.

```sql
begin;

update public.player_statistics ps
set battles = ps.battles - 1,
    wins = ps.wins - case when br.winner = bt.side then 1 else 0 end,
    losses = ps.losses - case when br.winner = bt.side then 0 else 1 end,
    xp = ps.xp - case when br.winner = bt.side then 100 else 25 end,
    updated_at = now()
from public.battle_teams bt
join public.battle_results br on br.battle_id = bt.battle_id
where bt.battle_id = 'a78561e9-e273-4038-a0f7-e312a94de0fb'
  and ps.user_id = any(bt.player_ids);

delete from public.battles where id = 'a78561e9-e273-4038-a0f7-e312a94de0fb';

delete from public.room_players
where room_code = 'ZA5GGE'
  and user_id not in (
    select user_id from public.room_players
    where room_code = 'ZA5GGE' order by joined_at asc limit 2
);

commit;
```

Post-cleanup checks (must all pass before Step 3):

```sql
select id from public.battles where room_code = 'KZUJGN';
select user_id, battles, wins, losses, xp from public.player_statistics
where user_id in ('0ef22f22-8e5c-40b4-a999-016775171c6e','b373fd19-e2b2-40d5-8ffb-3a5ec9041825');
select count(*) from public.room_players where room_code = 'ZA5GGE';
```

Expected: exactly 1 KZUJGN battle (`3ba00487…`); TestDrafter1208 battles 1,
wins 1, losses 0, **XP 225**; guest battles 1, wins 0, losses 1, **XP 25**;
ZA5GGE count **2**. If any value differs, STOP and report — do not run migrations.

## STEP 3 — Migrations live, IN ORDER (paste each file's full contents, one at a time)

Files live in `supabase/migrations/` in this repo. After each file, run its
verification query and confirm "Success. No rows returned" (or the expected
rows) before the next file. **0022's partial unique index FAILS until Step 2
is done** — that is why cleanup comes first.

### 0021_join_room.sql (148 lines)
```sql
select proname from pg_proc where proname in ('join_room','enforce_room_player_limit');
select tgname from pg_trigger where tgname = 'trg_enforce_room_player_limit';
```
Expected: both functions exist; trigger exists.

### 0022_battle_dedup.sql (214 lines)
```sql
select indexname from pg_indexes where indexname in ('idx_battles_room_code_unique','idx_battle_rounds_battle_round_unique');
select proname from pg_proc where proname in ('create_battle','record_battle_rounds','complete_battle');
```
Expected: both indexes + all three functions exist. (If the index creation
errors on duplicate `room_code`, Step 2 did not complete — STOP.)

### 0023_missions.sql (133 lines)
```sql
select to_regclass('public.mission_claims');
select proname from pg_proc where proname = 'claim_mission';
```
Expected: table exists; function exists.

### 0024_role_draft_rooms.sql (414 lines)
```sql
select table_name from information_schema.tables where table_name like 'role_draft_%' order by 1;
select proname from pg_proc where proname like 'role_draft_%' or proname in ('create_role_draft_room','join_role_draft_room','deal_role_draft_round','start_role_draft_game','role_draft_pick','role_draft_finish') order by 1;
```
Expected: tables `role_draft_rooms`, `role_draft_members`, `role_draft_offers`,
`role_draft_picks`, `role_draft_results`; functions `create_role_draft_room`,
`join_role_draft_room`, `deal_role_draft_round`, `start_role_draft_game`,
`role_draft_pick`, `role_draft_role_score`, `role_draft_finish`.

### 0025_mystery_auction.sql (573 lines)
```sql
select table_name from information_schema.tables where table_name like 'mystery_%' order by 1;
select proname from pg_proc where proname like 'mystery_%' or proname in ('create_mystery_auction_room','join_mystery_auction_room','start_mystery_auction','place_mystery_bid','close_mystery_lot','guess_mystery_theme') order by 1;
```
Expected: tables `mystery_auction_rooms`, `mystery_auction_room_secrets`,
`mystery_auction_lots`, `mystery_auction_secrets`, `mystery_auction_players`,
`mystery_auction_theme_guesses`, `mystery_theme_aliases`; functions
`mystery_lot_seconds`, `mystery_normalise_guess`, `create_mystery_auction_room`,
`join_mystery_auction_room`, `start_mystery_auction`, `place_mystery_bid`,
`close_mystery_lot`, `guess_mystery_theme`.

### 0026_build_character.sql (416 lines)
```sql
select table_name from information_schema.tables where table_name like 'build_character%' order by 1;
select proname from pg_proc where proname like 'build_character%' or proname in ('create_build_character_room','join_build_character_room','submit_build','cast_build_vote') order by 1;
```
Expected: tables `build_character_rooms`, `build_character_players`,
`build_character_builds`, `build_character_votes`,
`build_character_ability_keywords`; functions `build_character_scenario`,
`create_build_character_room`, `join_build_character_room`, `submit_build`,
`cast_build_vote`.

### 0027_imposter.sql (356 lines)
```sql
select table_name from information_schema.tables where table_name like 'imposter%' order by 1;
select proname from pg_proc where proname like 'imposter%' or proname in ('create_imposter_room','join_imposter_room','start_imposter_round','submit_imposter_clue','cast_imposter_vote','resolve_imposter_vote') order by 1;
```
Expected: tables `imposter_rooms`, `imposter_players`, `imposter_rounds`,
`imposter_secrets`; functions `create_imposter_room`, `join_imposter_room`,
`start_imposter_round`, `imposter_my_role`, `submit_imposter_clue`,
`cast_imposter_vote`, `resolve_imposter_vote`, `imposter_final_guess`.

## STEP 4 — RPC checks (real-Postgres proof)

Existence is proven by the Step 3 queries above. Functional proof has one
caveat: in the SQL editor `auth.uid()` is NULL, so auth-dependent RPCs
(`join_room`, `claim_mission`, `join_role_draft_room`,
`join_mystery_auction_room`, `join_build_character_room`,
`join_imposter_room`) cannot be exercised meaningfully from the editor —
**exercise those live after deploy, via the site's own flows** (Step 7:
real join, real claim, real mode play). `create_battle` dedup is proven live
by the Step 7 two-client RUN BATTLE test (second call must return the existing
battle / `already_exists`, no double XP). Do NOT invent test battles in the
editor without deleting them afterwards; do NOT run any other SQL.

## STEPS 5–7 — After the SQL is done (coordinator resumes here)

5. **Commit + push**: whole combined tree to `main`
   (`Skywithsumit/spydex-draftx`). Exclude `docs/live-preview/` screenshot
   folders (untracked verification artifacts — same exclusion as `8bfafc8`).
   Never commit `.env.local` or secrets. Local verification already green:
   logic **689/0** (re-run this session), lint/tsc/build per
   `docs/14-games-phase1-report.md` (both builds PASS, E2E 317 checks).
6. **Deploy**: wait for the GitHub→Vercel webhook (~7 min); if it does not
   fire, create the deployment via the Vercel API (Phase 0 precedent).
   Verify production deployment READY and `https://spydex-draftx.vercel.app/`
   HTTP 200 on `/`, `/games`, `/daily`, `/leaderboard`, `/login`,
   `/dashboard` + one page per new mode. Do NOT re-enable Vercel
   Authentication (turned OFF 13:18 IST to fix the outage).
7. **Live re-tests**: 12 defect fixes (no double battle/XP, join limit, solo
   XP on leaderboard, level-up modal, Daily spinner, profile by username,
   bid lag, SOLD toast, guest join, lot timer, dashboard XP flash, presence
   count) + 4 new modes smoke test (hub loads, each mode loads, room
   create/join works) + controlled two-client test where feasible. Report
   pass/fail per item honestly.
