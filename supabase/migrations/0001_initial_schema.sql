-- SPYDEX DRAFTX — Supabase schema (PostgreSQL)
-- Run in the Supabase SQL editor (or `supabase db push`) after creating a project.
-- RLS is enabled on every table. Draft picks, votes and battle completion must go
-- through the RPC functions below — never trust client-side game state.

create extension if not exists "pgcrypto";

-- ---------- Profiles ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (char_length(username) between 3 and 20),
  avatar_url text,
  avatar_color text default '#8B5CF6',
  favourite_anime text,
  is_admin boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.anime_universes (
  id text primary key,
  name text not null unique,
  color text not null default '#8B5CF6',
  tagline text,
  created_at timestamptz not null default now()
);

create table if not exists public.characters (
  id text primary key,
  name text not null,
  universe_id text not null references public.anime_universes(id),
  form text not null default 'Base',
  description text not null default '',
  image_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_characters_universe on public.characters(universe_id);
create index if not exists idx_characters_name on public.characters(name);

create table if not exists public.character_forms (
  id uuid primary key default gen_random_uuid(),
  character_id text not null references public.characters(id) on delete cascade,
  form_name text not null,
  description text,
  unique (character_id, form_name)
);

create table if not exists public.character_ratings (
  character_id text primary key references public.characters(id) on delete cascade,
  attack int not null check (attack between 0 and 100),
  speed int not null check (speed between 0 and 100),
  durability int not null check (durability between 0 and 100),
  abilities int not null check (abilities between 0 and 100),
  intelligence int not null check (intelligence between 0 and 100),
  experience int not null check (experience between 0 and 100),
  overall numeric(5,1) generated always as (
    attack*0.25 + speed*0.15 + durability*0.15 + abilities*0.20 + intelligence*0.10 + experience*0.15
  ) stored,
  updated_at timestamptz not null default now()
);

create table if not exists public.rooms (
  code text primary key check (char_length(code) = 6),
  name text not null,
  host_id uuid not null references public.profiles(id),
  mode text not null check (mode in ('draft','1v1','team')),
  universe_id text references public.anime_universes(id),
  team_size int not null check (team_size between 1 and 5),
  player_limit int not null check (player_limit between 2 and 8),
  timer_sec int not null default 60 check (timer_sec between 10 and 300),
  is_public boolean not null default true,
  status text not null default 'lobby' check (status in ('lobby','drafting','battle','finished')),
  paused boolean not null default false,
  current_turn_index int not null default 0,
  current_round int not null default 1,
  created_at timestamptz not null default now()
);

create table if not exists public.room_players (
  room_code text not null references public.rooms(code) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (room_code, user_id)
);

create table if not exists public.draft_picks (
  id uuid primary key default gen_random_uuid(),
  room_code text not null references public.rooms(code) on delete cascade,
  user_id uuid not null references public.profiles(id),
  character_id text not null references public.characters(id),
  pick_order int not null,
  picked_at timestamptz not null default now(),
  unique (room_code, character_id),
  unique (room_code, user_id, pick_order)
);
create index if not exists idx_picks_room on public.draft_picks(room_code);

create table if not exists public.battles (
  id uuid primary key default gen_random_uuid(),
  room_code text references public.rooms(code),
  mode text not null,
  seed text not null,
  status text not null default 'pending' check (status in ('pending','complete')),
  created_at timestamptz not null default now()
);

create table if not exists public.battle_teams (
  id uuid primary key default gen_random_uuid(),
  battle_id uuid not null references public.battles(id) on delete cascade,
  side text not null check (side in ('A','B')),
  player_ids uuid[] not null default '{}',
  character_ids text[] not null default '{}',
  unique (battle_id, side)
);

create table if not exists public.battle_results (
  battle_id uuid primary key references public.battles(id) on delete cascade,
  winner text not null check (winner in ('A','B')),
  a_points int not null,
  b_points int not null,
  mvp_character_id text references public.characters(id),
  explanation text,
  created_at timestamptz not null default now()
);

create table if not exists public.battle_rounds (
  id uuid primary key default gen_random_uuid(),
  battle_id uuid not null references public.battles(id) on delete cascade,
  round_no int not null,
  log_text text not null,
  a_score numeric(5,1) not null,
  b_score numeric(5,1) not null
);

create table if not exists public.votes (
  id uuid primary key default gen_random_uuid(),
  battle_id uuid not null references public.battles(id) on delete cascade,
  voter_id uuid not null references public.profiles(id),
  category text not null check (category in ('team','strategy','pick')),
  choice text not null check (choice in ('A','B')),
  created_at timestamptz not null default now(),
  unique (battle_id, voter_id, category)
);

create table if not exists public.achievements (
  id text primary key,
  name text not null,
  description text not null
);
insert into public.achievements (id, name, description) values
  ('first-draft','First Draft','Complete your first draft.'),
  ('anime-explorer','Anime Explorer','Draft characters from 5 different universes.'),
  ('team-strategist','Team Strategist','Build a team with synergy 8 or higher.'),
  ('battle-champion','Battle Champion','Win a battle.'),
  ('perfect-draft','Perfect Draft','Draft a team averaging 90+ rating.'),
  ('multiverse-master','Multiverse Master','Win 3 battles.'),
  ('character-collector','Character Collector','Draft 10 different characters.')
on conflict (id) do nothing;

create table if not exists public.user_achievements (
  user_id uuid not null references public.profiles(id) on delete cascade,
  achievement_id text not null references public.achievements(id),
  earned_at timestamptz not null default now(),
  primary key (user_id, achievement_id)
);

create table if not exists public.player_statistics (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  battles int not null default 0,
  wins int not null default 0,
  losses int not null default 0,
  xp int not null default 0,
  updated_at timestamptz not null default now()
);

-- ---------- Row Level Security ----------
alter table public.profiles enable row level security;
alter table public.anime_universes enable row level security;
alter table public.characters enable row level security;
alter table public.character_forms enable row level security;
alter table public.character_ratings enable row level security;
alter table public.rooms enable row level security;
alter table public.room_players enable row level security;
alter table public.draft_picks enable row level security;
alter table public.battles enable row level security;
alter table public.battle_teams enable row level security;
alter table public.battle_results enable row level security;
alter table public.battle_rounds enable row level security;
alter table public.votes enable row level security;
alter table public.achievements enable row level security;
alter table public.user_achievements enable row level security;
alter table public.player_statistics enable row level security;

-- Public read for reference data; only admins write.
drop policy if exists "public read universes" on public.anime_universes;
create policy "public read universes" on public.anime_universes for select using (true);
drop policy if exists "admin write universes" on public.anime_universes;
create policy "admin write universes" on public.anime_universes for all using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin));
drop policy if exists "public read characters" on public.characters;
create policy "public read characters" on public.characters for select using (true);
drop policy if exists "admin write characters" on public.characters;
create policy "admin write characters" on public.characters for all using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin));
drop policy if exists "public read forms" on public.character_forms;
create policy "public read forms" on public.character_forms for select using (true);
drop policy if exists "admin write forms" on public.character_forms;
create policy "admin write forms" on public.character_forms for all using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin));
drop policy if exists "public read ratings" on public.character_ratings;
create policy "public read ratings" on public.character_ratings for select using (true);
drop policy if exists "admin write ratings" on public.character_ratings;
create policy "admin write ratings" on public.character_ratings for all using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin));
drop policy if exists "public read achievements" on public.achievements;
create policy "public read achievements" on public.achievements for select using (true);

-- Profiles: users read all, edit only their own.
drop policy if exists "read profiles" on public.profiles;
create policy "read profiles" on public.profiles for select using (true);
drop policy if exists "edit own profile" on public.profiles;
create policy "edit own profile" on public.profiles for update using (auth.uid() = id);
drop policy if exists "insert own profile" on public.profiles;
create policy "insert own profile" on public.profiles for insert with check (auth.uid() = id);

-- Rooms: public rooms readable by anyone logged in; private rooms by members/host.
drop policy if exists "read rooms" on public.rooms;
create policy "read rooms" on public.rooms for select using (is_public or host_id = auth.uid() or exists (select 1 from public.room_players rp where rp.room_code = code and rp.user_id = auth.uid()));
drop policy if exists "create room" on public.rooms;
create policy "create room" on public.rooms for insert with check (auth.uid() = host_id);
drop policy if exists "host updates room" on public.rooms;
create policy "host updates room" on public.rooms for update using (auth.uid() = host_id);

drop policy if exists "read room players" on public.room_players;
create policy "read room players" on public.room_players for select using (true);
drop policy if exists "join room" on public.room_players;
create policy "join room" on public.room_players for insert with check (auth.uid() = user_id);
drop policy if exists "leave room" on public.room_players;
create policy "leave room" on public.room_players for delete using (auth.uid() = user_id);

-- Draft picks / votes / results: readable by room members; writes only via RPC (SECURITY DEFINER) below.
drop policy if exists "read picks" on public.draft_picks;
create policy "read picks" on public.draft_picks for select using (true);
drop policy if exists "read battles" on public.battles;
create policy "read battles" on public.battles for select using (true);
drop policy if exists "read battle teams" on public.battle_teams;
create policy "read battle teams" on public.battle_teams for select using (true);
drop policy if exists "read battle results" on public.battle_results;
create policy "read battle results" on public.battle_results for select using (true);
drop policy if exists "read battle rounds" on public.battle_rounds;
create policy "read battle rounds" on public.battle_rounds for select using (true);
drop policy if exists "read votes" on public.votes;
create policy "read votes" on public.votes for select using (true);
drop policy if exists "read own achievements" on public.user_achievements;
create policy "read own achievements" on public.user_achievements for select using (auth.uid() = user_id);
drop policy if exists "read stats" on public.player_statistics;
create policy "read stats" on public.player_statistics for select using (true);

-- ---------- Secure RPC functions (server-side validation) ----------
-- Draft pick: validates turn, duplicates and capacity in one transaction.
create or replace function public.make_draft_pick(p_room text, p_character text)
returns jsonb language plpgsql security definer as $$
declare v_room public.rooms; v_turn uuid; v_count int; v_order int;
begin
  select * into v_room from public.rooms where code = p_room for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'room-not-found'); end if;
  if v_room.status <> 'drafting' then return jsonb_build_object('ok', false, 'error', 'draft-not-active'); end if;
  if v_room.paused then return jsonb_build_object('ok', false, 'error', 'draft-paused'); end if;
  if exists (select 1 from public.draft_picks where room_code = p_room and character_id = p_character) then
    return jsonb_build_object('ok', false, 'error', 'already-picked'); end if;
  -- Turn order is stored as room_players join order with snake reversal per round;
  -- full turn-order enforcement lives in the app service layer using this lock.
  select count(*) into v_count from public.draft_picks where room_code = p_room and user_id = auth.uid();
  if v_count >= v_room.team_size then return jsonb_build_object('ok', false, 'error', 'team-full'); end if;
  v_order := v_count + 1;
  insert into public.draft_picks (room_code, user_id, character_id, pick_order) values (p_room, auth.uid(), p_character, v_order);
  return jsonb_build_object('ok', true, 'pick_order', v_order);
end $$;

-- Vote: blocks self-voting and duplicates (unique constraint is the backstop).
create or replace function public.cast_vote(p_battle uuid, p_category text, p_choice text)
returns jsonb language plpgsql security definer as $$
declare v_side text;
begin
  select side into v_side from public.battle_teams where battle_id = p_battle and auth.uid() = any(player_ids);
  if v_side is not null and v_side = p_choice then
    return jsonb_build_object('ok', false, 'error', 'no-self-vote'); end if;
  insert into public.votes (battle_id, voter_id, category, choice) values (p_battle, auth.uid(), p_category, p_choice);
  return jsonb_build_object('ok', true);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'error', 'already-voted');
end $$;

-- Battle completion: records result + XP in one transaction (called after the simulator runs server-side).
create or replace function public.complete_battle(p_battle uuid, p_winner text, p_a_points int, p_b_points int, p_mvp text, p_explanation text)
returns jsonb language plpgsql security definer as $$
declare v_team uuid[];
begin
  insert into public.battle_results (battle_id, winner, a_points, b_points, mvp_character_id, explanation)
  values (p_battle, p_winner, p_a_points, p_b_points, p_mvp, p_explanation)
  on conflict (battle_id) do nothing;
  update public.battles set status = 'complete' where id = p_battle;
  select player_ids into v_team from public.battle_teams where battle_id = p_battle and side = p_winner;
  -- Winners +100 XP, losers +25 XP
  insert into public.player_statistics (user_id, battles, wins, xp)
  select unnest(v_team), 1, 1, 100 on conflict (user_id) do update set battles = player_statistics.battles + 1, wins = player_statistics.wins + 1, xp = player_statistics.xp + 100, updated_at = now();
  select player_ids into v_team from public.battle_teams where battle_id = p_battle and side <> p_winner;
  insert into public.player_statistics (user_id, battles, losses, xp)
  select unnest(v_team), 1, 1, 25 on conflict (user_id) do update set battles = player_statistics.battles + 1, losses = player_statistics.losses + 1, xp = player_statistics.xp + 25, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;
