-- SPYDEX DRAFTX — 0022: Battle dedup (one battle per room, XP exactly once)
-- Run AFTER 0001–0017 AND 0021 in the Supabase SQL editor. Idempotent:
-- safe to re-run.
--
-- DEFECT 1 (live-tests.md 2026-12-08 22:00–22:35 IST, Test 3, room KZUJGN):
-- one auction battle was recorded TWICE in Battle History (identical rows,
-- same timestamp), the dashboard counted 2 battles / 2 wins, and XP jumped
-- 125 -> 325 (+200 for ONE simulation).
--
-- ROOT CAUSE (proven, not guessed): BOTH players' clients ran the battle.
-- The room page shows the RUN BATTLE SIMULATION button to every player —
-- battleReady (src/app/room/[code]/page.tsx:184) has no host check — and
-- runBattle (:564) calls create_battle -> record_battle_rounds ->
-- complete_battle with no dedup anywhere. create_battle (0002/0009)
-- inserted a new battles row unconditionally, with no unique key and no
-- check for an existing battle, so host and guest each created their own
-- battle row. Proof in the live log itself: the two battle URLs are two
-- DIFFERENT uuids (host .../battle/3ba00487-f263-4dc3-ac75-86849625ad91,
-- guest .../battle/a78561e9-e273-4038-a0f7-e312a94de0fb). complete_battle
-- was NOT the culprit: the 0002 version already guards per battle id
-- (status='complete' or a result row exists -> 'already-complete'), and
-- each of the two battle ids was completed once — hence +100 x 2 = +200.
-- (The audit's "complete_battle is idempotent via ON CONFLICT DO NOTHING"
-- describes the 0001 version; 0002 replaced it with the guard above.)
-- A single client double-clicking, or retrying after a slow response,
-- would produce the same duplicate through the same hole.
--
-- MODEL VERIFIED FIRST: one battle per room is the true model. No code
-- path creates a second battle for a room — there is no rematch inside a
-- room ("Rematch — New Room" on /battle/[id] links to /create), runBattle
-- sets the room to 'finished', and the only other battles insert is
-- submit_daily_attempt (0013), which uses room_code NULL (Daily Draft has
-- no room) and is therefore untouched by the partial unique index below.
-- The simulator seed is deterministic from the teams (simulator.ts:28),
-- so both clients compute the same teams/seed — the second caller can
-- safely reuse the first caller's battle row.
--
-- FIX (this migration):
--   1. Partial unique index on battles(room_code) WHERE room_code IS NOT
--      NULL — one battle per room, enforced at the storage layer. Daily
--      battles (room_code NULL) are unaffected.
--   2. create_battle re-issued: locks the rooms row FOR UPDATE (serialises
--      concurrent creators), then returns the room's existing battle with
--      {ok:true, battle_id, already_exists:true} instead of inserting a
--      second row. All prior validations (room exists, membership, mode,
--      non-empty teams, characters exist) are unchanged. A
--      unique_violation handler covers the residual race: if the index
--      rejects the insert, the winning row is returned the same way.
--      A caller that passes DIFFERENT teams for a room that already has
--      a battle still gets the existing battle — it can never create a
--      second one. If the existing battle is still 'pending' (first
--      caller died after create), the second caller resumes it: its
--      record/complete calls finish the same battle.
--   3. Unique index on battle_rounds(battle_id, round_no) + a row lock in
--      record_battle_rounds: the old check-then-insert had a race (two
--      concurrent recorders could both pass the "no rounds yet" check).
--      Repeat calls still return the SAME error as before:
--      {ok:false, error:'rounds-already-recorded'} (validate-rpc-tests
--      T15 asserts this — the contract is unchanged).
--   4. complete_battle re-issued with an atomic exactly-once guard: the
--      result insert is now INSERT ... ON CONFLICT DO NOTHING RETURNING,
--      and XP is awarded ONLY if this call actually inserted the result
--      row. The pre-checks and the repeat-call contract are unchanged:
--      a second call still returns {ok:false, error:'already-complete'}
--      and awards nothing (validate-rpc-tests T23–T25 assert this).
--      battle_results already has battle_id as PK and battle_teams
--      already has UNIQUE(battle_id, side) — no change needed there.
--
-- LIVE-RUN PREREQUISITE — READ BEFORE RUNNING: the unique index in (1)
-- CANNOT be created while the live duplicate rows exist: the KZUJGN room
-- already holds two battles rows with the same room_code, and CREATE
-- UNIQUE INDEX will fail on them. Remove the duplicate live rows FIRST
-- (exact cleanup described in the defect-fix report — Sumit must approve
-- it; it also corrects the double-awarded XP), then run this migration.
-- Likewise, check for duplicate (battle_id, round_no) pairs before
-- running (2) — none are expected, since the two KZUJGN battles have
-- distinct ids, but the check is one SELECT (see the report).
--
-- NUMBERING NOTE: the audit plan (docs/audit-next-update.md §B Phase 2.2)
-- reserved 0022 for a start_draft RPC; this task assigns 0022 to battle
-- dedup instead. A future start_draft migration must take 0023 or later.
--
-- WIRING NOTE (for the agent that connects the client): after this runs,
-- the second caller's runBattle chain behaves as: create_battle returns
-- ok:true + already_exists:true with the FIRST battle's id — use that id
-- and continue; record_battle_rounds then returns
-- 'rounds-already-recorded' and complete_battle returns
-- 'already-complete' — BOTH must be treated as success (navigate to the
-- existing battle), not shown as errors. No RPC error strings change.

-- ---------- 1. One battle per room (daily battles: room_code NULL, unaffected) ----------
create unique index if not exists idx_battles_room_code_unique
  on public.battles (room_code) where room_code is not null;

-- ---------- 2. One rounds row per (battle, round) ----------
create unique index if not exists idx_battle_rounds_battle_round_unique
  on public.battle_rounds (battle_id, round_no);

-- ---------- 3. create_battle: idempotent per room ----------
create or replace function public.create_battle(p_room text, p_mode text, p_seed text, p_team_a uuid[], p_team_b uuid[], p_chars_a text[], p_chars_b text[])
returns jsonb language plpgsql security definer as $$
declare v_battle uuid; v_n int; v_room public.rooms; v_existing uuid;
begin
  -- Row lock serialises concurrent creators of the same room: the
  -- existence check below cannot race another create_battle call.
  select * into v_room from public.rooms where code = p_room for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'room-not-found'); end if;
  if not exists (select 1 from public.room_players where room_code = p_room and user_id = auth.uid()) then
    return jsonb_build_object('ok', false, 'error', 'not-a-member'); end if;
  -- Idempotency: a room has exactly one battle (see header). If one
  -- already exists — the other player's client already ran this same
  -- simulation, or this client retried — return it instead of creating
  -- a second row. Oldest first: with the unique index there can only
  -- ever be one, but the ordering is deterministic regardless.
  select id into v_existing from public.battles where room_code = p_room order by created_at asc, id asc limit 1;
  if v_existing is not null then
    return jsonb_build_object('ok', true, 'battle_id', v_existing, 'already_exists', true); end if;
  if p_mode not in ('draft', '1v1', 'team', 'budget', 'auction') then
    return jsonb_build_object('ok', false, 'error', 'invalid-mode'); end if;
  if array_length(p_team_a, 1) is null or array_length(p_team_b, 1) is null
     or array_length(p_chars_a, 1) is null or array_length(p_chars_b, 1) is null then
    return jsonb_build_object('ok', false, 'error', 'empty-team'); end if;
  select count(*) into v_n from public.characters where id = any(p_chars_a) or id = any(p_chars_b);
  if v_n <> array_length(p_chars_a, 1) + array_length(p_chars_b, 1) then
    return jsonb_build_object('ok', false, 'error', 'invalid-character'); end if;
  insert into public.battles (room_code, mode, seed) values (p_room, p_mode, p_seed) returning id into v_battle;
  insert into public.battle_teams (battle_id, side, player_ids, character_ids)
    values (v_battle, 'A', p_team_a, p_chars_a), (v_battle, 'B', p_team_b, p_chars_b);
  return jsonb_build_object('ok', true, 'battle_id', v_battle);
exception when unique_violation then
  -- The unique index rejected the insert: a concurrent create_battle for
  -- this room won the race. Return the row that won, as above.
  select id into v_existing from public.battles where room_code = p_room order by created_at asc, id asc limit 1;
  if v_existing is not null then
    return jsonb_build_object('ok', true, 'battle_id', v_existing, 'already_exists', true); end if;
  raise;
end $$;
grant execute on function public.create_battle(text, text, text, uuid[], uuid[], text[], text[]) to anon, authenticated;

-- ---------- 4. record_battle_rounds: lock the battle row, keep the contract ----------
-- Same body as 0003, except the status read now takes FOR UPDATE (two
-- concurrent recorders serialise instead of both passing the "no rounds
-- yet" check) and a unique_violation from the new index maps to the same
-- 'rounds-already-recorded' error the client already handles.
create or replace function public.record_battle_rounds(p_battle uuid, p_rounds jsonb)
returns jsonb language plpgsql security definer as $$
declare v_status text; v_n int;
begin
  select status into v_status from public.battles where id = p_battle for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'battle-not-found'); end if;
  if v_status = 'complete' then return jsonb_build_object('ok', false, 'error', 'battle-complete'); end if;
  if exists (select 1 from public.battle_rounds where battle_id = p_battle) then
    return jsonb_build_object('ok', false, 'error', 'rounds-already-recorded'); end if;
  if not exists (
    select 1 from public.battle_teams
    where battle_id = p_battle and auth.uid() = any(player_ids)
  ) then
    return jsonb_build_object('ok', false, 'error', 'not-a-participant'); end if;
  if p_rounds is null or jsonb_array_length(p_rounds) = 0 then
    return jsonb_build_object('ok', false, 'error', 'empty-rounds'); end if;
  insert into public.battle_rounds (battle_id, round_no, log_text, a_score, b_score)
  select p_battle,
    (r->>'round_no')::int,
    r->>'log_text',
    coalesce((r->>'a_score')::numeric, 0),
    coalesce((r->>'b_score')::numeric, 0)
  from jsonb_array_elements(p_rounds) as r;
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'rounds', v_n);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'error', 'rounds-already-recorded');
end $$;
grant execute on function public.record_battle_rounds(uuid, jsonb) to anon, authenticated;

-- ---------- 5. complete_battle: XP exactly once per battle id (atomic guard) ----------
-- Same validations, same pre-checks and same repeat-call contract as 0002
-- ('already-complete', no XP — validate-rpc-tests T23–T25). The change is
-- structural: the result insert is now ON CONFLICT DO NOTHING RETURNING,
-- and the XP awards run ONLY when this call actually inserted the result
-- row. The result row is the XP token — even if two calls ever race past
-- the pre-check, only the inserter can pay XP.
create or replace function public.complete_battle(p_battle uuid, p_winner text, p_a_points int, p_b_points int, p_mvp text, p_explanation text)
returns jsonb language plpgsql security definer as $$
declare v_status text; v_team uuid[]; v_other uuid[]; v_inserted uuid;
begin
  if p_winner not in ('A', 'B') then return jsonb_build_object('ok', false, 'error', 'invalid-winner'); end if;
  if p_a_points < 0 or p_b_points < 0 then return jsonb_build_object('ok', false, 'error', 'invalid-points'); end if;
  if p_mvp is not null and not exists (select 1 from public.characters where id = p_mvp) then
    return jsonb_build_object('ok', false, 'error', 'invalid-mvp'); end if;
  select status into v_status from public.battles where id = p_battle for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'battle-not-found'); end if;
  if v_status = 'complete' or exists (select 1 from public.battle_results where battle_id = p_battle) then
    return jsonb_build_object('ok', false, 'error', 'already-complete'); end if;
  select player_ids into v_team from public.battle_teams where battle_id = p_battle and side = p_winner;
  select player_ids into v_other from public.battle_teams where battle_id = p_battle and side <> p_winner;
  if v_team is null or v_other is null then
    return jsonb_build_object('ok', false, 'error', 'teams-not-found'); end if;
  insert into public.battle_results (battle_id, winner, a_points, b_points, mvp_character_id, explanation)
  values (p_battle, p_winner, p_a_points, p_b_points, p_mvp, p_explanation)
  on conflict (battle_id) do nothing
  returning battle_id into v_inserted;
  if v_inserted is null then
    return jsonb_build_object('ok', false, 'error', 'already-complete'); end if;
  update public.battles set status = 'complete' where id = p_battle;
  -- Winners +100 XP, losers +25 XP — runs only for the call that inserted
  -- the result row, so exactly once per battle id.
  insert into public.player_statistics (user_id, battles, wins, xp)
  select unnest(v_team), 1, 1, 100 on conflict (user_id) do update set battles = player_statistics.battles + 1, wins = player_statistics.wins + 1, xp = player_statistics.xp + 100, updated_at = now();
  insert into public.player_statistics (user_id, battles, losses, xp)
  select unnest(v_other), 1, 1, 25 on conflict (user_id) do update set battles = player_statistics.battles + 1, losses = player_statistics.losses + 1, xp = player_statistics.xp + 25, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;
grant execute on function public.complete_battle(uuid, text, int, int, text, text) to anon, authenticated;
