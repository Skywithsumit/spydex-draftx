-- SPYDEX DRAFTX — 0031: Fix auction result recording (team_score CTE scope)
-- Run AFTER 0001–0030 in the Supabase SQL editor. Idempotent: safe to re-run.
-- RAN LIVE 2026-12-10 08:33–08:36 IST: "Success. No rows returned"
-- (query 23dcbf77-5f82-4150-95c4-f0bc2f30c095, 315 lines verified intact, 7 paste chunks).
--
-- BUG (found by the live two-session smoke test 2026-12-10, room S5T6NX):
-- complete_auction_result and complete_auction_result_alternate read the
-- §20 team scores with TWO separate statements:
--   select score into v_score_a from team_score where side = 'A';
--   select score into v_score_b from team_score where side = 'B';
-- A CTE lives only inside its own statement, so the SECOND select failed
-- live with 'relation "team_score" does not exist'. Consequence: after a
-- full 9-lot auction, RUN BATTLE SIMULATION could never record the result
-- — no Victory/Defeat screen, no XP. The auction itself (lots, bids, $0,
-- turns, timeout, budgets) worked live; only result recording was broken.
-- Local tests never caught it: pg-mem cannot execute SECURITY DEFINER
-- PL/pgSQL bodies, so the RPC bodies were never executed before the live run.
--
-- FIX: read both scores in ONE statement (MAX(CASE) over the 2-row CTE).
-- Nothing else changes: same CTE, same scores, same validation, same XP.
-- The 0029 versions of these functions had the same latent bug but were
-- superseded by 0030, so only the 0030 (live) bodies are re-issued here.
-- After this runs live, re-click RUN BATTLE SIMULATION in room S5T6NX:
-- create_battle already returned the battle (already_exists) and the
-- rounds are already recorded, so the result call will now succeed.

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
  with per_char as (
    select bt.side, c.id, c.universe_id,
      round(r.attack * 0.25
        + coalesce((r.abilities + r.hax_rating) / 2.0, r.abilities) * 0.25
        + coalesce(r.defense_rating, r.durability) * 0.15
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
  -- FIX (0031): both scores MUST be read in ONE statement. A CTE lives
  -- only inside its own statement, so the second SELECT failed live with
  -- 'relation "team_score" does not exist' and no result could ever be
  -- recorded (live smoke test 2026-12-10, room S5T6NX). MAX(CASE) reads
  -- both rows of the 2-row CTE at once; a missing side yields NULL, as before.
  select
    max(case when side = 'A' then score end),
    max(case when side = 'B' then score end)
  into v_score_a, v_score_b
  from team_score;
  v_recomputed := case when v_score_a > v_score_b then 'A' when v_score_b > v_score_a then 'B' else 'D' end;
  if v_recomputed <> p_winner then
    return jsonb_build_object('ok', false, 'error', 'result-mismatch'); end if;
  if round(p_a_score, 1) <> v_score_a or round(p_b_score, 1) <> v_score_b then
    return jsonb_build_object('ok', false, 'error', 'result-mismatch'); end if;
  select id into v_mvp from (
    select bt.side, c.id,
      round(r.attack * 0.25
        + coalesce((r.abilities + r.hax_rating) / 2.0, r.abilities) * 0.25
        + coalesce(r.defense_rating, r.durability) * 0.15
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

create or replace function public.complete_auction_result_alternate(
  p_battle uuid, p_method text, p_winner text, p_explanation text)
returns jsonb language plpgsql security definer as $$
declare
  v_status text; v_mode text; v_room text; v_host uuid;
  v_players_a uuid[]; v_players_b uuid[];
  v_chars_a text[]; v_chars_b text[];
  v_wins_a text[]; v_wins_b text[];
  v_score_a numeric; v_score_b numeric;
  v_scale_winner text; v_mvp text; v_inserted uuid;
  v_team uuid[]; v_other uuid[];
  v_votes_a int; v_votes_b int; v_votes_total int;
  v_expected text;
begin
  if p_method not in ('host-judging', 'player-voting') then
    return jsonb_build_object('ok', false, 'error', 'invalid-method'); end if;
  if p_winner not in ('A', 'B', 'D') then return jsonb_build_object('ok', false, 'error', 'invalid-winner'); end if;
  select status, mode, room_code into v_status, v_mode, v_room
    from public.battles where id = p_battle for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'battle-not-found'); end if;
  if v_status = 'complete' or exists (select 1 from public.battle_results where battle_id = p_battle) then
    return jsonb_build_object('ok', false, 'error', 'already-complete'); end if;
  if v_mode <> 'auction' then return jsonb_build_object('ok', false, 'error', 'invalid-mode'); end if;
  if v_room is null then return jsonb_build_object('ok', false, 'error', 'room-not-found'); end if;
  if not exists (select 1 from public.auction_states where room_code = v_room and status = 'done') then
    return jsonb_build_object('ok', false, 'error', 'auction-not-done'); end if;
  -- The configured result method must match what the room was created with.
  if coalesce((select config ->> 'resultMethod' from public.auction_states where room_code = v_room), 'power-scaling') <> p_method then
    return jsonb_build_object('ok', false, 'error', 'method-mismatch'); end if;
  select host_id into v_host from public.rooms where code = v_room;
  if p_method = 'host-judging' and auth.uid() <> v_host then
    return jsonb_build_object('ok', false, 'error', 'not-host'); end if;
  select player_ids, character_ids into v_players_a, v_chars_a
    from public.battle_teams where battle_id = p_battle and side = 'A';
  select player_ids, character_ids into v_players_b, v_chars_b
    from public.battle_teams where battle_id = p_battle and side = 'B';
  if v_players_a is null or v_players_b is null then
    return jsonb_build_object('ok', false, 'error', 'teams-not-found'); end if;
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
  -- Recompute the §20 scores (defense/hax aware, same as §11).
  with per_char as (
    select bt.side, c.id, c.universe_id,
      round(r.attack * 0.25
        + coalesce((r.abilities + r.hax_rating) / 2.0, r.abilities) * 0.25
        + coalesce(r.defense_rating, r.durability) * 0.15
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
  -- FIX (0031): both scores MUST be read in ONE statement. A CTE lives
  -- only inside its own statement, so the second SELECT failed live with
  -- 'relation "team_score" does not exist' and no result could ever be
  -- recorded (live smoke test 2026-12-10, room S5T6NX). MAX(CASE) reads
  -- both rows of the 2-row CTE at once; a missing side yields NULL, as before.
  select
    max(case when side = 'A' then score end),
    max(case when side = 'B' then score end)
  into v_score_a, v_score_b
  from team_score;
  v_scale_winner := case when v_score_a > v_score_b then 'A' when v_score_b > v_score_a then 'B' else 'D' end;
  -- The method's rule decides the EXPECTED winner; the submission must match it.
  if p_method = 'host-judging' then
    v_expected := p_winner; -- the host's pick IS the rule (already host-checked)
  else
    select count(*) filter (where choice = 'A'), count(*) filter (where choice = 'B'), count(*)
      into v_votes_a, v_votes_b, v_votes_total
      from public.auction_votes where battle_id = p_battle;
    if v_votes_total = 0 then
      return jsonb_build_object('ok', false, 'error', 'no-votes'); end if;
    if v_votes_a > 0 and v_votes_b = 0 then v_expected := 'A';
    elsif v_votes_b > 0 and v_votes_a = 0 then v_expected := 'B';
    else v_expected := v_scale_winner; -- split 1–1 (or single-side tie): §20 decides
    end if;
    if p_winner <> v_expected then
      return jsonb_build_object('ok', false, 'error', 'result-mismatch'); end if;
  end if;
  select id into v_mvp from (
    select bt.side, c.id,
      round(r.attack * 0.25
        + coalesce((r.abilities + r.hax_rating) / 2.0, r.abilities) * 0.25
        + coalesce(r.defense_rating, r.durability) * 0.15
        + r.speed * 0.15 + r.intelligence * 0.10, 1) as cs
    from public.battle_teams bt
    cross join lateral unnest(bt.character_ids) as cid
    join public.characters c on c.id = cid
    join public.character_ratings r on r.character_id = cid
    where bt.battle_id = p_battle
  ) pc
  where p_winner = 'D' or pc.side = p_winner
  order by pc.cs desc, pc.id asc limit 1;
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
    set result = jsonb_build_object('winner', p_winner, 'score_a', v_score_a, 'score_b', v_score_b, 'mvp', v_mvp, 'method', p_method),
        updated_at = now()
    where room_code = v_room;
  return jsonb_build_object('ok', true, 'winner', p_winner, 'score_a', v_score_a, 'score_b', v_score_b, 'mvp', v_mvp, 'method', p_method);
end $$;
grant execute on function public.complete_auction_result_alternate(uuid, text, text, text) to anon, authenticated;
