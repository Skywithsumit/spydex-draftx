-- SPYDEX DRAFTX -- 0032: Anime Auction multiplayer teams (2 / 4 / 6 players)
-- Run AFTER 0001-0031 in the Supabase SQL editor. Idempotent: safe to re-run.
-- NOT RUN LIVE (written 2026-12-10, local only -- same caveat as 0029/0030:
-- pg-mem cannot execute SECURITY DEFINER PL/pgSQL bodies, so these RPC
-- bodies need a real-Postgres run + two-browser verification before anyone
-- relies on them).
--
-- PHASE 2 (Worker A, server): the auction engine supported exactly 2
-- players. This migration generalises it to 2, 4 AND 6 players with
-- interleaved teams -- seat order = join order (room_players ordered by
-- joined_at, user_id); Team A = odd seats (1st, 3rd, 5th), Team B = even
-- seats (2nd, 4th, 6th); turn rotation = next player in seat order after
-- the current actor, circular; opener rotation = next player in seat order
-- after the previous opener, circular; $0 recipient = next player in seat
-- order after the passer, circular (always the opposing team). Practice
-- stays local-only (start_auction keeps rejecting it with
-- 'practice-local-only'); bots never exist server-side. Lots scale with
-- the player count: 2 = 9, 4 = 12, 6 = 18 (Sumit 2026-12-10 13:04 IST),
-- except Mega (15 always) and Custom (host's choice) — see §2 below.
--
-- WHAT CHANGES (vs the 0030/0031 live bodies):
--   1. auction_settle_lot: $0 winner = next in seat order after the passer
--      (was: first non-passer by join order); next opener = next in seat
--      order after the current opener (was: first non-opener). Everything
--      else identical: balances/wins/history, done handling, mode timer,
--      version bump.
--   2. start_auction: accepts 2, 4 or 6 players AND requires the count to
--      equal rooms.player_limit ('need-full-team' when short,
--      'invalid-player-count' when outside 2/4/6 -- 'need-two-players' is
--      retired). Ability uses/bonusCash are built for ALL players in a
--      loop (was: hardcoded v_players[1]/v_players[2]). Opener/turn stay
--      v_players[1]. Lots scale with the player count (Sumit decision
--      2026-12-10 13:04 IST: "4-player 12 lots, 6-player 18 lots"):
--      2 players = 9, 4 = 12, 6 = 18 for every fixed mode whose base is
--      9 lots (classic/ranked/chaos/speed/legendary/single); Mega KEEPS
--      its 15 lots at any count (15 is Mega's identity) and Custom KEEPS
--      the host-chosen lots (1-20). All other mode/pool/budget logic
--      unchanged.
--   3. place_auction_bid: the turn passes to the next player in seat order
--      after the bidder, circular (was: "the other player"). Idempotency,
--      rate limit, exact +$1, balance, version and lot-index checks
--      unchanged.
--   4. use_auction_ability (Chaos Steal): the target may now be in ANY
--      opposing-team player's wins -- the owner is looked up, then seat
--      parity must differ from the caller's (was: only the FIRST other
--      player by join order was ever checked, so steals from any other
--      opponent were wrongly rejected). +5 Cash was already per-caller
--      and is unchanged. No 2-player behaviour changes: with 2 seats the
--      only other player IS the opponent, so the same target is found.
--   5. rematch_auction: the new room inherits player_limit from the old
--      room (0030 §14 hardcoded 2 -- a 4/6-player rematch would have
--      created a 2-player room and then refused to start). Mode/config/
--      practice inheritance unchanged.
--   6. join_room + enforce_room_player_limit trigger: VERBATIM re-issue
--      of 0021. The join_room RPC is proven live by behaviour (live joins
--      in rooms S5T6NX / R38KMN on 2026-12-10 succeeded through the RPC
--      -- the call would have errored if the function did not exist), but
--      no written record of 0021 running live exists, so the trigger's
--      live presence is unproven. Re-issuing both here is idempotent and
--      guarantees the cap either way. join_room / the trigger already
--      read rooms.player_limit generically (0001: int not null, 2-8), so
--      a 4-player room stops at 4 and a 6-player room at 6 with NO code
--      change -- server-side, not just UI.
--   7. Low-tier roster expansion (Worker 1, 2026-12-10): 10 genuinely
--      weaker characters (see §7 below) so tier-balanced pools can split
--      exactly 4/4/4 (12 lots) and 6/6/6 (18 lots). Before this the
--      roster held only 2 low-tier (< 78) characters, so 12/18-lot pools
--      topped up from high/mid. Stats match src/lib/data.ts exactly;
--      all ten rate < 78, so all ten price at $2. No pool/SQL change
--      was needed: the balanced-pool CTE in start_auction already
--      splits evenly and tops up only when a tier is short.
--
-- VERIFIED UNCHANGED (read end-to-end, no 2-player assumption found):
--   - pass_auction_lot (0029 §8) and close_auction_lot (0029 §9): no turn
--     logic of their own -- both only call auction_settle_lot. Not
--     re-issued.
--   - auction_lazy_close (0030 §6): only calls auction_settle_lot with
--     the turn player as passer; its iteration cap already reads
--     pool_length. Not re-issued.
--   - complete_auction_result / complete_auction_result_alternate (0031):
--     the wins-vs-teams validation unnests battle_teams.player_ids and
--     the XP inserts unnest the team arrays -- generic over any team
--     size. Not re-issued (0031's MAX(CASE) fix is preserved untouched).
--   - log_auction_interaction (0030 §10): per-player uses, no opponent
--     concept. Not re-issued. submit_auction_vote / get_auction_votes
--     (0030 §12/§15): one vote per player, generic. Not re-issued.
--   - create_battle (0029 §10): takes player/character arrays, generic.
--     Not re-issued.
--
-- OPEN SEMANTIC (not a code change -- needs a rule decision, see report):
-- complete_auction_result_alternate's Player Voting decides ONLY on a
-- unanimous vote; ANY split falls back to the §20 winner. With 2 players
-- that is exactly "split 1-1 falls back". With 4/6 players a 3-1 or 4-2
-- majority still falls back to §20 -- majority does NOT decide. If Sumit
-- wants majority-wins for 4/6 players, that is a rule change for the
-- alternate function, not part of this migration.
--
-- 2-PLAYER EQUIVALENCE: every re-issued function was built by extracting
-- the 0030 body verbatim and applying only the replacements listed above
-- (see the per-function diff vs 0030 in the worker report). For a 2-player
-- match the behaviour is identical: next-after in a 2-seat order is the
-- other player; the abilities loop builds the same two entries; the
-- count check accepts 2 when player_limit = 2; Steal finds the same
-- single opponent; rematch copies player_limit = 2. The client create
-- page still hardcodes the auction player limit to 2 (src/app/create/
-- page.tsx:100,130,255,267) -- the 2/4/6 selector is the client worker's
-- scope; the server already accepts whatever limit the room was created
-- with.

-- ---------- 1. auction_settle_lot: $0 + opener rotate in seat order ----------
-- Re-issue of 0030 §5. Changes: (a) the $0 winner is the NEXT player in
-- seat order after the passer, circular -- NOT "first non-passer";
-- (b) the next opener is the NEXT player in seat order after the current
-- opener, circular -- NOT "first non-opener". Everything else is the
-- 0030 body verbatim (balances/wins/history, done handling, mode timer,
-- version bump). Internal only: no grant.
create or replace function public.auction_settle_lot(p_room text, p_passer uuid, p_via text)
returns jsonb language plpgsql security definer as $$
declare
  v_state public.auction_states;
  v_winner uuid;
  v_amount int;
  v_char text;
  v_next int;
  v_opener uuid;
  v_timer int;
  v_seats uuid[];
begin
  if p_via not in ('pass', 'timeout') then
    return jsonb_build_object('ok', false, 'error', 'invalid-via'); end if;
  select * into v_state from public.auction_states where room_code = p_room for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'auction-not-found'); end if;
  if v_state.status <> 'running' then return jsonb_build_object('ok', false, 'error', 'auction-done'); end if;
  v_char := v_state.current_character_id;
  if v_char is null then return jsonb_build_object('ok', false, 'error', 'invalid-character'); end if;
  v_timer := coalesce((v_state.config ->> 'lotSeconds')::int, 20);
  -- Seat order = join order (joined_at, user_id tiebreak). The $0 winner
  -- is the NEXT player in seat order after the passer, circular (the last
  -- seat wraps to the first). With interleaved seats (odd = Team A, even
  -- = Team B) this is always the opposing team. 2-player equivalence:
  -- with seats [A, B] the next player after the passer IS the other
  -- player -- identical to the old "first non-passer" select.
  select array_agg(user_id order by joined_at, user_id) into v_seats
    from public.room_players where room_code = p_room;
  v_winner := coalesce(
    v_state.high_bidder_id,
    case when v_seats is not null and array_position(v_seats, p_passer) is not null
      then v_seats[(array_position(v_seats, p_passer) % array_length(v_seats, 1)) + 1] end,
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
    -- The next lot opens with the NEXT player in seat order after the
    -- current opener, circular (2 players: the other player, as before).
    -- v_seats was read above (same function body, still in scope).
    v_opener := case when v_seats is not null and array_position(v_seats, v_state.opening_player_id) is not null
      then v_seats[(array_position(v_seats, v_state.opening_player_id) % array_length(v_seats, 1)) + 1] end;
    if v_opener is null then v_opener := v_state.opening_player_id; end if;
    update public.auction_states set
      lot_index = v_next,
      current_character_id = (select character_id from public.auction_secrets where room_code = p_room and lot_index = v_next),
      ends_at = now() + make_interval(secs => v_timer),
      high_bidder_id = null, high_bid_amount = null, bids = '[]'::jsonb,
      opening_player_id = v_opener, turn_player_id = v_opener,
      balances = v_state.balances, wins = v_state.wins, history = v_state.history,
      version = v_state.version + 1, updated_at = now()
    where room_code = p_room;
    return jsonb_build_object('ok', true, 'done', false, 'winner', v_winner, 'amount', v_amount);
  end if;
end $$;

-- ---------- 2. start_auction: 2 / 4 / 6 players, full-team gate, abilities for all, lots by count ----------
-- Re-issue of 0030 §7. Changes: (a) the `<> 2` check becomes
-- `not in (2, 4, 6)` -> 'invalid-player-count', plus a new exact-match
-- gate against rooms.player_limit -> 'need-full-team'; (b) the ability
-- uses/bonusCash init loops over ALL players instead of hardcoding
-- v_players[1]/v_players[2]; (c) lots scale with the player count —
-- 2 = 9, 4 = 12, 6 = 18 — for every fixed mode whose base is 9 lots
-- (Mega keeps 15, Custom keeps the host's choice). Opener/turn stay
-- v_players[1]. All other mode/pool/budget logic is the 0030 body verbatim.
drop function if exists public.start_auction(text);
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
  v_mode text;
  v_cfg jsonb;
  v_budget int;
  v_lots int;
  v_timer int;
  v_pool_kind text;
  v_single text;
  v_abilities boolean;
  v_inter boolean;
  v_result text;
  v_ranked boolean;
  v_practice boolean;
  v_per int;
  v_extra int;
  v_uses jsonb;
  v_uses_left jsonb := '{}'::jsonb;
  v_bonus jsonb := '{}'::jsonb;
  v_n int;
  v_abilities_json jsonb;
  v_config_json jsonb;
begin
  select * into v_room from public.rooms where code = p_room for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'room-not-found'); end if;
  if v_room.mode <> 'auction' then return jsonb_build_object('ok', false, 'error', 'invalid-mode'); end if;
  if v_room.status <> 'lobby' then return jsonb_build_object('ok', false, 'error', 'already-started'); end if;
  if v_room.host_id <> auth.uid() then return jsonb_build_object('ok', false, 'error', 'not-host'); end if;
  if exists (select 1 from public.auction_states where room_code = p_room) then
    return jsonb_build_object('ok', false, 'error', 'already-started'); end if;
  select array_agg(user_id order by joined_at, user_id) into v_players
    from public.room_players where room_code = p_room;
  -- 2, 4 or 6 players only (even counts -- interleaved Team A/B seats),
  -- and the room must hold EXACTLY its configured player_limit.
  -- (Also closes a latent hole in the old check: array_length(NULL, 1)
  -- is NULL, so `<> 2` silently passed an empty room; v_players[1]
  -- would then be NULL and the auction would start with no opener.)
  v_n := coalesce(array_length(v_players, 1), 0);
  if v_n not in (2, 4, 6) then
    return jsonb_build_object('ok', false, 'error', 'invalid-player-count'); end if;
  if v_n <> v_room.player_limit then
    return jsonb_build_object('ok', false, 'error', 'need-full-team'); end if;
  -- Resolve the mode config (defaults = Classic: $20 / 9 lots / 20 s).
  v_mode := coalesce(v_room.auction_mode, 'classic');
  v_cfg := coalesce(v_room.auction_config, '{}'::jsonb);
  v_practice := coalesce(v_room.is_practice, false);
  if v_mode = 'classic' then v_budget := 20; v_lots := 9; v_timer := 20; v_pool_kind := 'balanced'; v_abilities := false; v_inter := false; v_result := 'power-scaling'; v_ranked := false;
  elsif v_mode = 'ranked' then v_budget := 20; v_lots := 9; v_timer := 20; v_pool_kind := 'balanced'; v_abilities := false; v_inter := false; v_result := 'power-scaling'; v_ranked := true;
  elsif v_mode = 'chaos' then v_budget := 20; v_lots := 9; v_timer := 20; v_pool_kind := 'balanced'; v_abilities := true; v_inter := true; v_result := 'power-scaling'; v_ranked := false;
  elsif v_mode = 'speed' then v_budget := 20; v_lots := 9; v_timer := 5; v_pool_kind := 'balanced'; v_abilities := false; v_inter := false; v_result := 'power-scaling'; v_ranked := false;
  elsif v_mode = 'mega' then v_budget := 50; v_lots := 15; v_timer := 20; v_pool_kind := 'balanced'; v_abilities := false; v_inter := false; v_result := 'power-scaling'; v_ranked := false;
  elsif v_mode = 'legendary' then v_budget := 20; v_lots := 9; v_timer := 20; v_pool_kind := 'legendary'; v_abilities := false; v_inter := false; v_result := 'power-scaling'; v_ranked := false;
  elsif v_mode = 'single' then v_budget := 20; v_lots := 9; v_timer := 20; v_pool_kind := 'single'; v_abilities := false; v_inter := false; v_result := 'power-scaling'; v_ranked := false;
  elsif v_mode = 'practice' then return jsonb_build_object('ok', false, 'error', 'practice-local-only');
  elsif v_mode = 'custom' then
    v_budget := coalesce((v_cfg ->> 'budget')::int, 20);
    v_lots := coalesce((v_cfg ->> 'lots')::int, 9);
    v_timer := coalesce((v_cfg ->> 'lotSeconds')::int, 20);
    v_pool_kind := coalesce(v_cfg ->> 'poolKind', 'random');
    v_single := v_cfg ->> 'singleUniverse';
    v_abilities := coalesce((v_cfg ->> 'abilitiesEnabled')::boolean, false);
    v_inter := coalesce((v_cfg ->> 'interactionsEnabled')::boolean, false);
    v_result := coalesce(v_cfg ->> 'resultMethod', 'power-scaling');
    v_ranked := false;
    if v_budget < 5 or v_budget > 100 or v_lots < 1 or v_lots > 20 or v_timer < 5 or v_timer > 60 then
      return jsonb_build_object('ok', false, 'error', 'invalid-custom-config'); end if;
  else
    return jsonb_build_object('ok', false, 'error', 'unknown-mode'); end if;
  -- Lots by player count (Sumit decision 2026-12-10 13:04 IST: "4-player
  -- 12 lots, 6-player 18 lots"). The 9/12/18 table applies to the fixed
  -- modes whose base is 9 lots (classic/ranked/chaos/speed/legendary/
  -- single); Mega KEEPS its 15 lots at any count (15 is Mega's identity)
  -- and Custom KEEPS the host-chosen lots (1-20). v_n is the real player
  -- count (validated 2/4/6 above), so a 2-player match still gets 9.
  if v_mode <> 'mega' and v_mode <> 'custom' then
    v_lots := case v_n when 4 then 12 when 6 then 18 else 9 end;
  end if;
  -- Custom may also carry a single-universe selection for single-pool.
  if v_mode <> 'custom' then v_single := v_cfg ->> 'singleUniverse'; end if;
  if v_result = 'spectator-voting' then
    return jsonb_build_object('ok', false, 'error', 'spectator-voting-unavailable'); end if;
  if v_pool_kind = 'single' and (v_single is null or v_single = '') then
    return jsonb_build_object('ok', false, 'error', 'single-universe-required'); end if;
  -- Server-chosen pool, per the mode's pool kind. The sequence is stored
  -- ONLY in auction_secrets; the public row never carries it.
  if v_pool_kind = 'single' then
    -- A Single Anime match auctions EVERY character in the series: most
    -- series hold fewer than 9 characters (Dragon Ball: 8, Bleach: 6),
    -- so the lot count becomes the series size (at least 2). Never pad
    -- with other series — that would break "one series only".
    select array_agg(id order by random()) into v_pool
      from (select id from public.characters where universe_id = v_single order by random() limit v_lots) s;
    if v_pool is null or array_length(v_pool, 1) < 2 then
      return jsonb_build_object('ok', false, 'error', 'pool-unavailable'); end if;
    v_lots := array_length(v_pool, 1);
  elsif v_pool_kind = 'legendary' then
    with rated as (
      select c.id, r.overall from public.characters c
      join public.character_ratings r on r.character_id = c.id
    ),
    picked as (
      select id from rated where overall >= 90 order by random() limit v_lots
    ),
    filled as (
      select id from picked
      union all
      select id from (
        select id from rated where id not in (select id from picked)
        order by overall desc
        limit greatest(0, v_lots - (select count(*) from picked))
      ) topup
    )
    select array_agg(id order by random()) into v_pool from filled;
  elsif v_pool_kind = 'balanced' then
    v_per := v_lots / 3;
    v_extra := v_lots % 3;
    with rated as (
      select c.id, r.overall from public.characters c
      join public.character_ratings r on r.character_id = c.id
    ),
    picked as (
      (select id from rated where overall >= 90 order by random() limit v_per + case when v_extra > 0 then 1 else 0 end)
      union all (select id from rated where overall >= 78 and overall < 90 order by random() limit v_per + case when v_extra > 1 then 1 else 0 end)
      union all (select id from rated where overall < 78 order by random() limit v_per)
    ),
    filled as (
      select id from picked
      union all
      select id from (
        select id from rated where id not in (select id from picked)
        order by random()
        limit greatest(0, v_lots - (select count(*) from picked))
      ) topup
    )
    select array_agg(id order by random()) into v_pool from filled;
  else
    select array_agg(id order by random()) into v_pool
      from (select id from public.characters order by random() limit v_lots) s;
  end if;
  if v_pool is null or array_length(v_pool, 1) <> v_lots then
    return jsonb_build_object('ok', false, 'error', 'pool-unavailable'); end if;
  foreach v_p in array v_players loop
    v_balances := v_balances || jsonb_build_object(v_p::text, v_budget);
    v_wins := v_wins || jsonb_build_object(v_p::text, '[]'::jsonb);
  end loop;
  -- Initial ability uses: Steal 1 / +5 Cash 1 when enabled, each
  -- interaction 3 when enabled, else 0 (Classic/Ranked: all 0).
  v_uses := jsonb_build_object(
    'steal', case when v_abilities then 1 else 0 end,
    'plus5', case when v_abilities then 1 else 0 end,
    'flashbang', case when v_inter then 3 else 0 end,
    'tomato', case when v_inter then 3 else 0 end,
    'fat-seal', case when v_inter then 3 else 0 end,
    'filter', case when v_inter then 3 else 0 end);
  -- Ability uses are built for EVERY player (2, 4 or 6). The old code
  -- hardcoded v_players[1] / v_players[2], so players 3-6 had no
  -- usesLeft/bonusCash entries at all (their Steal/+5 reads would fall
  -- back to 0 uses -- silently disabled abilities for half the room).
  foreach v_p in array v_players loop
    v_uses_left := v_uses_left || jsonb_build_object(v_p::text, v_uses);
    v_bonus := v_bonus || jsonb_build_object(v_p::text, 0);
  end loop;
  v_abilities_json := jsonb_build_object(
    'usesLeft', v_uses_left,
    'bonusCash', v_bonus,
    'steals', '[]'::jsonb);
  v_config_json := jsonb_build_object(
    'mode', v_mode, 'budget', v_budget, 'lots', v_lots, 'lotSeconds', v_timer,
    'abilitiesEnabled', v_abilities, 'interactionsEnabled', v_inter,
    'poolKind', v_pool_kind, 'singleUniverse', v_single,
    'resultMethod', v_result, 'ranked', v_ranked, 'practice', v_practice);
  update public.rooms set status = 'drafting' where code = p_room;
  insert into public.auction_states
    (room_code, pool, pool_length, lot_index, status, current_character_id, ends_at,
     balances, wins, turn_player_id, opening_player_id, version,
     mode, config, abilities, interactions)
    values (p_room, '{}', v_lots, 0, 'running', v_pool[1], now() + make_interval(secs => v_timer),
      v_balances, v_wins, v_players[1], v_players[1], 0,
      v_mode, v_config_json, v_abilities_json, '{"uses":{},"active":[]}'::jsonb);
  for v_i in 1 .. v_lots loop
    insert into public.auction_secrets (room_code, lot_index, character_id)
      values (p_room, v_i - 1, v_pool[v_i]);
  end loop;
  return jsonb_build_object('ok', true, 'mode', v_mode, 'lots', v_lots, 'budget', v_budget);
end $$;
grant execute on function public.start_auction(text) to anon, authenticated;

-- ---------- 3. place_auction_bid: turn passes to next in seat order ----------
-- Re-issue of 0030 §8. Change: the turn passes to the NEXT player in
-- seat order after the bidder, circular -- NOT "the other player".
-- Everything else is the 0030 body verbatim (idempotency, rate limit,
-- exact +$1, balance, version, lot-index checks, mode timer).
drop function if exists public.place_auction_bid(text, int, text, int, int);
create or replace function public.place_auction_bid(
  p_room text, p_amount int, p_idempotency_key text, p_lot_index int,
  p_expected_version int default null)
returns jsonb language plpgsql security definer as $$
declare
  v_state public.auction_states;
  v_min int;
  v_balance int;
  v_next uuid;
  v_seats uuid[];
  v_res jsonb;
  v_count int;
  v_timer int;
begin
  if p_idempotency_key is null or char_length(p_idempotency_key) < 8 then
    return jsonb_build_object('ok', false, 'error', 'invalid-idempotency-key'); end if;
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
  if v_state.turn_player_id <> auth.uid() then
    return jsonb_build_object('ok', false, 'error', 'not-your-turn'); end if;
  if v_state.high_bidder_id = auth.uid() then return jsonb_build_object('ok', false, 'error', 'already-highest'); end if;
  if p_expected_version is not null and v_state.version <> p_expected_version then
    return jsonb_build_object('ok', false, 'error', 'stale-state'); end if;
  if v_state.high_bid_amount is null then v_min := 1; else v_min := v_state.high_bid_amount + 1; end if;
  if p_amount < v_min then return jsonb_build_object('ok', false, 'error', 'too-low'); end if;
  if p_amount > v_min then return jsonb_build_object('ok', false, 'error', 'too-high'); end if;
  v_balance := coalesce((v_state.balances ->> auth.uid()::text)::int, 0);
  if p_amount > v_balance then return jsonb_build_object('ok', false, 'error', 'insufficient-balance'); end if;
  insert into public.auction_rate_limits (room_code, player_id, window_start, bid_count)
    values (p_room, auth.uid(), now(), 1)
  on conflict (room_code, player_id) do update set
    window_start = case when auction_rate_limits.window_start > now() - interval '10 seconds'
      then auction_rate_limits.window_start else now() end,
    bid_count = case when auction_rate_limits.window_start > now() - interval '10 seconds'
      then auction_rate_limits.bid_count + 1 else 1 end
  returning bid_count into v_count;
  if v_count > 6 then return jsonb_build_object('ok', false, 'error', 'rate-limited'); end if;
  -- The turn passes to the NEXT player in seat order after the bidder,
  -- circular (2 players: the opponent, as before). The fallback select
  -- is defensive only -- the not-a-member check above already guarantees
  -- the bidder is in the seat order.
  select array_agg(user_id order by joined_at, user_id) into v_seats
    from public.room_players where room_code = p_room;
  v_next := case when v_seats is not null and array_position(v_seats, auth.uid()) is not null
    then v_seats[(array_position(v_seats, auth.uid()) % array_length(v_seats, 1)) + 1] end;
  if v_next is null then
    select user_id into v_next from public.room_players
      where room_code = p_room and user_id <> auth.uid() order by joined_at, user_id limit 1;
  end if;
  v_timer := coalesce((v_state.config ->> 'lotSeconds')::int, 20);
  update public.auction_states set
    high_bidder_id = auth.uid(),
    high_bid_amount = p_amount,
    bids = bids || jsonb_build_object('player_id', auth.uid()::text, 'amount', p_amount, 'at', now()),
    ends_at = now() + make_interval(secs => v_timer),
    turn_player_id = v_next,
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

-- ---------- 4. use_auction_ability: Steal from ANY opposing-team player ----------
-- Re-issue of 0030 §9. Change: Steal looks up the player who actually
-- owns the target character and requires that owner to be on the
-- OPPOSING team (seat parity differs from the caller's). The old code
-- only checked the FIRST other player by join order. +5 Cash is
-- unchanged (already per-caller). 2-player behaviour is identical.
create or replace function public.use_auction_ability(
  p_room text, p_ability text, p_target_character text,
  p_idempotency_key text, p_expected_version int default null)
returns jsonb language plpgsql security definer as $$
declare
  v_state public.auction_states;
  v_res jsonb;
  v_seats uuid[];
  v_owner uuid;
  v_caller_idx int;
  v_owner_idx int;
  v_uses_left int;
  v_abilities jsonb;
  v_wins jsonb;
  v_orig_price int;
  v_balance int;
  v_spent int;
  v_budget int;
  v_granted int;
  v_hist jsonb;
begin
  if p_ability not in ('steal', 'plus5') then
    return jsonb_build_object('ok', false, 'error', 'invalid-ability'); end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) < 8 then
    return jsonb_build_object('ok', false, 'error', 'invalid-idempotency-key'); end if;
  select result into v_res from public.auction_bid_keys
    where room_code = p_room and player_id = auth.uid() and idempotency_key = p_idempotency_key;
  if found then return v_res; end if;
  perform public.auction_lazy_close(p_room);
  select * into v_state from public.auction_states where room_code = p_room for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'auction-not-found'); end if;
  if v_state.status <> 'running' then return jsonb_build_object('ok', false, 'error', 'auction-done'); end if;
  if not exists (select 1 from public.room_players where room_code = p_room and user_id = auth.uid()) then
    return jsonb_build_object('ok', false, 'error', 'not-a-member'); end if;
  if p_expected_version is not null and v_state.version <> p_expected_version then
    return jsonb_build_object('ok', false, 'error', 'stale-state'); end if;
  -- Abilities must be enabled by the match's mode (Classic/Ranked: off).
  if coalesce((v_state.config ->> 'abilitiesEnabled')::boolean, false) is not true then
    return jsonb_build_object('ok', false, 'error', 'abilities-disabled'); end if;
  v_abilities := coalesce(v_state.abilities, '{}'::jsonb);
  v_uses_left := coalesce((v_abilities -> 'usesLeft' -> auth.uid()::text ->> p_ability)::int, 0);
  if v_uses_left <= 0 then
    return jsonb_build_object('ok', false, 'error', 'already-used'); end if;
  if p_ability = 'steal' then
    if p_target_character is null then
      return jsonb_build_object('ok', false, 'error', 'invalid-target'); end if;
    -- The target must be in an OPPONENT's drafted team. With 4/6 players
    -- there is more than one opponent, so find the player who actually
    -- owns the target, then require that owner to sit on the OPPOSING
    -- team (seat parity differs from the caller's: odd seats = Team A,
    -- even seats = Team B). The old code only ever checked the FIRST
    -- other player by join order, so a steal from any other opponent
    -- was wrongly rejected as 'invalid-target' -- and a same-team
    -- "opponent" could never be distinguished at all.
    select array_agg(user_id order by joined_at, user_id) into v_seats
      from public.room_players where room_code = p_room;
    select pid into v_owner
      from unnest(coalesce(v_seats, '{}'::uuid[])) as pid
      where pid <> auth.uid()
        and coalesce(v_state.wins -> pid::text, '[]'::jsonb) @> to_jsonb(p_target_character)
      limit 1;
    if v_owner is null then
      return jsonb_build_object('ok', false, 'error', 'invalid-target'); end if;
    v_caller_idx := array_position(v_seats, auth.uid());
    v_owner_idx := array_position(v_seats, v_owner);
    if v_caller_idx is null or v_owner_idx is null or (v_caller_idx % 2) = (v_owner_idx % 2) then
      return jsonb_build_object('ok', false, 'error', 'invalid-target'); end if;
    if coalesce(v_state.wins -> auth.uid()::text, '[]'::jsonb) @> to_jsonb(p_target_character) then
      return jsonb_build_object('ok', false, 'error', 'duplicate-ownership'); end if;
    -- Original purchase price, from the (never rewritten) lot history.
    select (elem ->> 'amount')::int into v_orig_price
      from jsonb_array_elements(coalesce(v_state.history, '[]'::jsonb)) elem
      where elem ->> 'character_id' = p_target_character limit 1;
    v_wins := jsonb_set(v_state.wins, array[v_owner::text],
      coalesce(v_state.wins -> v_owner::text, '[]'::jsonb) - p_target_character);
    v_wins := jsonb_set(v_wins, array[auth.uid()::text],
      coalesce(v_wins -> auth.uid()::text, '[]'::jsonb) || to_jsonb(p_target_character));
    v_abilities := jsonb_set(v_abilities, array['usesLeft', auth.uid()::text, 'steal'], '0'::jsonb);
    v_abilities := jsonb_set(v_abilities, array['steals'],
      coalesce(v_abilities -> 'steals', '[]'::jsonb) || jsonb_build_object(
        'fromPlayerId', v_owner, 'toPlayerId', auth.uid(), 'characterId', p_target_character,
        'originalPrice', v_orig_price, 'at', (extract(epoch from now()) * 1000)::bigint));
    update public.auction_states set
      wins = v_wins, abilities = v_abilities, version = v_state.version + 1, updated_at = now()
    where room_code = p_room;
    v_res := jsonb_build_object('ok', true, 'ability', 'steal', 'character', p_target_character, 'originalPrice', v_orig_price, 'version', v_state.version + 1);
  else
    -- +5 Draft Cash: capped so total cash <= starting budget + $5.
    v_budget := coalesce((v_state.config ->> 'budget')::int, 20);
    v_balance := coalesce((v_state.balances ->> auth.uid()::text)::int, 0);
    select coalesce(sum((elem ->> 'amount')::int), 0) into v_spent
      from jsonb_array_elements(coalesce(v_state.history, '[]'::jsonb)) elem
      where elem ->> 'winner_id' = auth.uid()::text;
    v_granted := greatest(0, least(5, (v_budget + 5) - (v_balance + v_spent)));
    v_abilities := jsonb_set(v_abilities, array['usesLeft', auth.uid()::text, 'plus5'], '0'::jsonb);
    v_abilities := jsonb_set(v_abilities, array['bonusCash', auth.uid()::text],
      to_jsonb(coalesce((v_abilities -> 'bonusCash' ->> auth.uid()::text)::int, 0) + v_granted));
    update public.auction_states set
      balances = jsonb_set(v_state.balances, array[auth.uid()::text], to_jsonb(v_balance + v_granted)),
      abilities = v_abilities, version = v_state.version + 1, updated_at = now()
    where room_code = p_room;
    v_res := jsonb_build_object('ok', true, 'ability', 'plus5', 'granted', v_granted, 'balance', v_balance + v_granted, 'version', v_state.version + 1);
  end if;
  insert into public.auction_bid_keys (room_code, player_id, idempotency_key, result)
    values (p_room, auth.uid(), p_idempotency_key, v_res)
  on conflict (room_code, player_id, idempotency_key) do nothing;
  return v_res;
end $$;
grant execute on function public.use_auction_ability(text, text, text, text, int) to anon, authenticated;

-- ---------- 5. rematch_auction: inherit player_limit (was hardcoded 2) ----------
-- Re-issue of 0030 §14. Change: ONE token -- the new room's player_limit
-- is v_room.player_limit, not the literal 2. Everything else is the
-- 0030 body verbatim (mode/config/practice inheritance, all players
-- carried over, rematch_code idempotency).
drop function if exists public.rematch_auction(text);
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
    (code, name, host_id, mode, universe_id, team_size, player_limit, timer_sec, is_public, status, budget, auction_balance, auction_mode, auction_config, is_practice)
    values (v_code, v_room.name, v_room.host_id, 'auction', v_room.universe_id,
      v_room.team_size, v_room.player_limit, v_room.timer_sec, v_room.is_public, 'lobby', null, 20,
      coalesce(v_room.auction_mode, 'classic'), coalesce(v_room.auction_config, '{}'::jsonb), coalesce(v_room.is_practice, false));
  insert into public.room_players (room_code, user_id)
    select v_code, unnest(v_players);
  update public.rooms set rematch_code = v_code where code = p_room;
  return jsonb_build_object('ok', true, 'new_code', v_code);
end $$;
grant execute on function public.rematch_auction(text) to anon, authenticated;

-- ---------- 6. join_room + enforce_room_player_limit: verbatim re-issue of 0021 ----------
-- The cap needs NO code change for 4/6 players: both the RPC and the
-- trigger read rooms.player_limit generically, under the same rooms-row
-- lock, so a 4-player room stops at 4 and a 6-player room at 6.
-- Re-issued here because 0021's live run was never recorded in writing
-- (see header): if the trigger never ran live, this installs it; if it
-- did, this is a no-op. The direct-INSERT policy is still NOT dropped
-- here (createRoomInDb still inserts the host directly -- same reason
-- as 0021's own note); the trigger is what makes the limit hold on
-- that path too.
create or replace function public.join_room(p_code text)
returns jsonb language plpgsql security definer as $$
declare
  v_room public.rooms;
  v_count int;
begin
  if auth.uid() is null then
    return jsonb_build_object('ok', false, 'error', 'not-signed-in');
  end if;
  -- Row lock serialises concurrent joins of the same room: the count
  -- below cannot be stale, so two joins racing a last free slot cannot
  -- both succeed.
  select * into v_room from public.rooms where code = upper(p_code) for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'room-not-found');
  end if;
  -- Already a member: success, before the status/limit checks, so a
  -- disconnected player can always re-enter their own room.
  if exists (select 1 from public.room_players where room_code = v_room.code and user_id = auth.uid()) then
    return jsonb_build_object('ok', true, 'already_member', true);
  end if;
  if v_room.status <> 'lobby' then
    return jsonb_build_object('ok', false, 'error', 'room-not-lobby');
  end if;
  if not exists (select 1 from public.profiles where id = auth.uid()) then
    return jsonb_build_object('ok', false, 'error', 'profile-not-found');
  end if;
  select count(*) into v_count from public.room_players where room_code = v_room.code;
  if v_count >= v_room.player_limit then
    return jsonb_build_object('ok', false, 'error', 'room-full');
  end if;
  insert into public.room_players (room_code, user_id) values (v_room.code, auth.uid());
  return jsonb_build_object('ok', true, 'players', v_count + 1);
exception when unique_violation then
  -- Lost a race with another join of the same user (the row now exists):
  -- membership is what the caller wanted, so this is a success.
  return jsonb_build_object('ok', true, 'already_member', true);
end $$;
grant execute on function public.join_room(text) to anon, authenticated;

create or replace function public.enforce_room_player_limit()
returns trigger language plpgsql security definer as $$
declare
  v_limit int;
  v_count int;
begin
  -- Already a member: let the insert proceed so the PK (room_code,
  -- user_id) raises the duplicate-key error the client treats as
  -- success (23505). Never silently swallow an insert.
  if exists (select 1 from public.room_players where room_code = new.room_code and user_id = new.user_id) then
    return new;
  end if;
  -- Same rooms-row lock the join_room RPC takes, so concurrent inserts
  -- serialise and the count below is never stale.
  select player_limit into v_limit from public.rooms where code = new.room_code for update;
  if not found then
    -- No such room: the FK on room_code rejects the row anyway.
    return new;
  end if;
  select count(*) into v_count from public.room_players where room_code = new.room_code;
  if v_count >= v_limit then
    raise exception 'room is full (% players)', v_limit;
  end if;
  return new;
end $$;
drop trigger if exists trg_enforce_room_player_limit on public.room_players;
create trigger trg_enforce_room_player_limit
  before insert on public.room_players
  for each row execute function public.enforce_room_player_limit();

-- ---------- 7. Low-tier roster expansion (Worker 1, 2026-12-10) ----------
-- 10 genuinely weaker characters — supporting / side / early-series
-- characters with honest stats, NOT nerfed versions of top-tier
-- characters. Stats match src/lib/data.ts exactly; defense_rating =
-- durability and hax_rating = abilities, so the §20 score is identical
-- to the fallback (the explicit values only make tier/rarity/synergy
-- visible). Ratings (overall = Atk×.25 + Spd×.15 + Dur×.15 + Abl×.20
-- + Int×.10 + Exp×.15) and $20 Draft Challenge prices (migration 0008
-- tiers, same as 0030 §3):
--   Konohamaru Sarutobi 63.2 -> $2; Tenten 68.0 -> $2; Krillin 72.8 -> $2;
--   Usopp 68.9 -> $2; Tony Tony Chopper 69.6 -> $2; Orihime Inoue 65.0 -> $2;
--   Nobara Kugisaki 69.9 -> $2; Zenitsu Agatsuma 70.5 -> $2;
--   Inosuke Hashibira 71.4 -> $2; Armin Arlert 64.5 -> $2.
-- image_url is the SPYDEX original portrait (public/characters/<id>.jpg).
-- Roster becomes 102 characters (38 high >= 90 / 52 mid 78–89.9 /
-- 12 low < 78) across the same 29 universes. Idempotent ON CONFLICT
-- upserts, same pattern as 0030 §3 — safe to re-run.
insert into public.characters (id, name, universe_id, form, description, image_url, price, power_tier, rarity, synergy_attributes) values
  ('konohamaru', 'Konohamaru Sarutobi', 'naruto', 'Base', 'The Third Hokage''s grandson — a loud, determined young ninja still learning his signature Rasengan.', '/characters/konohamaru.jpg', 2, 'Common', 'Common', array['Rasengan', 'Shadow Clones', 'Team Konohamaru']),
  ('tenten', 'Tenten', 'naruto', 'Base', 'The weapons mistress of Team Guy — a hundred tools summoned in a single scroll.', '/characters/tenten.jpg', 2, 'Common', 'Common', array['Weapon Summoning', 'Scroll Mastery', 'Team Guy']),
  ('krillin', 'Krillin', 'dragon-ball', 'Base', 'Goku''s oldest friend — Earth''s strongest human, brave enough to stand beside gods.', '/characters/krillin.jpg', 2, 'Common', 'Common', array['Destructo Disc', 'Earth''s Strongest Human', 'Turtle School']),
  ('usopp', 'Usopp', 'one-piece', 'Base', 'The Straw Hats'' sniper — a coward with perfect aim and a marksman''s nerve.', '/characters/usopp.jpg', 2, 'Common', 'Common', array['Sniper', 'Pop Greens', 'Straw Hat Crew']),
  ('chopper', 'Tony Tony Chopper', 'one-piece', 'Base', 'The Straw Hats'' reindeer doctor — small, kind and able to transform his body.', '/characters/chopper.jpg', 2, 'Common', 'Common', array['Medicine', 'Rumble Ball', 'Straw Hat Crew']),
  ('orihime', 'Orihime Inoue', 'bleach', 'Base', 'The kind-hearted healer whose Shun Shun Rikka reject any wound.', '/characters/orihime.jpg', 2, 'Common', 'Common', array['Healing', 'Shun Shun Rikka', 'Rejection']),
  ('nobara', 'Nobara Kugisaki', 'jujutsu-kaisen', 'Base', 'The grade 3 sorcerer who hammers nails through curses — and anyone''s patience.', '/characters/nobara.jpg', 2, 'Common', 'Common', array['Straw Doll', 'Cursed Tools', 'Jujutsu High']),
  ('zenitsu', 'Zenitsu Agatsuma', 'demon-slayer', 'Base', 'The cowardly slayer who becomes lightning itself when he falls asleep.', '/characters/zenitsu.jpg', 2, 'Common', 'Common', array['Thunder Breathing', 'Godspeed', 'Demon Slayer Corps']),
  ('inosuke', 'Inosuke Hashibira', 'demon-slayer', 'Base', 'The boar-headed wild child who charges first and thinks never.', '/characters/inosuke.jpg', 2, 'Common', 'Common', array['Beast Breathing', 'Dual Swords', 'Demon Slayer Corps']),
  ('armin', 'Armin Arlert', 'attack-on-titan', 'Base', 'The strategist whose mind outwits Titans — the brains behind every victory.', '/characters/armin.jpg', 2, 'Common', 'Common', array['Strategy', 'Colossal Titan', 'Survey Corps'])
on conflict (id) do update set name = excluded.name, universe_id = excluded.universe_id, form = excluded.form, description = excluded.description, image_url = excluded.image_url, price = excluded.price, power_tier = excluded.power_tier, rarity = excluded.rarity, synergy_attributes = excluded.synergy_attributes;

insert into public.character_ratings (character_id, attack, speed, durability, abilities, intelligence, experience, defense_rating, hax_rating) values
  ('konohamaru', 62, 68, 60, 66, 70, 55, 60, 66),
  ('tenten', 66, 72, 62, 70, 72, 68, 62, 70),
  ('krillin', 70, 74, 66, 72, 76, 82, 66, 72),
  ('usopp', 62, 70, 58, 74, 86, 72, 58, 74),
  ('chopper', 64, 68, 66, 76, 84, 66, 66, 76),
  ('orihime', 55, 66, 60, 78, 74, 62, 60, 78),
  ('nobara', 68, 72, 64, 76, 74, 66, 64, 76),
  ('zenitsu', 70, 92, 60, 72, 62, 64, 60, 72),
  ('inosuke', 76, 80, 70, 68, 58, 70, 70, 68),
  ('armin', 50, 62, 55, 70, 96, 72, 55, 70)
on conflict (character_id) do update set attack = excluded.attack, speed = excluded.speed, durability = excluded.durability, abilities = excluded.abilities, intelligence = excluded.intelligence, experience = excluded.experience, defense_rating = excluded.defense_rating, hax_rating = excluded.hax_rating;

insert into public.character_forms (character_id, form_name, description) values
  ('konohamaru', 'Base', 'The Third Hokage''s grandson — a loud, determined young ninja still learning his signature Rasengan.'),
  ('tenten', 'Base', 'The weapons mistress of Team Guy — a hundred tools summoned in a single scroll.'),
  ('krillin', 'Base', 'Goku''s oldest friend — Earth''s strongest human, brave enough to stand beside gods.'),
  ('usopp', 'Base', 'The Straw Hats'' sniper — a coward with perfect aim and a marksman''s nerve.'),
  ('chopper', 'Base', 'The Straw Hats'' reindeer doctor — small, kind and able to transform his body.'),
  ('orihime', 'Base', 'The kind-hearted healer whose Shun Shun Rikka reject any wound.'),
  ('nobara', 'Base', 'The grade 3 sorcerer who hammers nails through curses — and anyone''s patience.'),
  ('zenitsu', 'Base', 'The cowardly slayer who becomes lightning itself when he falls asleep.'),
  ('inosuke', 'Base', 'The boar-headed wild child who charges first and thinks never.'),
  ('armin', 'Base', 'The strategist whose mind outwits Titans — the brains behind every victory.')
on conflict (character_id, form_name) do nothing;
