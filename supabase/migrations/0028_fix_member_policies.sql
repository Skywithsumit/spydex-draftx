-- 0028_fix_member_policies.sql — fix infinite RLS recursion in 0024–0027.
--
-- ROOT CAUSE (proven live 2026-12-09, probe scripts/probe-rls-recursion.ts):
-- every member-read policy in 0024–0027 was self-referential, e.g.
--   create policy "members read role draft members" on role_draft_members
--     using (exists (select 1 from role_draft_members m
--                    where m.room_code = role_draft_members.room_code
--                    and m.player_id = auth.uid()));
-- Postgres detects the policy evaluating itself and errors EVERY select on
-- the table (and on every table whose policy reads it — rooms, lots, picks,
-- results, votes, rounds) with:
--   "infinite recursion detected in policy for relation ..._players"
-- That is why Mystery Auction rooms DN2PH8 / MRBR65 were created live
-- (the SECURITY DEFINER create RPC works) but could never be read back —
-- fetchSbGame got data=null and reported "No live Mystery Auction room
-- found". The classic auction works because its room_players policy is
-- `using (true)` (no self-reference). Role Draft has the identical bug on
-- role_draft_members / role_draft_rooms, so cross-device Role Draft join
-- could never work either, even after the client is wired to Supabase.
--
-- FIX (standard Supabase pattern): membership is checked by a SECURITY
-- DEFINER helper function. The helper runs as the function owner, so its
-- internal SELECT bypasses RLS and cannot recurse. All member-check
-- policies in 0024–0027 are rewritten to call the helpers; policy NAMES
-- are unchanged so this file is safe to re-run.
--
-- LIVE RUN REQUIRED (no privileged SQL path from the sandbox): run this
-- file in the Supabase dashboard SQL editor, then verify with:
--   select * from public.mystery_auction_rooms where code = 'DN2PH8';
-- as an authenticated member (must return the row instead of the
-- infinite-recursion error). No CASE expressions in this file (the SQL
-- editor submission truncates on `if ... <> case` — see 0026 lesson).

-- ---------- 1. SECURITY DEFINER membership helpers ----------
-- auth.uid() inside a SECURITY DEFINER function still returns the CALLER's
-- uid (it reads the JWT), so these are safe: they only reveal whether the
-- caller is a member of the given room.

create or replace function public.is_role_draft_member(p_room text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.role_draft_members
    where room_code = p_room and player_id = auth.uid()
  );
$$;

create or replace function public.is_mystery_auction_member(p_room text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.mystery_auction_players
    where room_code = p_room and player_id = auth.uid()
  );
$$;

create or replace function public.is_build_character_member(p_room text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.build_character_players
    where room_code = p_room and player_id = auth.uid()
  );
$$;

create or replace function public.is_imposter_member(p_room text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.imposter_players
    where room_code = p_room and player_id = auth.uid()
  );
$$;

grant execute on function public.is_role_draft_member(text) to anon, authenticated;
grant execute on function public.is_mystery_auction_member(text) to anon, authenticated;
grant execute on function public.is_build_character_member(text) to anon, authenticated;
grant execute on function public.is_imposter_member(text) to anon, authenticated;

-- ---------- 2. 0024 Role Draft: rewrite member-check policies ----------

drop policy if exists "members read role draft members" on public.role_draft_members;
create policy "members read role draft members" on public.role_draft_members
  for select using (public.is_role_draft_member(room_code));

drop policy if exists "members read role draft rooms" on public.role_draft_rooms;
create policy "members read role draft rooms" on public.role_draft_rooms
  for select using (
    auth.uid() = host_id
    or public.is_role_draft_member(code)
  );

drop policy if exists "members read role draft picks" on public.role_draft_picks;
create policy "members read role draft picks" on public.role_draft_picks
  for select using (public.is_role_draft_member(room_code));

drop policy if exists "members read role draft results" on public.role_draft_results;
create policy "members read role draft results" on public.role_draft_results
  for select using (public.is_role_draft_member(room_code));

-- (role_draft_offers policy "own role draft offer only" is auth.uid() =
-- player_id only — no member reference, no recursion — left unchanged.)

-- ---------- 3. 0025 Mystery Auction: rewrite member-check policies ----------

drop policy if exists "read mystery auction players" on public.mystery_auction_players;
create policy "read mystery auction players" on public.mystery_auction_players
  for select using (public.is_mystery_auction_member(room_code));

drop policy if exists "read mystery auction rooms" on public.mystery_auction_rooms;
create policy "read mystery auction rooms" on public.mystery_auction_rooms
  for select using (
    auth.uid() = host_id
    or public.is_mystery_auction_member(code)
  );

drop policy if exists "read mystery auction lots" on public.mystery_auction_lots;
create policy "read mystery auction lots" on public.mystery_auction_lots
  for select using (public.is_mystery_auction_member(room_code));

-- (theme_guesses "read own mystery theme guess" and theme_aliases
-- "read mystery theme aliases" have no member reference — unchanged.)

-- ---------- 4. 0026 Build a Character: rewrite member-check policies ----------

drop policy if exists "members read build character players" on public.build_character_players;
create policy "members read build character players" on public.build_character_players
  for select using (public.is_build_character_member(room_code));

drop policy if exists "members read build character rooms" on public.build_character_rooms;
create policy "members read build character rooms" on public.build_character_rooms
  for select using (
    auth.uid() = host_id
    or public.is_build_character_member(code)
  );

drop policy if exists "members read build character votes" on public.build_character_votes;
create policy "members read build character votes" on public.build_character_votes
  for select using (public.is_build_character_member(room_code));

-- (build_character_builds references build_character_rooms, whose policy
-- now calls the helper — no recursion — left unchanged. ability_keywords
-- is using (true) — unchanged.)

-- ---------- 5. 0027 Imposter: rewrite member-check policies ----------

drop policy if exists "imposter players readable by members" on public.imposter_players;
create policy "imposter players readable by members" on public.imposter_players
  for select using (
    auth.uid() = player_id
    or public.is_imposter_member(room_code)
  );

drop policy if exists "imposter rooms readable by members" on public.imposter_rooms;
create policy "imposter rooms readable by members" on public.imposter_rooms
  for select using (
    auth.uid() = host_id
    or public.is_imposter_member(code)
  );

drop policy if exists "imposter rounds readable by members" on public.imposter_rounds;
create policy "imposter rounds readable by members" on public.imposter_rounds
  for select using (public.is_imposter_member(room_code));

-- (imposter_secrets "readable only by their owner" is auth.uid() =
-- player_id only — unchanged.)

-- ---------- 6. Realtime for Role Draft (0024 had no publication alter) ----------
-- 0025/0026/0027 already publish their tables; Role Draft needs the same
-- so Supabase-mode clients can subscribe instead of polling only.

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'role_draft_rooms') then
    alter publication supabase_realtime add table public.role_draft_rooms;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'role_draft_members') then
    alter publication supabase_realtime add table public.role_draft_members;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'role_draft_offers') then
    alter publication supabase_realtime add table public.role_draft_offers;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'role_draft_picks') then
    alter publication supabase_realtime add table public.role_draft_picks;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'role_draft_results') then
    alter publication supabase_realtime add table public.role_draft_results;
  end if;
end $$;
