-- SPYDEX DRAFTX — 0008: $20 Draft Challenge (budget drafting)
-- Run AFTER 0001–0007 in the Supabase SQL editor. Idempotent: safe to re-run.
--
-- 1. characters.price ($2–$9, from the overall rating). The tiers MUST match
--    priceOf() in src/lib/rating.ts — change both together:
--      rating >= 95 -> $9 | >= 92 -> $7 | >= 90 -> $5 | >= 87 -> $4
--      >= 84 -> $3 | else -> $2
--    Tuned so a 5-pick team always fits $20 (cheapest 5 sum to $10) while
--    stacking stars is impossible (priciest 5 sum to $45) — AND so
--    multiplayer drafts cannot stall: the $2 pool is 16 deep, so even when
--    all 5 players draft stars-first, enough affordable characters remain
--    for everyone to complete their team.
-- 2. rooms.budget (null = classic mode, no budget; 20 = $20 Draft Challenge)
--    and 'budget' added to the rooms.mode check.
-- 3. make_draft_pick enforces the budget server-side: a pick is legal only
--    if spent + price <= budget AND the cheapest still-available characters
--    can fill the remaining slots within the budget, so a draft can never
--    deadlock with money spent and slots unfilled AT PICK TIME. (No reserve
--    for opponents' next picks — see minCompletionCost in src/lib/draft.ts.)
-- NOTE: the app forces budget rooms to Multiverse (see create page), so the
-- universe filter below agrees with the client in practice.

-- ---------- 1. characters.price ----------
alter table public.characters
  add column if not exists price int not null default 0;

-- Backfill prices from the generated overall rating (same tiers as the
-- CASE above). Written without a table alias: pg-mem cannot parse
-- `UPDATE t alias SET ... FROM ...`; plain Postgres runs either form.
update public.characters set price = case
  when r.overall >= 95 then 9
  when r.overall >= 92 then 7
  when r.overall >= 90 then 5
  when r.overall >= 87 then 4
  when r.overall >= 84 then 3
  else 2 end
from public.character_ratings r
where r.character_id = public.characters.id;

-- Characters with no ratings row (should not happen — the seed always
-- writes ratings) fall back to the minimum price.
update public.characters set price = 2 where price = 0;

alter table public.characters
  drop constraint if exists characters_price_check;
alter table public.characters
  add constraint characters_price_check check (price between 2 and 9);

-- ---------- 2. rooms.budget + 'budget' mode ----------
alter table public.rooms
  add column if not exists budget int;

alter table public.rooms
  drop constraint if exists rooms_mode_check;
alter table public.rooms
  add constraint rooms_mode_check check (mode in ('draft', '1v1', 'team', 'budget'));

-- Budget rooms cap at 5 players: 6+ star-first drafts stall in round 5
-- (the $2 pool, 16 deep, cannot serve 6+ players needing cheap finishers).
-- It is a playability limit, not an arithmetic one — the cheapest 30
-- characters cost $74, well under a 6-player combined budget of $120.
-- The app clamps the player limit at creation; this is the server-side backstop.
alter table public.rooms
  drop constraint if exists rooms_budget_players_check;
alter table public.rooms
  add constraint rooms_budget_players_check check (mode <> 'budget' or player_limit <= 5);

-- ---------- 3. make_draft_pick with budget enforcement ----------
-- Replaces the 0002 version (same turn-order/duplicate/member checks, plus
-- the budget block). SECURITY DEFINER: the checks run as the function owner
-- so a caller cannot bypass them by calling the table directly.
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
