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
npm run test:logic # 341 logic checks (rating, simulator, draft, leaderboard, voting, achievements, auction, daily, role draft, avatar, sound, team-size rules)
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
values (placeholders from `.env.example` do not count).

**Live project (since 2026-12-07):** `spydex-draftx`
(`wdmuueaqulukpvsgwcly`), region `ap-south-1` (Mumbai), Free plan.
Migrations **0001–0017** run live (see `supabase/migrations/`), seed is
**22 universes, 83 characters**. Live site: https://spydex-draftx.vercel.app/
(GitHub `Skywithsumit/spydex-draftx`, `main` — pushes auto-deploy on Vercel).

To run migrations on the live project, use the Supabase SQL Editor in order
(`0001` → `0017`); confirm zero errors on each. Regenerate the seed with
`npm run seed:sql` if character data changed.

1. Copy `.env.example` to `.env.local` and set:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
2. Restart `npm run dev`. The navbar shows "● Live" and Settings shows the
   connection status. Sign up with two different browsers to test realtime
   multiplayer (create a room in one, join by code in the other).
3. Promote the first admin in the SQL editor:
   `update public.profiles set is_admin = true where username = '<you>';`
4. **Do not** put the Supabase service-role key in frontend code — ever.

Live-test record: `docs/live-tests.md` (friend play, $20 Challenge, auction,
Daily Draft — all proven live 2026-12-08).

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

Live since 2026-12-07 at https://spydex-draftx.vercel.app/ (GitHub
`Skywithsumit/spydex-draftx`, Vercel auto-deploy on push to `main`).
Supabase project `spydex-draftx` is live with migrations 0001–0017 and an
83-character / 22-universe roster. Friend play, the $20 Draft Challenge,
Character Auction and Daily Draft are all proven live (see
`docs/live-tests.md`). Build, 341 logic tests, lint and 13 Playwright E2E
suites pass — see `DEPLOYMENT.md`.
**Do not deploy to production without Sumit's approval.**

## Project structure

```
src/app/            All 24 routes (/, /login, /signup, /dashboard, /create, /join,
                    /room/[code], /anime, /characters, /character/[id], /battle/[id],
                    /results/[id], /leaderboard, /profile/[id], /history, /settings,
                    /how-to-play, /admin, /daily, /collection, /solo-role-draft,
                    /terms, /privacy, /auth/callback)
src/components/     Navbar, Footer, CharacterCard (+Avatar/StatBar)
src/lib/            data.ts (22 universes, 83 characters), rating.ts, simulator.ts,
                    draft.ts, store.ts (local mode), supabase.ts (Auth/RPC/queries),
                    mode.ts (local vs Supabase mode + RPC validators),
                    realtime.ts (Realtime channels + presence), auth.ts (useAuth),
                    daily.ts (Daily Draft), collection.ts, role-draft.ts,
                    auction.ts ($20 fixed, $1 start), sound.ts (Web Audio cues),
                    avatar.ts (profile-photo upload)
supabase/migrations/ 0001_initial_schema.sql through 0017_auction_fixed_20_start_1.sql
                    (16+ tables + RLS + 15 RPC functions; 0015 avatar Storage bucket,
                    0016 role-draft XP, 0017 $20 fixed + $1 start auction rules)
supabase/seed.sql   generated by `npm run seed:sql` (22 universes, 83 characters)
scripts/test-logic.ts  341 logic checks (rating, simulator, draft, leaderboard, voting, achievements, Phase 10 mode/RPC/DB-draft, auction, daily, collection, role draft, avatar, sound, team-size rules)
scripts/e2e.mjs         19 end-to-end checks (signup → draft → battle → vote)
scripts/e2e-auction.mjs, e2e-budget.mjs, e2e-daily.mjs, e2e-collection.mjs, e2e-role-draft.mjs, e2e-settings.mjs, e2e-animated-auction.mjs, e2e-profile-xp.mjs, e2e-1v1-team-size.mjs  mode-specific E2E suites
scripts/screenshots.mjs desktop (1280px) + mobile (375px) screenshots → docs/screenshots/
scripts/validate-migrations.ts  pg-mem migration check (`npm run validate:migrations`)
scripts/validate-local-postgres.sh  full migration + RPC + RLS validation on local PostgreSQL 16
docs/                   build/test/lint/e2e logs + DEPLOYMENT.md readiness report + live-tests.md live-test log
```

## Artwork

All character visuals are original AI-generated portraits (83 characters,
`public/characters/`). No copyrighted anime artwork was scraped or bundled.
Reference screenshots/videos in `docs/live-preview/` are concept references
only and are not shipped to users.
