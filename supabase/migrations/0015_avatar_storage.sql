-- SPYDEX DRAFTX — 0015: profile photo Storage bucket
-- Run AFTER 0001–0014 in the Supabase SQL editor. Idempotent: safe to re-run.
-- LOCAL FILE ONLY until approved — do NOT run against live Supabase yet.
--
-- `avatars` bucket: public, 2 MB limit, image types only. Files live at
-- <userId>/avatar.jpg (one photo per user, upserted by the client — see
-- src/lib/avatar.ts, which uploads via XHR to the Storage REST endpoint
-- with real progress events, then writes profiles.avatar_url).
-- The profiles.avatar_url column already exists (migration 0001) — this
-- migration only adds the bucket + its RLS policies.
-- Policies: anyone may READ a photo (public bucket); only an authenticated
-- user may INSERT / UPDATE / DELETE objects whose first path segment is
-- their own auth.uid() — so nobody can overwrite anyone else's photo.
-- NOTE: pg-mem (scripts/validate-migrations.ts) has no `storage` schema,
-- so these statements are reported as known pg-mem limitations, not real
-- failures. A live Supabase run is still required to verify them.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do nothing;

drop policy if exists "avatars public read" on storage.objects;
create policy "avatars public read" on storage.objects
  for select using (bucket_id = 'avatars');

drop policy if exists "avatars owner insert" on storage.objects;
create policy "avatars owner insert" on storage.objects
  for insert with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "avatars owner update" on storage.objects;
create policy "avatars owner update" on storage.objects
  for update using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "avatars owner delete" on storage.objects;
create policy "avatars owner delete" on storage.objects
  for delete using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
