-- SPYDEX DRAFTX — 0030: Anime Auction modes (Chaos/Speed/Mega/Legendary/
-- Single/Custom/Ranked/Practice), abilities server validation, alternative
-- result methods, character DB expansion (§18).
-- Run AFTER 0001–0029 in the Supabase SQL editor. Idempotent: safe to re-run.
-- RAN LIVE 2026-12-10 08:09–08:14 IST ("Success. No rows returned", Supabase SQL Editor).
--
-- Implements Worker 3 scope (docs/auction-complete-rules.md §12–§18, §21,
-- §27–§28; audit docs/auction-rules-audit.md Phase 3–4). The TS mirrors are
-- src/lib/auction-modes.ts (mode configs + pool selection), 
-- src/lib/auction-abilities-engine.ts (Steal / +5 Cash / interactions),
-- src/lib/auction-result-methods.ts (Host Judging / Player Voting),
-- src/lib/auction-practice.ts (Practice = bot, no XP) and
-- src/lib/auction-result.ts (§20 scoring with real defense/hax) — keep the
-- rules in sync. The shared simulator is NEVER touched.
--
-- WHAT CHANGES:
--   1. rooms gains auction_mode / auction_config / is_practice; auction_states
--      gains mode / config / abilities / interactions. Classic rows written
--      before modes read as Classic (NULL = defaults) — no migration of old
--      rows needed.
--   2. start_auction is mode-aware: it reads the room's mode/config and
--      picks the pool (legendary >= 90, single universe, tier-balanced,
--      random), budget, lots and timer from it. Ranked forces abilities
--      off + Power Scaling. Spectator Voting is rejected (no spectator
--      role exists yet — see §21 deferral note in auction-result-methods.ts).
--   3. auction_settle_lot / place_auction_bid reset the timer to the
--      mode's lotSeconds (Speed = 5 s), not a hardcoded 20 s; lazy close
--      settles at most pool_length lots, not 9.
--   4. use_auction_ability: server-validated Steal (1/match, target must be
--      in the opponent's wins, ownership transfers, original purchase stays
--      in history, no cash moves) and +5 Draft Cash (1/match, +$5, total
--      capped at starting budget + $5). Idempotent + row-locked, like bids.
--   5. log_auction_interaction: Flashbang/Tomato/Fat Seal/Filter — cosmetic
--      only. 15 s cooldown per item per player, 3 uses per match, effect
--      lives 4 s. The RPC touches ONLY the interactions jsonb + version:
--      it can never change the timer, a balance, wins or the result.
--   6. complete_auction_result re-issued: §20 scoring now uses the real
--      defense_rating (else durability) and hax_rating (abilities+hax)/2
--      (else abilities) — identical to the TS mirror. Weights unchanged.
--   7. Alternative results: auction_votes table + submit_auction_vote RPC
--      + complete_auction_result_alternate RPC (Host Judging: host picks
--      A/B/DRAW after the auction is done; Player Voting: both votes, split
--      1–1 falls back to the §20 score, single vote decides, no votes =
--      error). Spectator Voting is rejected end-to-end (no electorate).
--      XP is the same +100/+25/+50, exactly once (battle_results row is
--      the token, 0022 pattern).
--   8. Character DB (§18): character_ratings gains defense_rating +
--      hax_rating (nullable — NULL = the documented fallback); characters
--      gains power_tier / rarity / synergy_attributes. 7 missing universes
--      (Boruto, Fate, Magi, Umineko, Re:Zero, Overlord, Mob Psycho 100)
--      + 9 new characters with original portraits (public/characters/):
--      Sinbad, Featherine, Artoria, Chrollo, Ichibe (the 5 in the reference
--      video/images) + Boruto, Emilia, Ainz, Mob (one anchor per remaining
--      missing universe). No fixed auction prices anywhere (lots start $0).
--   9. rematch_auction copies the mode/config/practice flag to the new room.
--
-- KNOWN GAPS (honest, not claims): pg-mem cannot execute SECURITY DEFINER
-- PL/pgSQL bodies, so this file needs a real-Postgres run before anyone
-- relies on the RPC bodies (same caveat as 0021/0022/0025/0029). The TS
-- mirror + logic tests cover the rules; the SQL bodies need the live
-- Supabase run + two-browser verification (§36). Practice is local-mode
-- only — no bot player exists server-side, and no fake opponent is ever
-- created (spec §29).

-- ---------- 0. Schema: mode/config on rooms + auction state ----------
alter table public.rooms
  add column if not exists auction_mode text not null default 'classic',
  add column if not exists auction_config jsonb not null default '{}'::jsonb,
  add column if not exists is_practice boolean not null default false;

alter table public.auction_states
  add column if not exists mode text,
  add column if not exists config jsonb,
  add column if not exists abilities jsonb,
  add column if not exists interactions jsonb;

-- ---------- 1. Character DB: §18 ratings + tier/rarity/synergy ----------
alter table public.character_ratings
  add column if not exists defense_rating int check (defense_rating between 0 and 100),
  add column if not exists hax_rating int check (hax_rating between 0 and 100);

alter table public.characters
  add column if not exists power_tier text,
  add column if not exists rarity text check (rarity in ('Common', 'Rare', 'Epic', 'Legendary', 'Mythic')),
  add column if not exists synergy_attributes text[] not null default '{}';

-- ---------- 2. The 7 missing universes ----------
insert into public.anime_universes (id, name, color, tagline) values
  ('boruto', 'Boruto', '#38BDF8', 'The next generation of shinobi — Karma, Otsutsuki and the new Team 7.'),
  ('fate', 'Fate Series', '#F59E0B', 'Heroic Spirits, Masters and the Holy Grail War.'),
  ('magi', 'Magi', '#F97316', 'Djinn, kings and the labyrinths of Sindria.'),
  ('umineko', 'Umineko', '#8B5CF6', 'Witches, the endless witch''s game and red truth.'),
  ('re-zero', 'Re:Zero', '#EC4899', 'Return by Death, spirits and the royal selection.'),
  ('overlord', 'Overlord', '#7C3AED', 'The undead king and the Great Tomb of Nazarick.'),
  ('mob-psycho-100', 'Mob Psycho 100', '#22C55E', 'Psychic power, 100% explosion and self-control.')
on conflict (id) do update set name = excluded.name, color = excluded.color, tagline = excluded.tagline;

-- ---------- 3. The 9 new characters (stats match src/lib/data.ts exactly) ----------
-- Prices follow the same rating tiers as migration 0008 (overall -> $2–$9).
-- Sinbad 92.8 -> $7; Featherine 97.8 -> $9; Artoria 92.6 -> $7; Chrollo 91.7 -> $5;
-- Ichibe 95.1 -> $9; Boruto 84.1 -> $3; Emilia 84.9 -> $3; Ainz 95.3 -> $9; Mob 90.6 -> $5.
-- image_url is the SPYDEX original portrait (public/characters/<id>.jpg).
insert into public.characters (id, name, universe_id, form, description, image_url, price, power_tier, rarity, synergy_attributes) values
  ('sinbad', 'Sinbad', 'magi', 'Base', 'The King of Sindria — the man who conquered seven labyrinths and commands seven Djinn.', '/characters/sinbad.jpg', 7, 'Legendary', 'Legendary', array['Wind Magic', 'King''s Vessel', 'Leadership']),
  ('featherine', 'Featherine Augustus Aurora', 'umineko', 'Witch of Theatergoing', 'The Witch of Theatergoing — an author-god who edits the story itself.', '/characters/featherine.jpg', 9, 'Mythic', 'Mythic', array['Reality Warping', 'Story Control', 'Witchcraft']),
  ('artoria', 'Artoria Pendragon', 'fate', 'Saber', 'The King of Knights — Excalibur''s light, a sword sworn to protect Britain.', '/characters/artoria.jpg', 7, 'Legendary', 'Legendary', array['Holy Sword', 'Mana Burst', 'Knight''s Honour']),
  ('chrollo', 'Chrollo Lucilfer', 'hunter-x-hunter', 'Base', 'Leader of the Phantom Troupe — he steals the Nen of others and turns it against them.', '/characters/chrollo.jpg', 5, 'Legendary', 'Legendary', array['Ability Theft', 'Troupe Tactics', 'Nen Mastery']),
  ('ichibe', 'Ichibe Hyosube', 'bleach', 'Base', 'Leader of the Royal Guard — the monk who named all things in the Soul Society.', '/characters/ichibe.jpg', 9, 'Legendary', 'Legendary', array['Name Power', 'Royal Guard', 'Kido Mastery']),
  ('boruto', 'Boruto Uzumaki', 'boruto', 'Base', 'Naruto''s son — a prodigy carrying the Karma seal and the Jogan''s hidden eye.', '/characters/boruto.jpg', 3, 'Epic', 'Epic', array['Karma', 'Prodigy', 'Team 7']),
  ('emilia', 'Emilia', 're-zero', 'Base', 'The half-elf royal candidate — spirit arts and the ice of the frozen forest.', '/characters/emilia.jpg', 3, 'Epic', 'Epic', array['Spirit Arts', 'Ice Magic', 'Royal Candidate']),
  ('ainz', 'Ainz Ooal Gown', 'overlord', 'Base', 'The undead king of Nazarick — a supreme being wielding death itself.', '/characters/ainz.jpg', 9, 'Mythic', 'Mythic', array['Death Magic', 'Undead Army', 'Supreme Being']),
  ('mob', 'Shigeo Kageyama', 'mob-psycho-100', '100% Explosion', 'Mob — the quiet psychic whose power erupts at 100%.', '/characters/mob.jpg', 5, 'Mythic', 'Mythic', array['Psychic Power', '100% Explosion', 'Self-Control'])
on conflict (id) do update set name = excluded.name, universe_id = excluded.universe_id, form = excluded.form, description = excluded.description, image_url = excluded.image_url, price = excluded.price, power_tier = excluded.power_tier, rarity = excluded.rarity, synergy_attributes = excluded.synergy_attributes;

insert into public.character_ratings (character_id, attack, speed, durability, abilities, intelligence, experience, defense_rating, hax_rating) values
  ('sinbad', 93, 90, 88, 96, 95, 94, 88, 90),
  ('featherine', 99, 95, 92, 100, 100, 100, 92, 100),
  ('artoria', 94, 90, 90, 95, 88, 95, 90, 85),
  ('chrollo', 90, 92, 84, 97, 96, 92, 84, 92),
  ('ichibe', 95, 93, 90, 98, 94, 99, 90, 95),
  ('boruto', 84, 88, 80, 90, 82, 78, 80, 82),
  ('emilia', 86, 84, 84, 93, 82, 76, 84, 88),
  ('ainz', 96, 88, 94, 99, 96, 97, 94, 96),
  ('mob', 97, 90, 92, 98, 74, 80, 92, 90)
on conflict (character_id) do update set attack = excluded.attack, speed = excluded.speed, durability = excluded.durability, abilities = excluded.abilities, intelligence = excluded.intelligence, experience = excluded.experience, defense_rating = excluded.defense_rating, hax_rating = excluded.hax_rating;

insert into public.character_forms (character_id, form_name, description) values
  ('sinbad', 'Base', 'The King of Sindria — the man who conquered seven labyrinths and commands seven Djinn.'),
  ('featherine', 'Witch of Theatergoing', 'The Witch of Theatergoing — an author-god who edits the story itself.'),
  ('artoria', 'Saber', 'The King of Knights — Excalibur''s light, a sword sworn to protect Britain.'),
  ('chrollo', 'Base', 'Leader of the Phantom Troupe — he steals the Nen of others and turns it against them.'),
  ('ichibe', 'Base', 'Leader of the Royal Guard — the monk who named all things in the Soul Society.'),
  ('boruto', 'Base', 'Naruto''s son — a prodigy carrying the Karma seal and the Jogan''s hidden eye.'),
  ('emilia', 'Base', 'The half-elf royal candidate — spirit arts and the ice of the frozen forest.'),
  ('ainz', 'Base', 'The undead king of Nazarick — a supreme being wielding death itself.'),
  ('mob', '100% Explosion', 'Mob — the quiet psychic whose power erupts at 100%.')
on conflict (character_id, form_name) do nothing;

-- ---------- 4. Player votes (alternative result methods, §21) ----------
create table if not exists public.auction_votes (
  battle_id uuid not null references public.battles(id) on delete cascade,
  voter_id uuid not null,
  choice text not null check (choice in ('A', 'B')),
  created_at timestamptz not null default now(),
  primary key (battle_id, voter_id)
);
alter table public.auction_votes enable row level security;
-- RPC-only table: no policies, no grants (same treatment as auction_secrets).

-- ---------- 5. Internal settle: same as 0029, but the next lot's timer is
-- the MODE's lotSeconds (Speed = 5 s), read from the state config. ----------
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
begin
  if p_via not in ('pass', 'timeout') then
    return jsonb_build_object('ok', false, 'error', 'invalid-via'); end if;
  select * into v_state from public.auction_states where room_code = p_room for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'auction-not-found'); end if;
  if v_state.status <> 'running' then return jsonb_build_object('ok', false, 'error', 'auction-done'); end if;
  v_char := v_state.current_character_id;
  if v_char is null then return jsonb_build_object('ok', false, 'error', 'invalid-character'); end if;
  v_timer := coalesce((v_state.config ->> 'lotSeconds')::int, 20);
  v_winner := coalesce(
    v_state.high_bidder_id,
    (select user_id from public.room_players where room_code = p_room and user_id <> p_passer order by joined_at, user_id limit 1),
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
    select user_id into v_opener from public.room_players
      where room_code = p_room and user_id <> v_state.opening_player_id
      order by joined_at, user_id limit 1;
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

-- ---------- 6. Lazy close: settle at most pool_length expired lots ----------
create or replace function public.auction_lazy_close(p_room text)
returns void language plpgsql security definer as $$
declare
  v_state public.auction_states;
  v_n int := 0;
  v_max int;
begin
  loop
    select * into v_state from public.auction_states where room_code = p_room for update;
    if not found or v_state.status <> 'running' or v_state.ends_at is null or now() < v_state.ends_at then
      return;
    end if;
    v_max := coalesce(v_state.pool_length, 9);
    perform public.auction_settle_lot(p_room, v_state.turn_player_id, 'timeout');
    v_n := v_n + 1;
    if v_n >= v_max then return; end if;
  end loop;
end $$;

-- ---------- 7. start_auction: mode-aware (replaces 0029) ----------
-- Reads rooms.auction_mode + rooms.auction_config (written by room
-- creation; Classic rooms have the defaults). Pool / budget / lots /
-- timer all come from the resolved mode — the client never supplies them.
-- Ranked forces abilities off + Power Scaling (defense in depth: the
-- create-page UI already does this, the server does not trust it).
-- Spectator Voting is rejected: rooms have no spectator role, so there is
-- no electorate (see auction-result-methods.ts).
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
  if array_length(v_players, 1) <> 2 then
    return jsonb_build_object('ok', false, 'error', 'need-two-players'); end if;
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
    -- series hold fewer than 9 characters (Dragon Ball: 7, Bleach: 6),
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
  v_abilities_json := jsonb_build_object(
    'usesLeft', jsonb_build_object(v_players[1]::text, v_uses, v_players[2]::text, v_uses),
    'bonusCash', jsonb_build_object(v_players[1]::text, 0, v_players[2]::text, 0),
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

-- ---------- 8. place_auction_bid: timer reset uses the mode's lotSeconds ----------
drop function if exists public.place_auction_bid(text, int, text, int, int);
create or replace function public.place_auction_bid(
  p_room text, p_amount int, p_idempotency_key text, p_lot_index int,
  p_expected_version int default null)
returns jsonb language plpgsql security definer as $$
declare
  v_state public.auction_states;
  v_min int;
  v_balance int;
  v_opp uuid;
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
  select user_id into v_opp from public.room_players
    where room_code = p_room and user_id <> auth.uid() order by joined_at, user_id limit 1;
  v_timer := coalesce((v_state.config ->> 'lotSeconds')::int, 20);
  update public.auction_states set
    high_bidder_id = auth.uid(),
    high_bid_amount = p_amount,
    bids = bids || jsonb_build_object('player_id', auth.uid()::text, 'amount', p_amount, 'at', now()),
    ends_at = now() + make_interval(secs => v_timer),
    turn_player_id = v_opp,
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

-- ---------- 9. use_auction_ability: server-validated Steal / +5 Cash ----------
-- Steal (1/match, Chaos/custom-with-abilities only): the target must be in
-- the OPPONENT's drafted wins. Ownership transfers in one step; the lot
-- history is NEVER rewritten (the original purchase stays recorded — the
-- steal is appended to abilities->steals with the original price); no cash
-- moves either way. +5 Cash (1/match): +$5 to the caller's balance, capped
-- so total draft cash never exceeds starting budget + $5 ($25 in Chaos).
-- Both are idempotent (auction_bid_keys) and row-locked, like bids.
create or replace function public.use_auction_ability(
  p_room text, p_ability text, p_target_character text,
  p_idempotency_key text, p_expected_version int default null)
returns jsonb language plpgsql security definer as $$
declare
  v_state public.auction_states;
  v_res jsonb;
  v_opp uuid;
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
  select user_id into v_opp from public.room_players
    where room_code = p_room and user_id <> auth.uid() order by joined_at, user_id limit 1;
  if p_ability = 'steal' then
    if p_target_character is null then
      return jsonb_build_object('ok', false, 'error', 'invalid-target'); end if;
    -- The target must be in the OPPONENT's drafted team (and not already
    -- in the caller's — impossible while it is in the opponent's, but
    -- checked explicitly so duplicate ownership can never be created).
    if not (coalesce(v_state.wins -> v_opp::text, '[]'::jsonb) @> to_jsonb(p_target_character)) then
      return jsonb_build_object('ok', false, 'error', 'invalid-target'); end if;
    if coalesce(v_state.wins -> auth.uid()::text, '[]'::jsonb) @> to_jsonb(p_target_character) then
      return jsonb_build_object('ok', false, 'error', 'duplicate-ownership'); end if;
    -- Original purchase price, from the (never rewritten) lot history.
    select (elem ->> 'amount')::int into v_orig_price
      from jsonb_array_elements(coalesce(v_state.history, '[]'::jsonb)) elem
      where elem ->> 'character_id' = p_target_character limit 1;
    v_wins := jsonb_set(v_state.wins, array[v_opp::text],
      coalesce(v_state.wins -> v_opp::text, '[]'::jsonb) - p_target_character);
    v_wins := jsonb_set(v_wins, array[auth.uid()::text],
      coalesce(v_wins -> auth.uid()::text, '[]'::jsonb) || to_jsonb(p_target_character));
    v_abilities := jsonb_set(v_abilities, array['usesLeft', auth.uid()::text, 'steal'], '0'::jsonb);
    v_abilities := jsonb_set(v_abilities, array['steals'],
      coalesce(v_abilities -> 'steals', '[]'::jsonb) || jsonb_build_object(
        'fromPlayerId', v_opp, 'toPlayerId', auth.uid(), 'characterId', p_target_character,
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

-- ---------- 10. log_auction_interaction: cosmetic ONLY ----------
-- Flashbang / Tomato / Fat Seal / Filter. 15 s cooldown per item per
-- player, 3 uses per match, effect lives 4 s. This RPC touches ONLY the
-- interactions jsonb + version: it can never change the timer, a balance,
-- wins, history or the result (there is no UPDATE to any other column).
create or replace function public.log_auction_interaction(
  p_room text, p_kind text, p_idempotency_key text)
returns jsonb language plpgsql security definer as $$
declare
  v_state public.auction_states;
  v_res jsonb;
  v_inter jsonb;
  v_use jsonb;
  v_count int;
  v_last bigint;
  v_now bigint;
  v_active jsonb;
  v_effect jsonb;
begin
  if p_kind not in ('flashbang', 'tomato', 'fat-seal', 'filter') then
    return jsonb_build_object('ok', false, 'error', 'invalid-interaction'); end if;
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
  if coalesce((v_state.config ->> 'interactionsEnabled')::boolean, false) is not true then
    return jsonb_build_object('ok', false, 'error', 'interactions-disabled'); end if;
  v_now := (extract(epoch from now()) * 1000)::bigint;
  v_inter := coalesce(v_state.interactions, '{"uses":{},"active":[]}'::jsonb);
  v_use := v_inter -> 'uses' -> auth.uid()::text -> p_kind;
  v_count := coalesce((v_use ->> 'count')::int, 0);
  v_last := coalesce((v_use ->> 'lastAt')::bigint, 0);
  if v_count >= 3 then return jsonb_build_object('ok', false, 'error', 'usage-limit'); end if;
  if v_now - v_last < 15000 then return jsonb_build_object('ok', false, 'error', 'cooldown'); end if;
  v_effect := jsonb_build_object(
    'id', p_kind || '-' || auth.uid()::text || '-' || v_now,
    'kind', p_kind, 'fromPlayerId', auth.uid(), 'at', v_now, 'expiresAt', v_now + 4000);
  -- Prune expired effects, then append the new one.
  select coalesce(jsonb_agg(elem), '[]'::jsonb) into v_active
    from jsonb_array_elements(coalesce(v_inter -> 'active', '[]'::jsonb)) elem
    where (elem ->> 'expiresAt')::bigint > v_now;
  v_active := v_active || v_effect;
  v_inter := jsonb_set(v_inter, array['active'], v_active);
  v_inter := jsonb_set(v_inter, array['uses', auth.uid()::text, p_kind],
    jsonb_build_object('count', v_count + 1, 'lastAt', v_now));
  update public.auction_states set
    interactions = v_inter, version = v_state.version + 1, updated_at = now()
  where room_code = p_room;
  v_res := jsonb_build_object('ok', true, 'effect', v_effect, 'version', v_state.version + 1);
  insert into public.auction_bid_keys (room_code, player_id, idempotency_key, result)
    values (p_room, auth.uid(), p_idempotency_key, v_res)
  on conflict (room_code, player_id, idempotency_key) do nothing;
  return v_res;
end $$;
grant execute on function public.log_auction_interaction(text, text, text) to anon, authenticated;

-- ---------- 11. complete_auction_result: §20 with real defense/hax ----------
-- Same body as migration 0029, except the per-character score now uses
-- coalesce(defense_rating, durability) for the Defense component and
-- (abilities + hax_rating)/2 (else abilities) for the Abilities+Hax
-- component — identical to the TS mirror (src/lib/auction-result.ts).
-- NULL defense/hax (the original 83 characters) reproduces the 0029
-- scores exactly, so previously recorded results are unaffected.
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
  select score into v_score_a from team_score where side = 'A';
  select score into v_score_b from team_score where side = 'B';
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

-- ---------- 12. submit_auction_vote: one Player Voting vote per player ----------
create or replace function public.submit_auction_vote(p_battle uuid, p_choice text)
returns jsonb language plpgsql security definer as $$
declare
  v_status text; v_mode text; v_room text;
  v_is_player boolean;
begin
  if p_choice not in ('A', 'B') then return jsonb_build_object('ok', false, 'error', 'invalid-choice'); end if;
  select status, mode, room_code into v_status, v_mode, v_room
    from public.battles where id = p_battle for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'battle-not-found'); end if;
  if v_status = 'complete' or exists (select 1 from public.battle_results where battle_id = p_battle) then
    return jsonb_build_object('ok', false, 'error', 'already-complete'); end if;
  if v_mode <> 'auction' then return jsonb_build_object('ok', false, 'error', 'invalid-mode'); end if;
  if not exists (select 1 from public.auction_states where room_code = v_room and status = 'done') then
    return jsonb_build_object('ok', false, 'error', 'auction-not-done'); end if;
  select exists (
    select 1 from public.battle_teams bt
    where bt.battle_id = p_battle and auth.uid() = any(bt.player_ids)
  ) into v_is_player;
  if not v_is_player then return jsonb_build_object('ok', false, 'error', 'not-a-player'); end if;
  insert into public.auction_votes (battle_id, voter_id, choice)
    values (p_battle, auth.uid(), p_choice)
  on conflict (battle_id, voter_id) do nothing;
  if not found then return jsonb_build_object('ok', false, 'error', 'already-voted'); end if;
  return jsonb_build_object('ok', true, 'choice', p_choice);
end $$;
grant execute on function public.submit_auction_vote(uuid, text) to anon, authenticated;

-- ---------- 13. complete_auction_result_alternate: Host Judging / Player Voting ----------
-- p_method: 'host-judging' or 'player-voting' ('spectator-voting' is
-- rejected — no spectator role exists). The §20 scores are still
-- recomputed server-side (same CTE as complete_auction_result) and stored
-- as a_points/b_points; the METHOD only decides the winner:
--   host-judging: the room host's p_winner (A/B/D) is authoritative.
--   player-voting: votes in auction_votes decide — unanimous wins; a
--     split 1–1 falls back to the §20 winner; a single vote decides.
-- XP is the same +100/+25/+50, exactly once (battle_results row = token).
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
  select score into v_score_a from team_score where side = 'A';
  select score into v_score_b from team_score where side = 'B';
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

-- ---------- 14. rematch_auction: the new room inherits mode/config/practice ----------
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
      v_room.team_size, 2, v_room.timer_sec, v_room.is_public, 'lobby', null, 20,
      coalesce(v_room.auction_mode, 'classic'), coalesce(v_room.auction_config, '{}'::jsonb), coalesce(v_room.is_practice, false));
  insert into public.room_players (room_code, user_id)
    select v_code, unnest(v_players);
  update public.rooms set rematch_code = v_code where code = p_room;
  return jsonb_build_object('ok', true, 'new_code', v_code);
end $$;
grant execute on function public.rematch_auction(text) to anon, authenticated;

-- ---------- 15. get_auction_votes: read the Player Voting votes ----------
-- Members of the battle's room only (both voters are room members, so
-- both clients can see the votes and resolve the result locally before
-- calling complete_auction_result_alternate — the server still validates
-- the submitted winner against the stored votes).
create or replace function public.get_auction_votes(p_battle uuid)
returns jsonb language plpgsql security definer as $$
declare
  v_room text;
  v_votes jsonb;
begin
  select room_code into v_room from public.battles where id = p_battle;
  if not found then return jsonb_build_object('ok', false, 'error', 'battle-not-found'); end if;
  if not exists (select 1 from public.room_players where room_code = v_room and user_id = auth.uid()) then
    return jsonb_build_object('ok', false, 'error', 'not-a-member'); end if;
  select coalesce(jsonb_agg(jsonb_build_object('voter_id', voter_id, 'choice', choice)), '[]'::jsonb)
    into v_votes from public.auction_votes where battle_id = p_battle;
  return jsonb_build_object('ok', true, 'votes', v_votes);
end $$;
grant execute on function public.get_auction_votes(uuid) to anon, authenticated;
