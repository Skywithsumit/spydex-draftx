-- SPYDEX DRAFTX — 0024: Multiplayer Room Role Draft (14 Games, Phase 1, Mode 1)
-- DRAFTED ONLY — do NOT run against live Supabase yet.
-- Run AFTER 0001–0023 in the Supabase SQL editor. Idempotent: safe to re-run.
--
-- RULES (same as src/lib/role-draft-room.ts — the RPCs re-check them
-- server-side; never trust client scores):
--   * 2–8 players; anime naruto / one-piece / jujutsu-kaisen / all;
--     role_count 3–8 (default 6); style fair/chaos; goal high-score/beat-boss.
--   * Each round one blind offer per player; Fair = same tier per round,
--     Chaos = per-player tiers (tiers are drawn server-side from the room
--     seed; the client never picks its own character).
--   * No character repeats within a game across all players:
--     UNIQUE (room_code, character_id) on role_draft_picks.
--   * A filled role cannot be picked again:
--     UNIQUE (room_code, player_id, role_index).
--   * Turn order is snake (join order, reversed on even rounds) — enforced
--     in role_draft_pick under a row lock on the room row.
--   * Beat the Boss: the boss (highest-rated villain in the pool) is
--     excluded from every offer; role_draft_finish computes team scores
--     server-side from the stored role-stat mapping (see the SQL comment
--     in role_draft_finish) and compares each team to the boss benchmark.
--   * XP uses the existing solo rule (0016 award_role_draft_xp, +25
--     complete / +75 boss win, one award per draft id `rd-room-<code>`);
--     this migration does NOT invent a second XP path.
-- NOTE: pg-mem (scripts/validate-migrations.ts) does not execute PL/pgSQL
-- SECURITY DEFINER function bodies, so the RPCs are reported as a known
-- pg-mem limitation, not a real failure. A live Supabase run is still
-- required to verify them. Character ratings live in the seed data
-- (supabase/seed.sql) — the RPCs read them from public.characters via the
-- character_forms view pattern used by the existing draft RPCs; where a
-- rating is unavailable the RPC fails closed instead of inventing one.

-- ---------- 1. rooms table ----------
create table if not exists public.role_draft_rooms (
  code text primary key check (code ~ '^[A-Z0-9]{6}$'),
  host_id uuid not null references public.profiles(id) on delete cascade,
  anime text not null check (anime in ('naruto', 'one-piece', 'jujutsu-kaisen', 'all')),
  style text not null check (style in ('fair', 'chaos')),
  goal text not null check (goal in ('high-score', 'beat-boss')),
  role_count int not null default 6 check (role_count between 3 and 8),
  speed text not null default 'normal' check (speed in ('fast', 'normal', 'relaxed', 'chill')),
  status text not null default 'lobby' check (status in ('lobby', 'playing', 'complete')),
  seed text not null,
  boss_id text,
  current_round int not null default 1 check (current_round >= 1),
  current_turn_index int not null default 0 check (current_turn_index >= 0),
  turn_deadline_at timestamptz,
  created_at timestamptz not null default now()
);
-- NOTE: the "members read role draft rooms" policy lives AFTER the
-- role_draft_members table below: it references role_draft_members, and
-- Postgres validates policy subqueries at CREATE POLICY time, so creating
-- it here fails with 42P01 (found live 2026-12-09 13:35 IST).

-- ---------- 2. members (join order = turn order) ----------
create table if not exists public.role_draft_members (
  room_code text not null references public.role_draft_rooms(code) on delete cascade,
  player_id uuid not null references public.profiles(id) on delete cascade,
  player_name text not null,
  join_order int not null,
  primary key (room_code, player_id),
  unique (room_code, join_order)
);
alter table public.role_draft_members enable row level security;
drop policy if exists "members read role draft members" on public.role_draft_members;
create policy "members read role draft members" on public.role_draft_members for select using (
  exists (select 1 from public.role_draft_members m where m.room_code = role_draft_members.room_code and m.player_id = auth.uid())
);
grant select on public.role_draft_members to anon, authenticated;

-- Rooms policy (moved here: it references role_draft_members, which must
-- exist before CREATE POLICY validates it — see note in section 1).
alter table public.role_draft_rooms enable row level security;
drop policy if exists "members read role draft rooms" on public.role_draft_rooms;
create policy "members read role draft rooms" on public.role_draft_rooms for select using (
  auth.uid() = host_id
  or exists (select 1 from public.role_draft_members m where m.room_code = role_draft_rooms.code and m.player_id = auth.uid())
);
grant select on public.role_draft_rooms to anon, authenticated;

-- ---------- 3. offers (one blind card per player per round) ----------
create table if not exists public.role_draft_offers (
  room_code text not null references public.role_draft_rooms(code) on delete cascade,
  round_no int not null,
  player_id uuid not null references public.profiles(id) on delete cascade,
  character_id text not null,
  tier text not null check (tier in ('S', 'A', 'B', 'C')),
  is_fill boolean not null default false,
  primary key (room_code, round_no, player_id)
);
alter table public.role_draft_offers enable row level security;
-- A player reads only their own offer for the current round (the card is
-- blind until drafted — other players' cards stay hidden).
drop policy if exists "own role draft offer only" on public.role_draft_offers;
create policy "own role draft offer only" on public.role_draft_offers for select using (auth.uid() = player_id);
grant select on public.role_draft_offers to anon, authenticated;

-- ---------- 4. picks (no repeats, no double-filled roles) ----------
create table if not exists public.role_draft_picks (
  room_code text not null references public.role_draft_rooms(code) on delete cascade,
  player_id uuid not null references public.profiles(id) on delete cascade,
  role_index int not null check (role_index between 0 and 7),
  character_id text not null,
  auto_assigned boolean not null default false,
  picked_at timestamptz not null default now(),
  primary key (room_code, player_id, role_index),
  unique (room_code, character_id)
);
alter table public.role_draft_picks enable row level security;
drop policy if exists "members read role draft picks" on public.role_draft_picks;
create policy "members read role draft picks" on public.role_draft_picks for select using (
  exists (select 1 from public.role_draft_members m where m.room_code = role_draft_picks.room_code and m.player_id = auth.uid())
);
grant select on public.role_draft_picks to anon, authenticated;

-- ---------- 5. results (server-computed, one row per player) ----------
create table if not exists public.role_draft_results (
  room_code text not null references public.role_draft_rooms(code) on delete cascade,
  player_id uuid not null references public.profiles(id) on delete cascade,
  team_score numeric(6,1) not null,
  best_role numeric(6,1) not null,
  boss_won boolean,
  rank int not null,
  finished_at timestamptz not null,
  primary key (room_code, player_id)
);
alter table public.role_draft_results enable row level security;
drop policy if exists "members read role draft results" on public.role_draft_results;
create policy "members read role draft results" on public.role_draft_results for select using (
  exists (select 1 from public.role_draft_members m where m.room_code = role_draft_results.room_code and m.player_id = auth.uid())
);
grant select on public.role_draft_results to anon, authenticated;

-- ---------- 6. RPC: create_role_draft_room ----------
create or replace function public.create_role_draft_room(
  p_code text, p_anime text, p_style text, p_goal text,
  p_role_count int, p_speed text, p_seed text, p_boss_id text
)
returns jsonb language plpgsql security definer as $$
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'not-logged-in'); end if;
  if p_code is null or p_code !~ '^[A-Z0-9]{6}$' then return jsonb_build_object('ok', false, 'error', 'invalid-room-code'); end if;
  if p_anime not in ('naruto', 'one-piece', 'jujutsu-kaisen', 'all') then return jsonb_build_object('ok', false, 'error', 'invalid-anime'); end if;
  if p_style not in ('fair', 'chaos') then return jsonb_build_object('ok', false, 'error', 'invalid-style'); end if;
  if p_goal not in ('high-score', 'beat-boss') then return jsonb_build_object('ok', false, 'error', 'invalid-goal'); end if;
  if p_role_count is null or p_role_count < 3 or p_role_count > 8 then return jsonb_build_object('ok', false, 'error', 'invalid-role-count'); end if;
  if p_speed not in ('fast', 'normal', 'relaxed', 'chill') then return jsonb_build_object('ok', false, 'error', 'invalid-speed'); end if;
  if p_goal = 'beat-boss' and (p_boss_id is null or char_length(p_boss_id) = 0) then return jsonb_build_object('ok', false, 'error', 'invalid-boss'); end if;
  insert into public.role_draft_rooms (code, host_id, anime, style, goal, role_count, speed, seed, boss_id)
    values (p_code, auth.uid(), p_anime, p_style, p_goal, p_role_count, p_speed, p_seed, p_boss_id);
  insert into public.role_draft_members (room_code, player_id, player_name, join_order)
    select p_code, auth.uid(), coalesce(username, 'Host'), 0 from public.profiles where id = auth.uid();
  return jsonb_build_object('ok', true, 'code', p_code);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'error', 'room-exists');
end $$;
grant execute on function public.create_role_draft_room(text, text, text, text, int, text, text, text) to anon, authenticated;

-- ---------- 7. RPC: join_role_draft_room ----------
create or replace function public.join_role_draft_room(p_code text)
returns jsonb language plpgsql security definer as $$
declare
  v_status text;
  v_count int;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'not-logged-in'); end if;
  select status into v_status from public.role_draft_rooms where code = p_code for update;
  if v_status is null then return jsonb_build_object('ok', false, 'error', 'room-not-found'); end if;
  if v_status <> 'lobby' then return jsonb_build_object('ok', false, 'error', 'game-started'); end if;
  select count(*) into v_count from public.role_draft_members where room_code = p_code;
  if v_count >= 8 then return jsonb_build_object('ok', false, 'error', 'room-full'); end if;
  insert into public.role_draft_members (room_code, player_id, player_name, join_order)
    select p_code, auth.uid(), coalesce(username, 'Player'), v_count from public.profiles where id = auth.uid()
    on conflict (room_code, player_id) do nothing;
  return jsonb_build_object('ok', true, 'code', p_code);
end $$;
grant execute on function public.join_role_draft_room(text) to anon, authenticated;

-- ---------- 8. Offer dealing (server-side, deterministic per room seed) ----------
-- Fair: one weighted tier draw per round (bag C15/B40/A30/S15, same
-- proportions as the TypeScript engine's pickWeightedTier). Chaos: one
-- draw per player per round. Characters come from the anime pool first;
-- when the pool is exhausted for the tier, the full roster fills the rest
-- (is_fill = true) — never invented, never repeated (picks + this round's
-- offers are both excluded). The boss is always excluded.
create or replace function public.deal_role_draft_round(p_code text, p_round int)
returns void language plpgsql security definer as $$
declare
  v_room public.role_draft_rooms%rowtype;
  v_member record;
  v_tier_idx int;
  v_tier text;
  v_char text;
  v_fill boolean;
begin
  select * into v_room from public.role_draft_rooms where code = p_code;
  if v_room.code is null then return; end if;
  for v_member in select player_id, join_order from public.role_draft_members where room_code = p_code order by join_order loop
    if v_room.style = 'fair' then
      v_tier_idx := abs(hashtext(v_room.seed || '-round-' || p_round)) % 20;
    else
      v_tier_idx := abs(hashtext(v_room.seed || '-round-' || p_round || '-player-' || v_member.join_order)) % 20;
    end if;
    v_tier := case when v_tier_idx < 3 then 'C' when v_tier_idx < 11 then 'B' when v_tier_idx < 17 then 'A' else 'S' end;
    v_char := null; v_fill := false;
    select c.id into v_char from public.characters c join public.character_ratings r on r.character_id = c.id
      where (v_room.anime = 'all' or c.universe_id = v_room.anime)
      and (case when r.overall >= 95 then 'S' when r.overall >= 92 then 'A' when r.overall >= 90 then 'B' else 'C' end) = v_tier
      and c.id <> coalesce(v_room.boss_id, '')
      and c.id not in (select character_id from public.role_draft_picks where room_code = p_code)
      and c.id not in (select character_id from public.role_draft_offers where room_code = p_code and round_no = p_round)
      order by md5(v_room.seed || p_round || v_member.player_id || c.id) limit 1;
    if v_char is null then
      select c.id into v_char from public.characters c
        where (v_room.anime = 'all' or c.universe_id = v_room.anime)
        and c.id <> coalesce(v_room.boss_id, '')
        and c.id not in (select character_id from public.role_draft_picks where room_code = p_code)
        and c.id not in (select character_id from public.role_draft_offers where room_code = p_code and round_no = p_round)
        order by md5(v_room.seed || p_round || v_member.player_id || c.id) limit 1;
    end if;
    if v_char is null then
      v_fill := true;
      select c.id into v_char from public.characters c join public.character_ratings r on r.character_id = c.id
        where (case when r.overall >= 95 then 'S' when r.overall >= 92 then 'A' when r.overall >= 90 then 'B' else 'C' end) = v_tier
        and c.id <> coalesce(v_room.boss_id, '')
        and c.id not in (select character_id from public.role_draft_picks where room_code = p_code)
        and c.id not in (select character_id from public.role_draft_offers where room_code = p_code and round_no = p_round)
        order by md5(v_room.seed || p_round || v_member.player_id || c.id) limit 1;
    end if;
    if v_char is null then
      v_fill := true;
      select c.id into v_char from public.characters c
        where c.id <> coalesce(v_room.boss_id, '')
        and c.id not in (select character_id from public.role_draft_picks where room_code = p_code)
        and c.id not in (select character_id from public.role_draft_offers where room_code = p_code and round_no = p_round)
        order by md5(v_room.seed || p_round || v_member.player_id || c.id) limit 1;
    end if;
    if v_char is not null then
      insert into public.role_draft_offers (room_code, round_no, player_id, character_id, tier, is_fill)
        values (p_code, p_round, v_member.player_id, v_char, v_tier, v_fill)
        on conflict (room_code, round_no, player_id) do nothing;
    end if;
  end loop;
end $$;
grant execute on function public.deal_role_draft_round(text, int) to anon, authenticated;

-- ---------- 9. RPC: start_role_draft_game ----------
create or replace function public.start_role_draft_game(p_code text)
returns jsonb language plpgsql security definer as $$
declare
  v_room public.role_draft_rooms%rowtype;
  v_count int;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'not-logged-in'); end if;
  select * into v_room from public.role_draft_rooms where code = p_code for update;
  if v_room.code is null then return jsonb_build_object('ok', false, 'error', 'room-not-found'); end if;
  if v_room.host_id is distinct from auth.uid() then return jsonb_build_object('ok', false, 'error', 'not-host'); end if;
  if v_room.status <> 'lobby' then return jsonb_build_object('ok', false, 'error', 'game-not-in-lobby'); end if;
  select count(*) into v_count from public.role_draft_members where room_code = p_code;
  if v_count < 2 then return jsonb_build_object('ok', false, 'error', 'not-enough-players'); end if;
  update public.role_draft_rooms set status = 'playing', current_round = 1, current_turn_index = 0,
    turn_deadline_at = now() + (case speed when 'fast' then interval '21 seconds' when 'relaxed' then interval '45 seconds' when 'chill' then interval '60 seconds' else interval '30 seconds' end)
    where code = p_code;
  perform public.deal_role_draft_round(p_code, 1);
  return jsonb_build_object('ok', true, 'code', p_code);
end $$;
grant execute on function public.start_role_draft_game(text) to anon, authenticated;

-- ---------- 10. RPC: role_draft_pick ----------
-- Turn + role-empty + no-repeat checks under a row lock on the room.
-- The offered character comes from role_draft_offers (dealt server-side
-- at round start); the client only chooses the ROLE, never the character.
create or replace function public.role_draft_pick(p_code text, p_role_index int)
returns jsonb language plpgsql security definer as $$
declare
  v_room public.role_draft_rooms%rowtype;
  v_members uuid[];
  v_order uuid[];
  v_active uuid;
  v_offer text;
  v_picks int;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'not-logged-in'); end if;
  select * into v_room from public.role_draft_rooms where code = p_code for update;
  if v_room.code is null then return jsonb_build_object('ok', false, 'error', 'room-not-found'); end if;
  if v_room.status <> 'playing' then return jsonb_build_object('ok', false, 'error', 'game-not-active'); end if;
  if p_role_index is null or p_role_index < 0 or p_role_index >= v_room.role_count then return jsonb_build_object('ok', false, 'error', 'invalid-role'); end if;
  select array_agg(player_id order by join_order) into v_members from public.role_draft_members where room_code = p_code;
  if not (auth.uid() = any (v_members)) then return jsonb_build_object('ok', false, 'error', 'not-a-player'); end if;
  -- Snake order: odd rounds as-joined, even rounds reversed.
  v_order := case when v_room.current_round % 2 = 1 then v_members else (select array_agg(x order by ord desc) from unnest(v_members) with ordinality as t(x, ord)) end;
  v_active := v_order[v_room.current_turn_index + 1];
  if v_active is distinct from auth.uid() then return jsonb_build_object('ok', false, 'error', 'not-your-turn'); end if;
  select character_id into v_offer from public.role_draft_offers
    where room_code = p_code and round_no = v_room.current_round and player_id = auth.uid();
  if v_offer is null then return jsonb_build_object('ok', false, 'error', 'no-offer'); end if;
  insert into public.role_draft_picks (room_code, player_id, role_index, character_id)
    values (p_code, auth.uid(), p_role_index, v_offer);
  select count(*) into v_picks from public.role_draft_picks where room_code = p_code and player_id = auth.uid();
  if v_room.current_turn_index + 1 < array_length(v_order, 1) then
    update public.role_draft_rooms set current_turn_index = current_turn_index + 1,
      turn_deadline_at = now() + (case speed when 'fast' then interval '21 seconds' when 'relaxed' then interval '45 seconds' when 'chill' then interval '60 seconds' else interval '30 seconds' end)
      where code = p_code;
  elsif v_room.current_round < v_room.role_count then
    update public.role_draft_rooms set current_round = current_round + 1, current_turn_index = 0,
      turn_deadline_at = now() + (case speed when 'fast' then interval '21 seconds' when 'relaxed' then interval '45 seconds' when 'chill' then interval '60 seconds' else interval '30 seconds' end)
      where code = p_code;
    perform public.deal_role_draft_round(p_code, v_room.current_round + 1);
  else
    update public.role_draft_rooms set status = 'complete', turn_deadline_at = null where code = p_code;
  end if;
  return jsonb_build_object('ok', true, 'character_id', v_offer);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'error', 'role-filled-or-duplicate');
end $$;
grant execute on function public.role_draft_pick(text, int) to anon, authenticated;

-- ---------- 11. SQL role-score helper + RPC: role_draft_finish ----------
-- Role compatibility uses ONLY the 6 real rating dimensions in
-- public.character_ratings (attack/speed/durability/abilities/
-- intelligence/experience); the mapping per anime/role is the same table
-- as src/lib/role-draft-room.ts ROLE_SETS. Overall Power = the generated
-- `overall` column. A missing ratings row returns NULL and fails the
-- finish instead of inventing a score.
create or replace function public.role_draft_role_score(p_anime text, p_role_index int, p_character_id text)
returns numeric language sql stable security definer as $$
  select case
    when p_anime = 'naruto' then case p_role_index
      when 0 then round(0.7 * r.abilities + 0.3 * r.intelligence, 1)
      when 1 then round(0.7 * r.attack + 0.3 * r.speed, 1)
      when 2 then round(0.5 * r.abilities + 0.5 * r.intelligence, 1)
      when 3 then round(0.6 * r.abilities + 0.4 * r.durability, 1)
      when 4 then r.speed::numeric
      when 5 then r.intelligence::numeric
      when 6 then r.durability::numeric
      when 7 then r.overall
      end
    when p_anime = 'one-piece' then case p_role_index
      when 0 then round(0.7 * r.abilities + 0.3 * r.attack, 1)
      when 1 then round(0.6 * r.experience + 0.4 * r.durability, 1)
      when 2 then round(0.7 * r.attack + 0.3 * r.speed, 1)
      when 3 then r.speed::numeric
      when 4 then round(0.7 * r.attack + 0.3 * r.durability, 1)
      when 5 then r.durability::numeric
      when 6 then r.intelligence::numeric
      when 7 then r.overall
      end
    when p_anime = 'jujutsu-kaisen' then case p_role_index
      when 0 then round(0.7 * r.abilities + 0.3 * r.intelligence, 1)
      when 1 then round(0.6 * r.abilities + 0.4 * r.experience, 1)
      when 2 then round(0.6 * r.abilities + 0.4 * r.durability, 1)
      when 3 then r.speed::numeric
      when 4 then round(0.7 * r.attack + 0.3 * r.durability, 1)
      when 5 then r.intelligence::numeric
      when 6 then r.durability::numeric
      when 7 then r.overall
      end
    when p_anime = 'all' then case p_role_index
      when 0 then r.overall
      when 1 then r.overall
      when 2 then round(0.7 * r.durability + 0.3 * r.attack, 1)
      when 3 then round(0.6 * r.abilities + 0.4 * r.intelligence, 1)
      when 4 then round(0.6 * r.intelligence + 0.4 * r.experience, 1)
      when 5 then round(0.6 * r.attack + 0.4 * r.speed, 1)
      when 6 then round(0.7 * r.abilities + 0.3 * r.intelligence, 1)
      when 7 then round(0.6 * r.experience + 0.4 * r.abilities, 1)
      end
    end
  from public.character_ratings r where r.character_id = p_character_id;
$$;
grant execute on function public.role_draft_role_score(text, int, text) to anon, authenticated;

-- Computes scores server-side and writes role_draft_results idempotently.
-- Winner = highest team score; tie → highest single best role
-- contribution; further tie → earliest last-pick time. Boss benchmark =
-- the boss's own role scores × the same multipliers over the selected
-- roles; win iff team score >= benchmark. Only the host may finish, and
-- only once (a repeat call returns already_finished).
create or replace function public.role_draft_finish(p_code text)
returns jsonb language plpgsql security definer as $$
declare
  v_room public.role_draft_rooms%rowtype;
  v_benchmark numeric;
  v_missing int;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'not-logged-in'); end if;
  select * into v_room from public.role_draft_rooms where code = p_code for update;
  if v_room.code is null then return jsonb_build_object('ok', false, 'error', 'room-not-found'); end if;
  if v_room.status <> 'complete' then return jsonb_build_object('ok', false, 'error', 'game-not-complete'); end if;
  if v_room.host_id is distinct from auth.uid() then return jsonb_build_object('ok', false, 'error', 'not-host'); end if;
  if exists (select 1 from public.role_draft_results where room_code = p_code) then
    return jsonb_build_object('ok', true, 'already_finished', true);
  end if;
  -- Fail closed when any drafted character has no ratings row.
  select count(*) into v_missing from public.role_draft_picks p
    left join public.character_ratings r on r.character_id = p.character_id
    where p.room_code = p_code and r.character_id is null;
  if v_missing > 0 then return jsonb_build_object('ok', false, 'error', 'missing-ratings'); end if;
  -- Boss benchmark (null for High-score games).
  if v_room.boss_id is not null then
    select round(sum(public.role_draft_role_score(v_room.anime, gs.i, v_room.boss_id) * (case gs.i when 0 then 3 when 1 then 2 else 1 end)), 1)
      into v_benchmark from generate_series(0, v_room.role_count - 1) gs(i);
  end if;
  insert into public.role_draft_results (room_code, player_id, team_score, best_role, boss_won, rank, finished_at)
  select p_code, s.player_id,
    round(sum(s.contribution), 1),
    max(s.contribution),
    case when v_benchmark is null then null else round(sum(s.contribution), 1) >= v_benchmark end,
    row_number() over (order by round(sum(s.contribution), 1) desc, max(s.contribution) desc, max(s.finished_at) asc),
    max(s.finished_at)
  from (
    select pk.player_id,
      round(public.role_draft_role_score(v_room.anime, pk.role_index, pk.character_id)
        * (case pk.role_index when 0 then 3 when 1 then 2 else 1 end), 1) as contribution,
      max(pk.picked_at) over (partition by pk.player_id) as finished_at
    from public.role_draft_picks pk where pk.room_code = p_code
  ) s
  group by s.player_id;
  return jsonb_build_object('ok', true, 'already_finished', false);
end $$;
grant execute on function public.role_draft_finish(text) to anon, authenticated;
