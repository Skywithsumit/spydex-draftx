-- SPYDEX DRAFTX — 0016: Solo Role Draft XP
-- Run AFTER 0001–0015 in the Supabase SQL editor. Idempotent: safe to re-run.
-- LOCAL FILE ONLY until approved — do NOT run against live Supabase yet.
--
-- SOLO ROLE DRAFT XP RULE (same rule as src/lib/role-draft.ts):
--   completing a Solo Role Draft = +25 XP (either goal);
--   Beat the Boss goal AND winning the boss battle = +50 extra (+75 total);
--   High-score goal = +25 flat. One award per draft, idempotent by draft id.
--
-- 1. role_draft_attempts: one row per player per draft. PRIMARY KEY
--    (user_id, draft_id) is the one-try lock — the draft id is
--    client-generated at draft start (e.g. `rd-<uuid>`).
-- 2. award_role_draft_xp (SECURITY DEFINER): the ONLY write path. It
--    inserts the attempt ON CONFLICT DO NOTHING and, only if the row was
--    newly inserted, adds p_xp to player_statistics (insert-or-update, the
--    same pattern complete_battle uses — solo drafts are NOT battles, so
--    battles/wins/losses are untouched). Guests are rejected
--    ('guest-mode'): anonymous guest profiles earn no saved XP and never
--    appear on the leaderboard — same as every other mode. A repeat call
--    for the same draft id returns ok + already_awarded, and adds no XP.
-- NOTE: pg-mem (scripts/validate-migrations.ts) does not execute PL/pgSQL
-- SECURITY DEFINER function bodies, so this RPC is reported as a known
-- pg-mem limitation, not a real failure. A live Supabase run is still
-- required to verify it.

-- ---------- 1. attempts table ----------
create table if not exists public.role_draft_attempts (
  draft_id text not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  xp int not null check (xp >= 0),
  won boolean not null default false,
  score numeric(6,1) not null,
  created_at timestamptz not null default now(),
  primary key (user_id, draft_id)
);
alter table public.role_draft_attempts enable row level security;
-- A player reads only their own attempts. No direct insert/update/delete:
-- the award_role_draft_xp RPC below is the only write path.
drop policy if exists "read own role draft attempts" on public.role_draft_attempts;
create policy "read own role draft attempts" on public.role_draft_attempts for select using (auth.uid() = user_id);
grant select on public.role_draft_attempts to anon, authenticated;

-- ---------- 2. award_role_draft_xp ----------
create or replace function public.award_role_draft_xp(
  p_draft_id text, p_xp int, p_won boolean, p_score numeric
)
returns jsonb language plpgsql security definer as $$
declare
  v_inserted boolean;
  v_is_guest boolean;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'not-logged-in'); end if;
  -- Guests earn no saved XP — same rule as every other mode.
  select coalesce(is_guest, false) into v_is_guest from public.profiles where id = auth.uid();
  if v_is_guest then return jsonb_build_object('ok', false, 'error', 'guest-mode'); end if;
  if p_draft_id is null or char_length(p_draft_id) = 0 then return jsonb_build_object('ok', false, 'error', 'invalid-draft-id'); end if;
  if p_xp is null or p_xp < 0 or p_xp > 75 then return jsonb_build_object('ok', false, 'error', 'invalid-xp'); end if;
  if p_score is null or p_score < 0 then return jsonb_build_object('ok', false, 'error', 'invalid-score'); end if;
  -- One award per draft: the PK is the backstop, ON CONFLICT DO NOTHING
  -- is the fast path. Only a newly inserted row pays XP.
  insert into public.role_draft_attempts (draft_id, user_id, xp, won, score)
    values (p_draft_id, auth.uid(), p_xp, p_won, p_score)
    on conflict (user_id, draft_id) do nothing
    returning true into v_inserted;
  if v_inserted is not true then
    return jsonb_build_object('ok', true, 'already_awarded', true);
  end if;
  insert into public.player_statistics (user_id, xp)
    values (auth.uid(), p_xp)
    on conflict (user_id) do update set xp = player_statistics.xp + p_xp, updated_at = now();
  return jsonb_build_object('ok', true, 'already_awarded', false);
end $$;
grant execute on function public.award_role_draft_xp(text, int, boolean, numeric) to anon, authenticated;
