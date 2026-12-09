-- SPYDEX DRAFTX — 0027: Anime Imposter (14 Games, Phase 1, Mode 4)
-- DRAFT — NOT run live. Do not run in the Supabase SQL editor until Sumit
-- approves it (and the client wiring that calls it).
--
-- SECRECY DESIGN (the hard requirement — see docs/14-games-phase1-plan.md §Mode 4):
-- - Secrets live ONLY in `imposter_secrets` (room code, round_no, player_id,
--   role 'player'|'imposter', character_id NULL for the imposter).
-- - RLS: player_id = auth.uid() is the ONLY readable row per player — a
--   player can never SELECT another player's row, and the game session /
--   round rows themselves carry NO secret columns (the round row stores
--   clues + votes as jsonb — public by design — but never the secret
--   character or the imposter id; those are revealed only by writing the
--   resolved `result` row, which happens after the vote/final-guess).
-- - Role assignment happens in the SECURITY DEFINER RPC `start_imposter_round`,
--   which draws the secret + imposter with pgcrypto randomness (NOT client
--   randomness) and inserts one secret row per player.
-- - The client reads its own role via the SECURITY DEFINER RPC
--   `imposter_my_role(p_code)` (returns only the caller's row) — never via a
--   direct table read, and NEVER via a Realtime broadcast (no secret may ever
--   be broadcast on a shared channel; Realtime carries only phase changes
--   and public clues/votes).
-- - Local mode mirrors this with per-player localStorage secret keys
--   (see src/lib/imposter.ts); the page renders only the current player's card.
--
-- NUMBERING: 0024 role-draft rooms, 0025 mystery auction, 0026 build-a-character
-- (parallel Phase 1 workers) — this file is 0027 per the plan.

create extension if not exists pgcrypto;

-- ---------- 1. Rooms ----------
create table if not exists public.imposter_rooms (
  code text primary key check (code ~ '^[A-Z0-9]{6}$'),
  host_id uuid not null references public.profiles(id) on delete cascade,
  universe_id text not null,
  rounds int not null check (rounds between 1 and 5),
  speed text not null default 'normal' check (speed in ('fast', 'normal', 'relaxed', 'chill')),
  status text not null default 'lobby' check (status in ('lobby', 'playing', 'finished')),
  seed text not null default '',
  created_at timestamptz not null default now()
);
alter table public.imposter_rooms enable row level security;
-- NOTE: the rooms policies live AFTER the imposter_players table below:
-- the select policy references that table, and Postgres validates policy
-- subqueries at CREATE POLICY time, so creating it here fails with 42P01
-- (found live 2026-12-09 13:35 IST on the same pattern in 0024).

-- ---------- 2. Players (join order = clue/vote turn order) ----------
create table if not exists public.imposter_players (
  room_code text not null references public.imposter_rooms(code) on delete cascade,
  player_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  join_order int not null,
  primary key (room_code, player_id),
  unique (room_code, join_order)
);
alter table public.imposter_players enable row level security;
drop policy if exists "imposter players readable by members" on public.imposter_players;
create policy "imposter players readable by members" on public.imposter_players
  for select using (
    auth.uid() = player_id
    or exists (select 1 from public.imposter_players p where p.room_code = imposter_players.room_code and p.player_id = auth.uid())
  );
-- No direct insert policy: joining goes through join_imposter_room (capacity 3-10 enforced server-side).
grant select on public.imposter_players to anon, authenticated;

-- Rooms policies (moved here: the select policy references
-- imposter_players, which must exist before CREATE POLICY validates it —
-- see note in section 1).
drop policy if exists "imposter rooms readable by members" on public.imposter_rooms;
create policy "imposter rooms readable by members" on public.imposter_rooms
  for select using (
    auth.uid() = host_id
    or exists (select 1 from public.imposter_players p where p.room_code = code and p.player_id = auth.uid())
  );
drop policy if exists "imposter rooms insert by host" on public.imposter_rooms;
create policy "imposter rooms insert by host" on public.imposter_rooms
  for insert with check (auth.uid() = host_id);
grant select, insert on public.imposter_rooms to anon, authenticated;

-- ---------- 3. Rounds (public by design — NO secret columns) ----------
create table if not exists public.imposter_rounds (
  room_code text not null references public.imposter_rooms(code) on delete cascade,
  round_no int not null check (round_no between 1 and 5),
  status text not null default 'role' check (status in ('role', 'clue', 'discussion', 'vote', 'final-guess', 'resolved')),
  clues jsonb not null default '{}'::jsonb,
  votes jsonb not null default '[]'::jsonb,
  accused_id uuid,
  result text check (result in ('group', 'imposter')),
  final_guess_correct boolean,
  created_at timestamptz not null default now(),
  primary key (room_code, round_no)
);
alter table public.imposter_rounds enable row level security;
drop policy if exists "imposter rounds readable by members" on public.imposter_rounds;
create policy "imposter rounds readable by members" on public.imposter_rounds
  for select using (
    exists (select 1 from public.imposter_players p where p.room_code = imposter_rounds.room_code and p.player_id = auth.uid())
  );
-- No direct write policies: all writes go through the RPCs below.
grant select on public.imposter_rounds to anon, authenticated;

-- ---------- 4. Secrets (the secrecy boundary) ----------
create table if not exists public.imposter_secrets (
  room_code text not null references public.imposter_rooms(code) on delete cascade,
  round_no int not null check (round_no between 1 and 5),
  player_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('player', 'imposter')),
  character_id text,
  created_at timestamptz not null default now(),
  primary key (room_code, round_no, player_id),
  -- The imposter never holds a character id; normal players always do.
  check ((role = 'imposter' and character_id is null) or (role = 'player' and character_id is not null))
);
alter table public.imposter_secrets enable row level security;
drop policy if exists "imposter secrets readable only by their owner" on public.imposter_secrets;
create policy "imposter secrets readable only by their owner" on public.imposter_secrets
  for select using (auth.uid() = player_id);
-- No insert/update/delete policies: only the SECURITY DEFINER RPC writes here.
grant select on public.imposter_secrets to anon, authenticated;

-- ---------- 5. RPC: create_room ----------
create or replace function public.create_imposter_room(p_code text, p_universe_id text, p_rounds int, p_speed text)
returns jsonb language plpgsql security definer as $$
declare
  v_count int;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'not-signed-in'); end if;
  if p_code is null or p_code !~ '^[A-Z0-9]{6}$' then return jsonb_build_object('ok', false, 'error', 'invalid-room-code'); end if;
  if p_rounds is null or p_rounds < 1 or p_rounds > 5 then return jsonb_build_object('ok', false, 'error', 'invalid-rounds'); end if;
  if p_speed is null or p_speed not in ('fast', 'normal', 'relaxed', 'chill') then return jsonb_build_object('ok', false, 'error', 'invalid-speed'); end if;
  if p_universe_id <> 'all' and not exists (select 1 from public.anime_universes where id = p_universe_id) then
    return jsonb_build_object('ok', false, 'error', 'invalid-universe');
  end if;
  if exists (select 1 from public.imposter_rooms where code = p_code) then
    return jsonb_build_object('ok', false, 'error', 'code-taken');
  end if;
  insert into public.imposter_rooms (code, host_id, universe_id, rounds, speed, seed)
  values (p_code, auth.uid(), p_universe_id, p_rounds, p_speed, encode(gen_random_bytes(16), 'hex'));
  insert into public.imposter_players (room_code, player_id, join_order) values (p_code, auth.uid(), 1);
  return jsonb_build_object('ok', true, 'code', p_code);
end;
$$;
grant execute on function public.create_imposter_room(text, text, int, text) to anon, authenticated;

-- ---------- 6. RPC: join_room (3-10 players, server-enforced) ----------
create or replace function public.join_imposter_room(p_code text)
returns jsonb language plpgsql security definer as $$
declare
  v_count int;
  v_status text;
  v_next int;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'not-signed-in'); end if;
  select status into v_status from public.imposter_rooms where code = p_code for update;
  if v_status is null then return jsonb_build_object('ok', false, 'error', 'room-not-found'); end if;
  if v_status <> 'lobby' then return jsonb_build_object('ok', false, 'error', 'game-already-started'); end if;
  if exists (select 1 from public.imposter_players where room_code = p_code and player_id = auth.uid()) then
    return jsonb_build_object('ok', true, 'already-joined', true);
  end if;
  select count(*) into v_count from public.imposter_players where room_code = p_code;
  if v_count >= 10 then return jsonb_build_object('ok', false, 'error', 'too-many-players'); end if;
  select coalesce(max(join_order), 0) + 1 into v_next from public.imposter_players where room_code = p_code;
  insert into public.imposter_players (room_code, player_id, join_order) values (p_code, auth.uid(), v_next);
  return jsonb_build_object('ok', true);
end;
$$;
grant execute on function public.join_imposter_room(text) to anon, authenticated;

-- ---------- 7. RPC: start_imposter_round (server-side draw, pgcrypto) ----------
create or replace function public.start_imposter_round(p_code text)
returns jsonb language plpgsql security definer as $$
declare
  v_room public.imposter_rooms%rowtype;
  v_count int;
  v_round_no int;
  v_character text;
  v_imposter uuid;
  v_player uuid;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'not-signed-in'); end if;
  select * into v_room from public.imposter_rooms where code = p_code for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'room-not-found'); end if;
  if v_room.host_id <> auth.uid() then return jsonb_build_object('ok', false, 'error', 'not-host'); end if;
  select count(*) into v_count from public.imposter_players where room_code = p_code;
  if v_count < 3 then return jsonb_build_object('ok', false, 'error', 'too-few-players'); end if;
  if v_count > 10 then return jsonb_build_object('ok', false, 'error', 'too-many-players'); end if;
  select coalesce(max(round_no), 0) + 1 into v_round_no from public.imposter_rounds where room_code = p_code;
  if v_round_no > v_room.rounds then return jsonb_build_object('ok', false, 'error', 'no-more-rounds'); end if;
  -- Secret character: one random character from the pool, excluding secrets
  -- already used in earlier rounds of this room while unused ones remain.
  -- pgcrypto randomness (gen_random_bytes), never client randomness.
  select c.id into v_character from public.characters c
  where (v_room.universe_id = 'all' or c.universe_id = v_room.universe_id)
    and c.id not in (
      select s.character_id from public.imposter_secrets s
      where s.room_code = p_code and s.role = 'player'
    )
  order by gen_random_bytes(4) limit 1;
  if v_character is null then
    select c.id into v_character from public.characters c
    where (v_room.universe_id = 'all' or c.universe_id = v_room.universe_id)
    order by gen_random_bytes(4) limit 1;
  end if;
  if v_character is null then return jsonb_build_object('ok', false, 'error', 'empty-pool'); end if;
  -- Imposter: one random player, drawn independently of the character.
  select player_id into v_imposter from public.imposter_players
  where room_code = p_code order by gen_random_bytes(4) limit 1;
  insert into public.imposter_rounds (room_code, round_no, status) values (p_code, v_round_no, 'role');
  for v_player in select player_id from public.imposter_players where room_code = p_code loop
    insert into public.imposter_secrets (room_code, round_no, player_id, role, character_id)
    values (p_code, v_round_no, v_player, case when v_player = v_imposter then 'imposter' else 'player' end,
            case when v_player = v_imposter then null else v_character end);
  end loop;
  update public.imposter_rooms set status = 'playing' where code = p_code;
  -- The RPC returns NO secret: only the round number and the player count.
  return jsonb_build_object('ok', true, 'round_no', v_round_no, 'players', v_count);
end;
$$;
grant execute on function public.start_imposter_round(text) to anon, authenticated;

-- ---------- 8. RPC: imposter_my_role (caller's row only) ----------
create or replace function public.imposter_my_role(p_code text, p_round_no int)
returns jsonb language plpgsql security definer as $$
declare
  v_row public.imposter_secrets%rowtype;
  v_universe text;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'not-signed-in'); end if;
  select * into v_row from public.imposter_secrets
  where room_code = p_code and round_no = p_round_no and player_id = auth.uid();
  if not found then return jsonb_build_object('ok', false, 'error', 'no-role'); end if;
  select universe_id into v_universe from public.imposter_rooms where code = p_code;
  return jsonb_build_object(
    'ok', true,
    'role', v_row.role,
    'character_id', v_row.character_id,
    'universe_id', v_universe
  );
end;
$$;
grant execute on function public.imposter_my_role(text, int) to anon, authenticated;

-- ---------- 9. RPC: submit_imposter_clue (one clue, max 140 chars) ----------
create or replace function public.submit_imposter_clue(p_code text, p_round_no int, p_clue text)
returns jsonb language plpgsql security definer as $$
declare
  v_status text;
  v_clues jsonb;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'not-signed-in'); end if;
  if p_clue is null or length(trim(p_clue)) = 0 then return jsonb_build_object('ok', false, 'error', 'empty-clue'); end if;
  if length(trim(p_clue)) > 140 then return jsonb_build_object('ok', false, 'error', 'clue-too-long'); end if;
  select status, clues into v_status, v_clues from public.imposter_rounds
  where room_code = p_code and round_no = p_round_no for update;
  if v_status is null then return jsonb_build_object('ok', false, 'error', 'round-not-found'); end if;
  if v_status <> 'clue' then return jsonb_build_object('ok', false, 'error', 'not-in-clue-phase'); end if;
  if not exists (select 1 from public.imposter_players where room_code = p_code and player_id = auth.uid()) then
    return jsonb_build_object('ok', false, 'error', 'not-a-player');
  end if;
  if v_clues ? auth.uid()::text then return jsonb_build_object('ok', false, 'error', 'already-submitted-clue'); end if;
  update public.imposter_rounds
  set clues = v_clues || jsonb_build_object(auth.uid()::text, trim(p_clue))
  where room_code = p_code and round_no = p_round_no;
  return jsonb_build_object('ok', true);
end;
$$;
grant execute on function public.submit_imposter_clue(text, int, text) to anon, authenticated;

-- ---------- 10. RPC: cast_imposter_vote (no self-vote, one vote) ----------
create or replace function public.cast_imposter_vote(p_code text, p_round_no int, p_choice uuid)
returns jsonb language plpgsql security definer as $$
declare
  v_status text;
  v_votes jsonb;
  v_player_count int;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'not-signed-in'); end if;
  if p_choice = auth.uid() then return jsonb_build_object('ok', false, 'error', 'no-self-vote'); end if;
  select status, votes into v_status, v_votes from public.imposter_rounds
  where room_code = p_code and round_no = p_round_no for update;
  if v_status is null then return jsonb_build_object('ok', false, 'error', 'round-not-found'); end if;
  if v_status <> 'vote' then return jsonb_build_object('ok', false, 'error', 'not-in-vote-phase'); end if;
  if not exists (select 1 from public.imposter_players where room_code = p_code and player_id = auth.uid()) then
    return jsonb_build_object('ok', false, 'error', 'not-a-player');
  end if;
  if not exists (select 1 from public.imposter_players where room_code = p_code and player_id = p_choice) then
    return jsonb_build_object('ok', false, 'error', 'invalid-choice');
  end if;
  if exists (select 1 from jsonb_array_elements(v_votes) v where v->>'voter_id' = auth.uid()::text) then
    return jsonb_build_object('ok', false, 'error', 'already-voted');
  end if;
  update public.imposter_rounds
  set votes = v_votes || jsonb_build_array(
    jsonb_build_object('voter_id', auth.uid()::text, 'choice_id', p_choice::text, 'at', (extract(epoch from now()) * 1000)::bigint)
  )
  where room_code = p_code and round_no = p_round_no;
  return jsonb_build_object('ok', true);
end;
$$;
grant execute on function public.cast_imposter_vote(text, int, uuid) to anon, authenticated;

-- ---------- 11. RPC: imposter_final_guess (one guess; correct = steal) ----------
-- The vote must already have been resolved by the host via resolve_imposter_vote
-- (which sets accused_id + status 'final-guess' when the imposter was caught).
create or replace function public.resolve_imposter_vote(p_code text, p_round_no int)
returns jsonb language plpgsql security definer as $$
declare
  v_row public.imposter_rounds%rowtype;
  v_accused uuid;
  v_imposter uuid;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'not-signed-in'); end if;
  select * into v_row from public.imposter_rounds where room_code = p_code and round_no = p_round_no for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'round-not-found'); end if;
  if v_row.status <> 'vote' then return jsonb_build_object('ok', false, 'error', 'not-in-vote-phase'); end if;
  if not exists (select 1 from public.imposter_rooms where code = p_code and host_id = auth.uid()) then
    return jsonb_build_object('ok', false, 'error', 'not-host');
  end if;
  -- Most votes wins; tie -> the tied player who received the FIRST vote.
  select (v->>'choice_id')::uuid into v_accused
  from jsonb_array_elements(v_row.votes) v
  group by v->>'choice_id'
  order by count(*) desc, min((v->>'at')::bigint) asc
  limit 1;
  if v_accused is null then return jsonb_build_object('ok', false, 'error', 'no-votes'); end if;
  select player_id into v_imposter from public.imposter_secrets
  where room_code = p_code and round_no = p_round_no and role = 'imposter';
  if v_accused = v_imposter then
    update public.imposter_rounds set status = 'final-guess', accused_id = v_accused
    where room_code = p_code and round_no = p_round_no;
    return jsonb_build_object('ok', true, 'accused_id', v_accused, 'caught', true);
  else
    -- Wrong accusation: the Imposter wins the round immediately, no final guess.
    update public.imposter_rounds set status = 'resolved', accused_id = v_accused, result = 'imposter'
    where room_code = p_code and round_no = p_round_no;
    return jsonb_build_object('ok', true, 'accused_id', v_accused, 'caught', false, 'result', 'imposter');
  end if;
end;
$$;
grant execute on function public.resolve_imposter_vote(text, int) to anon, authenticated;

create or replace function public.imposter_final_guess(p_code text, p_round_no int, p_character_id text)
returns jsonb language plpgsql security definer as $$
declare
  v_row public.imposter_rounds%rowtype;
  v_secret text;
  v_correct boolean;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'not-signed-in'); end if;
  select * into v_row from public.imposter_rounds where room_code = p_code and round_no = p_round_no for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'round-not-found'); end if;
  if v_row.status <> 'final-guess' then return jsonb_build_object('ok', false, 'error', 'not-in-final-guess-phase'); end if;
  if v_row.final_guess_correct is not null then return jsonb_build_object('ok', false, 'error', 'already-guessed'); end if;
  -- Only the imposter may guess — verified against the secret row, never trusted from the client.
  if not exists (select 1 from public.imposter_secrets where room_code = p_code and round_no = p_round_no and player_id = auth.uid() and role = 'imposter') then
    return jsonb_build_object('ok', false, 'error', 'not-the-imposter');
  end if;
  select character_id into v_secret from public.imposter_secrets
  where room_code = p_code and round_no = p_round_no and role = 'player' limit 1;
  v_correct := (p_character_id = v_secret);
  update public.imposter_rounds
  set status = 'resolved', result = case when v_correct then 'imposter' else 'group' end, final_guess_correct = v_correct
  where room_code = p_code and round_no = p_round_no;
  return jsonb_build_object('ok', true, 'correct', v_correct, 'result', case when v_correct then 'imposter' else 'group' end);
end;
$$;
grant execute on function public.imposter_final_guess(text, int, text) to anon, authenticated;

-- ---------- 12. Realtime: phase changes + public clues/votes only ----------
-- imposter_rounds is public (clues/votes) and safe to broadcast; imposter_secrets
-- must NEVER be added to the supabase_realtime publication.
alter publication supabase_realtime add table public.imposter_rounds;
