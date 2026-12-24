-- Undoes 20261225000000_painting.sql. The diary, the times and the notes are lost. Supabase does not let SQL delete
-- files: empty and delete the bucket "painting-diary" under Storage afterwards.
begin;
drop policy if exists "painting_diary_storage_owner_all" on storage.objects;
drop table if exists public.painting_photos, public.painting_diary, public.painting_times, public.helper_notes;
alter table if exists public.app_devices drop column if exists painting_on;
commit;
