-- SPYDEX DRAFTX — 0012: server clock for the auction countdown
-- Run AFTER 0001–0011 in the Supabase SQL editor. Idempotent: safe to re-run.
--
-- Why: the auction lot countdown is computed client-side as
-- ends_at (server time) minus Date.now() (the player's device clock). A
-- device clock a few seconds slow makes the lot look open after the server
-- has already closed it, so a bid placed "with time left" is rejected as
-- 'lot-closed'. The fix is to measure the server/client clock offset once
-- per lot and apply it to the countdown.
--
-- server_now — returns the database server's current time. The client calls
-- it, subtracts its own Date.now(), and uses that offset for the lot timer.
-- Read-only, no table access, so no RLS concern; granted to anon +
-- authenticated like the other auction RPCs.
create or replace function public.server_now()
returns timestamptz
language sql
stable
as $$
  select now();
$$;

grant execute on function public.server_now() to anon, authenticated;
