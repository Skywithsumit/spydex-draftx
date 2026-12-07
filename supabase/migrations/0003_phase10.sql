-- SPYDEX DRAFTX — Migration 0003 (Phase 10: real backend integration)
-- Run AFTER 0001_initial_schema.sql and 0002_security_hardening.sql,
-- in the Supabase SQL editor. Additive only: no existing table, row or
-- policy is deleted or altered in a way that loses data.
-- Adds:
--   1. close_voting RPC — participants close voting (idempotent).
--   2. record_battle_rounds RPC — stores the simulator round log once.
--   3. handle_new_user trigger — auto-creates public.profiles when a user
--      signs up via Supabase Auth (username/avatar from auth metadata).
-- This file is idempotent (CREATE OR REPLACE / DROP ... IF EXISTS /
-- ADD COLUMN IF NOT EXISTS). It has NOT been executed against a live
-- database in this repo — no Supabase project exists yet. Run it in the
-- Supabase SQL editor and confirm no errors before deploying.

-- ---------- 1. close_voting: participant-only, idempotent ----------
create or replace function public.close_voting(p_battle uuid)
returns jsonb language plpgsql security definer as $$
declare v_closed boolean;
begin
  select votes_closed into v_closed from public.battles where id = p_battle;
  if not found then return jsonb_build_object('ok', false, 'error', 'battle-not-found'); end if;
  if v_closed then return jsonb_build_object('ok', true, 'already-closed', true); end if;
  if not exists (
    select 1 from public.battle_teams
    where battle_id = p_battle and auth.uid() = any(player_ids)
  ) then
    return jsonb_build_object('ok', false, 'error', 'not-a-participant'); end if;
  update public.battles set votes_closed = true where id = p_battle;
  return jsonb_build_object('ok', true);
end $$;

-- ---------- 2. record_battle_rounds: store the round log, once ----------
-- The simulator runs client-side (deterministic, seeded); its round log is
-- then stored here so the battle arena can replay it from the DB. Only a
-- participant may record rounds, only for a battle with no rounds yet, and
-- only before the battle is complete.
create or replace function public.record_battle_rounds(p_battle uuid, p_rounds jsonb)
returns jsonb language plpgsql security definer as $$
declare v_status text; v_n int;
begin
  select status into v_status from public.battles where id = p_battle;
  if not found then return jsonb_build_object('ok', false, 'error', 'battle-not-found'); end if;
  if v_status = 'complete' then return jsonb_build_object('ok', false, 'error', 'battle-complete'); end if;
  if exists (select 1 from public.battle_rounds where battle_id = p_battle) then
    return jsonb_build_object('ok', false, 'error', 'rounds-already-recorded'); end if;
  if not exists (
    select 1 from public.battle_teams
    where battle_id = p_battle and auth.uid() = any(player_ids)
  ) then
    return jsonb_build_object('ok', false, 'error', 'not-a-participant'); end if;
  if p_rounds is null or jsonb_array_length(p_rounds) = 0 then
    return jsonb_build_object('ok', false, 'error', 'empty-rounds'); end if;
  insert into public.battle_rounds (battle_id, round_no, log_text, a_score, b_score)
  select p_battle,
    (r->>'round_no')::int,
    r->>'log_text',
    coalesce((r->>'a_score')::numeric, 0),
    coalesce((r->>'b_score')::numeric, 0)
  from jsonb_array_elements(p_rounds) as r;
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'rounds', v_n);
end $$;

-- ---------- 3. Auto-create profile on signup ----------
-- Standard Supabase pattern: when auth.users gains a row, create the
-- matching public.profiles row from the signup metadata (username /
-- avatar_color passed by the app). is_admin is always false here — only
-- an existing admin (or direct SQL from the dashboard) can promote.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer as $$
begin
  insert into public.profiles (id, username, avatar_color, is_admin)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data->>'avatar_color', '#8B5CF6'),
    false
  )
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- 4. Small index for the public-rooms list ----------
create index if not exists idx_rooms_public_status on public.rooms(is_public, status);

-- ---------- 5. Grants for the Supabase API roles ----------
-- RLS policies alone are not enough: without table privileges the anon /
-- authenticated roles get "permission denied for table" before RLS is even
-- evaluated (verified by a local RLS test on PostgreSQL 16). Tables created
-- via the Supabase SQL editor do NOT automatically get these grants.
-- RLS still decides what each role may actually do: direct writes to
-- draft_picks / votes / battle_* / player_statistics have NO policy, so
-- they are denied by RLS even with the grants below; the RPCs are the only
-- write path for those tables.
grant usage on schema public to anon, authenticated;
grant select on all tables in schema public to anon, authenticated;
grant insert, update, delete on public.rooms, public.room_players, public.profiles to authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;
grant execute on all functions in schema public to anon, authenticated;
