-- SPYDEX DRAFTX — 0013: Daily Draft mode
-- Run AFTER 0001–0012 in the Supabase SQL editor. Idempotent: safe to re-run.
--
-- Daily Draft: one deck a day, the same 9 cards for everyone, one try per
-- day. Season 1 starts 2026-10-09 (day 1); the universe rotates daily over
-- the 22 universes in src/lib/data.ts order: universe =
-- UNIVERSES[(dayNumber + 5) % 22] (day 61 = Naruto). The rotation list below
-- MUST match src/lib/data.ts — keep them in sync.
--
-- 1. daily_draft_attempts: one row per player per day (UNIQUE(user_id,
--    play_date) is the one-try lock). The attempt stores the deck, the
--    skipped card, the 5-character team, Captain/Vice Captain, the score
--    (recomputed server-side from character_ratings — the client cannot
--    inflate it), the battle id and the result.
-- 2. submit_daily_attempt (SECURITY DEFINER): the ONLY write path. It
--    validates the caller, the date/day/universe rotation, the deck (9
--    distinct existing characters), the team (5 distinct, all in the deck,
--    skipped card not in the team), the Captain/Vice roles, the rival team
--    (5 distinct existing characters — overlap with the player's picks is
--    allowed, it is a simulated opponent), and recomputes the score from
--    the DB ratings (tolerance 0.15 for rounding). It then creates the
--    battle (room_code NULL — Daily Draft has no room), both teams, the
--    result + rounds, awards XP exactly once (win +100 / loss +25, same as
--    complete_battle — the XP statements are replicated here rather than
--    calling complete_battle, which would try to re-insert the result and
--    fail as 'already-complete'), and inserts the attempt — all in one
--    transaction, so a second call for the same day can never double-pay.
--    Guests are rejected ('guest-mode'): anonymous guest profiles play the
--    Daily Draft locally only (localStorage), earn no saved XP and never
--    appear on the leaderboard — same as every other mode.
-- 3. get_daily_leaderboard (SECURITY DEFINER): top 50 attempts for a date,
--    score desc, earlier submission first on ties, guests excluded. The
--    attempts table has NO public read policy — the leaderboard is only
--    readable through this RPC, and a player reads only their own rows.

-- ---------- 1. attempts table ----------
create table if not exists public.daily_draft_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  play_date date not null,
  day_number int not null check (day_number >= 1),
  universe text not null,
  deck jsonb not null default '[]'::jsonb,
  skipped_card text,
  team jsonb not null default '[]'::jsonb,
  captain_id text,
  vice_captain_id text,
  score numeric(6,1) not null,
  battle_id uuid references public.battles(id) on delete set null,
  result text check (result in ('win', 'loss')),
  created_at timestamptz not null default now(),
  unique (user_id, play_date)
);
create index if not exists idx_daily_attempts_date on public.daily_draft_attempts(play_date, score desc, created_at asc);
alter table public.daily_draft_attempts enable row level security;
-- A player reads only their own attempts. No direct insert/update/delete:
-- the submit_daily_attempt RPC below is the only write path.
drop policy if exists "read own daily attempts" on public.daily_draft_attempts;
create policy "read own daily attempts" on public.daily_draft_attempts for select using (auth.uid() = user_id);
grant select on public.daily_draft_attempts to anon, authenticated;

-- ---------- 2. submit_daily_attempt ----------
create or replace function public.submit_daily_attempt(
  p_play_date date, p_day_number int, p_universe text,
  p_deck text[], p_skipped text, p_team text[], p_captain text, p_vice text,
  p_score numeric, p_winner text, p_a_points int, p_b_points int,
  p_mvp text, p_explanation text, p_rounds jsonb, p_seed text, p_rival text[]
)
returns jsonb language plpgsql security definer as $$
declare
  v_ids text[] := array['naruto','dragon-ball','one-piece','bleach','jujutsu-kaisen','demon-slayer','attack-on-titan','one-punch-man','my-hero-academia','hunter-x-hunter','black-clover','solo-leveling','chainsaw-man','tokyo-ghoul','fairy-tail','death-note','fullmetal-alchemist','pokemon','evangelion','assassination-classroom','berserk','jojos-bizarre-adventure'];
  v_expected_universe text;
  v_expected_day int;
  v_score numeric;
  v_battle uuid;
  v_is_guest boolean;
  v_round jsonb;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'not-logged-in'); end if;
  -- Guests play locally only (see header) — never record their attempts.
  select coalesce(is_guest, false) into v_is_guest from public.profiles where id = auth.uid();
  if v_is_guest then return jsonb_build_object('ok', false, 'error', 'guest-mode'); end if;
  if p_play_date is null or p_play_date > current_date then return jsonb_build_object('ok', false, 'error', 'future-date'); end if;
  if p_day_number is null or p_day_number < 1 then return jsonb_build_object('ok', false, 'error', 'invalid-day'); end if;
  -- Day number must match the date: Season 1 starts 2026-10-09 (day 1).
  v_expected_day := (p_play_date - date '2026-10-09') + 1;
  if p_day_number <> v_expected_day then return jsonb_build_object('ok', false, 'error', 'invalid-day'); end if;
  -- Universe must match the daily rotation.
  v_expected_universe := v_ids[((p_day_number + 5) % 22) + 1];
  if p_universe <> v_expected_universe then return jsonb_build_object('ok', false, 'error', 'invalid-universe'); end if;
  -- Deck: exactly 9 distinct characters, all existing.
  if p_deck is null or array_length(p_deck, 1) <> 9 then return jsonb_build_object('ok', false, 'error', 'invalid-deck'); end if;
  if (select count(distinct x) from unnest(p_deck) x) <> 9 then return jsonb_build_object('ok', false, 'error', 'invalid-deck'); end if;
  if (select count(*) from public.characters where id = any(p_deck)) <> 9 then return jsonb_build_object('ok', false, 'error', 'invalid-deck'); end if;
  -- Skip: the skipped card is in the deck.
  if p_skipped is null or not (p_skipped = any(p_deck)) then return jsonb_build_object('ok', false, 'error', 'invalid-skip'); end if;
  -- Team: exactly 5 distinct characters, all in the deck, skipped card excluded.
  if p_team is null or array_length(p_team, 1) <> 5 then return jsonb_build_object('ok', false, 'error', 'invalid-team'); end if;
  if (select count(distinct x) from unnest(p_team) x) <> 5 then return jsonb_build_object('ok', false, 'error', 'invalid-team'); end if;
  if exists (select 1 from unnest(p_team) t where not (t = any(p_deck))) then return jsonb_build_object('ok', false, 'error', 'invalid-team'); end if;
  if p_skipped = any(p_team) then return jsonb_build_object('ok', false, 'error', 'invalid-team'); end if;
  -- Roles: Captain and Vice Captain are two different team members.
  if p_captain is null or p_vice is null or p_captain = p_vice then return jsonb_build_object('ok', false, 'error', 'invalid-roles'); end if;
  if not (p_captain = any(p_team)) or not (p_vice = any(p_team)) then return jsonb_build_object('ok', false, 'error', 'invalid-roles'); end if;
  -- Rival: 5 distinct existing characters (overlap with the team allowed).
  if p_rival is null or array_length(p_rival, 1) <> 5 then return jsonb_build_object('ok', false, 'error', 'invalid-rival'); end if;
  if (select count(distinct x) from unnest(p_rival) x) <> 5 then return jsonb_build_object('ok', false, 'error', 'invalid-rival'); end if;
  if (select count(*) from public.characters where id = any(p_rival)) <> 5 then return jsonb_build_object('ok', false, 'error', 'invalid-rival'); end if;
  -- Battle result shape.
  if p_winner not in ('A', 'B') then return jsonb_build_object('ok', false, 'error', 'invalid-winner'); end if;
  if p_a_points < 0 or p_b_points < 0 then return jsonb_build_object('ok', false, 'error', 'invalid-points'); end if;
  if p_mvp is not null and not exists (select 1 from public.characters where id = p_mvp) then
    return jsonb_build_object('ok', false, 'error', 'invalid-mvp'); end if;
  if p_rounds is null or jsonb_array_length(p_rounds) = 0 then return jsonb_build_object('ok', false, 'error', 'invalid-rounds'); end if;
  -- Score is recomputed from the DB ratings (Captain x3, Vice Captain x2,
  -- the rest x1) — the submitted score must match within rounding.
  select coalesce(sum(overall * case when character_id = p_captain then 3 when character_id = p_vice then 2 else 1 end), 0)
    into v_score from public.character_ratings where character_id = any(p_team);
  if abs(v_score - p_score) > 0.15 then return jsonb_build_object('ok', false, 'error', 'bad-score'); end if;
  -- One try per day (the unique constraint is the backstop).
  if exists (select 1 from public.daily_draft_attempts where user_id = auth.uid() and play_date = p_play_date) then
    return jsonb_build_object('ok', false, 'error', 'already-played'); end if;
  -- Battle through the existing tables (room_code NULL: no room in Daily Draft).
  insert into public.battles (room_code, mode, seed, status) values (null, 'daily', p_seed, 'complete') returning id into v_battle;
  insert into public.battle_teams (battle_id, side, player_ids, character_ids)
    values (v_battle, 'A', array[auth.uid()], p_team), (v_battle, 'B', '{}'::uuid[], p_rival);
  insert into public.battle_results (battle_id, winner, a_points, b_points, mvp_character_id, explanation)
    values (v_battle, p_winner, p_a_points, p_b_points, p_mvp, p_explanation);
  for v_round in select * from jsonb_array_elements(p_rounds) loop
    insert into public.battle_rounds (battle_id, round_no, log_text, a_score, b_score)
      values (v_battle, (v_round->>'round')::int, v_round->>'text',
              coalesce((v_round->>'aScore')::numeric, 0), coalesce((v_round->>'bScore')::numeric, 0));
  end loop;
  -- XP exactly once (same +100 win / +25 loss as complete_battle).
  if p_winner = 'A' then
    insert into public.player_statistics (user_id, battles, wins, xp)
      values (auth.uid(), 1, 1, 100)
      on conflict (user_id) do update set battles = player_statistics.battles + 1, wins = player_statistics.wins + 1, xp = player_statistics.xp + 100, updated_at = now();
  else
    insert into public.player_statistics (user_id, battles, losses, xp)
      values (auth.uid(), 1, 1, 25)
      on conflict (user_id) do update set battles = player_statistics.battles + 1, losses = player_statistics.losses + 1, xp = player_statistics.xp + 25, updated_at = now();
  end if;
  insert into public.daily_draft_attempts
    (user_id, play_date, day_number, universe, deck, skipped_card, team, captain_id, vice_captain_id, score, battle_id, result)
    values (auth.uid(), p_play_date, p_day_number, p_universe, to_jsonb(p_deck), p_skipped, to_jsonb(p_team), p_captain, p_vice, p_score, v_battle, case when p_winner = 'A' then 'win' else 'loss' end);
  return jsonb_build_object('ok', true, 'battle_id', v_battle);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'error', 'already-played');
end $$;
grant execute on function public.submit_daily_attempt(date, int, text, text[], text, text[], text, text, numeric, text, int, int, text, text, jsonb, text, text[]) to anon, authenticated;

-- ---------- 3. daily leaderboard ----------
create or replace function public.get_daily_leaderboard(p_date date)
returns table(username text, score numeric, result text, created_at timestamptz)
language sql security definer stable as $$
  select p.username, a.score, a.result, a.created_at
  from public.daily_draft_attempts a
  join public.profiles p on p.id = a.user_id
  where a.play_date = p_date and coalesce(p.is_guest, false) = false
  order by a.score desc, a.created_at asc
  limit 50;
$$;
grant execute on function public.get_daily_leaderboard(date) to anon, authenticated;
