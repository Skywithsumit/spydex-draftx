-- SPYDEX DRAFTX — 0017: Auction fixed $20 balance + $1 starting bid
-- Run AFTER 0001–0016 in the Supabase SQL editor. Idempotent: safe to re-run.
-- RAN LIVE 2026-12-08 21:42–21:47 IST ("Success. No rows returned", Supabase SQL Editor; 2 legacy rooms fixed 30 -> 20 first).
--
-- Rule change confirmed by Sumit 2026-12-08 (supersedes the 0009 design):
--   1. Fixed $20 starting balance per player. The balance picker is gone
--      from the create page; rooms.auction_balance may only be 20 now
--      (legacy rows that stored $30/$60/$100 are normalised to $20 by
--      start_auction below — they can never start with more again).
--   2. Fixed $1 starting bid on every lot (was the character's draft price
--      $2–$9). Minimum raise stays +$1; 10 lots, 20s per lot, +5s anti-snipe
--      extension and max 5 wins per player are unchanged.
--
-- What changes here:
--   - rooms_auction_balance_check: was "between 10 and 100", now "= 20".
--     (rooms_auction_balance_required from 0009 stays: auction rooms must
--     still carry a balance — it is just always 20 now.)
--   - start_auction: replaced — the starting balance is always 20,
--     ignoring rooms.auction_balance (a legacy row could still hold 100).
--   - place_auction_bid: replaced — the first bid's minimum is $1, not
--     the character's draft price. The price lookup is gone entirely.
--   - close_auction_lot: unchanged (it only deducts the winning amount,
--     which can never exceed the $20 balance by construction).
--   - create_battle: unchanged — it never validated balances; the balance
--     is enforced at auction start and at bid time, which is where it lives.
--
-- The TS mirror is src/lib/auction.ts (AUCTION_BALANCE = 20,
-- AUCTION_STARTING_BID = 1) — keep the rules in sync.

-- ---------- 1. rooms.auction_balance must be 20 (or null, other modes) ----------
alter table public.rooms
  drop constraint if exists rooms_auction_balance_check;
alter table public.rooms
  add constraint rooms_auction_balance_check check (auction_balance is null or auction_balance = 20);

-- ---------- 2. start_auction: always $20 ----------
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
  -- Fixed $20 per player (migration 0017). rooms.auction_balance is a
  -- legacy column — a room created before 0017 may still store $30/$60/
  -- $100 there, but the auction always starts at $20 now.
  v_balance := 20;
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

-- ---------- 3. place_auction_bid: first bid minimum is $1 ----------
create or replace function public.place_auction_bid(p_room text, p_amount int)
returns jsonb language plpgsql security definer as $$
declare
  v_state public.auction_states;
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
  -- Minimum bid: $1 for the first bid on a lot (migration 0017 — was the
  -- character's draft price), then current high + $1. A tie (same amount
  -- as the high bid) is rejected here: the first bid processed at that
  -- amount already raised the high, so the second arrival is too low.
  -- Arrival order is the tie-break.
  if v_state.high_bid_amount is null then
    v_min := 1;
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
