-- SPYDEX DRAFTX — 0025: Mystery Auction mode (14-games Phase 1, Mode 2)
-- Run AFTER 0001–0024 in the Supabase SQL editor. Idempotent: safe to re-run.
-- LOCAL FILE ONLY — DRAFTED, never run live yet.
--
-- A SEPARATE mode from the Character Auction (0009/0017): 2–8 players,
-- $20 each, 4-char teams, $5 minimum per slot, lots shown by CLUE (never
-- by name/portrait), one hidden Secret Theme per game, one theme guess
-- per player (+$3 on a correct guess). The TS mirror is
-- src/lib/mystery-auction.ts — keep the rules in sync.
--
-- THE SECRECY INVARIANT (the hard requirement): a client must not be able
-- to read the hidden character from the database or Realtime before the
-- reveal. Enforced by construction, not by trust:
--   - mystery_auction_lots carries NO character_id column at all. It holds
--     only the public clue (clue_type/clue_text), timer, bids and — after
--     the lot closes — revealed_character_id.
--   - The hidden character lives in mystery_auction_secrets, which has NO
--     grants and NO select policy: RLS is enabled with no policies, so
--     even a direct SELECT is denied. Only the SECURITY DEFINER close RPC
--     reads it (to reveal the character on close).
--   - The theme itself lives in mystery_auction_room_secrets (same
--     no-grant/no-policy treatment). The public room row carries
--     revealed_theme_id, which stays NULL until the game finishes, when
--     the close RPC copies the theme id over.
--   - Theme guesses live in mystery_auction_theme_guesses with an
--     own-row-only select policy: a player reads only their own guess.
--     (A correct guess would otherwise leak the theme to everyone — the
--     guess row says correct=true.) Guesses are NOT in the Realtime
--     publication for the same reason.
--   - Only the public tables (rooms, lots, players) are added to the
--     supabase_realtime publication. Secrets tables are NEVER published.
--
-- Tables:
--   mystery_auction_rooms          one row per game (public state)
--   mystery_auction_room_secrets   theme kind/id/members (NO reads, ever)
--   mystery_auction_lots           one row per lot (public clue + timer)
--   mystery_auction_secrets        lot_index -> hidden character (NO reads)
--   mystery_auction_players        members of the game
--   mystery_auction_theme_guesses  one guess per player (own-row reads)
--   mystery_theme_aliases          server-side accepted theme answers
--                                  (seeded below; keep in sync with
--                                  THEME_ALIASES in src/lib/mystery-auction.ts)
-- RPCs (SECURITY DEFINER — the only write path):
--   create_mystery_auction_room, join_mystery_auction_room,
--   start_mystery_auction, place_mystery_bid, close_mystery_lot,
--   guess_mystery_theme.
-- place_mystery_bid enforces: $5 minimum, high + $1, team-full (4),
-- cannot outbid yourself, balance, budget protection (after the bid the
-- player must still afford $5 per remaining empty slot), lot still open,
-- anti-snipe (+5s when a bid lands in the last 5s). Tie-breaking: bids
-- must STRICTLY exceed the high, so equal bids can never both be valid;
-- the row lock makes arrival order atomic (same proven rule as 0017).
-- close_mystery_lot reveals the lot's character, pays the winner (or
-- marks unsold), starts the next lot, and finishes the game when the
-- pool is exhausted OR every player has 4 characters — at finish it
-- reveals ALL lots' characters and the theme.
-- guess_mystery_theme enforces one guess per player (UNIQUE
-- (room_code, player_id)) and pays +$3 immediately on a correct guess.
--
-- Known gaps (honest, not claims): pg-mem cannot execute SECURITY
-- DEFINER PL/pgSQL bodies, RLS policies or triggers, so this file is
-- validated for DDL structure only (see the validator notes in
-- scripts/validate-migrations.ts) — the RPC bodies still need a live
-- Supabase run before anyone relies on them.

-- ---------- 1. Public room state ----------
create table if not exists public.mystery_auction_rooms (
  code text primary key check (char_length(code) = 6),
  host_id uuid not null,
  clue_mode text not null check (clue_mode in ('open', 'troll', 'mixed')),
  speed text not null default 'normal' check (speed in ('fast', 'normal', 'relaxed', 'chill')),
  status text not null default 'lobby' check (status in ('lobby', 'running', 'done')),
  seed text not null,
  -- {player uuid -> $ remaining}. Starts at $20 per player.
  balances jsonb not null default '{}'::jsonb,
  -- {player uuid -> [won character ids]}. A player with 4 wins cannot bid.
  wins jsonb not null default '{}'::jsonb,
  -- {player uuid -> 0 or 3} theme-guess bonus, paid on a correct guess.
  theme_bonus jsonb not null default '{}'::jsonb,
  -- {player uuid -> ISO timestamp of their latest lot win} — the final
  -- winner tie-break ("earliest final-lot win").
  last_win_at jsonb not null default '{}'::jsonb,
  -- 'theme' or 'universe' (public: the KIND alone does not identify the
  -- theme; the id stays in the secrets table until the reveal).
  theme_kind text not null default 'theme' check (theme_kind in ('theme', 'universe')),
  -- NULL until the game finishes; then the revealed theme id.
  revealed_theme_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.mystery_auction_rooms enable row level security;
-- NOTE: the "read mystery auction rooms" policy lives AFTER the
-- mystery_auction_players table below: it references that table, and
-- Postgres validates policy subqueries at CREATE POLICY time, so creating
-- it here fails with 42P01 (found live 2026-12-09 13:35 IST on the same
-- pattern in 0024).

-- ---------- 2. Room secrets (theme) — NO reads, ever ----------
create table if not exists public.mystery_auction_room_secrets (
  room_code text primary key references public.mystery_auction_rooms(code) on delete cascade,
  theme_kind text not null check (theme_kind in ('theme', 'universe')),
  theme_id text not null,
  -- The theme pool members (character ids), as supplied at creation.
  -- The start RPC only ever draws lots from this list.
  theme_members text[] not null default '{}',
  created_at timestamptz not null default now()
);
alter table public.mystery_auction_room_secrets enable row level security;
-- Deliberately NO select/insert/update/delete policies and NO grants:
-- only SECURITY DEFINER RPCs touch this table. A direct read is denied.

-- ---------- 3. Lots (public clue + timer, NO character_id) ----------
create table if not exists public.mystery_auction_lots (
  room_code text not null references public.mystery_auction_rooms(code) on delete cascade,
  lot_index int not null,
  clue_type text not null check (clue_type in ('open', 'stats', 'group', 'traits', 'story', 'troll')),
  clue_text text not null check (char_length(clue_text) between 1 and 500),
  status text not null default 'open' check (status in ('open', 'sold', 'unsold')),
  ends_at timestamptz,
  high_bidder_id uuid,
  high_bid_amount int,
  -- Bids on this lot, in arrival order (the live feed). The high bid is
  -- always the last entry — bids strictly increase.
  bids jsonb not null default '[]'::jsonb,
  -- NULL until the lot closes; then the revealed character id.
  revealed_character_id text,
  winner_id uuid,
  amount int,
  created_at timestamptz not null default now(),
  primary key (room_code, lot_index)
);
alter table public.mystery_auction_lots enable row level security;
-- NOTE: the "read mystery auction lots" policy lives AFTER the
-- mystery_auction_players table below (same 42P01 ordering reason as rooms).

-- ---------- 4. Lot secrets (hidden characters) — NO reads, ever ----------
create table if not exists public.mystery_auction_secrets (
  room_code text not null references public.mystery_auction_rooms(code) on delete cascade,
  lot_index int not null,
  character_id text not null,
  created_at timestamptz not null default now(),
  primary key (room_code, lot_index)
);
alter table public.mystery_auction_secrets enable row level security;
-- Deliberately NO policies and NO grants (same as room secrets above).

-- ---------- 5. Players ----------
create table if not exists public.mystery_auction_players (
  room_code text not null references public.mystery_auction_rooms(code) on delete cascade,
  player_id uuid not null,
  player_name text not null check (char_length(player_name) between 1 and 40),
  avatar_color text not null default '#8B5CF6',
  joined_at timestamptz not null default now(),
  primary key (room_code, player_id)
);
alter table public.mystery_auction_players enable row level security;
drop policy if exists "read mystery auction players" on public.mystery_auction_players;
create policy "read mystery auction players" on public.mystery_auction_players for select
  using (exists (select 1 from public.mystery_auction_players p where p.room_code = room_code and p.player_id = auth.uid()));
grant select on public.mystery_auction_players to anon, authenticated;

-- Rooms + lots policies (moved here: both reference
-- mystery_auction_players, which must exist before CREATE POLICY
-- validates them — see notes in sections 1 and 3).
drop policy if exists "read mystery auction rooms" on public.mystery_auction_rooms;
create policy "read mystery auction rooms" on public.mystery_auction_rooms for select
  using (exists (select 1 from public.mystery_auction_players p where p.room_code = code and p.player_id = auth.uid()));
grant select on public.mystery_auction_rooms to anon, authenticated;
drop policy if exists "read mystery auction lots" on public.mystery_auction_lots;
create policy "read mystery auction lots" on public.mystery_auction_lots for select
  using (exists (select 1 from public.mystery_auction_players p where p.room_code = room_code and p.player_id = auth.uid()));
grant select on public.mystery_auction_lots to anon, authenticated;

-- ---------- 6. Theme guesses (one per player, own-row reads only) ----------
create table if not exists public.mystery_auction_theme_guesses (
  room_code text not null references public.mystery_auction_rooms(code) on delete cascade,
  player_id uuid not null,
  guess text not null,
  correct boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (room_code, player_id)
);
alter table public.mystery_auction_theme_guesses enable row level security;
-- A player reads ONLY their own guess row: a correct guess would leak the
-- theme to everyone if other players could read it.
drop policy if exists "read own mystery theme guess" on public.mystery_auction_theme_guesses;
create policy "read own mystery theme guess" on public.mystery_auction_theme_guesses for select
  using (player_id = auth.uid());
grant select on public.mystery_auction_theme_guesses to anon, authenticated;

-- ---------- 7. Server-side theme aliases ----------
-- Accepted answers per theme (title + slug + aliases). Keep in sync with
-- THEME_ALIASES in src/lib/mystery-auction.ts. Universe themes need no
-- rows here: the guess RPC reads the universe name + id from
-- public.anime_universes directly.
create table if not exists public.mystery_theme_aliases (
  theme_kind text not null default 'theme' check (theme_kind = 'theme'),
  theme_id text not null,
  alias text not null,
  primary key (theme_kind, theme_id, alias)
);
alter table public.mystery_theme_aliases enable row level security;
drop policy if exists "read mystery theme aliases" on public.mystery_theme_aliases;
create policy "read mystery theme aliases" on public.mystery_theme_aliases for select using (true);
grant select on public.mystery_theme_aliases to anon, authenticated;

insert into public.mystery_theme_aliases (theme_id, alias) values
  ('main-characters', 'Main Characters'), ('main-characters', 'main-characters'),
  ('main-characters', 'protagonists'), ('main-characters', 'heroes'), ('main-characters', 'mains'),
  ('main-characters', 'main character'),
  ('villains', 'Villains'), ('villains', 'villains'), ('villains', 'villain'),
  ('villains', 'bad guys'), ('villains', 'antagonists'), ('villains', 'antagonist'),
  ('mentors', 'Mentors'), ('mentors', 'mentors'), ('mentors', 'mentor'),
  ('mentors', 'sensei'), ('mentors', 'senseis'), ('mentors', 'teachers'), ('mentors', 'teacher'),
  ('dads', 'Dads'), ('dads', 'dads'), ('dads', 'dad'), ('dads', 'father'), ('dads', 'fathers'),
  ('moms', 'Moms'), ('moms', 'moms'), ('moms', 'mom'), ('moms', 'mother'), ('moms', 'mothers'),
  ('rivals', 'Rivals'), ('rivals', 'rivals'), ('rivals', 'rival'),
  ('swordsmen', 'Swordsmen'), ('swordsmen', 'swordsmen'), ('swordsmen', 'swordsman'),
  ('swordsmen', 'sword'), ('swordsmen', 'swords'), ('swordsmen', 'blade'), ('swordsmen', 'blades'),
  ('geniuses-strategists', 'Geniuses & strategists'), ('geniuses-strategists', 'geniuses-strategists'),
  ('geniuses-strategists', 'genius'), ('geniuses-strategists', 'geniuses'),
  ('geniuses-strategists', 'strategist'), ('geniuses-strategists', 'strategists'),
  ('geniuses-strategists', 'geniuses and strategists'), ('geniuses-strategists', 'smart'),
  ('geniuses-strategists', 'brain'),
  ('anti-heroes', 'Anti-Heroes'), ('anti-heroes', 'anti-heroes'), ('anti-heroes', 'anti-hero'),
  ('anti-heroes', 'anti-heroes'), ('anti-heroes', 'antihero'), ('anti-heroes', 'antiheroes'),
  ('siblings', 'Siblings'), ('siblings', 'siblings'), ('siblings', 'sibling'),
  ('siblings', 'brother'), ('siblings', 'brothers'), ('siblings', 'sister'), ('siblings', 'sisters')
on conflict (theme_kind, theme_id, alias) do nothing;

-- ---------- 8. Realtime publication (public tables ONLY) ----------
-- Secrets tables and theme guesses are NEVER published: a Realtime
-- broadcast of a secrets row or a correct guess would leak the answer.
do $$
declare
  t text;
begin
  for t in select unnest(array['mystery_auction_rooms', 'mystery_auction_lots', 'mystery_auction_players']) loop
    begin
      execute format('alter publication supabase_realtime add table %s', t);
    exception when duplicate_object then
      null;
    end;
  end loop;
end $$;

-- ---------- 9. Helpers ----------
-- Lot seconds for a speed id (Fast 14 / Normal 20 / Relaxed 30 /
-- Chill 40 — Fast is 0.67x of the 20s base, per the shared design tokens
-- SPEED_MULTIPLIERS in src/lib/game-ui-tokens.ts).
create or replace function public.mystery_lot_seconds(p_speed text)
returns int language sql immutable as $$
  select case p_speed when 'fast' then 14 when 'relaxed' then 30 when 'chill' then 40 else 20 end;
$$;

-- Normalise a theme guess: lowercase, trim, strip punctuation, collapse
-- whitespace. Mirrors normaliseThemeGuess() in src/lib/mystery-auction.ts.
create or replace function public.mystery_normalise_guess(p_guess text)
returns text language sql immutable as $$
  select trim(regexp_replace(lower(trim(coalesce(p_guess, ''))), '[^a-z0-9]+', ' ', 'g'));
$$;

-- ---------- 10. RPCs ----------

-- Create a game (host only). The theme members are supplied by the host
-- client (from the THEMES lists in role-draft.ts); the server validates
-- that every member exists in public.characters and is distinct, and that
-- the pool can only ever be drawn from this list (see start_... below).
create or replace function public.create_mystery_auction_room(
  p_code text, p_clue_mode text, p_speed text,
  p_theme_kind text, p_theme_id text, p_theme_members text[],
  p_name text, p_avatar_color text
)
returns jsonb language plpgsql security definer as $$
declare
  v_count int;
begin
  if p_code is null or p_code !~ '^[A-Z0-9]{6}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid-room-code'); end if;
  if p_clue_mode not in ('open', 'troll', 'mixed') then
    return jsonb_build_object('ok', false, 'error', 'invalid-clue-mode'); end if;
  if p_speed not in ('fast', 'normal', 'relaxed', 'chill') then
    return jsonb_build_object('ok', false, 'error', 'invalid-speed'); end if;
  if p_theme_kind not in ('theme', 'universe') then
    return jsonb_build_object('ok', false, 'error', 'invalid-theme'); end if;
  if char_length(coalesce(p_name, '')) < 1 or char_length(p_name) > 40 then
    return jsonb_build_object('ok', false, 'error', 'invalid-name'); end if;
  if p_theme_members is null or array_length(p_theme_members, 1) is null then
    return jsonb_build_object('ok', false, 'error', 'empty-theme'); end if;
  if (select count(distinct x) from unnest(p_theme_members) x) <> array_length(p_theme_members, 1) then
    return jsonb_build_object('ok', false, 'error', 'invalid-theme-members'); end if;
  select count(*) into v_count from public.characters where id = any(p_theme_members);
  if v_count <> array_length(p_theme_members, 1) then
    return jsonb_build_object('ok', false, 'error', 'invalid-character'); end if;
  if exists (select 1 from public.mystery_auction_rooms where code = p_code) then
    return jsonb_build_object('ok', false, 'error', 'code-taken'); end if;
  insert into public.mystery_auction_rooms (code, host_id, clue_mode, speed, status, seed, balances, wins, theme_bonus, last_win_at, theme_kind)
    values (p_code, auth.uid(), p_clue_mode, p_speed, 'lobby',
      p_code || '-' || extract(epoch from now())::text,
      jsonb_build_object(auth.uid()::text, 20),
      jsonb_build_object(auth.uid()::text, '[]'::jsonb),
      jsonb_build_object(auth.uid()::text, 0),
      '{}'::jsonb,
      p_theme_kind);
  insert into public.mystery_auction_room_secrets (room_code, theme_kind, theme_id, theme_members)
    values (p_code, p_theme_kind, p_theme_id, p_theme_members);
  insert into public.mystery_auction_players (room_code, player_id, player_name, avatar_color)
    values (p_code, auth.uid(), p_name, coalesce(p_avatar_color, '#8B5CF6'));
  return jsonb_build_object('ok', true, 'code', p_code);
end $$;
grant execute on function public.create_mystery_auction_room(text, text, text, text, text, text[], text, text) to anon, authenticated;

-- Join a lobby (pass-and-play seats in local mode map to one browser; in
-- Supabase mode each player joins with their own auth id).
create or replace function public.join_mystery_auction_room(p_code text, p_name text, p_avatar_color text)
returns jsonb language plpgsql security definer as $$
declare
  v_room public.mystery_auction_rooms;
  v_count int;
begin
  select * into v_room from public.mystery_auction_rooms where code = p_code;
  if not found then return jsonb_build_object('ok', false, 'error', 'room-not-found'); end if;
  if v_room.status <> 'lobby' then return jsonb_build_object('ok', false, 'error', 'game-started'); end if;
  if char_length(coalesce(p_name, '')) < 1 or char_length(p_name) > 40 then
    return jsonb_build_object('ok', false, 'error', 'invalid-name'); end if;
  if exists (select 1 from public.mystery_auction_players where room_code = p_code and player_id = auth.uid()) then
    return jsonb_build_object('ok', false, 'error', 'already-in-room'); end if;
  select count(*) into v_count from public.mystery_auction_players where room_code = p_code;
  if v_count >= 8 then return jsonb_build_object('ok', false, 'error', 'room-full'); end if;
  insert into public.mystery_auction_players (room_code, player_id, player_name, avatar_color)
    values (p_code, auth.uid(), p_name, coalesce(p_avatar_color, '#8B5CF6'));
  update public.mystery_auction_rooms set
    balances = balances || jsonb_build_object(auth.uid()::text, 20),
    wins = wins || jsonb_build_object(auth.uid()::text, '[]'::jsonb),
    theme_bonus = theme_bonus || jsonb_build_object(auth.uid()::text, 0),
    updated_at = now()
  where code = p_code;
  return jsonb_build_object('ok', true);
end $$;
grant execute on function public.join_mystery_auction_room(text, text, text) to anon, authenticated;

-- Start the auction (host only). The pool + clues are computed by the
-- client from real roster data (src/lib/mystery-auction.ts) and passed in;
-- the server validates: pool size, membership in the stored theme pool,
-- distinctness, existence, clue types, clue length, and — for non-open
-- clues — that the clue text does not contain the character's name.
create or replace function public.start_mystery_auction(p_room text, p_pool text[], p_clues jsonb)
returns jsonb language plpgsql security definer as $$
declare
  v_room public.mystery_auction_rooms;
  v_secret public.mystery_auction_room_secrets;
  v_players uuid[];
  v_n int;
  v_expected int;
  v_i int;
  v_char text;
  v_clue jsonb;
  v_name text;
  v_part text;
begin
  select * into v_room from public.mystery_auction_rooms where code = p_room for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'room-not-found'); end if;
  if v_room.host_id <> auth.uid() then return jsonb_build_object('ok', false, 'error', 'not-host'); end if;
  if v_room.status <> 'lobby' then return jsonb_build_object('ok', false, 'error', 'already-started'); end if;
  if exists (select 1 from public.mystery_auction_lots where room_code = p_room) then
    return jsonb_build_object('ok', false, 'error', 'already-started'); end if;
  select * into v_secret from public.mystery_auction_room_secrets where room_code = p_room;
  if not found then return jsonb_build_object('ok', false, 'error', 'room-not-found'); end if;
  select array_agg(player_id order by joined_at, player_id) into v_players
    from public.mystery_auction_players where room_code = p_room;
  v_n := coalesce(array_length(v_players, 1), 0);
  if v_n < 2 then return jsonb_build_object('ok', false, 'error', 'need-two-players'); end if;
  -- Pool: 4 x players + 4 spare lots, capped at the theme size (thin
  -- themes cannot supply 4p+4 distinct characters — see the TS mirror).
  v_expected := least(4 * v_n + 4, array_length(v_secret.theme_members, 1));
  if p_pool is null or array_length(p_pool, 1) <> v_expected then
    return jsonb_build_object('ok', false, 'error', 'invalid-pool'); end if;
  if (select count(distinct x) from unnest(p_pool) x) <> v_expected then
    return jsonb_build_object('ok', false, 'error', 'invalid-pool'); end if;
  if (select count(*) from public.characters where id = any(p_pool)) <> v_expected then
    return jsonb_build_object('ok', false, 'error', 'invalid-character'); end if;
  -- Every pooled character must belong to the stored theme pool.
  if exists (select 1 from unnest(p_pool) x where not (x = any(v_secret.theme_members))) then
    return jsonb_build_object('ok', false, 'error', 'not-in-theme'); end if;
  if p_clues is null or jsonb_array_length(p_clues) <> v_expected then
    return jsonb_build_object('ok', false, 'error', 'invalid-clues'); end if;
  for v_i in 0 .. v_expected - 1 loop
    v_char := p_pool[v_i + 1];
    v_clue := p_clues -> v_i;
    if (v_clue ->> 'clue_type') not in ('open', 'stats', 'group', 'traits', 'story', 'troll') then
      return jsonb_build_object('ok', false, 'error', 'invalid-clue-type'); end if;
    if char_length(coalesce(v_clue ->> 'clue_text', '')) < 1 or char_length(v_clue ->> 'clue_text') > 500 then
      return jsonb_build_object('ok', false, 'error', 'invalid-clue-text'); end if;
    -- Non-open clues must never name the character (server-side leak check).
    if (v_clue ->> 'clue_type') <> 'open' then
      select name into v_name from public.characters where id = v_char;
      foreach v_part in array string_to_array(v_name, ' ') loop
        if char_length(v_part) >= 3 and position(lower(v_part) in lower(v_clue ->> 'clue_text')) > 0 then
          return jsonb_build_object('ok', false, 'error', 'clue-leaks-name'); end if;
      end loop;
      if position(lower(v_name) in lower(v_clue ->> 'clue_text')) > 0 then
        return jsonb_build_object('ok', false, 'error', 'clue-leaks-name'); end if;
    end if;
    insert into public.mystery_auction_lots (room_code, lot_index, clue_type, clue_text, status, ends_at, revealed_character_id)
      values (p_room, v_i, v_clue ->> 'clue_type', v_clue ->> 'clue_text', 'open',
        case when v_i = 0 then now() + (public.mystery_lot_seconds(v_room.speed) || ' seconds')::interval else null end,
        -- Open Mode names the character by design, so the character is
        -- public from the start; other modes reveal it only on close.
        case when v_room.clue_mode = 'open' then v_char else null end);
    insert into public.mystery_auction_secrets (room_code, lot_index, character_id)
      values (p_room, v_i, v_char);
  end loop;
  update public.mystery_auction_rooms set status = 'running', updated_at = now() where code = p_room;
  return jsonb_build_object('ok', true, 'lots', v_expected);
end $$;
grant execute on function public.start_mystery_auction(text, text[], jsonb) to anon, authenticated;

-- Place a bid (row lock on the room makes arrival order atomic).
-- Minimum $5, then high + $1; team-full (4 wins); cannot outbid yourself;
-- balance; budget protection (after the bid the player must still afford
-- $5 per remaining empty slot); lot still open; anti-snipe (+5s in the
-- last 5s). A tie (same amount as the high) is rejected as too-low: the
-- first bid processed at that amount already raised the high.
create or replace function public.place_mystery_bid(p_room text, p_amount int)
returns jsonb language plpgsql security definer as $$
declare
  v_room public.mystery_auction_rooms;
  v_lot public.mystery_auction_lots;
  v_min int;
  v_balance int;
  v_wins int;
  v_remaining int;
  v_empty_after int;
begin
  select * into v_room from public.mystery_auction_rooms where code = p_room for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'room-not-found'); end if;
  if v_room.status <> 'running' then return jsonb_build_object('ok', false, 'error', 'auction-done'); end if;
  if not exists (select 1 from public.mystery_auction_players where room_code = p_room and player_id = auth.uid()) then
    return jsonb_build_object('ok', false, 'error', 'not-a-member'); end if;
  select * into v_lot from public.mystery_auction_lots
    where room_code = p_room and status = 'open' order by lot_index limit 1 for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'auction-done'); end if;
  if now() >= v_lot.ends_at then return jsonb_build_object('ok', false, 'error', 'lot-closed'); end if;
  v_wins := jsonb_array_length(coalesce(v_room.wins -> auth.uid()::text, '[]'::jsonb));
  if v_wins >= 4 then return jsonb_build_object('ok', false, 'error', 'team-full'); end if;
  if v_lot.high_bidder_id = auth.uid() then return jsonb_build_object('ok', false, 'error', 'already-highest'); end if;
  if v_lot.high_bid_amount is null then v_min := 5; else v_min := v_lot.high_bid_amount + 1; end if;
  if p_amount < v_min then return jsonb_build_object('ok', false, 'error', 'too-low'); end if;
  v_balance := coalesce((v_room.balances ->> auth.uid()::text)::int, 0);
  if p_amount > v_balance then return jsonb_build_object('ok', false, 'error', 'insufficient-balance'); end if;
  -- Budget protection: after this bid, $5 must remain per empty slot.
  v_remaining := v_balance - p_amount;
  v_empty_after := 4 - (v_wins + 1);
  if v_remaining < 5 * v_empty_after then return jsonb_build_object('ok', false, 'error', 'would-strand'); end if;
  update public.mystery_auction_lots set
    high_bidder_id = auth.uid(),
    high_bid_amount = p_amount,
    bids = bids || jsonb_build_object('player_id', auth.uid()::text, 'amount', p_amount, 'at', now()),
    ends_at = case when v_lot.ends_at - now() <= interval '5 seconds' then now() + interval '5 seconds' else v_lot.ends_at end
  where room_code = p_room and lot_index = v_lot.lot_index;
  return jsonb_build_object('ok', true, 'amount', p_amount);
end $$;
grant execute on function public.place_mystery_bid(text, int) to anon, authenticated;

-- Close the current lot (any member may call it once the timer expired).
-- The winner pays and takes the character (revealed from the secrets
-- table); with no bids the character goes unsold. The next lot starts
-- immediately. The game finishes when the pool is exhausted OR every
-- player has 4 characters — at finish, ALL lots' characters and the theme
-- are revealed (revealed_character_id / revealed_theme_id).
create or replace function public.close_mystery_lot(p_room text)
returns jsonb language plpgsql security definer as $$
declare
  v_room public.mystery_auction_rooms;
  v_lot public.mystery_auction_lots;
  v_char text;
  v_secret public.mystery_auction_room_secrets;
  v_total_lots int;
  v_next public.mystery_auction_lots;
  v_everyone_full boolean;
  v_p uuid;
  v_wins int;
begin
  select * into v_room from public.mystery_auction_rooms where code = p_room for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'room-not-found'); end if;
  if v_room.status <> 'running' then return jsonb_build_object('ok', false, 'error', 'auction-done'); end if;
  select * into v_lot from public.mystery_auction_lots
    where room_code = p_room and status = 'open' order by lot_index limit 1 for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'auction-done'); end if;
  if now() < v_lot.ends_at then return jsonb_build_object('ok', false, 'error', 'lot-open'); end if;
  select character_id into v_char from public.mystery_auction_secrets
    where room_code = p_room and lot_index = v_lot.lot_index;
  if v_lot.high_bidder_id is not null then
    update public.mystery_auction_rooms set
      balances = jsonb_set(balances, array[v_lot.high_bidder_id::text],
        to_jsonb(coalesce((balances ->> v_lot.high_bidder_id::text)::int, 0) - v_lot.high_bid_amount)),
      wins = jsonb_set(wins, array[v_lot.high_bidder_id::text],
        coalesce(wins -> v_lot.high_bidder_id::text, '[]'::jsonb) || jsonb_build_array(v_char)),
      last_win_at = jsonb_set(last_win_at, array[v_lot.high_bidder_id::text], to_jsonb(now())),
      updated_at = now()
    where code = p_room;
  end if;
  update public.mystery_auction_lots set
    status = case when v_lot.high_bidder_id is null then 'unsold' else 'sold' end,
    revealed_character_id = v_char,
    winner_id = v_lot.high_bidder_id,
    amount = v_lot.high_bid_amount
  where room_code = p_room and lot_index = v_lot.lot_index;
  -- Re-read the room (balances/wins changed above) for the end checks.
  select * into v_room from public.mystery_auction_rooms where code = p_room;
  select count(*) into v_total_lots from public.mystery_auction_lots where room_code = p_room;
  v_everyone_full := true;
  for v_p in select player_id from public.mystery_auction_players where room_code = p_room loop
    v_wins := jsonb_array_length(coalesce(v_room.wins -> v_p::text, '[]'::jsonb));
    if v_wins < 4 then v_everyone_full := false; end if;
  end loop;
  if v_lot.lot_index + 1 >= v_total_lots or v_everyone_full then
    -- Finish: reveal every lot's character and the theme.
    update public.mystery_auction_lots l set revealed_character_id = s.character_id
      from public.mystery_auction_secrets s
      where s.room_code = p_room and s.lot_index = l.lot_index and l.revealed_character_id is null;
    select * into v_secret from public.mystery_auction_room_secrets where room_code = p_room;
    update public.mystery_auction_rooms set status = 'done', revealed_theme_id = v_secret.theme_id, updated_at = now()
      where code = p_room;
    return jsonb_build_object('ok', true, 'done', true, 'winner', v_lot.high_bidder_id, 'amount', v_lot.high_bid_amount);
  end if;
  select * into v_next from public.mystery_auction_lots
    where room_code = p_room and lot_index = v_lot.lot_index + 1;
  update public.mystery_auction_lots set
    ends_at = now() + (public.mystery_lot_seconds(v_room.speed) || ' seconds')::interval
  where room_code = p_room and lot_index = v_next.lot_index;
  return jsonb_build_object('ok', true, 'done', false, 'winner', v_lot.high_bidder_id, 'amount', v_lot.high_bid_amount);
end $$;
grant execute on function public.close_mystery_lot(text) to anon, authenticated;

-- Submit the player's ONE theme guess. A correct guess pays +$3
-- immediately (added to the balance, usable in later lots). The guess is
-- matched against the server-side alias table (themes) or the universe
-- name + id (universes), after the same normalisation as the TS mirror.
create or replace function public.guess_mystery_theme(p_room text, p_guess text)
returns jsonb language plpgsql security definer as $$
declare
  v_room public.mystery_auction_rooms;
  v_secret public.mystery_auction_room_secrets;
  v_norm text;
  v_correct boolean := false;
  v_alias text;
begin
  select * into v_room from public.mystery_auction_rooms where code = p_room for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'room-not-found'); end if;
  if v_room.status = 'done' then return jsonb_build_object('ok', false, 'error', 'auction-done'); end if;
  if not exists (select 1 from public.mystery_auction_players where room_code = p_room and player_id = auth.uid()) then
    return jsonb_build_object('ok', false, 'error', 'not-a-member'); end if;
  if exists (select 1 from public.mystery_auction_theme_guesses where room_code = p_room and player_id = auth.uid()) then
    return jsonb_build_object('ok', false, 'error', 'already-guessed'); end if;
  v_norm := public.mystery_normalise_guess(p_guess);
  if v_norm = '' then return jsonb_build_object('ok', false, 'error', 'empty-guess'); end if;
  select * into v_secret from public.mystery_auction_room_secrets where room_code = p_room;
  if v_secret.theme_kind = 'theme' then
    for v_alias in select alias from public.mystery_theme_aliases where theme_id = v_secret.theme_id loop
      if public.mystery_normalise_guess(v_alias) = v_norm then v_correct := true; end if;
    end loop;
  else
    for v_alias in select name from public.anime_universes where id = v_secret.theme_id
      union all select v_secret.theme_id loop
      if public.mystery_normalise_guess(v_alias) = v_norm then v_correct := true; end if;
    end loop;
  end if;
  insert into public.mystery_auction_theme_guesses (room_code, player_id, guess, correct)
    values (p_room, auth.uid(), trim(p_guess), v_correct);
  if v_correct then
    update public.mystery_auction_rooms set
      balances = jsonb_set(balances, array[auth.uid()::text],
        to_jsonb(coalesce((balances ->> auth.uid()::text)::int, 0) + 3)),
      theme_bonus = jsonb_set(theme_bonus, array[auth.uid()::text], to_jsonb(3)),
      updated_at = now()
    where code = p_room;
  end if;
  return jsonb_build_object('ok', true, 'correct', v_correct);
end $$;
grant execute on function public.guess_mystery_theme(text, text) to anon, authenticated;
