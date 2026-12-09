-- SPYDEX DRAFTX — 0023: Daily Mission reward claims (server-side only)
-- DRAFT — NOT run live. Do not run in the Supabase SQL editor until Sumit
-- approves it (and the client wiring that calls it).
--
-- WHY THIS EXISTS: the dashboard's Daily Missions compute progress from
-- real data (today's battles + today's Daily Draft attempt), but awarding
-- XP from the browser would be an anti-cheat hole (audit finding #3:
-- battle results are trusted from the client). Claims therefore go through
-- this SECURITY DEFINER RPC, which recomputes progress server-side and
-- pays XP exactly once. Until this migration runs live, the dashboard shows
-- completed missions in an honest locked state and awards nothing.
--
-- MISSIONS (must match src/lib/missions.ts MISSIONS — keep in sync):
--   play-1-battle      200 XP — at least 1 battle on p_date
--   win-1-battle       500 XP — at least 1 win on p_date
--   draft-5-characters 300 XP — at least 5 distinct characters drafted on p_date
--   explore-universe   200 XP — a Daily Draft attempt exists for p_date
--
-- PROGRESS IS RECOMPUTED HERE from battles/battle_teams/battle_results/
-- daily_draft_attempts — the client only names the mission and the date.
-- The claim row (user_id, mission_id, claim_date) is the exactly-once
-- token: its primary key makes a second claim impossible, and the XP
-- upsert runs only when the claim row is actually inserted.
--
-- TIMEZONE NOTE (honest limitation): p_date is the player's LOCAL date
-- key (the same "YYYY-MM-DD" the dashboard uses), but created_at is
-- compared in the database timezone. A battle played within ~5.5h of
-- local midnight (IST) can fall on the neighbouring UTC date and the RPC
-- will answer 'not-complete' even though the dashboard shows the mission
-- done. The dashboard surfaces that error honestly; a follow-up can pass
-- the client's UTC offset to close the gap.
--
-- NUMBERING NOTE: the audit reserved 0023+ for a future start_draft RPC
-- (0022 was taken by battle dedup instead). If start_draft lands first,
-- renumber this file to the next free number.
--
-- ---------- 1. Claim ledger (exactly-once token) ----------
create table if not exists public.mission_claims (
  user_id uuid not null references public.profiles(id) on delete cascade,
  mission_id text not null,
  claim_date date not null,
  xp_awarded int not null check (xp_awarded > 0),
  claimed_at timestamptz not null default now(),
  primary key (user_id, mission_id, claim_date)
);
alter table public.mission_claims enable row level security;
drop policy if exists "read own mission claims" on public.mission_claims;
create policy "read own mission claims" on public.mission_claims
  for select using (auth.uid() = user_id);
-- No insert/update/delete policies: the claim_mission RPC below is the
-- only write path.
grant select on public.mission_claims to anon, authenticated;

-- ---------- 2. claim_mission RPC ----------
create or replace function public.claim_mission(p_mission_id text, p_date date)
returns jsonb language plpgsql security definer as $$
declare
  v_is_guest boolean;
  v_xp int;
  v_battles int := 0;
  v_wins int := 0;
  v_chars int := 0;
  v_daily boolean := false;
  v_done boolean := false;
  v_inserted uuid;
begin
  if auth.uid() is null then
    return jsonb_build_object('ok', false, 'error', 'not-signed-in');
  end if;
  -- Guests earn no saved XP — same rule as every other mode.
  select coalesce(is_guest, false) into v_is_guest from public.profiles where id = auth.uid();
  if v_is_guest then
    return jsonb_build_object('ok', false, 'error', 'guest-mode');
  end if;
  v_xp := case p_mission_id
    when 'play-1-battle' then 200
    when 'win-1-battle' then 500
    when 'draft-5-characters' then 300
    when 'explore-universe' then 200
    else null end;
  if v_xp is null then
    return jsonb_build_object('ok', false, 'error', 'invalid-mission');
  end if;
  if p_date is null or p_date > current_date + interval '1 day' or p_date < current_date - interval '7 days' then
    return jsonb_build_object('ok', false, 'error', 'invalid-date');
  end if;
  -- Already claimed? (The PK below is the real guard; this is the friendly error.)
  if exists (select 1 from public.mission_claims where user_id = auth.uid() and mission_id = p_mission_id and claim_date = p_date) then
    return jsonb_build_object('ok', false, 'error', 'already-claimed');
  end if;
  -- Recompute progress server-side for the caller's own rows on p_date.
  select count(distinct b.id) into v_battles
    from public.battles b
    join public.battle_teams t on t.battle_id = b.id
    where (b.created_at)::date = p_date and auth.uid() = any(t.player_ids);
  select count(distinct b.id) into v_wins
    from public.battles b
    join public.battle_teams t on t.battle_id = b.id
    join public.battle_results r on r.battle_id = b.id
    where (b.created_at)::date = p_date and auth.uid() = any(t.player_ids) and r.winner = t.side;
  select count(distinct cid) into v_chars
    from public.battles b
    join public.battle_teams t on t.battle_id = b.id
    cross join lateral unnest(t.character_ids) as cid
    where (b.created_at)::date = p_date and auth.uid() = any(t.player_ids);
  select exists (
    select 1 from public.daily_draft_attempts
    where user_id = auth.uid() and play_date = p_date
  ) into v_daily;
  v_done := case p_mission_id
    when 'play-1-battle' then v_battles >= 1
    when 'win-1-battle' then v_wins >= 1
    when 'draft-5-characters' then v_chars >= 5
    when 'explore-universe' then v_daily
    else false end;
  if not v_done then
    return jsonb_build_object('ok', false, 'error', 'not-complete');
  end if;
  -- Exactly once: the insert is the XP token — only the inserter pays.
  insert into public.mission_claims (user_id, mission_id, claim_date, xp_awarded)
    values (auth.uid(), p_mission_id, p_date, v_xp)
    on conflict (user_id, mission_id, claim_date) do nothing
    returning user_id into v_inserted;
  if v_inserted is null then
    return jsonb_build_object('ok', false, 'error', 'already-claimed');
  end if;
  -- XP only (battles/wins/losses untouched — missions do not fake matches).
  insert into public.player_statistics (user_id, battles, wins, losses, xp)
    values (auth.uid(), 0, 0, 0, v_xp)
    on conflict (user_id) do update set xp = player_statistics.xp + v_xp, updated_at = now();
  return jsonb_build_object('ok', true, 'xp', v_xp);
end $$;
grant execute on function public.claim_mission(text, date) to anon, authenticated;
