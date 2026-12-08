-- SPYDEX DRAFTX — 0010: OAuth display names (Google full name)
-- Run AFTER 0001–0009 in the Supabase SQL editor. Idempotent: safe to re-run.
--
-- Google (and Apple) sign-ins put the person's name in raw_user_meta_data
-- as `full_name` / `name` — but handle_new_user only looked at `username`,
-- so OAuth users got their email prefix as their display name
-- ("sumitsaroj8017598500" instead of "SUMIT SAROJ"). Fix the trigger to
-- prefer full_name, then name, and backfill existing OAuth profiles whose
-- username is still just their email prefix.

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer as $$
begin
  insert into public.profiles (id, username, avatar_color, is_admin, is_guest)
  values (
    new.id,
    coalesce(
      new.raw_user_meta_data->>'username',
      new.raw_user_meta_data->>'full_name',
      new.raw_user_meta_data->>'name',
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

-- Backfill: any profile whose username is still exactly its email prefix
-- and whose auth user carries a full_name gets the real name instead.
update public.profiles p
set username = u.raw_user_meta_data->>'full_name'
from auth.users u
where p.id = u.id
  and u.raw_user_meta_data->>'full_name' is not null
  and u.email is not null
  and p.username = split_part(u.email, '@', 1);
