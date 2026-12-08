-- SPYDEX DRAFTX — 0009: Character Auction mode
-- Run AFTER 0001–0008 in the Supabase SQL editor. Idempotent: safe to re-run.
--
-- 1. 'auction' added to the rooms.mode check; auction rooms cap at exactly
--    2 players (1v1 bidding). The app locks the player limit at creation;
--    this is the server-side backstop. rooms.auction_balance holds the
--    starting balance the host chose at creation ($20/$30/$60/$100 presets
--    or custom, min $10, max $100 — default $100); null for other modes.
-- 2. auction_states: one row per auction room holding the live auction
--    (current lot, timer, high bid, balances, wins, history). The DB is the
--    source of truth — both players' screens read this row via Realtime, so
--    they always see the same character, timer and highest bid.
-- 3. Three SECURITY DEFINER RPCs enforce the auction rules server-side
--    (the TS mirror lives in src/lib/auction.ts — keep the rules in sync):
--      start_auction   — host only; creates the row with a 10-character
--                        pool and the room's chosen starting balance per
--                        player; sets the room drafting.
--      place_auction_bid — minimum bid (starting price, then high + $1),
--                        balance, team-full (5 wins), cannot outbid
--                        yourself, lot still open; anti-snipe extension.
--      close_auction_lot — either player may call it when the timer has
--                        expired; winner pays and takes the character (or
--                        it goes unsold) and the next lot starts. Naturally
--                        idempotent: a second caller sees the new lot still
--                        open and gets 'lot-open'.
--    Tie-breaking: bids must STRICTLY exceed the current high, so two bids
--    of the same amount can never both be valid. If both players submit the
--    same amount at the same moment, the first one processed wins (the row
--    lock makes that ordering atomic) and the second is rejected as
--    'too-low'. Arrival order is the tie-break.
-- 4. create_battle accepts 'budget' and 'auction' modes. (0002 only listed
--    draft/1v1/team, so a $20 Draft Challenge battle could never be created
--    server-side — the client-side validator already allowed 'budget'.)
-- NOTE: after this runs, the supabase_realtime publication holds 8 tables
-- (the 7 from 0004 plus auction_states).

-- ---------- 1. 'auction' mode + 2-player cap ----------
alter table public.rooms
  drop constraint if exists rooms_mode_check;
alter table public.rooms
  add constraint rooms_mode_check check (mode in ('draft', '1v1', 'team', 'budget', 'auction'));

alter table public.rooms
  drop constraint if exists rooms_auction_players_check;
alter table public.rooms
  add constraint rooms_auction_players_check check (mode <> 'auction' or player_limit = 2);

alter table public.rooms
  add column if not exists auction_balance int;
alter table public.rooms
  drop constraint if exists rooms_auction_balance_check;
alter table public.rooms
  add constraint rooms_auction_balance_check check (auction_balance is null or (auction_balance between 10 and 100));
alter table public.rooms
  drop constraint if exists rooms_auction_balance_required;
alter table public.rooms
  add constraint rooms_auction_balance_required check (mode <> 'auction' or auction_balance is not null);

-- ---------- 2. auction_states table ----------
create table if not exists public.auction_states (
  room_code text primary key references public.rooms(code) on delete cascade,
  pool text[] not null,
  lot_index int not null default 0,
  status text not null default 'running' check (status in ('running', 'done')),
  current_character_id text,
  ends_at timestamptz,
  high_bidder_id uuid,
  high_bid_amount int,
  -- Bids on the current lot, in arrival order (the live feed). The high bid
  -- is always the last entry — bids strictly increase, so no separate
  -- ordering is needed. Cleared when the lot closes.
  bids jsonb not null default '[]'::jsonb,
  -- {player uuid -> $ remaining}. Starts at $100 per player.
  balances jsonb not null default '{}'::jsonb,
  -- {player uuid -> [won character ids]}. A player with 5 wins cannot bid.
  wins jsonb not null default '{}'::jsonb,
  unsold text[] not null default '{}',
  -- Closed lots, in order: {character_id, winner_id (null = unsold), amount}.
  history jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.auction_states enable row level security;
-- Read: open (game state, like draft_picks — the room code is the secret).
-- No direct insert/update/delete policies: the RPCs below are the only
-- write path, exactly like draft_picks / battles / votes.
drop policy if exists "read auction states" on public.auction_states;
create policy "read auction states" on public.auction_states for select using (true);
grant select on public.auction_states to anon, authenticated;

-- Realtime: both players subscribe to this row (see src/lib/realtime.ts).
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'auction_states'
  ) then
    execute 'alter publication supabase_realtime add table public.auction_states';
  end if;
end $$;

-- ---------- 3a. start_auction ----------
create or replace function public.start_auction(p_room text, p_pool text[])
returns jsonb language plpgsql security definer as $$
declare
  v_room public.rooms;
  v_players uuid[];
  v_balance int;
  v_balances jsonb := '{}'::jsonb;
  v_wins jsonb := '{}'::jsonb;
  v_p uuid;
begin
  select * into v_room from public.rooms where code = p_room for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'room-not-found'); end if;
  if v_room.mode <> 'auction' then return jsonb_build_object('ok', false, 'error', 'invalid-mode'); end if;
  if v_room.status <> 'lobby' then return jsonb_build_object('ok', false, 'error', 'already-started'); end if;
  -- Starting balance the host chose at room creation (default $100 when
  -- the column is null — e.g. a room created before this migration).
  v_balance := coalesce(v_room.auction_balance, 100);
  -- Only the host starts the auction.
  if v_room.host_id <> auth.uid() then return jsonb_build_object('ok', false, 'error', 'not-host'); end if;
  if exists (select 1 from public.auction_states where room_code = p_room) then
    return jsonb_build_object('ok', false, 'error', 'already-started'); end if;
  if p_pool is null or array_length(p_pool, 1) <> 10 then
    return jsonb_build_object('ok', false, 'error', 'invalid-pool'); end if;
  -- Every pooled character must exist, exactly once.
  if (select count(*) from public.characters where id = any(p_pool)) <> 10 then
    return jsonb_build_object('ok', false, 'error', 'invalid-character'); end if;
  if (select count(distinct x) from unnest(p_pool) x) <> 10 then
    return jsonb_build_object('ok', false, 'error', 'invalid-pool'); end if;
  select array_agg(user_id order by joined_at, user_id) into v_players
    from public.room_players where room_code = p_room;
  if array_length(v_players, 1) <> 2 then
    return jsonb_build_object('ok', false, 'error', 'need-two-players'); end if;
  foreach v_p in array v_players loop
    v_balances := v_balances || jsonb_build_object(v_p::text, v_balance);
    v_wins := v_wins || jsonb_build_object(v_p::text, '[]'::jsonb);
  end loop;
  update public.rooms set status = 'drafting' where code = p_room;
  insert into public.auction_states (room_code, pool, lot_index, status, current_character_id, ends_at, balances, wins)
    values (p_room, p_pool, 0, 'running', p_pool[1], now() + interval '20 seconds', v_balances, v_wins);
  return jsonb_build_object('ok', true);
end $$;
grant execute on function public.start_auction(text, text[]) to anon, authenticated;

-- ---------- 3b. place_auction_bid ----------
create or replace function public.place_auction_bid(p_room text, p_amount int)
returns jsonb language plpgsql security definer as $$
declare
  v_state public.auction_states;
  v_price int;
  v_min int;
  v_balance int;
  v_wins int;
begin
  select * into v_state from public.auction_states where room_code = p_room for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'auction-not-found'); end if;
  if v_state.status <> 'running' then return jsonb_build_object('ok', false, 'error', 'auction-done'); end if;
  if now() >= v_state.ends_at then return jsonb_build_object('ok', false, 'error', 'lot-closed'); end if;
  if not exists (select 1 from public.room_players where room_code = p_room and user_id = auth.uid()) then
    return jsonb_build_object('ok', false, 'error', 'not-a-member'); end if;
  -- A player with a full team (5 wins) cannot bid any more.
  v_wins := jsonb_array_length(coalesce(v_state.wins -> auth.uid()::text, '[]'::jsonb));
  if v_wins >= 5 then return jsonb_build_object('ok', false, 'error', 'team-full'); end if;
  -- You cannot outbid yourself — you are already winning the lot.
  if v_state.high_bidder_id = auth.uid() then return jsonb_build_object('ok', false, 'error', 'already-highest'); end if;
  -- Minimum bid: the starting price (the character's draft price) for the
  -- first bid, then current high + $1. A tie (same amount as the high bid)
  -- is rejected here: the first bid processed at that amount already raised
  -- the high, so the second arrival is too low. Arrival order is the tie-break.
  if v_state.high_bid_amount is null then
    select price into v_price from public.characters where id = v_state.current_character_id;
    if v_price is null then return jsonb_build_object('ok', false, 'error', 'invalid-character'); end if;
    v_min := v_price;
  else
    v_min := v_state.high_bid_amount + 1;
  end if;
  if p_amount < v_min then return jsonb_build_object('ok', false, 'error', 'too-low'); end if;
  v_balance := coalesce((v_state.balances ->> auth.uid()::text)::int, 0);
  if p_amount > v_balance then return jsonb_build_object('ok', false, 'error', 'insufficient-balance'); end if;
  update public.auction_states set
    high_bidder_id = auth.uid(),
    high_bid_amount = p_amount,
    bids = bids || jsonb_build_object('player_id', auth.uid()::text, 'amount', p_amount, 'at', now()),
    -- Anti-snipe: a bid inside the last 5s extends the lot by 5s.
    ends_at = case when v_state.ends_at - now() <= interval '5 seconds' then now() + interval '5 seconds' else v_state.ends_at end,
    updated_at = now()
  where room_code = p_room;
  return jsonb_build_object('ok', true, 'amount', p_amount);
end $$;
grant execute on function public.place_auction_bid(text, int) to anon, authenticated;

-- ---------- 3c. close_auction_lot ----------
create or replace function public.close_auction_lot(p_room text)
returns jsonb language plpgsql security definer as $$
declare
  v_state public.auction_states;
  v_winner uuid;
  v_amount int;
  v_char text;
  v_next int;
begin
  select * into v_state from public.auction_states where room_code = p_room for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'auction-not-found'); end if;
  if v_state.status = 'done' then return jsonb_build_object('ok', true, 'already-done'); end if;
  if now() < v_state.ends_at then return jsonb_build_object('ok', false, 'error', 'lot-open'); end if;
  -- Any room member may close the lot (both clients' timers fire; the
  -- first call wins, the second sees the new lot still open and no-ops).
  if not exists (select 1 from public.room_players where room_code = p_room and user_id = auth.uid()) then
    return jsonb_build_object('ok', false, 'error', 'not-a-member'); end if;
  v_char := v_state.current_character_id;
  v_winner := v_state.high_bidder_id;
  v_amount := v_state.high_bid_amount;
  if v_winner is not null then
    v_state.balances := jsonb_set(v_state.balances, array[v_winner::text], to_jsonb(coalesce((v_state.balances ->> v_winner::text)::int, 0) - v_amount));
    v_state.wins := jsonb_set(v_state.wins, array[v_winner::text], coalesce(v_state.wins -> v_winner::text, '[]'::jsonb) || to_jsonb(v_char));
  else
    v_state.unsold := v_state.unsold || v_char;
  end if;
  v_state.history := v_state.history || jsonb_build_object('character_id', v_char, 'winner_id', v_winner, 'amount', v_amount);
  v_next := v_state.lot_index + 1;
  if v_next >= array_length(v_state.pool, 1) then
    update public.auction_states set
      lot_index = v_next, status = 'done', current_character_id = null, ends_at = null,
      high_bidder_id = null, high_bid_amount = null, bids = '[]'::jsonb,
      balances = v_state.balances, wins = v_state.wins, unsold = v_state.unsold, history = v_state.history,
      updated_at = now()
    where room_code = p_room;
    return jsonb_build_object('ok', true, 'done', true, 'winner', v_winner, 'amount', v_amount);
  else
    update public.auction_states set
      lot_index = v_next, current_character_id = pool[v_next + 1], ends_at = now() + interval '20 seconds',
      high_bidder_id = null, high_bid_amount = null, bids = '[]'::jsonb,
      balances = v_state.balances, wins = v_state.wins, unsold = v_state.unsold, history = v_state.history,
      updated_at = now()
    where room_code = p_room;
    return jsonb_build_object('ok', true, 'done', false, 'winner', v_winner, 'amount', v_amount);
  end if;
end $$;
grant execute on function public.close_auction_lot(text) to anon, authenticated;

-- ---------- 4. create_battle: accept 'budget' and 'auction' modes ----------
-- Same body as migration 0002, only the mode list is widened. (0002 listed
-- draft/1v1/team, so a $20 Draft Challenge battle could never be created
-- server-side even though the client-side validator allowed 'budget'.)
create or replace function public.create_battle(p_room text, p_mode text, p_seed text, p_team_a uuid[], p_team_b uuid[], p_chars_a text[], p_chars_b text[])
returns jsonb language plpgsql security definer as $$
declare v_battle uuid; v_n int;
begin
  if not exists (select 1 from public.rooms where code = p_room) then
    return jsonb_build_object('ok', false, 'error', 'room-not-found'); end if;
  if not exists (select 1 from public.room_players where room_code = p_room and user_id = auth.uid()) then
    return jsonb_build_object('ok', false, 'error', 'not-a-member'); end if;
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
end $$;
grant execute on function public.create_battle(text, text, text, uuid[], uuid[], text[], text[]) to anon, authenticated;
