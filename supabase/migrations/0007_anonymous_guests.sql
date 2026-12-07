-- 0007: Anonymous (guest) sign-ins — SPYDEX DRAFTX.
--
-- Two blockers for guests playing with friends across devices:
--
-- 1. handle_new_user (0003) assumed every auth.users row has an email:
--      coalesce(meta username, split_part(new.email, '@', 1))
--    Anonymous users have NULL email, so split_part(NULL) is NULL and the
--    profile INSERT violates "username NOT NULL" — the trigger errors and
--    the anonymous sign-in fails outright. Fix: fall back to a collision-safe
--    Guest- name derived from the user's UUID (8 hex chars, ~4 billion
--    space) when there is no metadata username and no email.
--
-- 2. Guests must stay off the leaderboard (levels, achievements and the
--    leaderboard are the rewards for a real account). The trigger now marks
--    anonymous profiles, so the app can exclude them server-side.

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer as $$
begin
  insert into public.profiles (id, username, avatar_color, is_admin, is_guest)
  values (
    new.id,
    coalesce(
      new.raw_user_meta_data->>'username',
      case when new.email is not null then split_part(new.email, '@', 1) end,
      'Guest-' || substr(replace(new.id::text, '-', ''), 1, 8)
    ),
    coalesce(new.raw_user_meta_data->>'avatar_color', '#8B5CF6'),
    false,
    coalesce(new.is_anonymous, false)
  )
  on conflict (id) do nothing;
  return new;
end $$;

-- Profiles created before this migration are all real accounts (anonymous
-- sign-ins were disabled), so default false is correct for them.
alter table public.profiles add column if not exists is_guest boolean not null default false;
