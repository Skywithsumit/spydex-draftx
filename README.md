# SPYDEX DRAFTX — Draft Your Legends. Dominate the Multiverse.

A multiplayer anime draft and power-battle platform. Create rooms, draft legendary
anime characters in a snake draft, build your ultimate team, and compete in a seeded,
transparent battle simulation. **Free points-based play only — no cash, no betting,
no wagering, no money prizes.**

Reference concept only: draftparty.fun (public draft-battle concept). No branding,
layout, code or assets were copied from it.

## Tech stack

- **Frontend:** Next.js 16 (App Router) + TypeScript + React 19 + Tailwind CSS 4 + Framer Motion + lucide-react + Zod
- **Backend (scaffold):** Supabase (PostgreSQL, Auth, Realtime) — see `supabase/migrations/`
- **Deploy:** GitHub + Vercel

## Run locally

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # production build (must pass before deploy)
npm start          # serve the production build
npm run test:logic # 46 unit checks for rating, simulator, draft, leaderboard, voting, achievements
node scripts/e2e.mjs     # 19 end-to-end checks in headless Chromium against the prod build
node scripts/screenshots.mjs  # desktop + mobile screenshots into docs/screenshots/
```

No credentials are needed to run locally — the app runs in **local mode** (see below).

## What works locally right now (no Supabase needed)

| Feature | Local-mode status |
|---|---|
| Homepage (hero, featured battles, characters, universes, how-it-works, challenges, leaderboard preview, community, FAQ) | ✅ Works |
| Signup / login / logout (Zod-validated, localStorage, session persists) | ✅ Works |
| Create room (private/public, mode, universe, team size 1–5, 2–8 players, timer, unique 6-char code, invite link copy) | ✅ Works |
| Join by code / browse public rooms (capacity + duplicate checks) | ✅ Works |
| Draft room (snake turn order, no duplicates, only active player picks, pause/resume by host, AI opponents to fill a room) | ✅ Works |
| Team power analysis (total power, avg rating, synergy, stat bars) | ✅ Works |
| Battle simulator (seeded, deterministic, rounds log, MVP, winner — highest-rated team does NOT auto-win) | ✅ Works |
| Results + voting (best team/strategy/pick, no self-vote, one vote per category, hidden until closed) | ✅ Works |
| Dashboard, leaderboard (global/weekly/monthly/per-universe), history, profile, achievements (7), settings | ✅ Works |
| Admin (add/edit/delete characters & universes, view users/battles/stats) | ✅ Local demo flag only |
| Turn timer (auto-pick on expiry) | ✅ Works (real seconds) |
| Dashboard favourites + activity history | ✅ Works (derived from battles) |
| Password reset | ✅ Wired (Supabase Auth) — needs a real Supabase project to send the email |
| Cross-device realtime multiplayer (Realtime, presence, reconnect) | ✅ Wired in code — needs a real Supabase project; local mode still single-browser |
| Server-enforced draft/vote/battle (RPC functions in the migration) | ✅ Wired in code — RPC logic verified on local PostgreSQL 16; needs a real Supabase project |

Local mode stores accounts, rooms, battles and votes in the browser's localStorage.
Each browser is its own island — friends on other devices can't see your local rooms
until Supabase is connected. The UI says so wherever it matters.

## Connect Supabase (for real accounts + realtime multiplayer)

Phase 10 wired Auth, RPCs and Realtime into the app — the code switches to
Supabase mode automatically when the two env vars below are set to **real**
values (placeholders from `.env.example` do not count). No Supabase project
exists yet, so nothing here is live until you create one:

1. Create a project at https://supabase.com (free tier works).
2. In the Supabase SQL editor, run the migrations **in order**:
   `supabase/migrations/0001_initial_schema.sql`, then `0002_security_hardening.sql`,
   then `0003_phase10.sql` (close-voting + record-rounds RPCs, new-user
   profile trigger, API-role grants). Confirm zero errors on each.
3. Run `supabase/seed.sql` in the same editor (regenerate with
   `npm run seed:sql` if character data changed) — 15 universes, 57 characters.
   All four files were verified on a local PostgreSQL 16 (see DEPLOYMENT.md §3
   and `docs/migration-validation-local-pg16.txt`), but have not run on a live
   Supabase project yet.
4. Copy `.env.example` to `.env.local` and set:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
5. Restart `npm run dev`. The navbar shows "● Live" and Settings shows the
   connection status. Sign up with two different browsers to test realtime
   multiplayer (create a room in one, join by code in the other).
6. Promote the first admin in the SQL editor:
   `update public.profiles set is_admin = true where username = '<you>';`
7. **Do not** put the Supabase service-role key in frontend code — ever.

Remaining work to go fully live: create the Supabase project, run the
migrations + seed on it, and run the two-browser test (DEPLOYMENT.md §6
step 9). The app code for Auth / Realtime / RPCs / admin roles is done.

## Deploy (Vercel + GitHub)

```bash
git init && git add . && git commit -m "SPYDEX DRAFTX — Phase 1-6"
git remote add origin https://github.com/<you>/spydex-draftx.git
git push -u origin main
# In Vercel: import the repo, add the two NEXT_PUBLIC_SUPABASE_* env vars, deploy.
# `npm run build` must pass first (it does — see below).
```

## Game rules (the honest version)

- **Rating (out of 100):** Attack × 0.25 + Speed × 0.15 + Durability × 0.15 +
  Abilities × 0.20 + Intelligence × 0.10 + Experience × 0.15.
  These are game-balancing estimates, **not official canonical anime power measurements**.
- **Simulator:** team power + speed advantage + ability counters + synergy +
  seeded per-round variance (±12 on the round differential) + a comeback surge
  for a team trailing by 2+ rounds. Bonuses are a true differential — the
  counter bonus rewards the side whose abilities counter the opponent's.
  Same teams + same seed = same result (replayable). Explanations are generated
  *from* the result and never override it. Cross-universe battles are fictional
  simulations, not canonical outcomes.
- **Draft:** snake order, server-validated in production via `make_draft_pick`.
- **Voting:** community votes are separate from the simulator winner.

## Authorization model (what is enforced where)

- **In SQL / RLS (production):** RLS is enabled on all 16 tables, and
  migration 0003 grants the `anon`/`authenticated` API roles the privileges
  they need (without grants, even reads fail before RLS is evaluated — found
  in Phase 10). Direct writes to draft picks, battles, teams, results,
  rounds, votes and player statistics are denied — the SECURITY DEFINER RPCs
  are the only write path. `make_draft_pick` enforces turn order, membership,
  duplicates and capacity under a row lock; `cast_vote` enforces no-self-vote,
  one vote per category and closed-voting; `complete_battle` is idempotent so
  XP is paid exactly once. `is_admin` cannot be self-granted (insert check +
  trigger).
- **In local mode (this browser only):** the same rules are enforced by the
  pure functions in `src/lib/` (`validatePick`, `validateVote`,
  `earnedAchievementsFor`, `computeStatsForBattles`). They are **not** a
  security boundary — the browser owner can edit localStorage. Local
  passwords are stored in plaintext: use only throwaway demo passwords
  until Supabase Auth is wired. See `DEPLOYMENT.md` §5 for the full audit.

## Deployment readiness

Phases 7–10 are done and verified (build ✅, 76 logic tests ✅, lint 0/0 ✅,
19 E2E checks ✅, migrations + RPC + RLS tests pass on local PostgreSQL 16 ✅
— see `docs/`). The app is **ready with caveats as a local-mode demo**, and
its Supabase code is wired and waiting for credentials: it is **not yet
ready as public multiplayer** until a Supabase project exists, the migrations
+ seed run on it, and the two-browser test passes. Full report: `DEPLOYMENT.md`.
**Do not deploy to production without Sumit's approval.**

## Project structure

```
src/app/            All 18 routes (/, /login, /signup, /dashboard, /create, /join,
                    /room/[code], /anime, /characters, /character/[id], /battle/[id],
                    /results/[id], /leaderboard, /profile/[id], /history, /settings,
                    /how-to-play, /admin)
src/components/     Navbar, Footer, CharacterCard (+Avatar/StatBar)
src/lib/            data.ts (15 universes, 57 characters), rating.ts, simulator.ts,
                    draft.ts, store.ts (local mode), supabase.ts (Auth/RPC/queries),
                    mode.ts (local vs Supabase mode + RPC validators),
                    realtime.ts (Realtime channels + presence), auth.ts (useAuth)
supabase/migrations/ 0001_initial_schema.sql (16 tables + RLS + 3 RPC functions),
                    0002_security_hardening.sql, 0003_phase10.sql (close_voting,
                    record_battle_rounds, handle_new_user trigger, API grants)
supabase/seed.sql   generated by `npm run seed:sql` (15 universes, 57 characters)
scripts/test-logic.ts  76 unit checks (rating, simulator, draft, leaderboard, voting, achievements, Phase 10 mode/RPC/DB-draft)
scripts/e2e.mjs         19 end-to-end checks (signup → draft → battle → vote)
scripts/screenshots.mjs desktop (1280px) + mobile (375px) screenshots → docs/screenshots/
scripts/validate-migrations.ts  pg-mem migration check (`npm run validate:migrations`)
scripts/validate-local-postgres.sh  full migration + RPC + RLS validation on local PostgreSQL 16
docs/                   build/test/lint/e2e logs + DEPLOYMENT.md readiness report
```

## Artwork

All character visuals are original gradient/initial avatars. No copyrighted anime
artwork was scraped or bundled.
