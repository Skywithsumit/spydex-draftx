-- SPYDEX DRAFTX — Migration 0004 (Realtime publication)
-- Run AFTER migrations 0001–0003 in the Supabase SQL editor.
-- Bug found by the live two-user multiplayer test on 2026-12-07:
-- the supabase_realtime publication contained NO tables (verified:
-- select from pg_publication_tables where pubname = 'supabase_realtime'
-- returned 0 rows), so postgres_changes events never reached a second
-- client even though channels subscribed and presence worked. The app's
-- polling fallback was the only thing keeping room pages in sync.
-- This adds the seven tables the app subscribes to (see src/lib/realtime.ts)
-- to the publication. Additive only: no table, row, policy or other
-- setting is changed. Idempotent: re-running is safe (tables already in
-- the publication are skipped by the IF NOT EXISTS form below — note
-- ALTER PUBLICATION ... ADD TABLE does not accept IF NOT EXISTS on
-- older syntax, so this file uses a DO block that adds only missing tables).
do $$
declare
  t text;
begin
  for t in select unnest(array[
    'public.rooms',
    'public.room_players',
    'public.draft_picks',
    'public.battles',
    'public.battle_results',
    'public.battle_rounds',
    'public.votes'
  ]) loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = split_part(t, '.', 1)
        and tablename = split_part(t, '.', 2)
    ) then
      execute format('alter publication supabase_realtime add table %s', t);
    end if;
  end loop;
end $$;

-- Verify with:
-- select schemaname, tablename from pg_publication_tables
-- where pubname = 'supabase_realtime' order by schemaname, tablename;
-- expect 7 rows (the tables above).
