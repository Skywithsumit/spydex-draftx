-- SPYDEX DRAFTX — 0011: make_draft_pick stores the NEXT turn
-- Run AFTER 0001–0010 in the Supabase SQL editor. Idempotent: safe to re-run.
--
-- BUG (found in a live $20 test 2026-12-08, room VCDT2Q): after a pick, the
-- RPC stored current_turn_index = v_idx — the index of the player who JUST
-- picked. The UI (activePlayer in src/lib/draft.ts) reads that column as
-- the NEXT picker, so after every pick the room page kept showing the
-- previous picker as "Your turn" — even after a reload, because the wrong
-- value was in the rooms row. The RPC's own turn enforcement was never
-- affected (it recomputes the active player from the pick count), which is
-- why server-side tests passed and only the browser UI was wrong.
-- Fix: store the next slot in snake order (next round / next index).
-- The same line is fixed in 0008's file for fresh installs (0002 had the
-- identical line, so classic mode had the same display bug).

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
  v_price int;
  v_spent int;
  v_slots_left int;
  v_min_complete int;
  v_next_total int;
  v_next_round int;
  v_next_idx int;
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
  -- $20 Draft Challenge: enforce the per-player budget (rooms.budget null
  -- means classic mode — no budget check at all).
  if v_room.budget is not null then
    select price into v_price from public.characters where id = p_character;
    if v_price is null then return jsonb_build_object('ok', false, 'error', 'invalid-character'); end if;
    select coalesce(sum(c.price), 0) into v_spent
      from public.draft_picks dp
      join public.characters c on c.id = dp.character_id
      where dp.room_code = p_room and dp.user_id = auth.uid();
    if v_spent + v_price > v_room.budget then
      return jsonb_build_object('ok', false, 'error', 'over-budget'); end if;
    -- Cheapest characters still available to fill the remaining slots.
    -- (No reserve for opponents' next picks: reserving them blocks the fun
    -- picks — e.g. a $9 first pick in a 3-player room — even when opponents
    -- are drafting stars and the cheap pool is untouched. See minCompletionCost
    -- in src/lib/draft.ts for the documented trade-off.)
    v_slots_left := v_room.team_size - v_mine - 1;
    select coalesce(sum(price), 0) into v_min_complete from (
      select c.price from public.characters c
      where c.id not in (select character_id from public.draft_picks where room_code = p_room)
        and c.id <> p_character
        and (v_room.universe_id is null or c.universe_id = v_room.universe_id)
      order by c.price asc
      limit v_slots_left
    ) s;
    if v_spent + v_price + v_min_complete > v_room.budget then
      return jsonb_build_object('ok', false, 'error', 'budget-incomplete'); end if;
  end if;
  insert into public.draft_picks (room_code, user_id, character_id, pick_order)
    values (p_room, auth.uid(), p_character, v_mine + 1);
  -- Store the NEXT turn, not the one just played: the UI reads
  -- current_turn_index as the next picker (activePlayer in
  -- src/lib/draft.ts), so storing v_idx (the just-picked slot) left the
  -- page showing the previous picker as "Your turn" after every pick.
  v_next_total := v_total + 1;
  if v_next_total >= array_length(v_players, 1) * v_room.team_size then
    -- Draft complete: buildDraftStateFromDb overrides these anyway.
    v_next_round := v_room.team_size; v_next_idx := 0;
  else
    v_next_round := floor(v_next_total::numeric / array_length(v_players, 1))::int + 1;
    v_next_idx := v_next_total % array_length(v_players, 1);
  end if;
  update public.rooms set current_round = v_next_round, current_turn_index = v_next_idx where code = p_room;
  return jsonb_build_object('ok', true, 'pick_order', v_mine + 1, 'round', v_round);
end $$;
