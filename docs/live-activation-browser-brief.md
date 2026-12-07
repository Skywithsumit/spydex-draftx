# SPYDEX DRAFTX — Live Activation: Browser Runbook for the Parent Agent

Prepared 2026-12-07 by the Phase 10 live-activation subagent. The subagent
cannot operate a live browser, so steps 2–6 below are handed back to the
parent agent, which owns the signed-in browser session
(browser-task:1046123c-f816-56f8-9251-aa1bbc57e774, Supabase signed in as
Skywithsumit).

**NO credentials are in this file.** The anon key lives only in
`~/workspace/spydex-draftx/.env.local` (gitignored, never committed).
NEVER use or request the service_role key. The database password was
generated at project creation and was NOT recorded — do NOT guess it;
migrations run via the dashboard SQL Editor only, never via direct psql.

## What the subagent already completed (verified)

1. `.env.local` created from `.env.example` with the real project URL
   (`https://wdmuueaqulukpvsgwcly.supabase.co`, project ID
   `wdmuueaqulukpvsgwcly`, region ap-south-1 Mumbai, Free plan, Healthy)
   and anon key. `.env*` is gitignored (`.gitignore` line 34); the folder
   is not a git repo, so nothing can be committed from here.
2. Live project reachability confirmed via REST: PostgREST answered
   `PGRST205 "Could not find the table 'public.characters' in the schema
   cache"` — the API is up, the anon key is accepted, and the tables
   genuinely do not exist yet (migrations not run). Baseline, not an error.
3. `npm run build` PASS (exit 0, twice; 18 routes). Build output shows
   `Environments: .env.local`, and the strict mode check in
   `src/lib/mode.ts` resolves the real URL + JWT anon key to `supabase`
   mode (verified programmatically; placeholders would resolve to `local`).
   Full output: `docs/live-build-output.txt`.
4. `npm run test:logic` 76 passed / 0 failed; `npm run lint` clean.

## Step 2 — Run migrations in the SQL Editor (in this exact order, one at a time)

Open the project `spydex-draftx` in the Supabase dashboard → SQL Editor →
New query, paste the ENTIRE contents of each file, run, and confirm zero
errors before the next file. Files live in `~/workspace/spydex-draftx/`:

| Order | File | Size |
|---|---|---|
| 1 | `supabase/migrations/0001_initial_schema.sql` | 308 lines, 16,559 B — 16 tables, RLS, RPCs |
| 2 | `supabase/migrations/0002_security_hardening.sql` | 181 lines, 11,954 B |
| 3 | `supabase/migrations/0003_phase10.sql` | 103 lines, 5,442 B |
| 4 | `supabase/seed.sql` | 195 lines, 57,243 B — 15 universes + 57 characters, ON CONFLICT idempotent |

If ANY file fails: STOP immediately, report the exact SQL error verbatim,
do not proceed to the next file, do not retry blindly. All four are
idempotent/additive; re-running after a fix is safe. Seed must run LAST.

## Step 3 — Verify in the dashboard (SQL Editor)

```sql
select count(*) from information_schema.tables
where table_schema = 'public';
-- expect 16

select count(*) from pg_tables
where schemaname = 'public' and rowsecurity = true;
-- expect 16 (RLS on all)

select count(*) from public.anime_universes;  -- expect 15
select count(*) from public.characters;       -- expect 57
```

## Step 4 — Enable the Email provider

Dashboard → Authentication → Providers → Email → enable it (confirm
email may stay at the default for now; report the exact setting).

## Step 5 — Test live Supabase Auth end-to-end

Against the REAL project (not local mode): sign up a test user, confirm
the `public.profiles` row is auto-created by the `handle_new_user`
trigger, log in, log out, and run the password-reset flow. Report
pass/fail per step. Do NOT promote anyone to admin.

## Step 6 — Test Realtime + two-browser multiplayer

Two separate browser sessions: create a room in session A, join by code
in session B, draft picks (including a simultaneous pick of the same
character and a duplicate attempt — both must be rejected server-side),
run the battle, vote (including a self-vote attempt — must be rejected).
Report passed/failed counts per check. Only if this passes may live
multiplayer be claimed to work.

## Remaining limitations (already known)

- Turn order differs by mode (local = seeded shuffle, DB = join-order
  snake); DB characters carry no abilities/strengths/weaknesses lists
  (those come from seed `src/lib/data.ts`).
- No rate limiting/CAPTCHA; no full accessibility audit.
- No GitHub push, no Vercel deploy, no production deployment — Sumit's
  approval is required before any of those.
