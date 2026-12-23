-- Until now anyone could read the whole artist profile, private email, phone number and studio address included.
-- The public website reads the view website_artist_profile, which leaves those out, so the tables can be closed.
-- Apply this when the old portfolio site, which reads the table directly, is no longer in use.
-- Rollback: supabase/rollback/20261223000300_private_artist_profile.down.sql

begin;

drop policy if exists "artist_profile_public_read" on public.artist_profile;
drop policy if exists "artist_profile_select" on public.artist_profile;
revoke all on public.artist_profile from anon;

-- the older table of the same kind, with the same private columns
drop policy if exists "artist_profiles_select" on public.artist_profiles;
drop policy if exists "artist_profiles_owner_read" on public.artist_profiles;
create policy "artist_profiles_owner_read" on public.artist_profiles for select to authenticated using (public.is_studio_owner());
revoke all on public.artist_profiles from anon;

commit;
