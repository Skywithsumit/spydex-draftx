-- SPYDEX DRAFTX Phase 10 — RLS tests on real PostgreSQL 16.
-- Run AFTER migrations 0001–0003 + seed.sql, on a DB where the auth stub
-- (auth.users + auth.uid() reading current_setting('app.current_user_id'))
-- and the anon/authenticated roles exist. Assumes the RPC test users/rooms
-- from validate-rpc-tests.sql are present (alice/bob, room ABC123).
-- Each test prints its result; expected outcomes are in the comments.
\echo '--- R1: select characters as authenticated (public read policy) ---'
set role authenticated;
select count(*) as characters_visible from public.characters;
-- expected: 57

\echo '--- R2: direct insert into draft_picks (no insert policy) -> denied ---'
select set_config('app.current_user_id', '11111111-1111-1111-1111-111111111111', false);
insert into public.draft_picks (room_code, user_id, character_id, pick_order) values ('ABC123', '11111111-1111-1111-1111-111111111111', 'zoro', 9);
-- expected: ERROR permission denied (no insert privilege) — and with the
-- privilege granted (R2b below): ERROR new row violates row-level security

\echo '--- R3: direct insert into votes -> denied ---'
insert into public.votes (battle_id, voter_id, category, choice) values ((select id from public.battles limit 1), '11111111-1111-1111-1111-111111111111', 'team', 'A');
-- expected: ERROR permission denied / RLS violation

\echo '--- R4: direct insert into player_statistics (XP cheat) -> denied ---'
insert into public.player_statistics (user_id, battles, wins, xp) values ('11111111-1111-1111-1111-111111111111', 99, 99, 9999);
-- expected: ERROR permission denied / RLS violation

\echo '--- R5: RPC make_draft_pick as authenticated alice -> works (SECURITY DEFINER) ---'
select public.make_draft_pick('ABC123', 'zoro');
-- expected: {"ok": true, ...} if it is alice's turn, else not-your-turn — either way the RPC executes

\echo '--- R6: insert profile with is_admin=true -> RLS policy denial ---'
insert into public.profiles (id, username, is_admin) values ('44444444-4444-4444-4444-444444444444', 'mallory', true);
-- expected: ERROR new row violates row-level security policy for table "profiles"

\echo '--- R7: update own profile username -> allowed; update someone elses -> 0 rows ---'
update public.profiles set username = 'alice-rls-test' where id = '11111111-1111-1111-1111-111111111111';
update public.profiles set username = 'hacked' where id = '22222222-2222-2222-2222-222222222222';
select id, username from public.profiles where id in ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222') order by id;
-- expected: alice renamed, bob unchanged

reset role;
\echo '--- R2b/R3b/R4b: same direct writes WITH insert privilege -> RLS must deny ---'
grant insert on public.draft_picks, public.votes, public.player_statistics to authenticated;
set role authenticated;
select set_config('app.current_user_id', '11111111-1111-1111-1111-111111111111', false);
insert into public.draft_picks (room_code, user_id, character_id, pick_order) values ('ABC123', '11111111-1111-1111-1111-111111111111', 'zoro', 9);
insert into public.votes (battle_id, voter_id, category, choice) values ((select id from public.battles limit 1), '11111111-1111-1111-1111-111111111111', 'team', 'A');
insert into public.player_statistics (user_id, battles, wins, xp) values ('11111111-1111-1111-1111-111111111111', 99, 99, 9999);
-- expected: three times ERROR new row violates row-level security policy
reset role;
revoke insert on public.draft_picks, public.votes, public.player_statistics from authenticated;
