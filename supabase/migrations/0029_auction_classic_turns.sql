-- SPYDEX DRAFTX — 0029: Anime Auction Classic rules (turns, Pass, $0, 9 lots, Draw, rematch)
-- Run AFTER 0001–0028 in the Supabase SQL editor. Idempotent: safe to re-run.
-- RAN LIVE 2026-12-10 08:04–08:08 IST ("Success. No rows returned", Supabase SQL Editor).
--
-- Implements the Classic rules Sumit approved 2026-12-10 03:42 IST
-- (docs/auction-complete-rules.md, decisions 1–5; audit docs/auction-rules-audit.md
-- Phase 1–2). Replaces the 0009/0017 auction engine. The TS mirror is
-- src/lib/auction.ts + src/lib/auction-result.ts — keep the rules in sync.
--
-- WHAT CHANGES (vs 0009/0017):
--   1. 9 lots, $0 starting price, exactly +$1 per bid (jump bids rejected
--      as 'too-high'), NO team cap, NO anti-snipe extension (removed —
--      the per-bid 20 s timer reset replaces it).
--   2. Alternating turns: turn_player_id on the state row; only the active
--      player may bid or pass ('not-your-turn' otherwise). The opening
--      player alternates every lot. Every bid resets the timer to 20 s.
--   3. PASS (new RPC pass_auction_lot) settles the lot at once: highest
--      bidder wins, or the opponent takes it for $0 with no bids. Timer
--      expiry is an automatic PASS by the active player. No unsold lots.
--   4. Server-chosen pool (start_auction takes NO pool any more): 9 unique
--      characters, tier-balanced (3 high / 3 mid / 3 low by overall
--      rating, topped up at random), drawn with ORDER BY random().
--   5. Auction-only result (complete_auction_result): the server
--      RECOMPUTES the §20 Power Scaling score from the stored teams +
--      character_ratings and rejects a submission that does not match —
--      the client proposes, the server decides. Draw ('D') is a real
--      outcome: equal scores at 0.1 precision → +50 XP each. Win +100 /
--      loss +25, exactly once (the battle_results row is the XP token,
--      0022 pattern). The shared simulator and complete_battle are
--      UNTOUCHED. create_battle is re-issued ONLY to allow an empty
--      character array for mode='auction' (one player can win all 9 lots;
--      the empty team scores 0) — its 0022 one-battle-per-room idempotency
--      is preserved verbatim.
--   6. Rematch (rematch_auction): a FRESH room (new code = new match
--      session) for the same two players; the old room keeps its code in
--      rooms.rematch_code so the other player can find it. Old room,
--      auction state and battle history are untouched.
--   7. Anti-cheat: row locks on every RPC; idempotency keys (one fresh
--      uuid per bid/pass click — a retried request replays the stored
--      result instead of bidding/passing twice); lot-index + version
--      guards ('stale-lot' / 'stale-state'); bid rate limiting (6 bids
--      per 10 s per player per room); server-side turn/balance/exact-+$1
--      validation; teams verified against the stored auction wins before
--      any result is accepted.
--
-- DESIGN CHOICE 6 — POOL SECRECY: secrets-table pattern (same as 0025
-- Mystery Auction, the proven in-repo precedent). The 9-character
-- sequence lives in auction_secrets, which has RLS enabled with NO
-- policies and NO grants — only SECURITY DEFINER RPCs read it. The
-- public auction_states row keeps pool '{}' (empty) and reveals only
-- current_character_id + the closed-lot history, so upcoming characters
-- are hidden from every client, including via Realtime and direct
-- SELECT. Server-side sequence generation alone would still need the
-- sequence stored somewhere readable; the secrets table is what makes
-- the hiding real. (Alternative considered: storing the sequence in the
-- public row and hiding it by UI only — rejected: the audit proved the
-- open pool column is readable by anyone with the room code.)
--
-- DESIGN CHOICE 7 — LOT EXPIRY: LAZY CLOSE on read/bid/pass (no pg_cron).
-- Every bid/pass RPC first settles any expired lot server-side
-- (auction_lazy_close → auction_settle_lot), and close_auction_lot
-- settles an expired lot on demand. Reasons: (a) the Supabase project's
-- pg_cron availability on the Free plan is unverified, and a cron job is
-- a second moving part with its own failure modes; (b) lazy close is
-- deterministic — the lot settles the moment anyone touches the match,
-- with the same server clock that owns the timer, and the existing
-- 2 s client poll + Realtime subscription already drive a close call
-- within ~2 s of expiry while anyone is online; (c) it matches the
-- existing client-driven close pattern while making the SETTLEMENT
-- server-authoritative (a client can no longer withhold a close to
-- stall a lot, and a stalled lot can never be settled early). The one
-- residual case — BOTH clients offline past a deadline — resolves on
-- the first reconnect, with the timer never reset and no money created.
--
-- 0017 LIVE STATUS (verified from local records only — no live SQL run):
-- 0017's file header says "LOCAL FILE ONLY — not run live yet", but
-- docs/live-tests.md records that 0017 ran live 2026-12-08 21:42–21:47 IST
-- ("Success. No rows returned" after fixing 2 legacy rooms with
-- auction_balance = 30 → 20), verified live (constraint "= 20",
-- place_auction_bid v_min := 1, start_auction v_balance := 20), and the
-- 22:00 IST live auction test then proved $1-start / $20 behaviour
-- against those RPCs. CONCLUSION: 0017 DID run live; its file header is
-- stale (written before the run, never updated). This migration is
-- therefore written against the 0017 RPCs as the live baseline (DROP +
-- re-CREATE of start_auction/place_auction_bid/close_auction_lot), and
-- the header of 0017 should be corrected when it is next touched.
-- NOTE: 0021/0022 are still LOCAL ONLY per docs/live-tests.md (not run
-- live yet). This file's create_battle re-issue INCLUDES the 0022
-- one-battle-per-room logic, so it is safe whether or not 0022 has run
-- live; the 0022 partial unique index on battles(room_code) is still
-- required for the full race guarantee and must run live first (see the
-- live-cleanup note in docs/live-tests.md — duplicate KZUJGN rows).
--
-- KNOWN GAPS (honest, not claims): pg-mem cannot execute SECURITY
-- DEFINER PL/pgSQL bodies, RLS policies or triggers, so this file needs
-- a real-Postgres run before anyone relies on the RPC bodies (same caveat
-- as 0021/0022/0025). The TS mirror + logic tests cover the rules; the
-- SQL bodies need the live Supabase run + two-browser verification (§36).

-- ---------- 0. Schema: new columns + draws + widened winner check ----------
alter table public.auction_states
  add column if not exists pool_length int not null default 9,
  add column if not exists turn_player_id uuid,
  add column if not exists opening_player_id uuid,
  add column if not exists version int not null default 0,
  add column if not exists result jsonb;

alter table public.rooms
  add column if not exists rematch_code text;

-- Draws accounting (spec §26): player_statistics gains a draws column.
alter table public.player_statistics
  add column if not exists draws int not null default 0;

-- Draw is a real battle outcome: battle_results.winner may now be 'D'.
-- (0001's inline check is named battle_results_winner_check.)
alter table public.battle_results
  drop constraint if exists battle_results_winner_check;
alter table public.battle_results
  add constraint battle_results_winner_check check (winner in ('A', 'B', 'D'));

-- ---------- 1. Secrets table: the 9-character sequence — NO reads, ever ----------
create table if not exists public.auction_secrets (
  room_code text not null references public.rooms(code) on delete cascade,
  lot_index int not null,
  character_id text not null references public.characters(id),
  created_at timestamptz not null default now(),
  primary key (room_code, lot_index)
);
alter table public.auction_secrets enable row level security;
-- Deliberately NO select/insert/update/delete policies and NO grants:
-- only SECURITY DEFINER RPCs touch this table. A direct read is denied.

-- ---------- 2. Idempotency keys: one stored result per (room, player, key) ----------
create table if not exists public.auction_bid_keys (
  room_code text not null references public.rooms(code) on delete cascade,
  player_id uuid not null,
  idempotency_key text not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key (room_code, player_id, idempotency_key)
);
alter table public.auction_bid_keys enable row level security;
-- RPC-only table: no policies, no grants (same treatment as the secrets
-- table — clients never read it; only SECURITY DEFINER RPCs do).

-- ---------- 3. Bid rate limiting: 6 bids per 10 s per player per room ----------
create table if not exists public.auction_rate_limits (
  room_code text not null references public.rooms(code) on delete cascade,
  player_id uuid not null,
  window_start timestamptz not null default now(),
  bid_count int not null default 0,
  primary key (room_code, player_id)
);
alter table public.auction_rate_limits enable row level security;
-- RPC-only table: no policies, no grants.

-- ---------- 4. Internal settle: one function for pass / timeout / lazy close ----------
-- Settles the CURRENT lot of a running auction. The winner is the highest
-- bidder — or, with no bids, the OPPONENT of the passer (the $0 rule).
-- Only the winner pays, and only the final amount. The next lot opens
-- with the OTHER player (opening alternates every lot) and a fresh 20 s
-- timer; after the last lot the auction is done. Internal only: no grant.
create or replace function public.auction_settle_lot(p_room text, p_passer uuid, p_via text)
returns jsonb language plpgsql security definer as $$
declare
  v_state public.auction_states;
  v_winner uuid;
  v_amount int;
  v_char text;
  v_next int;
  v_opener uuid;
begin
  if p_via not in ('pass', 'timeout') then
    return jsonb_build_object('ok', false, 'error', 'invalid-via'); end if;
  select * into v_state from public.auction_states where room_code = p_room for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'auction-not-found'); end if;
  if v_state.status <> 'running' then return jsonb_build_object('ok', false, 'error', 'auction-done'); end if;
  v_char := v_state.current_character_id;
  if v_char is null then return jsonb_build_object('ok', false, 'error', 'invalid-character'); end if;
  -- Highest bidder wins; with no bids the OPPONENT of the passer takes
  -- the character for $0 (the passer never receives it for passing).
  -- Fallback chain: opponent → first player by join order (defensive;
  -- a 2-player room always has an opponent).
  v_winner := coalesce(
    v_state.high_bidder_id,
    (select user_id from public.room_players where room_code = p_room and user_id <> p_passer order by joined_at, user_id limit 1),
    (select user_id from public.room_players where room_code = p_room order by joined_at, user_id limit 1));
  v_amount := coalesce(v_state.high_bid_amount, 0);
  if v_winner is not null then
    v_state.balances := jsonb_set(v_state.balances, array[v_winner::text],
      to_jsonb(coalesce((v_state.balances ->> v_winner::text)::int, 0) - v_amount));
    v_state.wins := jsonb_set(v_state.wins, array[v_winner::text],
      coalesce(v_state.wins -> v_winner::text, '[]'::jsonb) || to_jsonb(v_char));
  end if;
  v_state.history := v_state.history || jsonb_build_object(
    'character_id', v_char, 'winner_id', v_winner, 'amount', v_amount,
    'settled_by', p_passer, 'via', p_via);
  v_next := v_state.lot_index + 1;
  if v_next >= v_state.pool_length then
    update public.auction_states set
      lot_index = v_next, status = 'done', current_character_id = null, ends_at = null,
      high_bidder_id = null, high_bid_amount = null, bids = '[]'::jsonb,
      turn_player_id = null,
      balances = v_state.balances, wins = v_state.wins, history = v_state.history,
      version = v_state.version + 1, updated_at = now()
    where room_code = p_room;
    return jsonb_build_object('ok', true, 'done', true, 'winner', v_winner, 'amount', v_amount);
  else
    -- Opening player alternates every lot.
    select user_id into v_opener from public.room_players
      where room_code = p_room and user_id <> v_state.opening_player_id
      order by joined_at, user_id limit 1;
    if v_opener is null then v_opener := v_state.opening_player_id; end if;
    update public.auction_states set
      lot_index = v_next,
      current_character_id = (select character_id from public.auction_secrets where room_code = p_room and lot_index = v_next),
      ends_at = now() + interval '20 seconds',
      high_bidder_id = null, high_bid_amount = null, bids = '[]'::jsonb,
      opening_player_id = v_opener, turn_player_id = v_opener,
      balances = v_state.balances, wins = v_state.wins, history = v_state.history,
      version = v_state.version + 1, updated_at = now()
    where room_code = p_room;
    return jsonb_build_object('ok', true, 'done', false, 'winner', v_winner, 'amount', v_amount);
  end if;
end $$;

-- ---------- 5. Lazy close: settle every expired lot, server-side ----------
-- Called at the top of every bid/pass RPC. No pg_cron, no background job:
-- the first touch after a deadline settles the lot with the server clock,
-- and the next lot's timer starts from that moment (so a long offline
-- spell settles ONE lot, never a cascade). Guarded at 9 iterations (one
-- match can never settle more lots than it has).
create or replace function public.auction_lazy_close(p_room text)
returns void language plpgsql security definer as $$
declare
  v_state public.auction_states;
  v_n int := 0;
begin
  loop
    select * into v_state from public.auction_states where room_code = p_room for update;
    if not found or v_state.status <> 'running' or v_state.ends_at is null or now() < v_state.ends_at then
      return;
    end if;
    perform public.auction_settle_lot(p_room, v_state.turn_player_id, 'timeout');
    v_n := v_n + 1;
    if v_n >= 9 then return; end if;
  end loop;
end $$;

-- ---------- 6. start_auction: server-chosen pool, no client pool ----------
-- DROP first: the old signature (text, text[]) must go — a client-chosen
-- pool is the hole this migration closes (audit §4.1). Grants are
-- re-issued below (DROP removes them).
drop function if exists public.start_auction(text, text[]);
create or replace function public.start_auction(p_room text)
returns jsonb language plpgsql security definer as $$
declare
  v_room public.rooms;
  v_players uuid[];
  v_pool text[];
  v_balances jsonb := '{}'::jsonb;
  v_wins jsonb := '{}'::jsonb;
  v_p uuid;
  v_i int;
begin
  select * into v_room from public.rooms where code = p_room for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'room-not-found'); end if;
  if v_room.mode <> 'auction' then return jsonb_build_object('ok', false, 'error', 'invalid-mode'); end if;
  if v_room.status <> 'lobby' then return jsonb_build_object('ok', false, 'error', 'already-started'); end if;
  -- Only the host starts the auction.
  if v_room.host_id <> auth.uid() then return jsonb_build_object('ok', false, 'error', 'not-host'); end if;
  if exists (select 1 from public.auction_states where room_code = p_room) then
    return jsonb_build_object('ok', false, 'error', 'already-started'); end if;
  select array_agg(user_id order by joined_at, user_id) into v_players
    from public.room_players where room_code = p_room;
  if array_length(v_players, 1) <> 2 then
    return jsonb_build_object('ok', false, 'error', 'need-two-players'); end if;
  -- Server-chosen pool: 9 unique characters, tier-balanced by overall
  -- rating (3 high >= 90 / 3 mid 78–89.9 / 3 low < 78), topped up at
  -- random when a tier is short. The sequence is stored ONLY in
  -- auction_secrets; the public row never carries it.
  with rated as (
    select c.id, r.overall
    from public.characters c join public.character_ratings r on r.character_id = c.id
  ),
  picked as (
    (select id from rated where overall >= 90 order by random() limit 3)
    union all (select id from rated where overall >= 78 and overall < 90 order by random() limit 3)
    union all (select id from rated where overall < 78 order by random() limit 3)
  ),
  filled as (
    select id from picked
    union all
    select id from (
      select id from rated where id not in (select id from picked)
      order by random()
      limit greatest(0, 9 - (select count(*) from picked))
    ) topup
  )
  select array_agg(id order by random()) into v_pool from filled;
  if v_pool is null or array_length(v_pool, 1) <> 9 then
    return jsonb_build_object('ok', false, 'error', 'pool-unavailable'); end if;
  foreach v_p in array v_players loop
    v_balances := v_balances || jsonb_build_object(v_p::text, 20);
    v_wins := v_wins || jsonb_build_object(v_p::text, '[]'::jsonb);
  end loop;
  update public.rooms set status = 'drafting' where code = p_room;
  insert into public.auction_states
    (room_code, pool, pool_length, lot_index, status, current_character_id, ends_at,
     balances, wins, turn_player_id, opening_player_id, version)
    values (p_room, '{}', 9, 0, 'running', v_pool[1], now() + interval '20 seconds',
      v_balances, v_wins, v_players[1], v_players[1], 0);
  for v_i in 1 .. 9 loop
    insert into public.auction_secrets (room_code, lot_index, character_id)
      values (p_room, v_i - 1, v_pool[v_i]);
  end loop;
  return jsonb_build_object('ok', true);
end $$;
grant execute on function public.start_auction(text) to anon, authenticated;

-- ---------- 7. place_auction_bid: exact +$1, turn, timer reset, idempotent ----------
drop function if exists public.place_auction_bid(text, int);
create or replace function public.place_auction_bid(
  p_room text, p_amount int, p_idempotency_key text, p_lot_index int,
  p_expected_version int default null)
returns jsonb language plpgsql security definer as $$
declare
  v_state public.auction_states;
  v_min int;
  v_balance int;
  v_opp uuid;
  v_res jsonb;
  v_count int;
begin
  if p_idempotency_key is null or char_length(p_idempotency_key) < 8 then
    return jsonb_build_object('ok', false, 'error', 'invalid-idempotency-key'); end if;
  -- Idempotent replay: a retried bid returns its stored result instead
  -- of placing a second bid.
  select result into v_res from public.auction_bid_keys
    where room_code = p_room and player_id = auth.uid() and idempotency_key = p_idempotency_key;
  if found then return v_res; end if;
  -- Lazy close: settle any expired lot first (server-side expiry).
  perform public.auction_lazy_close(p_room);
  select * into v_state from public.auction_states where room_code = p_room for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'auction-not-found'); end if;
  if v_state.status <> 'running' then return jsonb_build_object('ok', false, 'error', 'auction-done'); end if;
  if not exists (select 1 from public.room_players where room_code = p_room and user_id = auth.uid()) then
    return jsonb_build_object('ok', false, 'error', 'not-a-member'); end if;
  -- The bid must name the lot it is for: a slow retry from the previous
  -- lot can never land on the new one.
  if v_state.lot_index <> p_lot_index then
    return jsonb_build_object('ok', false, 'error', 'stale-lot'); end if;
  if now() >= v_state.ends_at then return jsonb_build_object('ok', false, 'error', 'lot-closed'); end if;
  -- Only the active player may bid.
  if v_state.turn_player_id <> auth.uid() then
    return jsonb_build_object('ok', false, 'error', 'not-your-turn'); end if;
  -- You cannot outbid yourself — you are already winning the lot.
  -- (Unreachable while turns hold — the turn player is never the high
  -- bidder — but kept explicit so the invariant is enforced, not assumed.)
  if v_state.high_bidder_id = auth.uid() then return jsonb_build_object('ok', false, 'error', 'already-highest'); end if;
  -- Stale client: the lot moved on since this client last read it.
  if p_expected_version is not null and v_state.version <> p_expected_version then
    return jsonb_build_object('ok', false, 'error', 'stale-state'); end if;
  -- Exactly +$1: the first bid is $1 (from the $0 start), then high + $1.
  -- A lower amount is too-low; a HIGHER amount is too-high (jump bids
  -- are rejected, never rounded down).
  if v_state.high_bid_amount is null then v_min := 1; else v_min := v_state.high_bid_amount + 1; end if;
  if p_amount < v_min then return jsonb_build_object('ok', false, 'error', 'too-low'); end if;
  if p_amount > v_min then return jsonb_build_object('ok', false, 'error', 'too-high'); end if;
  v_balance := coalesce((v_state.balances ->> auth.uid()::text)::int, 0);
  if p_amount > v_balance then return jsonb_build_object('ok', false, 'error', 'insufficient-balance'); end if;
  -- Rate limit: 6 bids per 10 s per player per room (spam / retry storms).
  insert into public.auction_rate_limits (room_code, player_id, window_start, bid_count)
    values (p_room, auth.uid(), now(), 1)
  on conflict (room_code, player_id) do update set
    window_start = case when auction_rate_limits.window_start > now() - interval '10 seconds'
      then auction_rate_limits.window_start else now() end,
    bid_count = case when auction_rate_limits.window_start > now() - interval '10 seconds'
      then auction_rate_limits.bid_count + 1 else 1 end
  returning bid_count into v_count;
  if v_count > 6 then return jsonb_build_object('ok', false, 'error', 'rate-limited'); end if;
  select user_id into v_opp from public.room_players
    where room_code = p_room and user_id <> auth.uid() order by joined_at, user_id limit 1;
  update public.auction_states set
    high_bidder_id = auth.uid(),
    high_bid_amount = p_amount,
    bids = bids || jsonb_build_object('player_id', auth.uid()::text, 'amount', p_amount, 'at', now()),
    -- Every successful bid resets the timer to a full 20 s and passes
    -- the turn to the opponent. NO anti-snipe extension (removed
    -- 2026-12-10 — the reset replaces it).
    ends_at = now() + interval '20 seconds',
    turn_player_id = v_opp,
    version = v_state.version + 1,
    updated_at = now()
  where room_code = p_room;
  v_res := jsonb_build_object('ok', true, 'amount', p_amount, 'version', v_state.version + 1);
  insert into public.auction_bid_keys (room_code, player_id, idempotency_key, result)
    values (p_room, auth.uid(), p_idempotency_key, v_res)
  on conflict (room_code, player_id, idempotency_key) do nothing;
  return v_res;
end $$;
grant execute on function public.place_auction_bid(text, int, text, int, int) to anon, authenticated;

-- ---------- 8. pass_auction_lot: PASS settles the lot at once ----------
create or replace function public.pass_auction_lot(
  p_room text, p_idempotency_key text, p_lot_index int,
  p_expected_version int default null)
returns jsonb language plpgsql security definer as $$
declare
  v_state public.auction_states;
  v_res jsonb;
begin
  if p_idempotency_key is null or char_length(p_idempotency_key) < 8 then
    return jsonb_build_object('ok', false, 'error', 'invalid-idempotency-key'); end if;
  -- Idempotent replay: a retried PASS returns its stored result instead
  -- of settling a second lot.
  select result into v_res from public.auction_bid_keys
    where room_code = p_room and player_id = auth.uid() and idempotency_key = p_idempotency_key;
  if found then return v_res; end if;
  perform public.auction_lazy_close(p_room);
  select * into v_state from public.auction_states where room_code = p_room for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'auction-not-found'); end if;
  if v_state.status <> 'running' then return jsonb_build_object('ok', false, 'error', 'auction-done'); end if;
  if not exists (select 1 from public.room_players where room_code = p_room and user_id = auth.uid()) then
    return jsonb_build_object('ok', false, 'error', 'not-a-member'); end if;
  if v_state.lot_index <> p_lot_index then
    return jsonb_build_object('ok', false, 'error', 'stale-lot'); end if;
  if now() >= v_state.ends_at then return jsonb_build_object('ok', false, 'error', 'lot-closed'); end if;
  -- Only the active player may pass (passing is a turn action).
  if v_state.turn_player_id <> auth.uid() then
    return jsonb_build_object('ok', false, 'error', 'not-your-turn'); end if;
  if p_expected_version is not null and v_state.version <> p_expected_version then
    return jsonb_build_object('ok', false, 'error', 'stale-state'); end if;
  v_res := public.auction_settle_lot(p_room, auth.uid(), 'pass');
  if (v_res ->> 'ok')::boolean then
    insert into public.auction_bid_keys (room_code, player_id, idempotency_key, result)
      values (p_room, auth.uid(), p_idempotency_key, v_res)
    on conflict (room_code, player_id, idempotency_key) do nothing;
  end if;
  return v_res;
end $$;
grant execute on function public.pass_auction_lot(text, text, int, int) to anon, authenticated;

-- ---------- 9. close_auction_lot: timer expiry = automatic PASS ----------
drop function if exists public.close_auction_lot(text);
create or replace function public.close_auction_lot(p_room text)
returns jsonb language plpgsql security definer as $$
declare
  v_state public.auction_states;
begin
  select * into v_state from public.auction_states where room_code = p_room for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'auction-not-found'); end if;
  if v_state.status = 'done' then return jsonb_build_object('ok', true, 'already-done'); end if;
  if now() < v_state.ends_at then return jsonb_build_object('ok', false, 'error', 'lot-open'); end if;
  -- Any room member may close the lot (both clients' timers fire; the
  -- first call wins, the second sees the new lot still open and no-ops).
  if not exists (select 1 from public.room_players where room_code = p_room and user_id = auth.uid()) then
    return jsonb_build_object('ok', false, 'error', 'not-a-member'); end if;
  -- Timer expiry is an automatic PASS by the active player.
  return public.auction_settle_lot(p_room, v_state.turn_player_id, 'timeout');
end $$;
grant execute on function public.close_auction_lot(text) to anon, authenticated;

-- ---------- 10. create_battle: 0022 idempotency + empty auction teams ----------
-- Same body as migration 0022 (one battle per room, row lock, existing
-- battle returned with already_exists:true), except an 'auction' battle
-- may carry an EMPTY character array on a side: one player can win all 9
-- lots, and that empty team must still record a result (it scores 0).
-- Every other mode still requires non-empty teams on both sides.
drop function if exists public.create_battle(text, text, text, uuid[], uuid[], text[], text[]);
create or replace function public.create_battle(p_room text, p_mode text, p_seed text, p_team_a uuid[], p_team_b uuid[], p_chars_a text[], p_chars_b text[])
returns jsonb language plpgsql security definer as $$
declare v_battle uuid; v_n int; v_room public.rooms; v_existing uuid;
begin
  select * into v_room from public.rooms where code = p_room for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'room-not-found'); end if;
  if not exists (select 1 from public.room_players where room_code = p_room and user_id = auth.uid()) then
    return jsonb_build_object('ok', false, 'error', 'not-a-member'); end if;
  -- Idempotency: a room has exactly one battle (0022). If one already
  -- exists — the other player's client already ran this same simulation,
  -- or this client retried — return it instead of creating a second row.
  select id into v_existing from public.battles where room_code = p_room order by created_at asc, id asc limit 1;
  if v_existing is not null then
    return jsonb_build_object('ok', true, 'battle_id', v_existing, 'already_exists', true); end if;
  if p_mode not in ('draft', '1v1', 'team', 'budget', 'auction') then
    return jsonb_build_object('ok', false, 'error', 'invalid-mode'); end if;
  if array_length(p_team_a, 1) is null or array_length(p_team_b, 1) is null then
    return jsonb_build_object('ok', false, 'error', 'empty-team'); end if;
  if p_mode <> 'auction' and (array_length(p_chars_a, 1) is null or array_length(p_chars_b, 1) is null) then
    return jsonb_build_object('ok', false, 'error', 'empty-team'); end if;
  select count(*) into v_n from public.characters where id = any(p_chars_a) or id = any(p_chars_b);
  if v_n <> coalesce(array_length(p_chars_a, 1), 0) + coalesce(array_length(p_chars_b, 1), 0) then
    return jsonb_build_object('ok', false, 'error', 'invalid-character'); end if;
  insert into public.battles (room_code, mode, seed) values (p_room, p_mode, p_seed) returning id into v_battle;
  insert into public.battle_teams (battle_id, side, player_ids, character_ids)
    values (v_battle, 'A', p_team_a, p_chars_a), (v_battle, 'B', p_team_b, p_chars_b);
  return jsonb_build_object('ok', true, 'battle_id', v_battle);
exception when unique_violation then
  -- The unique index rejected the insert: a concurrent create_battle for
  -- this room won the race. Return the row that won, as above. (Requires
  -- the 0022 partial unique index on battles(room_code) to fire; without
  -- it the row lock + existence check above still serialise callers.)
  select id into v_existing from public.battles where room_code = p_room order by created_at asc, id asc limit 1;
  if v_existing is not null then
    return jsonb_build_object('ok', true, 'battle_id', v_existing, 'already_exists', true); end if;
  raise;
end $$;
grant execute on function public.create_battle(text, text, text, uuid[], uuid[], text[], text[]) to anon, authenticated;

-- ---------- 11. complete_auction_result: §20 Power Scaling, server-decided ----------
-- The client submits its computed result; the server RECOMPUTES both
-- team scores from the stored battle teams + character_ratings and
-- rejects anything that does not match ('result-mismatch' /
-- 'teams-mismatch'). A client can never assert its own win.
-- §20 weights (Attack 25 / Abilities+Hax 25 / Defense+Durability 15 /
-- Speed 15 / Intelligence 10 / Synergy 10). Mapping (same as the TS
-- mirror src/lib/auction-result.ts): there is no separate Defense or Hax
-- rating in the DB, so Defense = durability and Hax folds into
-- abilities. Synergy is universe-based only (3 base + up to +4 for
-- teammates sharing a universe) — ability keyword text lives only in
-- the TS roster, not in the DB, so the server could never recompute a
-- keyword component. Team power is the MEAN per-character score (not the
-- sum), so team size does not win by arithmetic; an empty team scores 0.
-- Scores are compared at 0.1 precision; equal scores are a DRAW ('D').
-- XP exactly once, 0022 pattern: the battle_results row is the token —
-- XP runs only when this call actually inserted it. Win +100 / loss +25 /
-- draw +50 per player (draws counted in player_statistics.draws).
create or replace function public.complete_auction_result(
  p_battle uuid, p_winner text, p_a_score numeric, p_b_score numeric,
  p_mvp text, p_explanation text)
returns jsonb language plpgsql security definer as $$
declare
  v_status text; v_mode text; v_room text;
  v_players_a uuid[]; v_players_b uuid[];
  v_chars_a text[]; v_chars_b text[];
  v_wins_a text[]; v_wins_b text[];
  v_score_a numeric; v_score_b numeric;
  v_recomputed text; v_mvp text; v_inserted uuid;
  v_team uuid[]; v_other uuid[];
begin
  if p_winner not in ('A', 'B', 'D') then return jsonb_build_object('ok', false, 'error', 'invalid-winner'); end if;
  if p_a_score < 0 or p_b_score < 0 or p_a_score > 100 or p_b_score > 100 then
    return jsonb_build_object('ok', false, 'error', 'invalid-points'); end if;
  if p_mvp is not null and not exists (select 1 from public.characters where id = p_mvp) then
    return jsonb_build_object('ok', false, 'error', 'invalid-mvp'); end if;
  select status, mode, room_code into v_status, v_mode, v_room
    from public.battles where id = p_battle for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'battle-not-found'); end if;
  if v_status = 'complete' or exists (select 1 from public.battle_results where battle_id = p_battle) then
    return jsonb_build_object('ok', false, 'error', 'already-complete'); end if;
  if v_mode <> 'auction' then return jsonb_build_object('ok', false, 'error', 'invalid-mode'); end if;
  if v_room is null then return jsonb_build_object('ok', false, 'error', 'room-not-found'); end if;
  if not exists (select 1 from public.auction_states where room_code = v_room and status = 'done') then
    return jsonb_build_object('ok', false, 'error', 'auction-not-done'); end if;
  select player_ids, character_ids into v_players_a, v_chars_a
    from public.battle_teams where battle_id = p_battle and side = 'A';
  select player_ids, character_ids into v_players_b, v_chars_b
    from public.battle_teams where battle_id = p_battle and side = 'B';
  if v_players_a is null or v_players_b is null then
    return jsonb_build_object('ok', false, 'error', 'teams-not-found'); end if;
  -- The submitted teams must be exactly the auction's actual wins.
  select coalesce(array_agg(distinct ch order by ch), '{}'::text[]) into v_wins_a
    from public.auction_states s
    cross join lateral unnest(v_players_a) as pid
    cross join lateral jsonb_array_elements_text(coalesce(s.wins -> pid::text, '[]'::jsonb)) as ch
    where s.room_code = v_room;
  select coalesce(array_agg(distinct ch order by ch), '{}'::text[]) into v_wins_b
    from public.auction_states s
    cross join lateral unnest(v_players_b) as pid
    cross join lateral jsonb_array_elements_text(coalesce(s.wins -> pid::text, '[]'::jsonb)) as ch
    where s.room_code = v_room;
  if v_wins_a <> coalesce((select array_agg(x order by x) from unnest(coalesce(v_chars_a, '{}')) x), '{}'::text[])
     or v_wins_b <> coalesce((select array_agg(x order by x) from unnest(coalesce(v_chars_b, '{}')) x), '{}'::text[]) then
    return jsonb_build_object('ok', false, 'error', 'teams-mismatch'); end if;
  -- Recompute the §20 scores (per-character scores rounded to 0.1 first,
  -- exactly like the TS mirror — averaging unrounded values can drift
  -- by 0.1 and cause a false mismatch).
  with per_char as (
    select bt.side, c.id, c.universe_id,
      round(r.attack * 0.25 + r.abilities * 0.25 + r.durability * 0.15
        + r.speed * 0.15 + r.intelligence * 0.10, 1) as cs
    from public.battle_teams bt
    cross join lateral unnest(bt.character_ids) as cid
    join public.characters c on c.id = cid
    join public.character_ratings r on r.character_id = cid
    where bt.battle_id = p_battle
  ),
  team_avg as (
    select side, coalesce(avg(cs), 0) as avg_cs, count(*) as n from per_char group by side
  ),
  universe_max as (
    select side, coalesce(max(cnt), 0) as max_same from (
      select side, universe_id, count(*) as cnt from per_char group by side, universe_id
    ) u group by side
  ),
  team_score as (
    select s.side,
      round(coalesce(a.avg_cs, 0)
        + case when coalesce(a.n, 0) = 0 then 0
               else least(10, 3 + least(4, (coalesce(m.max_same, 0) - 1) * 2)) end, 1) as score
    from (select 'A' as side union all select 'B') s
    left join team_avg a on a.side = s.side
    left join universe_max m on m.side = s.side
  )
  select score into v_score_a from team_score where side = 'A';
  select score into v_score_b from team_score where side = 'B';
  v_recomputed := case when v_score_a > v_score_b then 'A' when v_score_b > v_score_a then 'B' else 'D' end;
  if v_recomputed <> p_winner then
    return jsonb_build_object('ok', false, 'error', 'result-mismatch'); end if;
  if round(p_a_score, 1) <> v_score_a or round(p_b_score, 1) <> v_score_b then
    return jsonb_build_object('ok', false, 'error', 'result-mismatch'); end if;
  -- MVP: highest §20 character score on the winning team (either team on
  -- a draw); ties break by character id, exactly like the TS mirror.
  select id into v_mvp from (
    select bt.side, c.id,
      round(r.attack * 0.25 + r.abilities * 0.25 + r.durability * 0.15
        + r.speed * 0.15 + r.intelligence * 0.10, 1) as cs
    from public.battle_teams bt
    cross join lateral unnest(bt.character_ids) as cid
    join public.characters c on c.id = cid
    join public.character_ratings r on r.character_id = cid
    where bt.battle_id = p_battle
  ) pc
  where v_recomputed = 'D' or pc.side = v_recomputed
  order by pc.cs desc, pc.id asc limit 1;
  if v_mvp is distinct from p_mvp then
    return jsonb_build_object('ok', false, 'error', 'result-mismatch'); end if;
  -- Exactly once: the result row is the XP token (0022 pattern).
  insert into public.battle_results (battle_id, winner, a_points, b_points, mvp_character_id, explanation)
    values (p_battle, p_winner, round(v_score_a * 10)::int, round(v_score_b * 10)::int, v_mvp, p_explanation)
  on conflict (battle_id) do nothing
  returning battle_id into v_inserted;
  if v_inserted is null then
    return jsonb_build_object('ok', false, 'error', 'already-complete'); end if;
  update public.battles set status = 'complete' where id = p_battle;
  if p_winner = 'D' then
    insert into public.player_statistics (user_id, battles, draws, xp)
      select unnest(v_players_a), 1, 1, 50
      on conflict (user_id) do update set battles = player_statistics.battles + 1, draws = player_statistics.draws + 1, xp = player_statistics.xp + 50, updated_at = now();
    insert into public.player_statistics (user_id, battles, draws, xp)
      select unnest(v_players_b), 1, 1, 50
      on conflict (user_id) do update set battles = player_statistics.battles + 1, draws = player_statistics.draws + 1, xp = player_statistics.xp + 50, updated_at = now();
  else
    select player_ids into v_team from public.battle_teams where battle_id = p_battle and side = p_winner;
    select player_ids into v_other from public.battle_teams where battle_id = p_battle and side <> p_winner;
    insert into public.player_statistics (user_id, battles, wins, xp)
      select unnest(v_team), 1, 1, 100
      on conflict (user_id) do update set battles = player_statistics.battles + 1, wins = player_statistics.wins + 1, xp = player_statistics.xp + 100, updated_at = now();
    insert into public.player_statistics (user_id, battles, losses, xp)
      select unnest(v_other), 1, 1, 25
      on conflict (user_id) do update set battles = player_statistics.battles + 1, losses = player_statistics.losses + 1, xp = player_statistics.xp + 25, updated_at = now();
  end if;
  update public.auction_states
    set result = jsonb_build_object('winner', p_winner, 'score_a', v_score_a, 'score_b', v_score_b, 'mvp', v_mvp),
        updated_at = now()
    where room_code = v_room;
  return jsonb_build_object('ok', true, 'winner', p_winner, 'score_a', v_score_a, 'score_b', v_score_b, 'mvp', v_mvp);
end $$;
grant execute on function public.complete_auction_result(uuid, text, numeric, numeric, text, text) to anon, authenticated;

-- ---------- 12. rematch_auction: a fresh room = a fresh match session ----------
-- The old room, its auction state and its battle history are untouched
-- (history preserved). Both original players are members of the new room
-- from the start; its code is written back to rooms.rematch_code so the
-- other player can find it from the old room page. If a rematch was
-- already created, the same code is returned (idempotent).
create or replace function public.rematch_auction(p_room text)
returns jsonb language plpgsql security definer as $$
declare
  v_room public.rooms;
  v_players uuid[];
  v_code text;
  v_tries int := 0;
  v_alphabet text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
begin
  select * into v_room from public.rooms where code = p_room for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'room-not-found'); end if;
  if v_room.mode <> 'auction' then return jsonb_build_object('ok', false, 'error', 'invalid-mode'); end if;
  if not exists (select 1 from public.room_players where room_code = p_room and user_id = auth.uid()) then
    return jsonb_build_object('ok', false, 'error', 'not-a-member'); end if;
  if not exists (select 1 from public.auction_states where room_code = p_room and status = 'done') then
    return jsonb_build_object('ok', false, 'error', 'auction-not-done'); end if;
  if v_room.rematch_code is not null then
    return jsonb_build_object('ok', true, 'new_code', v_room.rematch_code, 'already_exists', true); end if;
  select array_agg(user_id order by joined_at, user_id) into v_players
    from public.room_players where room_code = p_room;
  loop
    select string_agg(substr(v_alphabet, (floor(random() * char_length(v_alphabet))::int) + 1, 1), '')
      into v_code from generate_series(1, 6);
    exit when not exists (select 1 from public.rooms where code = v_code);
    v_tries := v_tries + 1;
    if v_tries > 20 then
      return jsonb_build_object('ok', false, 'error', 'code-generation-failed'); end if;
  end loop;
  insert into public.rooms
    (code, name, host_id, mode, universe_id, team_size, player_limit, timer_sec, is_public, status, budget, auction_balance)
    values (v_code, v_room.name, v_room.host_id, 'auction', v_room.universe_id,
      v_room.team_size, 2, v_room.timer_sec, v_room.is_public, 'lobby', null, 20);
  insert into public.room_players (room_code, user_id)
    select v_code, unnest(v_players);
  update public.rooms set rematch_code = v_code where code = p_room;
  return jsonb_build_object('ok', true, 'new_code', v_code);
end $$;
grant execute on function public.rematch_auction(text) to anon, authenticated;
