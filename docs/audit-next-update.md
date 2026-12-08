# SPYDEX DRAFTX — Next Update: Audit + Phased Plan

**Date:** 2026-12-08 (audit of the working tree, read-only — no code changed)
**HEAD (deployed):** `bf66dbb` — live at https://spydex-draftx.vercel.app/ since 2026-12-08 19:44 IST
**Audited tree:** working tree on top of `bf66dbb`, with uncommitted work from four workstreams (see §0.1)
**Roster at audit time:** 83 characters / 22 universes (`src/lib/data.ts`)
**Tests at audit time:** 338 logic checks passing, 0 failed; 12 Playwright E2E suites

## How to read this document

- **EXISTS** — the feature works in the audited tree, with file/line evidence.
- **PARTIAL** — part of it exists; the gap is spelled out exactly.
- **MISSING** — no implementation found (verified by code search, not by assumption).
- **LOCAL-ONLY** — exists in the working tree but is **not deployed** and (for migrations) **not run live**. Deploying code without its migration breaks the feature or reverts its server rules.

## Hard rules (Sumit's own, carried through every phase)

- Do **not** rebuild the project. Preserve all working auction/battle mechanics, animations, sounds, bidding rules ($20 fixed + $1 start) and tests.
- **$20 is virtual game currency only.** No real-money betting, cash prizes, or pay-to-win — ever.
- Never claim a deployment or live migration unless actually completed.
- Build in small, testable phases — not 20 features at once. Run existing tests after every major change; add tests for every new feature.

## 0.1 Tree state — what is deployed vs local-only

| Work | State |
|---|---|
| Petals lush + sakura branch animation | LOCAL-ONLY (uncommitted) |
| Profile photo upload + XP/level-up visibility | LOCAL-ONLY (uncommitted; migrations `0015_avatar_storage`, `0016_role_draft_xp` **not run live**) |
| Animated auction + battle + sounds; $20 fixed + $1 start | LOCAL-ONLY (uncommitted; migration `0017_auction_fixed_20_start_1` **not run live**) |
| Clean-look redesign | REJECTED by Sumit 2026-12-08 20:55 IST; homepage reverted to HEAD |
| Homepage (restored), Daily Draft, Collection, Solo Role Draft, Settings/themes | Deployed at `bf66dbb` |

**Consequence:** the live database still enforces the OLD auction rules ($100 default balance, $10–$100 presets, starting bid = draft price $2–$9). If the current client code deploys without running migration 0017, live RPCs will still enforce the old rules. Migrations 0015/0016/0017 must run live **before** any code deploy. The live `avatars` Storage bucket does not exist yet, so photo upload fails live today with an honest "not set up yet" error.

**Docs staleness (found during audit):** `README.md` and `DEPLOYMENT.md` are out of date — they say 57 characters / 15 universes / "no live test yet". The real numbers are 83 characters / 22 universes, and live tests passed on 2026-12-08. There is **no in-repo live-test log**; live proofs exist only in the project record (see §0.3). Updating these docs is a Phase 0 task.

## 0.2 Executive summary — the good news first

Sumit's plan asks for a premium competitive platform. **A large part of Phase 1 and Phase 2 already exists:**

- Profiles, XP (win +100 / loss +25), levels, win/loss records, match history, 7 achievements, avatar colour + photo upload (local), and a Collection page all exist.
- Private rooms with 6-letter codes, invite links, Realtime sync, presence, and **server-validated** draft picks, bids, battles, and votes (15 SECURITY DEFINER RPCs) all exist.
- Auction (2 players), $20 Draft Challenge, Daily Draft (Season 1), Solo Role Draft, 1v1 and Team battles, MVP, and post-battle voting all exist.

**The biggest gaps, in priority order:**

1. **Leaderboard is not a real leaderboard.** The page ignores the `player_statistics` Top-100 query and instead derives standings from the latest 200 battles — so it is incomplete, excludes solo XP, and disagrees with profile/dashboard XP. No friends board, no win streaks, no auction-wins ranking.
2. **No friends system at all.** "Friends" today means "someone with your room code". No friend list, requests, or friends leaderboard.
3. **Anti-cheat has holes.** Core actions are server-validated, but player-limit on join is not enforced server-side, the draft turn timer is display-only (a player can stall forever), draft start is not server-validated, and battle results are trusted from the client (the simulator runs in the browser; the server never checks that teams match the draft or that the winner matches the simulation).
4. **No retention loop.** No Daily Missions, no monthly seasons, no season rewards, no unlockable cosmetics, no collection completion rewards, no stored achievements.
5. **No competition modes.** No Tournament (8/16 knockout), no Mystery Draft, no Spectator mode, no matchmaking.
6. **No reconnect UX.** Rejoin-by-code works, but there is no explicit reconnect handling, offline banner, or session recovery.

## 0.3 Answer: how many players does real-time multiplayer support today?

**Short answer: C — private room + friends + live auction, proven live.** Precise per-mode numbers (verified in code):

| Mode | Players | Team size | Evidence |
|---|---|---|---|
| Anime Power Draft | 2–8 | 1–5 | `rooms.player_limit` CHECK 2–8, `team_size` CHECK 1–5 (`0001`); create-page sliders |
| 1v1 Character Battle | 2 (mode implies 2) | 1–5 slider — **not forced to 1** (gap) | `rooms.mode` check; `src/app/create/page.tsx:81` |
| Team vs Team | 2–8 | 1–5 | Same sliders; `runBattle()` splits players in half, so a 4-player room plays 2v2 emergently — no dedicated 2v2 mode or label |
| $20 Draft Challenge | 2–5 (cap 5) | fixed 5 | `0008_budget_draft.sql` (`player_limit <= 5`); `BUDGET_TEAM_SIZE = 5` |
| Character Auction | exactly 2 | fixed 5 wins | `0009` (`player_limit = 2`); create page locks slider at 2 |
| Daily Draft | solo | 5 picks from a 9-card deck | `src/lib/daily.ts` |
| Solo Role Draft | solo | 6-round draft | `src/lib/role-draft.ts:1-4` |

**What syncs live:** room status/turn, player list, draft picks, auction state (lot, `ends_at`, high bid, balances, wins, history), battle results/rounds/votes — via Supabase Realtime (`src/lib/realtime.ts`, 8 tables in the publication) plus presence ("N online", deduped by user id) plus 5 s / 1.5 s polling fallbacks. The auction countdown ticks locally from the server-set `ends_at`, corrected by a `server_now` clock offset (`0012`).

**Proven live (project record, 2026-12-08):** friend-play proven in rooms QVGRAR and PEDW8Q (2/2 join by code across browsers); $20 mode proven in room VCDT2Q (both teams exactly $20, host won 4–3); auction proven in rooms SB7EV3 and RSK4J9 (same lots/order on both browsers, Realtime bid sync observed); Daily Draft guest play proven (#61, Naruto). **Caveat:** the repo itself contains almost no live-test evidence — only two migration-header anecdotes (0004: live two-user test 2026-12-07 found the Realtime publication empty; 0011: live $20 test room VCDT2Q found the turn-display bug). `docs/DEPLOYMENT.md` is pre-live and stale. A live-test log in the repo is a Phase 0 task.

**Correction to an earlier shorthand:** draft rooms support up to **8** players, not 5 — the 5-player cap applies only to $20 budget rooms.

---

# Part A — Audit by feature

## 1. Player Profiles & XP

| Item | Verdict | Evidence / gap |
|---|---|---|
| Unique usernames | EXISTS (gap: case) | DB `profiles.username text not null unique check (char_length 3–20)` (`0001`). Local signup checks duplicates case-insensitively (`src/app/signup/page.tsx:40`). **Gap:** Postgres `unique` is case-sensitive, so the DB accepts both `Sumit` and `sumit`. No `citext`/lower-index enforcement. |
| Avatar — colour | EXISTS | `profiles.avatar_color` (default `#8B5CF6`, `0001`); 8-colour palette `AVATAR_COLORS` (`src/lib/store.ts`); rendered as initials by `src/components/UserAvatar.tsx`. |
| Avatar — photo upload | PARTIAL (local-only) | EXISTS locally: `src/lib/avatar.ts` (resize to square 256×256 JPEG ~0.85, XHR with real progress, ≤2 MB, jpeg/png/webp/gif), `src/components/AvatarUploader.tsx` (replace/remove, honest "not set up yet" state), `src/components/UserAvatar.tsx` (photo-or-initials), migration `0015_avatar_storage.sql` (public `avatars` bucket, owner-only insert/update/delete by `auth.uid()` path segment). **Gap:** 0015 never run live — no bucket on the live project, so live upload fails today. `profiles.avatar_url` column already exists in 0001. Shown on profile (own, non-guest), dashboard, navbar, leaderboard. |
| Levels 1–100 | PARTIAL (no cap) | Formula exists: `levelForXp()` — `level = floor(xp/100)+1`, `xpIntoLevel = xp%100` (`src/lib/store.ts:104-105`). `LevelUpModal` + `XpProgress` components exist (local-only files). **Gap: no level cap anywhere** — level is unbounded (10,000 XP → Level 101). "Levels 1–100" as a bounded range is NOT implemented; no cap, no prestige, no max-level handling. |
| XP per completed match | EXISTS | Draft/1v1/Team/Budget battle: win +100, loss +25 via `complete_battle` RPC (idempotent, `ON CONFLICT DO NOTHING`, `0001`/`0002`). Daily Draft: +100/+25 via `submit_daily_attempt` (`0013`). Solo Role Draft: +25 per draft, +75 total on Beat-the-Boss win via `award_role_draft_xp` (`0016`, **local-only — cannot save server-side until 0016 runs live**). Auction has no auction-specific XP; its battles pay through `complete_battle`. Constants `WIN_XP = 100`, `LOSS_XP = 25` (`src/lib/store.ts:164-165`). Guests earn nothing, by design. |
| Win/loss record | EXISTS | `player_statistics` (`battles`, `wins`, `losses`, `xp`) in 0001, maintained by the battle/daily/solo RPCs. Shown on profile (Battles/Wins/Win %/XP), dashboard, leaderboard rows. |
| Characters collected | EXISTS (not on profile) | Derived, never stored: `collectedCharacterIds()` (`src/lib/collection.ts`) — a character counts when on any finished team of the user. `/collection` shows "N of 83" + progress bar. **Gap:** profile does not show total collected — only top-4 favourites by pick count. |
| Match history | EXISTS | `/history` (`src/app/history/page.tsx`): Supabase `fetchBattlesForUser()` (limit 100), local `sdx_battles`; WIN/LOSS, score, MVP, room code, links to Arena/Results. Also profile "Recent Battles" (last 8), dashboard "Recent Battles" + "Activity History" (last 5). |
| Achievements / badges | PARTIAL (derived, never stored) | 7 defined: `first-draft`, `anime-explorer` (5 universes), `team-strategist` (synergy ≥ 8), `battle-champion` (win 1), `perfect-draft` (avg rating ≥ 90), `multiverse-master` (win 3), `character-collector` (10 distinct characters) — `ACHIEVEMENTS` + `earnedAchievementsFor()` (`src/lib/store.ts:276-311`), shown on dashboard/profile. **Gap:** DB tables `achievements` + `user_achievements` exist in 0001 but **no code path and no RPC ever inserts into `user_achievements`**; achievements are re-derived from battles on every render, with no stored award, no grant timestamp, no server validation. Achievements grant no XP — the dashboard copy ("Achievements award XP only", `src/app/dashboard/page.tsx:129`) is inaccurate. Guests earn none. |

## 2. Leaderboard

| Item | Verdict | Evidence / gap |
|---|---|---|
| Global Top 100 | PARTIAL | `fetchLeaderboard()` (`src/lib/supabase.ts`) reads `player_statistics ORDER BY xp DESC LIMIT 100` — **exists but the `/leaderboard` page never calls it.** The page instead derives standings from `fetchAllBattles()` (latest **200** battles) → `computeStatsForBattles()`, with no row limit. So the board is neither "Top 100" nor complete (players whose battles fall outside the latest 200 vanish), and it disagrees with profile/dashboard XP by construction. Guests excluded in both modes. |
| Weekly / monthly rankings | PARTIAL | Tabs `global \| weekly \| monthly` exist; weekly = battles within 7 days, monthly = 30 days, same XP math on that window. **Gap:** no weekly/monthly tables, RPCs, or snapshots; Supabase mode is capped at the latest 200 battles, so a busy week can silently drop in-window battles; solo XP is excluded from weekly/monthly (and from the Supabase-mode global board entirely — only the local-mode global tab includes it). |
| Friends leaderboard | MISSING | No friends system exists anywhere: no friends table, no friend list, no friend query. "Friends" in this codebase means only "join by room code". |
| Win-streak ranking | MISSING | No streak is computed, stored, or displayed anywhere (no `streak` column/function; wins/losses are aggregates only). |
| Auction-wins ranking | MISSING | No auction-win tracking: no per-player lots-won count, no auction leaderboard. Auction outcomes surface only as the post-auction battle result. |
| Daily Draft board | EXISTS (separate) | `get_daily_leaderboard(p_date)` RPC — top 50, score desc, earlier submission wins ties, guests excluded (`0013`). Shown on `/daily` only; feeds `player_statistics`, so it counts toward profile XP but reaches the visible global board only if its battle is within the latest 200 fetched battles. |

## 3. Play With Friends

| Item | Verdict | Evidence / gap |
|---|---|---|
| Private rooms | EXISTS | `is_public` flag; create page offers "Public — listed on Join" / "Private — code only" (`src/app/create/page.tsx`). |
| Room codes | EXISTS | 6 characters, `/^[A-Z0-9]{6}$/` (`validateRoomCode`, `src/lib/mode.ts`), DB `CHECK (char_length(code) = 6)` (`0001`). Generated by `genRoomCode()` (`src/lib/store.ts:122`, ambiguous I/L/O/0/1 excluded). Private-room lookup via `get_room_by_code` RPC (`0006`, SECURITY DEFINER — "the code itself is the secret"). |
| Invite friends | EXISTS (link only) | "Copy invite link" copies `${origin}/room/${code}` (`src/app/room/[code]/page.tsx:615,641,664`); non-members landing on it get a join button. No in-app friend invites, no share sheet, no friend list. |
| 1v1 battles | EXISTS (gap: team size) | Mode `'1v1'` in `rooms.mode`, create-page option, battle split. **Gap:** the create page does NOT force `teamSize=1` for 1v1 — the 1–5 slider still applies, so a "1v1" room can draft up to 5-character teams. No 1v1-specific enforcement in the room page (only a label). |
| 2v2 battles | PARTIAL (emergent only) | No `2v2` mode. `runBattle()` (`src/app/room/[code]/page.tsx:570-573`) always splits players in half, so a 4-player Team vs Team room plays 2v2. No UI labels it "2v2", no rule enforces 2-per-side. |
| Spectator mode | MISSING | Zero hits for "spectat" in `src/` and migrations. Anyone opening a room URL is a player or a non-member who can only join as a player (up to `player_limit`); no watch-only role, no spectator flag, no read-only room view. (Non-participants CAN vote post-battle on `/results/[id]` — that is voting, not spectating.) |

## 4. Character Collection

| Item | Verdict | Evidence / gap |
|---|---|---|
| Rarity tiers | PARTIAL (naming mismatch) | Current system `rarityOf()` (`src/lib/rating.ts`): S ≥ 95 "Legend", A ≥ 92 "Epic", B ≥ 90 "Rare", C < 90 "Common" — aligned with the $20 Draft Challenge price tiers (same cutoffs). **Gap:** the requested Common/Rare/Epic/Legendary/Mythic 5-tier set does not exist as one system — top tier is called "Legend", not "Legendary", and there is no "Mythic" tier in the collection system. A second overlapping system `ratingTier()` (`rating.ts`) uses MYTHIC ≥ 95 / LEGENDARY ≥ 90 / EPIC ≥ 85 / ELITE ≥ 78 / STRONG ≥ 70 / RISING < 70 on the character detail page, with different cutoffs (e.g. rating 92 is collection "A · Epic" but `ratingTier` "LEGENDARY"). Neither is stored in the DB; both are derived from rating. |
| Collection book UI | EXISTS | `/collection`: full 83-character grid; collected = portrait + name + rarity badge; locked = blurred/grayscale "???" + lock; per-universe counts as a dual-row infinite marquee (22 universes, 11+11, 40 px/s); universe-pill filter; progress bar ("N of 83 · %"); detail modal. Guests see an always-empty collection with a log-in prompt. |
| Character details / stats | EXISTS | `/character/[id]`: portrait, overall rating /100, tier badge, $ draft price; tabs Overview (6-stat breakdown with weights, strengths, weaknesses, abilities), Abilities, History (battles featuring the character), Matchups (simulated 1v1 vs 5 closest-rated rivals); "More from <universe>" strip. `/characters`: browse/search/filter/sort. Note: DB characters carry ratings but not abilities/strengths/weaknesses lists — those come from seed `data.ts`. |
| Favourite characters | PARTIAL (derived only) | Derived favourites exist: `favouriteCharactersFor()` (top 4 by pick count) on profile/dashboard; `favouriteAnimeFor()` likewise; stored `favouriteAnime` text field as a fallback. **Gap — user-chosen favourites MISSING:** no "favourite this character" action anywhere. The only bookmark is on `/character/[id]` in `sdx_bookmarks` — localStorage only, per-browser, not synced, not shown on profile/dashboard/collection, not in the DB. |
| Completion rewards | MISSING | No reward for completing the collection (no 100% bonus, no per-universe bonus, no reward grant of any kind). The only adjacent incentive is the derived `character-collector` achievement (10 distinct characters drafted), which itself grants nothing. |

## 5. Game Modes

| Item | Verdict | Evidence / gap |
|---|---|---|
| Auction | EXISTS | $20 fixed balance, $1 starting bid (`AUCTION_BALANCE = 20`, `AUCTION_STARTING_BID = 1`, `src/lib/auction.ts:34-42`); 10 lots, 20 s/lot, snipe window 5 s / +5 s extension, min raise +$1, max 5 wins, bot opponent in local mode only. Server-enforced via `place_auction_bid` / `close_auction_lot` / `start_auction` RPCs (0009, re-issued in 0017). Presentation: lot pop-in, outbid banner, YOU GOT! celebration, SOLD stamp, 9 synth sounds. **Note:** the $20/$1 rules are LOCAL-ONLY until migration 0017 runs live + code deploys. |
| Battle (1v1 / Team vs Team) | EXISTS | Modes `'1v1'` / `'team'`; seeded deterministic simulator (`src/lib/simulator.ts` — FNV hash + mulberry32, same seed + teams ⇒ same result); rounds = clamp(team sizes sum, 3, 7); winner = most round points, tie → higher team power; MVP = highest summed round-score contribution; arena page with VS clash intro + round-by-round reveal + Skip; results + community voting (`/results/[id]`). |
| Tournament (8/16 knockout) | MISSING | Zero hits for `tournament|knockout|bracket` in `src/`, components, lib. No mode value, no page, no migration, no test. |
| Mystery Draft | MISSING | Zero hits for `mystery` in `src/`. No hidden-card reveal, no mystery bidding. Nearest neighbours (not the feature): Solo Role Draft shows its 3 choices per role; Daily Draft deck is face-up. |
| Private Battle | PARTIAL | Exists as room visibility, not a mode: any of the 5 modes can be private (`isPublic` flag). No "Private Battle" mode, battle type, invites, or friend list of its own. |
| Spectator | MISSING | See §3. Only post-battle voting by non-participants exists. |

## 6. Progression

| Item | Verdict | Evidence / gap |
|---|---|---|
| Daily Missions | MISSING | Zero hits for `mission` in `src/` (the only matches are "Transmission" in ability text). No task list, no "Play 3 Battles / Win 1 Auction / Collect 2 Characters" tasks, no mission XP, no mission UI. Daily Draft is NOT missions — it is one deck/day + one battle vs a seeded rival. |
| Achievements | EXISTS (7, derived) | See §1. 7 achievements, derived from battles on every render, no stored award, no XP. |
| Season System | PARTIAL (Daily Draft S1 only) | EXISTS: Daily Draft Season 1 — `DAILY_SEASON_START = "2026-10-09"` (`src/lib/daily.ts:24`), day numbering, universe rotation over 22 universes, "THIS SEASON" strip on `/daily`, per-day leaderboard. **MISSING:** no Season 2 / monthly seasons (no end date, rollover, or season index); no season badges, titles, or profile frames; no season rankings (only daily board + all-time board). |
| Cosmetic rewards | PARTIAL (effectively MISSING as rewards) | What exists is customisation, not earnable cosmetics: 3 themes (sakura/matcha/midnight, `src/lib/preferences.ts`), 8 avatar colours, profile-photo upload (local-only). Nothing is unlocked by play; no skins, frames, or titles to equip or collect. "Badge" hits are only display labels (role-draft theme card badge, collection rarity badge). |
| Character Evolution | MISSING | Zero hits for `evolv|fusion` as features. Characters are static roster entries with fixed ratings/prices. Admin add/edit is content management, not evolution. |

## 7. Special Features

| Item | Verdict | Evidence / gap |
|---|---|---|
| MVP system | PARTIAL | EXISTS — single MVP: highest summed round-score contribution (`src/lib/simulator.ts:13,70`), shown on battle page, results, dashboard history. **MISSING:** no Best Attacker / Best Defender split (contribution is one aggregate number, no per-stat breakdown); no battle highlights reel (only the round text log). |
| Live Spectator | MISSING | See §3/§5. |
| Battle Replay | PARTIAL (re-watch only) | EXISTS as re-watch: simulator is deterministic, so `/battle/[id]` re-animates the same rounds; `/results/[id]` links "Replay the battle arena →". **MISSING:** no saved/video replay, no timeline/scrubbing, no round-jump, no shareable replay. |
| Ultimate Attack animation | MISSING | Zero hits for `ultimate attack`. Nearest neighbour: battle VS clash intro + round reveal + winner celebration and `clash` / `battle-win` sounds. |
| Live Reactions / quick chat / emojis | MISSING | Zero hits for `chat|reaction|emoji` in `src/`. No in-room chat, quick-chat phrases, emoji buttons, or reaction feed. (Outbid banner + sounds are the only live feedback in auction.) |

## 8. Technical

| Item | Verdict | Evidence / gap |
|---|---|---|
| Real-time sync | EXISTS | Realtime channels (`src/lib/realtime.ts`): `sdx-room-{CODE}` watches `rooms`, `room_players`, `draft_picks`, `auction_states`; battle channel watches `battles`, `battle_results`, `votes`; 8 tables in the publication (0004 + 0009). Presence deduped by user id ("count is people, not sockets"). Events trigger re-fetch from Postgres (DB is source of truth; events carry no payload). Polling fallbacks: room+auction every 5 s, refresh every 1.5 s, join list every 15 s. Auction countdown ticks locally from server `ends_at` (offset via `server_now`, 0012). |
| Anti-cheat / server validation | EXISTS (with holes) | 15 RPCs (SECURITY DEFINER, granted to `anon, authenticated`): `make_draft_pick` (membership, turn order from join order, duplicates, team-full, budget over-budget + cheapest-completion), `place_auction_bid` (running, lot open on server time, membership, team-full, no self-outbid, min bid, balance, anti-snipe, row-lock atomic tie-break), `start_auction` (host-only, 10 distinct chars, exactly 2 players, fixed $20), `close_auction_lot`, `create_battle`, `complete_battle` (idempotent, XP exactly once), `record_battle_rounds`, `cast_vote` (no self-vote, one per category), `close_voting`, `get_room_by_code`, `server_now`, `submit_daily_attempt`, `award_role_draft_xp`, `get_daily_leaderboard`. RLS on all tables; direct writes to picks/votes/results/rounds denied — RPCs are the only write path. **Holes:** (1) player-limit on join NOT server-enforced — `joinRoomInDb()` is a raw `room_players` insert; the limit is checked only in join-page UI, and the room page's own join has no limit check; a room can be overfilled by direct calls or a race. (2) Turn timer is display-only — `make_draft_pick` has no timeout/auto-skip; a player can stall a draft indefinitely. (3) Draft start not server-validated — Supabase `start()` is a plain status update (host-only via RLS, but no lobby-status or ≥2-player check). (4) Battle result trusted from the client — the simulator runs client-side; `create_battle` checks membership and that characters exist, but NOT that teams match the draft or that winner/points match the seeded simulation; `complete_battle` has no participant check. (5) Auction pool shuffle is client-side (host); the RPC only validates size/uniqueness/existence. |
| Reconnection | PARTIAL | No explicit reconnect logic: no `CHANNEL_ERROR`/`CLOSED` handler, no `visibilitychange`/`online`/`offline` listener, no re-subscribe routine. Relies on supabase-js internal re-subscribe (not verified in-repo) + polling fallbacks. **Rejoin by code EXISTS:** `/join?code=` prefilled, duplicate member insert treated as success; invite links work the same. **Session recovery MISSING as a feature:** depends on the persisted Auth session in the same browser; anonymous guest sessions are unrecoverable if overwritten. |
| Matchmaking | MISSING | Zero hits for `matchmak` in `src/` and migrations. No queue, no skill-based pairing. Play is by room code, public-room list, or bot opponent (local mode only). |
| DB persistence | EXISTS | Dual-mode: `resolveMode()` (`src/lib/mode.ts`) — Supabase mode only with real env vars. Supabase mode: rooms, picks, battles+rounds+votes, auction state/bids, daily attempts (one-try lock), profiles/XP, avatars (0015, local-only), role-draft XP (0016, local-only). Local mode: localStorage keys `sdx_users`, `sdx_rooms`, `sdx_battles`, `sdx_votes`, `sdx_role_drafts`, etc. LocalStorage is never the source of truth for multiplayer room state (project rule). |
| Mobile optimization | PARTIAL | Responsive grids/breakpoints throughout; mobile menu button (`Navbar.tsx:64-66`); E2E suites assert mobile 390 px with 0 overflow. **Gap:** no touch-specific gestures (swipe), no PWA/manifest. Mobile menu has no verified Escape/backdrop close. |
| Loading / empty / error states | PARTIAL | Loading: text states ("Loading…", "Loading X from Supabase…", `Suspense` fallbacks, "Simulating rounds…" pulse) — **no skeleton screens** (zero hits for `skeleton`), no spinner component. Empty states: EXIST (collection, leaderboard, dashboard, characters, daily "No attempts yet today"). Error states: per-page ("Battle not found", vote error map, daily submit `role="alert"`, admin gate) — **no `src/app/error.tsx` and no `src/app/not-found.tsx`**; unhandled cases fall back to Next.js defaults. |
| Rate limiting / CAPTCHA | MISSING | Zero hits for `rate.?limit|captcha|turnstile|recaptcha|throttl` in `src/` or migrations. Only "rate limit" text is the Supabase Auth email rate-limit error mapping (`src/lib/supabase.ts:173-177`). No app-level rate limiting or bot protection on rooms, votes, bids, or signups. |
| Sound / animation settings | EXISTS (real) | Sound: real toggle in Settings → EFFECTS, persisted `sdx-sound`, default ON; 9 synthesised Web Audio cues, no audio files, gated on first user gesture; room mute button. Animation: petals on/off + Reduce effects toggles, persisted, applied site-wide via `EffectsProvider` (`MotionConfig reducedMotion`) + `globals.css` reduced-motion rules; SakuraRain + SakuraBranch respect them. |
| Accessibility | PARTIAL | Exists: `prefers-reduced-motion` + stored reduce-effects, `:focus-visible` ring, `role="switch"`/`aria-checked` on toggles, `role="status"`/`role="dialog"`/`role="progressbar"` where relevant, `useReducedMotion` gating. Gap: no skip-to-content link; no `error.tsx`/`not-found.tsx`; no full accessibility audit done. |

## 9. The 10 more ideas + Anime Universe section (backlog)

| Idea | Verdict | Note / nearest neighbour |
|---|---|---|
| 1. Mystery Character Reveal | MISSING | Same gap as Mystery Draft (§5). No hidden reveal anywhere. |
| 2. Boss Raid | MISSING | Zero hits. No co-op boss, no 4-player raid. |
| 3. Character Fusion | MISSING | Zero hits for `fusion`. Characters are static. |
| 4. Clan System | MISSING | The only "clan" hit is "shinobi clans" in the Naruto tagline (`src/lib/data.ts:18`). No clan tables, members, or rankings. |
| 5. Ultimate Attack Animation | MISSING | See §7. |
| 6. Battle Replay | PARTIAL | Re-watch only (§7). No saved replay, timeline, or sharing. |
| 7. Trading Cards Collection | MISSING | Nearest neighbour is the Collection page (§4) — a grid of owned characters, not collectible/tradable cards, no limited editions or card badges. |
| 8. World Exploration | MISSING | Zero hits. No explorable worlds, challenges, or unlockable locations. |
| 9. Live Reactions | MISSING | See §7. |
| 10. Hall of Fame | MISSING | Nearest neighbours: leaderboard (all-time XP) + MVP display. No record of past tournament winners/champions/legendary teams (there are no tournaments yet). |
| Anime Universe section | PARTIAL | `/anime` (23 lines) renders a universe grid linking to `/characters?universe=<id>` with counts and taglines; per-universe collection counts exist (`perUniverseCounts`, `src/lib/collection.ts:29`); Daily Draft rotates the featured universe daily; Solo Role Draft has 10 role themes. **MISSING:** per-anime themed events, challenges, event pages, universe-specific rewards or spotlights. **Defect found:** `/anime` says "Fifteen universes in the draft pool" (`src/app/anime/page.tsx:9`) but the roster is **22** universes / 83 characters. |

## 10. Small defects found during the audit (fix in Phase 0)

1. `src/app/anime/page.tsx:9` — "Fifteen universes" copy vs 22 actual universes.
2. `src/app/dashboard/page.tsx:129` — copy implies achievements award XP; they award nothing (XP comes only from battles / role-draft).
3. 1v1 rooms can draft up to 5-character teams (create page doesn't force `teamSize=1` for 1v1).
4. Leaderboard page ignores `player_statistics` (derives from latest 200 battles) — disagrees with profile/dashboard XP.
5. `README.md` / `DEPLOYMENT.md` stale (57 chars / 15 universes / "no live test yet"); no in-repo live-test log.

---

# Part B — Phased implementation plan

Phases follow Sumit's own order (1 Player experience → 2 Multiplayer → 3 Competition → 4 Retention → 5 Polish), with a Phase 0 prerequisite. Each step is small and testable: code + migration (if any) + logic tests + E2E, then verify before the next step. **Do not start a phase until the previous phase's steps are verified.**

## Phase 0 — Ship what is already built (prerequisite, do first)

Nothing new is built until the pending work is live — otherwise every later phase stacks on an undeployed tree.

| Step | Scope | Dependency / migration |
|---|---|---|
| 0.1 Run migrations live | Run `0015_avatar_storage.sql`, `0016_role_draft_xp.sql`, `0017_auction_fixed_20_start_1.sql` in the Supabase SQL Editor, in order; verify bucket exists, RPCs exist, characters still 83 | Sumit's approval; browser (SQL Editor) |
| 0.2 Deploy current tree | Commit, push, Vercel verify, live-test: photo upload, Solo Role Draft XP (+25/+75), level-up modal, auction $20/$1, petals + branch | 0.1 first (0017 before code, else live RPCs enforce old auction rules) |
| 0.3 Fix audit defects | Anime page "Fifteen universes" → 22; dashboard achievements-XP copy; 1v1 `teamSize=1` enforcement on the create page | None (copy + one client check) |
| 0.4 Docs + live-test log | Update README/DEPLOYMENT.md to 83 chars / 22 universes / live status; start a `docs/live-tests.md` log recording room codes, dates, and pass/fail for every future live test | None |
| 0.5 Sound check by ear | Listen to the 9 synth sounds in a real browser (verified structurally only so far) | Deployed preview or local build |

## Phase 1 — Player experience (Profile, XP, Leaderboard, Collection)

Goal: one source of truth for XP/levels, a real Top-100 board, and a collection worth completing.

| Step | Scope | Dependency / migration |
|---|---|---|
| 1.1 Leaderboard unification | `/leaderboard` uses `fetchLeaderboard()` (`player_statistics`, Top 100) instead of deriving from the latest 200 battles; include solo XP; keep weekly/monthly as date-window queries against `player_statistics`-backed data (needs a `battle_date`-aware source — see 1.2). Verify board == profile XP for the same user. | None for global; weekly/monthly needs 1.2 |
| 1.2 Weekly/monthly done properly | New `leaderboard_snapshots` table **or** a `player_statistics_history`-style query: XP earned per window computed from `battle_results` + `daily_draft_attempts` + `role_draft_attempts` by date. Choose snapshots (cheap reads, one cron/RPC) over live aggregation. | New migration `0018_leaderboard_windows.sql` (table + RPC); a scheduled job to snapshot weekly/monthly (or compute on read first, snapshot later) |
| 1.3 Level cap 1–100 | **Decision needed (see §C.1):** cap at 100 with overflow XP tracked (recommended) vs prestige. Implement `levelForXp` cap + UI ("MAX" state); server XP writes unchanged. | Decision first; no migration (formula only) |
| 1.4 Store achievements | `award_achievement` RPC called from `complete_battle` (and daily/solo paths): insert into `user_achievements` (already exists, unused) with grant timestamp; profile/dashboard read stored awards instead of re-deriving. Backfill existing players from their battles once. | New migration `0019_achievements.sql` (RPC + backfill) |
| 1.5 User-chosen favourites | Favourite/unfavourite a character from `/character/[id]`; store in a new `user_favourites` table (or `profiles.favourite_character_ids`); show on profile + Collection (filter). Replace the localStorage-only bookmark. | New migration `0020_favourites.sql` |
| 1.6 Collection completion rewards | **Decision needed (see §C.2):** define the reward (recommended: XP bonus + a "Collector" badge at 100%, smaller bonus per universe completed). Implement grant via RPC on collection milestones (derived from `battle_teams`, same source as the Collection page). | Decision first; new migration (reward grant + badge store, or reuse `user_achievements`) |
| 1.7 Rarity rename/unify | **Decision needed (see §C.3):** remap collection tiers to Common/Rare/Epic/Legendary/Mythic. Careful: price tiers share the same rating cutoffs — decide whether prices move with the rename. Unify `rarityOf()` and `ratingTier()` into one system. | Decision first; code-only (derived) unless tiers are stored |
| 1.8 Profile shows collection | Add "N of 83 collected" + progress bar to `/profile/[id]` (same derivation as `/collection`). | 1.1–1.7 done; code-only |
| 1.9 Username case rule | Enforce case-insensitive uniqueness server-side (`citext` or a `lower(username)` unique index) so `Sumit`/`sumit` can't both exist. | New migration (index + dedupe check first) |

**Phase 1 exit test:** a logged-in player completes a battle → XP, level, board, profile, history, and achievements all agree; board is Top 100 from `player_statistics`; favourites persist across devices; collection reward fires at a milestone. Logic + E2E updated; no regressions (338 baseline).

## Phase 2 — Multiplayer (private rooms, friends, real-time auction, reconnect)

Goal: close the anti-cheat holes and make reconnect real. Friends system is the big new build here.

| Step | Scope | Dependency / migration |
|---|---|---|
| 2.1 Server-enforce join limit | New `join_room` RPC: membership insert + `player_limit` check under row lock (replaces raw `room_players` insert in `joinRoomInDb` / `joinSbRoom`). | New migration `0021_join_room.sql` |
| 2.2 Server-validate draft start | New `start_draft` RPC: host-only, status must be `lobby`, ≥2 players, mode-appropriate caps; client `start()` calls it. | New migration `0022_start_draft.sql` |
| 2.3 Turn timer enforcement | **Design needed:** server-side timeout/auto-pick (options: a `draft_deadline` column checked by `make_draft_pick` + a client-driven timeout close, or a scheduled job). Pick the simplest correct design in the step's own plan; do not fake it client-side. | Design first; new migration (deadline column + RPC changes) |
| 2.4 Battle-result verification | `create_battle`/`complete_battle` verify teams match the room's draft (characters drafted by those players) and that winner/points are consistent with the seeded simulation (server re-simulation or a result hash the client must reproduce). This is the largest anti-cheat step — scope it separately. | New migration (RPC changes); simulator must be portable to SQL or verified via hash |
| 2.5 Reconnection UX | Explicit re-subscribe on channel error/close, `online`/`offline` + `visibilitychange` handling, "Connection lost — reconnecting…" banner, one-tap rejoin by code; keep polling fallback. Document guest-session limits honestly. | Code-only (realtime.ts + room page) |
| 2.6 Friends system | Friend requests/accept/block + friend list (new `friendships` table + RPCs); required for the friends leaderboard (Phase 3). Keep it minimal: request → accept → list. No chat in this step. | New migration `0023_friends.sql` |
| 2.7 2v2 as an explicit mode | Add a `2v2` label/mode (or enforce 2-per-side in Team rooms of 4): create-page option, room display, battle split. Depends on 2.2 for mode validation. | Code + migration if a new mode value is added to the `rooms.mode` check |
| 2.8 Auction pool shuffle server-side | Move the 10-character pool shuffle into `start_auction` (server picks the pool from the roster) so the host client can't rig the pool. | Migration `0017`-follow-up (RPC change) |

**Phase 2 exit test:** two-browser test with a hostile client attempt (overfill a room, stall a turn, submit a fake battle result) — all rejected server-side; disconnect mid-draft → rejoin by code → state intact; friend request → accept → friend appears in list. Live-test log updated.

## Phase 3 — Competition (Tournament, matchmaking, spectator, MVP)

Goal: the competitive loop — tournaments, spectating, and a fuller MVP/streak story.

| Step | Scope | Dependency / migration |
|---|---|---|
| 3.1 Tournament Mode (8/16 knockout) | Biggest build in the whole plan. New `tournaments` + `tournament_matches` tables, bracket generation, multi-room orchestration (each match = a room/battle), host controls, bye handling for non-power-of-2, winner progression, tournament leaderboard. Scope 8-player first, then 16. | Phase 2 (server validation, reconnect) must be done first; new migration `0024_tournament.sql` + several RPCs |
| 3.2 Mystery Draft | Hidden-reveal draft: characters hidden until picked/won, limited-time bid (reuses auction machinery: pool, timer, bids — new `mystery` mode + reveal RPC). | Phase 2 auction hardening (2.8) helps; new migration |
| 3.3 Spectator mode | Watch-only role: join a room as spectator (new `room_players.role` or `is_spectator`), live room/battle view, spectator count, no bidding/picking. | Phase 2 (2.1 join RPC must support the role); new migration |
| 3.4 Friends leaderboard | Board filtered to the user's friends (uses 2.6 friendships + 1.1 leaderboard source). | 1.1 + 2.6 |
| 3.5 Win streaks | Compute streak from battle order; store `current_streak`/`best_streak` in `player_statistics` (updated by `complete_battle`); streak ranking on the leaderboard. | New migration (columns + RPC update) |
| 3.6 Auction-wins ranking | Track lots won per player (`auction_states` → per-player count or a new `auction_wins` column on `player_statistics`); ranking on the leaderboard. | New migration |
| 3.7 MVP expansion | Best Attacker / Best Defender split (per-stat contribution breakdown in the simulator) + battle highlights (top 3 rounds) on the results page. | Simulator change (pure function — testable); no migration unless highlights are stored |
| 3.8 Matchmaking | **Design needed:** public queue, skill = level/XP band, "find opponent" for 1v1/auction. Do this AFTER tournaments — it needs the competitive population to exist. | 3.1 + 1.1; new migration (queue table + matching RPC) |

**Phase 3 exit test:** an 8-player tournament runs end-to-end (bracket → matches → champion) with live spectators; a mystery draft reveals correctly; streaks and auction-wins show on the board; matchmaking pairs similar-level players.

## Phase 4 — Retention (Daily Missions, Seasons, cosmetics)

Goal: a reason to return every day and every month.

| Step | Scope | Dependency / migration |
|---|---|---|
| 4.1 Daily Missions | Task definitions (Play 3 Battles, Win 1 Auction, Collect 2 Characters, + more) with per-day progress and XP rewards; new `daily_missions` (definitions) + `user_daily_missions` (progress) tables; UI on dashboard/daily page; missions reset daily (date-keyed, same pattern as Daily Draft). | New migration `0025_daily_missions.sql`; reuses XP machinery (1.x) |
| 4.2 Season System (monthly) | `seasons` table (monthly, Season 2 starts on approval); season-scoped leaderboard; season rollover (archive + reset season XP, keep all-time); season badges/titles/profile frames as rewards. | New migration `0026_seasons.sql`; depends on 1.1/1.2 leaderboard work |
| 4.3 Cosmetic rewards | Unlockable cosmetics: profile frames, titles, (later) skins. Store owned/equipped cosmetics per user; grant via missions/seasons/achievements/collection milestones; equip UI on profile/settings. Art: frames/titles are CSS/text (no new character art needed); skins need an art decision. | New migration `0027_cosmetics.sql`; depends on 4.1/4.2 grant paths |
| 4.4 Achievements expansion | New achievements tied to missions, seasons, tournaments, streaks (uses the stored-award machinery from 1.4). | 1.4 |
| 4.5 Season pass (display only) | Season progress display (level within the season, rewards track) — free track only; no paid track, no pay-to-win (hard rule). | 4.2 + 4.3 |

**Phase 4 exit test:** a player completes all 3 daily missions → XP granted once each, progress resets next day; a new monthly season starts → season board is empty, last season's winners are recorded; a cosmetic unlocks and equips.

## Phase 5 — Polish (mobile, sound, animations, performance, security)

Goal: the platform is reliable and presentable to the public.

| Step | Scope | Dependency / migration |
|---|---|---|
| 5.1 Loading polish | Skeleton screens for dashboard/leaderboard/collection/room (replace text "Loading…"); add `src/app/error.tsx` + `src/app/not-found.tsx`. | Code-only |
| 5.2 Rate limiting / CAPTCHA | App-level throttling on bids/votes/room creation (server-side, e.g. per-user-per-minute caps in the RPCs); CAPTCHA on signup (Supabase Auth CAPTCHA / Turnstile) — evaluate, don't fake it. | Design first; migration for throttle counters if done in SQL |
| 5.3 Mobile optimization pass | Touch gestures where they help (swipe on carousels), PWA manifest + installability check, mobile menu Escape/backdrop close fix, 390 px overflow re-check on every page. | Code-only |
| 5.4 Accessibility audit | Skip-to-content, full keyboard pass, aria review, contrast check; fix findings. | Code-only |
| 5.5 Performance + security testing | Production build audit, Realtime load sanity (multi-room), RLS re-verification after all new migrations, full E2E + logic suite green, live two-browser regression of every mode. | All prior phases |
| 5.6 Docs + Hall of Fame (backlog) | Update README/DEPLOYMENT.md again; add a Hall of Fame page (past season/tournament winners — needs 3.1 + 4.2 data to exist first). | 3.1 + 4.2 |

## Backlog (the 10 more ideas — after Phase 5, or as stretch goals inside phases)

| Idea | Suggested placement |
|---|---|
| Mystery Character Reveal | Phase 3 (fold into 3.2 Mystery Draft) |
| Boss Raid | New phase / stretch — needs co-op design (4 players vs a boss team); biggest design lift after Tournament |
| Character Fusion | Stretch — needs fusion rules + new character entries; conflicts with fixed roster/prices, so design first |
| Clan System | Stretch — needs clan tables, roles, clan rankings; after friends (2.6) |
| Ultimate Attack Animation | Phase 5 polish (presentation) or Phase 3 with MVP expansion |
| Battle Replay | Phase 3 (extend 3.7 highlights into a saved replay view) |
| Trading Cards Collection | Phase 4 (collection-adjacent cosmetics; tradability is a design + anti-cheat question — do not promise trading until Phase 2 validation is solid) |
| World Exploration | Stretch — largest scope; no design exists yet |
| Live Reactions | Phase 2/3 (small: emoji reactions in room/battle; needs a reactions channel — keep it after spectator) |
| Hall of Fame | Phase 5 (5.6) |
| Anime Universe section (themed events) | Phase 4 (universe spotlights as seasonal events, after 4.2 seasons exist) |

---

# Part C — Decisions needed from Sumit (before the affected steps)

| # | Decision | Why it blocks | Recommendation |
|---|---|---|---|
| C.1 | Level cap: cap at 100 (overflow XP tracked) vs prestige vs leave unbounded? | 1.3 | Cap at 100, keep counting XP past 100 for the board; add prestige later if wanted. |
| C.2 | Collection completion reward: what (XP bonus? badge? title?) and at which milestones (100%? per universe?) | 1.6 | XP bonus + "Collector" badge at 100%; smaller XP bonus per universe completed. |
| C.3 | Rarity rename to Common/Rare/Epic/Legendary/Mythic: remap tiers, and do $ prices move with the rename? | 1.7 | Remap display names only (keep the 4 rating bands + add a Mythic band at ≥97? or split S into Legendary/Mythic); keep prices on the existing bands until tested. |
| C.4 | Tournament format: single-elimination only? 8 first, then 16? What does the winner get (XP? badge? title?) | 3.1 | Single-elimination, 8 first; winner gets XP + a "Champion" badge/title. |
| C.5 | Season length: monthly (as proposed) — and what happens to season XP at rollover? | 4.2 | Monthly; season XP resets, all-time XP never resets, past winners recorded in Hall of Fame. |
| C.6 | Turn-timer enforcement design (2.3) and battle-result verification design (2.4): approve the approach before building. | 2.3, 2.4 | Present a short design note for each before building. |
| C.7 | Deploy approval for Phase 0 (migrations 0015/0016/0017 + current tree) — still open from 20:18 IST. | Everything | Approve Phase 0 first; nothing else ships until it is live. |

# Part D — Verification rules for every phase

1. **Tests:** `npm run test:logic` (338 baseline, must stay green and grow), `npm run lint`, `npx tsc --noEmit`, Supabase-mode `npm run build` — all clean before any commit.
2. **E2E:** existing suites must pass; add a suite per new feature (same pattern as `scripts/e2e-*.mjs`, desktop 1440 + mobile 390, 0 overflow, 0 console errors).
3. **Migrations:** every new migration gets `scripts/validate-migrations.ts` clean (0 real failures) and is run live **before** the code that depends on it deploys.
4. **Live tests:** every multiplayer step gets a two-browser live test (different profiles, host acts only from the creating tab) with room codes recorded in `docs/live-tests.md`.
5. **No fake features:** no button without a working destination, no number that isn't computed from real data, no "Top 100" that isn't the top 100.
