-- SPYDEX DRAFTX — 0021: Server-enforced room join (join_room RPC + limit backstop)
-- Run AFTER 0001–0017 in the Supabase SQL editor. Idempotent: safe to re-run.
--
-- DEFECT 2 (live-tests.md 2026-12-08 22:00–22:35 IST, Test 3): room ZA5GGE
-- over-filled to 4/2 players. Root cause: joining was a raw room_players
-- insert (src/lib/supabase.ts joinRoomInDb), and the player limit was
-- checked only in the /join page UI — the room page's own join button
-- (src/app/room/[code]/page.tsx joinSbRoom) has NO limit check at all, and
-- a direct insert or a race between two joins bypasses the UI entirely.
-- start_auction then refused to start ("need-two-players") because the
-- room held 4 players instead of 2.
--
-- FIX (this migration):
--   1. join_room(p_code) — SECURITY DEFINER RPC, same style as the other
--      game RPCs (0002/0006/0009). Locks the rooms row FOR UPDATE, then in
--      one transaction: room must exist; already-member returns success
--      (duplicate join = success, and a disconnected player can always
--      re-enter their own room); NEW members may join only while the room
--      is in 'lobby'; the player count must be below player_limit.
--      Returns {ok:true} (+ 'already_member':true on rejoin, 'players':n
--      = count after joining) or {ok:false, error:'...'} with one of:
--      'not-signed-in' | 'room-not-found' | 'profile-not-found' |
--      'room-not-lobby' | 'room-full'.
--   2. enforce_room_player_limit() trigger — BEFORE INSERT on room_players.
--      The RPC alone cannot close the hole for a hostile client, because
--      direct INSERT on room_players is still granted (see below): the
--      trigger enforces the same limit on EVERY insert path, under the
--      same rooms-row lock, so no path can overfill a room.
--
-- WHY THE DIRECT-INSERT POLICY IS *NOT* DROPPED HERE: dropping the
-- "join room" INSERT policy on room_players (0001) + the 0003 table grant
-- would break room creation — createRoomInDb (src/lib/supabase.ts:479)
-- inserts the HOST into room_players directly right after creating the
-- room. Until a wiring change moves that host insert into join_room (or
-- a create_room RPC), the policy must stay. Direct-insert call sites in
-- src (the only two): createRoomInDb host insert (:479) and joinRoomInDb
-- (:486). The trigger above is what makes the limit hold on those paths
-- in the meantime. Follow-up, after wiring: drop policy "join room" and
-- the 0003 insert grant on room_players, and the RPC becomes the only
-- write path (the trigger can stay as defence-in-depth, or be dropped
-- with it).
--
-- BEHAVIOUR NOTES (verified against current join behaviour first):
--   - Guests / anonymous users CAN join: they hold the authenticated role
--     with a real auth.uid() (anonymous sign-ins enabled 2026-12-07), and
--     the RPC inserts auth.uid() exactly like the raw insert did. The
--     client must NOT pass a user id — the RPC trusts only auth.uid(),
--     so a caller can never add somebody else.
--   - 'lobby'-only applies to NEW members. An existing member rejoining
--     (reconnect after a dropped connection) always succeeds, whatever
--     the room status — that path is what reconnect relies on. A player
--     who explicitly LEFT mid-draft and tries to come back as a new
--     member is refused ('room-not-lobby'): re-adding a player mid-draft
--     would corrupt the snake turn order make_draft_pick computes from
--     join order. They must wait for the next room.
--   - The limit is rooms.player_limit (2–8, or 2 for auction rooms, or
--     <= 5 for $20 budget rooms) — the RPC reads the room's own value,
--     so no mode needs a special case.
--   - The trigger returns NEW for an already-member insert so the PK
--     (room_code, user_id) still raises the duplicate-key error (23505)
--     the client already treats as success; it never silently swallows
--     an insert. For a missing room it also returns NEW — the FK on
--     room_code rejects the row anyway.
--   - A future spectator role (audit Phase 3.3) that inserts into
--     room_players must either bypass this trigger or count spectators
--     separately — the trigger counts every room_players row as a player.
--
-- NUMBERING NOTE: this file is 0021 as planned in docs/audit-next-update.md
-- §B Phase 2.1. (0022 there was reserved for start_draft; it is used by
-- 0022_battle_dedup.sql instead — a future start_draft migration must take
-- 0023 or later.)

-- ---------- 1. join_room RPC ----------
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

-- ---------- 2. Trigger backstop: the limit holds on EVERY insert path ----------
-- SECURITY DEFINER is required here: as the invoking (authenticated) user,
-- the rooms SELECT would be subject to RLS ("read rooms" hides private
-- rooms from non-members), so a private room's limit could not be read and
-- the check would silently pass. As owner, RLS is bypassed — exactly the
-- same reason the game RPCs are SECURITY DEFINER.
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
