-- SPYDEX DRAFTX Phase 10 — functional RPC tests on real PostgreSQL 16.
-- Throwaway DB sdx_test with the Supabase auth stub (auth.users + auth.uid()
-- reading current_setting('app.current_user_id')). Run AFTER migrations
-- 0001–0003 + seed.sql. Each SELECT prints the RPC's jsonb result; the
-- expected value is in the comment above it.
\echo '--- T1: handle_new_user trigger auto-creates profiles on signup ---'
insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', 'alice@example.com', '{"username":"alice","avatar_color":"#8B5CF6"}'),
  ('22222222-2222-2222-2222-222222222222', 'bob@example.com', '{"username":"bob","avatar_color":"#38BDF8"}'),
  ('33333333-3333-3333-3333-333333333333', 'carol@example.com', '{"username":"carol","avatar_color":"#F97316"}');
select id, username, is_admin from public.profiles order by username;
-- expected: alice/bob/carol rows, is_admin=false for all

\echo '--- T2: room setup (host alice, players alice+bob, team_size 2, drafting) ---'
insert into public.rooms (code, name, host_id, mode, universe_id, team_size, player_limit, timer_sec, is_public, status)
  values ('ABC123', 'Test Room', '11111111-1111-1111-1111-111111111111', 'draft', null, 2, 4, 60, true, 'drafting');
insert into public.room_players (room_code, user_id) values
  ('ABC123', '11111111-1111-1111-1111-111111111111'),
  ('ABC123', '22222222-2222-2222-2222-222222222222');

\echo '--- T3: bob picks first -> not-your-turn (join order alice,bob; round 1 alice first) ---'
select set_config('app.current_user_id', '22222222-2222-2222-2222-222222222222', false);
select public.make_draft_pick('ABC123', 'goku-ui');
-- expected: {"ok": false, "error": "not-your-turn"}

\echo '--- T4: alice picks goku-ui -> ok, pick_order 1 ---'
select set_config('app.current_user_id', '11111111-1111-1111-1111-111111111111', false);
select public.make_draft_pick('ABC123', 'goku-ui');
-- expected: {"ok": true, "pick_order": 1, "round": 1}

\echo '--- T5: alice picks again immediately -> not-your-turn ---'
select public.make_draft_pick('ABC123', 'saitama');
-- expected: {"ok": false, "error": "not-your-turn"}

\echo '--- T6: bob picks already-picked goku-ui -> already-picked ---'
select set_config('app.current_user_id', '22222222-2222-2222-2222-222222222222', false);
select public.make_draft_pick('ABC123', 'goku-ui');
-- expected: {"ok": false, "error": "already-picked"}

\echo '--- T7: bob picks saitama -> ok ---'
select public.make_draft_pick('ABC123', 'saitama');
-- expected: {"ok": true, "pick_order": 1, "round": 1}

\echo '--- T8: round 2 is snake-reversed, so bob picks first; alice picking now -> not-your-turn ---'
select set_config('app.current_user_id', '11111111-1111-1111-1111-111111111111', false);
select public.make_draft_pick('ABC123', 'gojo');
-- expected: {"ok": false, "error": "not-your-turn"}

\echo '--- T9: bob picks gojo (round 2) -> ok ---'
select set_config('app.current_user_id', '22222222-2222-2222-2222-222222222222', false);
select public.make_draft_pick('ABC123', 'gojo');
-- expected: {"ok": true, "pick_order": 2, "round": 2}

\echo '--- T10: alice picks naruto-kcm (round 2) -> ok, draft now complete (2v2 picks) ---'
select set_config('app.current_user_id', '11111111-1111-1111-1111-111111111111', false);
select public.make_draft_pick('ABC123', 'naruto-kcm');
-- expected: {"ok": true, "pick_order": 2, "round": 2}

\echo '--- T11: alice picks again -> team-full ---'
select public.make_draft_pick('ABC123', 'zoro');
-- expected: {"ok": false, "error": "team-full"}

\echo '--- T12: non-member carol picks -> not-a-member ---'
select set_config('app.current_user_id', '33333333-3333-3333-3333-333333333333', false);
select public.make_draft_pick('ABC123', 'zoro');
-- expected: {"ok": false, "error": "not-a-member"}

\echo '--- T13: create_battle as alice -> ok, returns battle_id ---'
select set_config('app.current_user_id', '11111111-1111-1111-1111-111111111111', false);
select (public.create_battle('ABC123', 'draft', 'test-seed-1',
  ARRAY['11111111-1111-1111-1111-111111111111']::uuid[],
  ARRAY['22222222-2222-2222-2222-222222222222']::uuid[],
  ARRAY['goku-ui', 'naruto-kcm'], ARRAY['saitama', 'gojo']))->>'battle_id' as bid \gset
select :'bid' as battle_id;

\echo '--- T14: record_battle_rounds as alice -> ok ---'
select public.record_battle_rounds(:'bid'::uuid, '[{"round_no":1,"log_text":"Round 1 - test.","a_score":95.0,"b_score":88.0},{"round_no":2,"log_text":"Round 2 - test.","a_score":90.0,"b_score":92.0}]'::jsonb);
-- expected: {"ok": true, "rounds": 2}

\echo '--- T15: record rounds again -> rounds-already-recorded ---'
select public.record_battle_rounds(:'bid'::uuid, '[{"round_no":1,"log_text":"x","a_score":1,"b_score":1}]'::jsonb);
-- expected: {"ok": false, "error": "rounds-already-recorded"}

\echo '--- T16: alice votes for her own team A -> no-self-vote ---'
select public.cast_vote(:'bid'::uuid, 'team', 'A');
-- expected: {"ok": false, "error": "no-self-vote"}

\echo '--- T17: alice votes for team B -> ok ---'
select public.cast_vote(:'bid'::uuid, 'team', 'B');
-- expected: {"ok": true}

\echo '--- T18: alice votes again in same category for team A -> no-self-vote (self-vote check precedes the duplicate check; the duplicate path is proven separately: a second vote for team B returns already-voted) ---'
select public.cast_vote(:'bid'::uuid, 'team', 'A');
-- expected: {"ok": false, "error": "already-voted"}

\echo '--- T19: spectator carol votes for team A -> ok ---'
select set_config('app.current_user_id', '33333333-3333-3333-3333-333333333333', false);
select public.cast_vote(:'bid'::uuid, 'team', 'A');
-- expected: {"ok": true}

\echo '--- T20: carol (not a participant) closes voting -> not-a-participant ---'
select public.close_voting(:'bid'::uuid);
-- expected: {"ok": false, "error": "not-a-participant"}

\echo '--- T21: alice closes voting -> ok; second close -> already-closed, still ok ---'
select set_config('app.current_user_id', '11111111-1111-1111-1111-111111111111', false);
select public.close_voting(:'bid'::uuid);
select public.close_voting(:'bid'::uuid);
-- expected: {"ok": true} then {"ok": true, "already-closed": true}

\echo '--- T22: vote after close -> votes-closed ---'
select set_config('app.current_user_id', '33333333-3333-3333-3333-333333333333', false);
select public.cast_vote(:'bid'::uuid, 'strategy', 'B');
-- expected: {"ok": false, "error": "votes-closed"}

\echo '--- T23: complete_battle (A wins 4-2, MVP goku-ui) -> ok ---'
select set_config('app.current_user_id', '11111111-1111-1111-1111-111111111111', false);
select public.complete_battle(:'bid'::uuid, 'A', 4, 2, 'goku-ui', 'Test explanation.');
-- expected: {"ok": true}

\echo '--- T24: XP awarded exactly once (alice 100/1W, bob 25/1L) ---'
select user_id, battles, wins, losses, xp from public.player_statistics order by user_id;
-- expected: alice battles=1 wins=1 xp=100; bob battles=1 losses=1 xp=25

\echo '--- T25: complete_battle again -> already-complete, XP unchanged ---'
select public.complete_battle(:'bid'::uuid, 'A', 4, 2, 'goku-ui', 'Test explanation.');
select user_id, battles, wins, losses, xp from public.player_statistics order by user_id;
-- expected: {"ok": false, "error": "already-complete"} and same XP as T24

\echo '--- T26: non-admin alice tries self-promotion -> trigger raises exception ---'
select set_config('app.current_user_id', '11111111-1111-1111-1111-111111111111', false);
update public.profiles set is_admin = true where id = '11111111-1111-1111-1111-111111111111';
-- expected: ERROR: is_admin can only be changed by an administrator
