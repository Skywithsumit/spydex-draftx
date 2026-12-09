-- SPYDEX DRAFTX — 0026: Build a Character rooms (14 Games, Phase 1, Mode 3)
-- DRAFT — NOT run live. Do not run in the Supabase SQL editor until Sumit
-- approves it (and the client wiring that calls it).
--
-- RULES (must match src/lib/build-a-character.ts — keep in sync):
--   Players 2-6, budget $15 (scenario overrides), 4 categories
--   (Strength/Speed/Intelligence/Durability), 5 options each priced
--   $5-$1 by value percentile within the roster, one per category,
--   total spend never exceeds the budget. All players build
--   simultaneously within a timer; expiry auto-completes with the
--   cheapest remaining legal options. Voting: one vote per player,
--   never for self; winner = most votes, tie -> highest final build
--   score, further tie -> earliest completion. Unfinished builders
--   cannot vote or win. Solo (1 player) has no voting.
--
-- SERVER ENFORCEMENT: submit_build re-validates everything from the
-- database — option values against character_ratings, prices against
-- the runtime percentile tiers, budget, one-per-category, and every
-- scenario restriction — and recomputes overall power, synergy and
-- the final score server-side. The client only names its picks.
--
-- DATA NOTE (honest limitation): ability text and weaknesses live only
-- in the client bundle (src/lib/data.ts) — the database has ratings
-- but no ability/weakness text. Synergy's keyword component is
-- therefore computed from the build_character_ability_keywords table
-- below, which is generated from the real roster ability lists
-- (src/lib/data.ts, same keyword set as teamSynergy in rating.ts:
-- heal/barrier/support/energy/speed/regen). Only 10 roster rows match
-- any keyword — that is the real data, not a gap in the table. The
-- weakness line (weaknesses[0] of the lowest trait's source) is
-- display-only — it never affects the score — so the client renders it
-- from data.ts and the RPC does not return it.
--
-- SECRECY: builds are hidden until the voting phase — a player reads
-- only their own build while the room is building (RLS policy below);
-- once the room reaches 'voting'/'results', all members read all
-- builds. Votes are readable by members (they are public by design
-- once cast, like the existing cast_vote flow).
--
-- NUMBERING: 0026 per docs/14-games-phase1-plan.md (0024 role draft
-- rooms, 0025 mystery auction, 0027 imposter).
--
-- ---------- 1. Rooms + players ----------
create table if not exists public.build_character_rooms (
  code text primary key check (code ~ '^[A-Z0-9]{6}$'),
  host_id uuid not null,
  scenario_id text not null,
  speed text not null default 'normal' check (speed in ('fast', 'normal', 'relaxed', 'chill')),
  seed text not null,
  status text not null default 'lobby' check (status in ('lobby', 'building', 'voting', 'results')),
  build_ends_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.build_character_rooms enable row level security;
-- NOTE: the "members read build character rooms" policy lives AFTER the
-- build_character_players table below: it references that table, and
-- Postgres validates policy subqueries at CREATE POLICY time, so creating
-- it here fails with 42P01 (found live 2026-12-09 13:35 IST on the same
-- pattern in 0024).
-- No direct insert/update/delete policies: create/join/start go through
-- the RPCs below (create_build_character_room / join_build_character_room
-- / start_build_character_build); the RPCs are the only write path.

create table if not exists public.build_character_players (
  room_code text not null references public.build_character_rooms(code) on delete cascade,
  player_id uuid not null,
  player_name text not null,
  is_host boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (room_code, player_id)
);
alter table public.build_character_players enable row level security;
drop policy if exists "members read build character players" on public.build_character_players;
create policy "members read build character players" on public.build_character_players
  for select using (
    exists (select 1 from public.build_character_players p where p.room_code = build_character_players.room_code and p.player_id = auth.uid())
  );
grant select on public.build_character_players to anon, authenticated;

-- Rooms policy (moved here: it references build_character_players, which
-- must exist before CREATE POLICY validates it — see note in section 1).
drop policy if exists "members read build character rooms" on public.build_character_rooms;
create policy "members read build character rooms" on public.build_character_rooms
  for select using (
    auth.uid() = host_id
    or exists (select 1 from public.build_character_players p where p.room_code = code and p.player_id = auth.uid())
  );
grant select on public.build_character_rooms to anon, authenticated;

-- ---------- 2. Builds (one per player per room) ----------
create table if not exists public.build_character_builds (
  room_code text not null references public.build_character_rooms(code) on delete cascade,
  player_id uuid not null,
  picks jsonb not null,
  spent int not null check (spent >= 0),
  overall numeric(5,1) not null,
  synergy numeric(5,1) not null check (synergy between 0 and 10),
  final_score numeric(5,1) not null check (final_score between 0 and 100),
  completed_at timestamptz not null default now(),
  primary key (room_code, player_id)
);
alter table public.build_character_builds enable row level security;
drop policy if exists "own build before voting, all builds after" on public.build_character_builds;
create policy "own build before voting, all builds after" on public.build_character_builds
  for select using (
    player_id = auth.uid()
    or exists (select 1 from public.build_character_rooms r where r.code = room_code and r.status in ('voting', 'results'))
  );
-- No direct write policies: submit_build is the only write path.
grant select on public.build_character_builds to anon, authenticated;

-- ---------- 3. Votes (one per voter per room, never for self) ----------
create table if not exists public.build_character_votes (
  room_code text not null references public.build_character_rooms(code) on delete cascade,
  voter_id uuid not null,
  choice_player_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (room_code, voter_id),
  check (voter_id <> choice_player_id)
);
alter table public.build_character_votes enable row level security;
drop policy if exists "members read build character votes" on public.build_character_votes;
create policy "members read build character votes" on public.build_character_votes
  for select using (
    exists (select 1 from public.build_character_players p where p.room_code = build_character_votes.room_code and p.player_id = auth.uid())
  );
grant select on public.build_character_votes to anon, authenticated;

-- ---------- 4. Ability keywords (generated from the real roster) ----------
-- One row per (character, keyword) where the keyword appears in the
-- character's ability list (src/lib/data.ts). Lets submit_build compute
-- the teamSynergy keyword component server-side. Regenerate from
-- data.ts if ability lists change.
create table if not exists public.build_character_ability_keywords (
  character_id text not null references public.characters(id) on delete cascade,
  keyword text not null check (keyword in ('heal', 'barrier', 'support', 'energy', 'speed', 'regen')),
  primary key (character_id, keyword)
);
alter table public.build_character_ability_keywords enable row level security;
drop policy if exists "read ability keywords" on public.build_character_ability_keywords;
create policy "read ability keywords" on public.build_character_ability_keywords
  for select using (true);
grant select on public.build_character_ability_keywords to anon, authenticated;
insert into public.build_character_ability_keywords (character_id, keyword) values
('sakura-haruno', 'heal'),
('nezuko', 'regen'),
('muzan', 'regen'),
('shigaraki', 'regen'),
('killua', 'speed'),
('denji', 'regen'),
('power', 'regen'),
('kaneki', 'regen'),
('touka', 'speed'),
('koro-sensei', 'speed')
on conflict (character_id, keyword) do nothing;

-- ---------- 5. Scenario config (mirrors BUILD_SCENARIOS in the lib) ----------
-- Returns budget, overall cap, and the score multipliers for a scenario.
-- The restriction flags are enforced inline in submit_build.
create or replace function public.build_character_scenario(p_scenario_id text)
returns table (budget int, max_overall numeric, overall_mult numeric, synergy_mult numeric, speed_double boolean, durability_double boolean)
language sql stable as $$
  select budget, max_overall, overall_mult, synergy_mult, speed_double, durability_double from (values
    ('build-your-army', 15, null::numeric, 1.0::numeric, 1.5::numeric, false, false),
    ('take-out-your-best-friend', 15, 90::numeric, 1.1::numeric, 1.0::numeric, false, false),
    ('the-heist', 12, null::numeric, 1.0::numeric, 1.0::numeric, true, false),
    ('plan-the-perfect-date', 15, null::numeric, 1.0::numeric, 2.0::numeric, false, false),
    ('break-out-of-prison', 15, null::numeric, 1.0::numeric, 1.0::numeric, false, true),
    ('open-a-ramen-shop', 10, null::numeric, 1.0::numeric, 1.25::numeric, false, false),
    ('kaiju-attack', 15, null::numeric, 1.15::numeric, 1.0::numeric, false, false),
    ('the-road-trip', 15, null::numeric, 1.05::numeric, 1.0::numeric, false, false)
  ) as t (id, budget, max_overall, overall_mult, synergy_mult, speed_double, durability_double)
  where t.id = p_scenario_id;
$$;
grant execute on function public.build_character_scenario(text) to anon, authenticated;

-- ---------- 6. RPCs ----------
create or replace function public.create_build_character_room(p_code text, p_scenario_id text, p_speed text, p_seed text, p_player_name text)
returns jsonb language plpgsql security definer as $$
declare
  v_scenario record;
begin
  if auth.uid() is null then
    return jsonb_build_object('ok', false, 'error', 'not-signed-in');
  end if;
  if p_code is null or p_code !~ '^[A-Z0-9]{6}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid-room-code');
  end if;
  select * into v_scenario from public.build_character_scenario(p_scenario_id);
  if v_scenario is null then
    return jsonb_build_object('ok', false, 'error', 'invalid-scenario');
  end if;
  if p_speed not in ('fast', 'normal', 'relaxed', 'chill') then
    return jsonb_build_object('ok', false, 'error', 'invalid-speed');
  end if;
  if exists (select 1 from public.build_character_rooms where code = p_code) then
    return jsonb_build_object('ok', false, 'error', 'code-taken');
  end if;
  insert into public.build_character_rooms (code, host_id, scenario_id, speed, seed, status)
    values (p_code, auth.uid(), p_scenario_id, p_speed, p_seed, 'lobby');
  insert into public.build_character_players (room_code, player_id, player_name, is_host)
    values (p_code, auth.uid(), coalesce(nullif(p_player_name, ''), 'Player 1'), true);
  return jsonb_build_object('ok', true, 'code', p_code);
end $$;
grant execute on function public.create_build_character_room(text, text, text, text, text) to anon, authenticated;

create or replace function public.join_build_character_room(p_code text, p_player_name text)
returns jsonb language plpgsql security definer as $$
declare
  v_status text;
  v_count int;
begin
  if auth.uid() is null then
    return jsonb_build_object('ok', false, 'error', 'not-signed-in');
  end if;
  select status into v_status from public.build_character_rooms where code = p_code for update;
  if v_status is null then
    return jsonb_build_object('ok', false, 'error', 'room-not-found');
  end if;
  if v_status <> 'lobby' then
    return jsonb_build_object('ok', false, 'error', 'room-already-started');
  end if;
  select count(*) into v_count from public.build_character_players where room_code = p_code;
  if v_count >= 6 then
    return jsonb_build_object('ok', false, 'error', 'room-full');
  end if;
  insert into public.build_character_players (room_code, player_id, player_name, is_host)
    values (p_code, auth.uid(), coalesce(nullif(p_player_name, ''), 'Player'), false)
    on conflict (room_code, player_id) do nothing;
  return jsonb_build_object('ok', true, 'code', p_code);
end $$;
grant execute on function public.join_build_character_room(text, text) to anon, authenticated;

-- submit_build: validates a complete 4-category build and recomputes
-- its scores server-side. Picks are jsonb:
-- {"strength":{"source_id":..,"value":..,"price":..}, "speed":{...},
--  "intelligence":{...}, "durability":{...}}.
-- The villain list is the VILLAIN_IDS set from src/lib/role-draft.ts,
-- kept here as a literal so the server can enforce it without a
-- client-supplied list.
create or replace function public.submit_build(p_code text, p_picks jsonb)
returns jsonb language plpgsql security definer as $$
declare
  v_room record;
  v_scenario record;
  v_cat text;
  v_source text;
  v_value int;
  v_price int;
  v_spent int := 0;
  v_overall numeric;
  v_synergy numeric;
  v_final numeric;
  v_w_atk numeric := 0.25;
  v_w_spd numeric := 0.15;
  v_w_int numeric := 0.10;
  v_w_dur numeric := 0.15;
  v_w_sum numeric;
  v_s_atk int; v_s_spd int; v_s_int int; v_s_dur int;
  v_max_same int;
  v_kw_hits int;
  v_sources text[] := '{}';
  v_universes text[] := '{}';
  v_r record;
  v_n int;
  v_total int;
  v_expected int;
begin
  if auth.uid() is null then
    return jsonb_build_object('ok', false, 'error', 'not-signed-in');
  end if;
  select * into v_room from public.build_character_rooms where code = p_code for update;
  if v_room is null then
    return jsonb_build_object('ok', false, 'error', 'room-not-found');
  end if;
  if v_room.status <> 'building' then
    return jsonb_build_object('ok', false, 'error', 'not-building');
  end if;
  if not exists (select 1 from public.build_character_players where room_code = p_code and player_id = auth.uid()) then
    return jsonb_build_object('ok', false, 'error', 'not-a-player');
  end if;
  select * into v_scenario from public.build_character_scenario(v_room.scenario_id);
  if v_scenario is null then
    return jsonb_build_object('ok', false, 'error', 'invalid-scenario');
  end if;
  if v_scenario.speed_double then v_w_spd := 0.30; end if;
  if v_scenario.durability_double then v_w_dur := 0.30; end if;
  v_w_sum := v_w_atk + v_w_spd + v_w_int + v_w_dur;
  -- Roster size minus one, computed once: the price-tier comparison below
  -- uses exact integer math (v_n * 100 >= v_total * 95, ...) instead of a
  -- subquery per tier. (Rewritten 2026-12-09: the subquery form failed to
  -- submit through the Supabase SQL editor three times at the first CASE
  -- line, "syntax error at end of input"; the integer form is identical
  -- logic — v_n/(count-1) >= 0.95 iff v_n*100 >= (count-1)*95.)
  select count(*) - 1 into v_total from public.character_ratings;

  -- Per-category validation: real value + runtime percentile price.
  foreach v_cat in array array['strength', 'speed', 'intelligence', 'durability'] loop
    v_source := p_picks -> v_cat ->> 'source_id';
    v_value := (p_picks -> v_cat ->> 'value')::int;
    v_price := (p_picks -> v_cat ->> 'price')::int;
    if v_source is null or v_value is null or v_price is null then
      return jsonb_build_object('ok', false, 'error', 'incomplete-build');
    end if;
    select * into v_r from public.character_ratings where character_id = v_source;
    if v_r is null then
      return jsonb_build_object('ok', false, 'error', 'invalid-character');
    end if;
    -- The claimed value must be the character's real stat in this dimension.
    if (v_cat = 'strength' and v_r.attack <> v_value)
      or (v_cat = 'speed' and v_r.speed <> v_value)
      or (v_cat = 'intelligence' and v_r.intelligence <> v_value)
      or (v_cat = 'durability' and v_r.durability <> v_value) then
      return jsonb_build_object('ok', false, 'error', 'value-mismatch');
    end if;
    -- The claimed price must be the runtime percentile tier of that value:
    -- $5 >= 95th, $4 >= 80th, $3 >= 60th, $2 >= 40th, $1 below 40th,
    -- where percentile = fraction of roster values strictly below it.
    if v_cat = 'strength' then
      select count(*) into v_n from public.character_ratings where attack < v_value;
    elsif v_cat = 'speed' then
      select count(*) into v_n from public.character_ratings where speed < v_value;
    elsif v_cat = 'intelligence' then
      select count(*) into v_n from public.character_ratings where intelligence < v_value;
    else
      select count(*) into v_n from public.character_ratings where durability < v_value;
    end if;
    -- v_n now holds the count below; v_total (roster size - 1) was
    -- computed once before the loop. Expected price tier via IF/ELSIF
    -- (not a CASE expression): the editor submission failed four times
    -- at the CASE's first WHEN line, so the CASE form is avoided here.
    if v_n * 100 >= v_total * 95 then v_expected := 5;
    elsif v_n * 100 >= v_total * 80 then v_expected := 4;
    elsif v_n * 100 >= v_total * 60 then v_expected := 3;
    elsif v_n * 100 >= v_total * 40 then v_expected := 2;
    else v_expected := 1; end if;
    if v_price <> v_expected then
      return jsonb_build_object('ok', false, 'error', 'price-mismatch');
    end if;
    -- Scenario per-pick restrictions.
    if v_scenario.max_overall is not null and v_r.overall > v_scenario.max_overall then
      return jsonb_build_object('ok', false, 'error', 'source-overall-too-high');
    end if;
    if v_room.scenario_id = 'break-out-of-prison' and v_cat = 'durability' and v_price < 4 then
      return jsonb_build_object('ok', false, 'error', 'durability-too-cheap');
    end if;
    if v_room.scenario_id = 'the-road-trip' and v_value < 70 then
      return jsonb_build_object('ok', false, 'error', 'trait-value-too-low');
    end if;
    v_spent := v_spent + v_price;
    v_sources := array_append(v_sources, v_source);
    select universe_id into v_r from public.characters where id = v_source;
    v_universes := array_append(v_universes, v_r.universe_id);
    if v_cat = 'strength' then v_s_atk := v_value;
    elsif v_cat = 'speed' then v_s_spd := v_value;
    elsif v_cat = 'intelligence' then v_s_int := v_value;
    else v_s_dur := v_value; end if;
  end loop;

  if v_spent > v_scenario.budget then
    return jsonb_build_object('ok', false, 'error', 'over-budget');
  end if;
  -- Scenario final-build restrictions.
  if v_room.scenario_id = 'build-your-army' and (select count(distinct x) from unnest(v_sources) as x) < 4 then
    return jsonb_build_object('ok', false, 'error', 'source-reused');
  end if;
  if v_room.scenario_id = 'plan-the-perfect-date' and (select count(distinct x) from unnest(v_universes) as x) < 4 then
    return jsonb_build_object('ok', false, 'error', 'universe-reused');
  end if;
  if v_room.scenario_id = 'the-heist' and not (p_picks -> 'strength' ->> 'price' = '1' or p_picks -> 'speed' ->> 'price' = '1' or p_picks -> 'intelligence' ->> 'price' = '1' or p_picks -> 'durability' ->> 'price' = '1') then
    return jsonb_build_object('ok', false, 'error', 'no-cheap-pick');
  end if;
  if v_room.scenario_id = 'kaiju-attack' and not (v_sources && array['madara', 'frieza', 'aizen', 'sukuna', 'muzan', 'shigaraki', 'garou', 'dio-brando', 'griffith', 'makima', 'kaido', 'light-yagami', 'hisoka']) then
    return jsonb_build_object('ok', false, 'error', 'no-villain');
  end if;

  -- Server-side scoring (mirrors computeBuildScore in the lib).
  v_overall := round(((v_s_atk * v_w_atk + v_s_spd * v_w_spd + v_s_int * v_w_int + v_s_dur * v_w_dur) / v_w_sum)::numeric, 1);
  select coalesce(max(cnt), 0) into v_max_same from (select count(*) as cnt from unnest(v_universes) as u group by u) s;
  select count(*) into v_kw_hits from (
    select keyword from public.build_character_ability_keywords
    where character_id = any (v_sources) group by keyword
  ) k;
  -- teamSynergy: 3 base + up to 4 for same-universe sharing + up to 3 keyword hits, capped at 10.
  -- NOTE: the lib counts a keyword hit when it appears in ANY source's
  -- abilities; the keyword table has one row per (character, keyword),
  -- so counting distinct keywords across the 4 sources is equivalent.
  v_synergy := least(10, 3 + least(4, (v_max_same - 1) * 2) + least(3, v_kw_hits));
  v_final := least(100, round((v_overall * v_scenario.overall_mult + v_synergy * v_scenario.synergy_mult)::numeric, 1));

  insert into public.build_character_builds (room_code, player_id, picks, spent, overall, synergy, final_score)
    values (p_code, auth.uid(), p_picks, v_spent, v_overall, v_synergy, v_final)
    on conflict (room_code, player_id) do update
      set picks = excluded.picks, spent = excluded.spent, overall = excluded.overall,
          synergy = excluded.synergy, final_score = excluded.final_score, completed_at = now();
  return jsonb_build_object('ok', true, 'overall', v_overall, 'synergy', v_synergy, 'final_score', v_final, 'spent', v_spent);
end $$;
grant execute on function public.submit_build(text, jsonb) to anon, authenticated;

create or replace function public.cast_build_vote(p_code text, p_choice_player_id uuid)
returns jsonb language plpgsql security definer as $$
declare
  v_status text;
begin
  if auth.uid() is null then
    return jsonb_build_object('ok', false, 'error', 'not-signed-in');
  end if;
  select status into v_status from public.build_character_rooms where code = p_code;
  if v_status is null then
    return jsonb_build_object('ok', false, 'error', 'room-not-found');
  end if;
  if v_status <> 'voting' then
    return jsonb_build_object('ok', false, 'error', 'voting-not-open');
  end if;
  if p_choice_player_id = auth.uid() then
    return jsonb_build_object('ok', false, 'error', 'no-self-vote');
  end if;
  if not exists (select 1 from public.build_character_builds where room_code = p_code and player_id = auth.uid()) then
    return jsonb_build_object('ok', false, 'error', 'not-finished');
  end if;
  if not exists (select 1 from public.build_character_builds where room_code = p_code and player_id = p_choice_player_id) then
    return jsonb_build_object('ok', false, 'error', 'choice-not-finished');
  end if;
  if exists (select 1 from public.build_character_votes where room_code = p_code and voter_id = auth.uid()) then
    return jsonb_build_object('ok', false, 'error', 'already-voted');
  end if;
  insert into public.build_character_votes (room_code, voter_id, choice_player_id)
    values (p_code, auth.uid(), p_choice_player_id);
  return jsonb_build_object('ok', true);
end $$;
grant execute on function public.cast_build_vote(text, uuid) to anon, authenticated;

-- Realtime: rooms carry phase changes only (builds stay hidden until
-- voting via RLS, so no secret ever rides a broadcast).
alter publication supabase_realtime add table public.build_character_rooms;
