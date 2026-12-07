-- 0006: Join-by-code lookup for private rooms — SPYDEX DRAFTX.
--
-- BUG: RLS policy "read rooms" (0001) only lets a user SELECT a room when it
-- is public, they host it, or they are already a member. A friend who is NOT
-- yet a member therefore cannot even discover a PRIVATE room to join it:
-- fetchRoomByCode returns nothing and the UI shows "Room not found".
-- Chicken-and-egg: you must be a member to see the room, but you must see
-- the room to become a member.
--
-- FIX: a SECURITY DEFINER function that returns the room for an EXACT
-- 6-letter code. The code itself is the secret (36^6 combinations — not
-- guessable), so returning the row reveals nothing beyond what knowing the
-- code already grants. Membership is still enforced separately: joining
-- inserts into room_players (RLS "join room": auth.uid() = user_id), and
-- picks/battles go through the existing RPCs. room_players / draft_picks /
-- votes SELECTs are already open (using (true)), so only the rooms row
-- needed this lookup.

create or replace function public.get_room_by_code(p_code text)
returns setof public.rooms
language sql
security definer
stable
set search_path = public
as $$
  select * from public.rooms where code = upper(p_code);
$$;

-- Grants: RLS policies alone are not enough (see 0003) — without table /
-- function privileges the anon / authenticated roles get "permission denied"
-- before any policy runs.
revoke all on function public.get_room_by_code(text) from public;
grant execute on function public.get_room_by_code(text) to anon, authenticated;
