-- SPYDEX DRAFTX — Migration 0002 (Phase 8 security hardening)
-- Run AFTER 0001_initial_schema.sql, in the Supabase SQL editor.
-- Fixes found by the Phase 8 audit of 0001 (see DEPLOYMENT.md § Security):
--   1. make_draft_pick did NOT enforce turn order (comment in 0001 admitted it).
--   2. complete_battle awarded XP on EVERY call — a second call double-paid XP.
--   3. Any user could set is_admin=true on their own profile (insert had no
--      check; update had no WITH CHECK on is_admin).
--   4. votes had no "closed" state — cast_vote could not know voting was over.
--   5. No server path existed to create a battle (battles had no insert policy
--      and no RPC), and achievements had no admin write policy.
--   6. Missing indexes on votes / draft_picks / battle_rounds / battles.
-- This file is idempotent where practical (IF NOT EXISTS / OR REPLACE /
-- DROP POLICY IF EXISTS). It has NOT been executed against a live database
-- in this repo — no Supabase project exists yet. Run it in the Supabase
-- SQL editor and confirm no errors before deploying.

-- ---------- 1. Voting: closed state ----------
alter table public.battles add column if not exists votes_closed boolean not null default false;

-- ---------- 2. Indexes ----------
create index if not exists idx_votes_battle on public.votes(battle_id, voter_id);
create index if not exists idx_picks_room_user on public.draft_picks(room_code, user_id);
create index if not exists idx_rounds_battle on public.battle_rounds(battle_id);
create index if not exists idx_battles_room on public.battles(room_code);
create index if not exists idx_room_players_room on public.room_players(room_code);

-- ---------- 3. is_admin escalation protection ----------
-- (a) New profiles can never be created as admin through the API.
drop policy if exists "insert own profile" on public.profiles;
create policy "insert own profile" on public.profiles for insert
  with check (auth.uid() = id and is_admin = false);
-- (b) Trigger backstop: only an existing admin (or the service role / direct
-- SQL, where auth.uid() is null, e.g. promoting the first admin from the
-- Supabase dashboard) may change is_admin. This blocks self-escalation even
-- if a future policy is loosened by mistake.
create or replace function public.prevent_is_admin_escalation()
returns trigger language plpgsql as $$
begin
  if old.is_admin is distinct from new.is_admin then
    if auth.uid() is null then
      return new; -- service role / direct SQL (dashboard promotion)
    end if;
    if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin) then
      raise exception 'is_admin can only be changed by an administrator';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_prevent_is_admin_escalation on public.profiles;
create trigger trg_prevent_is_admin_escalation
  before update on public.profiles
  for each row execute function public.prevent_is_admin_escalation();

-- ---------- 4. Missing admin / host policies ----------
drop policy if exists "admin write achievements" on public.achievements;
create policy "admin write achievements" on public.achievements for all
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin));
drop policy if exists "admin grant achievements" on public.user_achievements;
create policy "admin grant achievements" on public.user_achievements for insert
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin));
drop policy if exists "host deletes room" on public.rooms;
create policy "host deletes room" on public.rooms for delete
  using (auth.uid() = host_id);
-- NOTE (by design, not a gap): draft_picks, battles, battle_teams,
-- battle_results, battle_rounds, votes and player_statistics have NO direct
-- insert/update/delete policies. RLS denies direct writes; the only write
-- path is the SECURITY DEFINER RPCs below, which validate server-side.
-- player_statistics is written only by complete_battle (XP awards).

-- ---------- 5. make_draft_pick: full server-side turn enforcement ----------
create or replace function public.make_draft_pick(p_room text, p_character text)
returns jsonb language plpgsql security definer as $$
declare
  v_room public.rooms;
  v_players uuid[];
  v_total int;
  v_mine int;
  v_round int;
  v_idx int;
  v_active uuid;
begin
  select * into v_room from public.rooms where code = p_room for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'room-not-found'); end if;
  if v_room.status <> 'drafting' then return jsonb_build_object('ok', false, 'error', 'draft-not-active'); end if;
  if v_room.paused then return jsonb_build_object('ok', false, 'error', 'draft-paused'); end if;
  -- Caller must be a member of the room.
  if not exists (select 1 from public.room_players where room_code = p_room and user_id = auth.uid()) then
    return jsonb_build_object('ok', false, 'error', 'not-a-member'); end if;
  if not exists (select 1 from public.characters where id = p_character) then
    return jsonb_build_object('ok', false, 'error', 'invalid-character'); end if;
  if exists (select 1 from public.draft_picks where room_code = p_room and character_id = p_character) then
    return jsonb_build_object('ok', false, 'error', 'already-picked'); end if;
  -- Snake turn order from join order: round 1 as-joined, round 2 reversed, …
  select array_agg(user_id order by joined_at, user_id) into v_players
    from public.room_players where room_code = p_room;
  select count(*) into v_total from public.draft_picks where room_code = p_room;
  select count(*) into v_mine from public.draft_picks where room_code = p_room and user_id = auth.uid();
  if v_mine >= v_room.team_size then return jsonb_build_object('ok', false, 'error', 'team-full'); end if;
  v_round := floor(v_total::numeric / array_length(v_players, 1))::int + 1;
  if v_round > v_room.team_size then return jsonb_build_object('ok', false, 'error', 'draft-complete'); end if;
  v_idx := v_total % array_length(v_players, 1);
  v_active := case when v_round % 2 = 1 then v_players[v_idx + 1]
                   else v_players[array_length(v_players, 1) - v_idx] end;
  if v_active <> auth.uid() then return jsonb_build_object('ok', false, 'error', 'not-your-turn'); end if;
  insert into public.draft_picks (room_code, user_id, character_id, pick_order)
    values (p_room, auth.uid(), p_character, v_mine + 1);
  update public.rooms set current_round = v_round, current_turn_index = v_idx where code = p_room;
  return jsonb_build_object('ok', true, 'pick_order', v_mine + 1, 'round', v_round);
end $$;

-- ---------- 6. cast_vote: reject votes after voting closes ----------
create or replace function public.cast_vote(p_battle uuid, p_category text, p_choice text)
returns jsonb language plpgsql security definer as $$
declare v_side text; v_closed boolean;
begin
  if p_category not in ('team', 'strategy', 'pick') then
    return jsonb_build_object('ok', false, 'error', 'invalid-category'); end if;
  if p_choice not in ('A', 'B') then
    return jsonb_build_object('ok', false, 'error', 'invalid-choice'); end if;
  select votes_closed into v_closed from public.battles where id = p_battle;
  if not found then return jsonb_build_object('ok', false, 'error', 'battle-not-found'); end if;
  if v_closed then return jsonb_build_object('ok', false, 'error', 'votes-closed'); end if;
  select side into v_side from public.battle_teams where battle_id = p_battle and auth.uid() = any(player_ids);
  if v_side is not null and v_side = p_choice then
    return jsonb_build_object('ok', false, 'error', 'no-self-vote'); end if;
  insert into public.votes (battle_id, voter_id, category, choice) values (p_battle, auth.uid(), p_category, p_choice);
  return jsonb_build_object('ok', true);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'error', 'already-voted');
end $$;

-- ---------- 7. complete_battle: idempotent (XP awarded exactly once) ----------
create or replace function public.complete_battle(p_battle uuid, p_winner text, p_a_points int, p_b_points int, p_mvp text, p_explanation text)
returns jsonb language plpgsql security definer as $$
declare v_status text; v_team uuid[]; v_other uuid[];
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
  values (p_battle, p_winner, p_a_points, p_b_points, p_mvp, p_explanation);
  update public.battles set status = 'complete' where id = p_battle;
  -- Winners +100 XP, losers +25 XP — runs only once thanks to the guard above.
  insert into public.player_statistics (user_id, battles, wins, xp)
  select unnest(v_team), 1, 1, 100 on conflict (user_id) do update set battles = player_statistics.battles + 1, wins = player_statistics.wins + 1, xp = player_statistics.xp + 100, updated_at = now();
  insert into public.player_statistics (user_id, battles, losses, xp)
  select unnest(v_other), 1, 1, 25 on conflict (user_id) do update set battles = player_statistics.battles + 1, losses = player_statistics.losses + 1, xp = player_statistics.xp + 25, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;

-- ---------- 8. create_battle: the missing server path to start a battle ----------
create or replace function public.create_battle(p_room text, p_mode text, p_seed text, p_team_a uuid[], p_team_b uuid[], p_chars_a text[], p_chars_b text[])
returns jsonb language plpgsql security definer as $$
declare v_battle uuid; v_n int;
begin
  if not exists (select 1 from public.rooms where code = p_room) then
    return jsonb_build_object('ok', false, 'error', 'room-not-found'); end if;
  if not exists (select 1 from public.room_players where room_code = p_room and user_id = auth.uid()) then
    return jsonb_build_object('ok', false, 'error', 'not-a-member'); end if;
  if p_mode not in ('draft', '1v1', 'team') then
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
end $$;
