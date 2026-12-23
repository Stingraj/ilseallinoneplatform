-- Makes the artist profile, private contact details included, readable by everyone again.
begin;
grant select on public.artist_profile, public.artist_profiles to anon;
drop policy if exists "artist_profile_public_read" on public.artist_profile;
create policy "artist_profile_public_read" on public.artist_profile for select to anon, authenticated using (true);
drop policy if exists "artist_profiles_owner_read" on public.artist_profiles;
drop policy if exists "artist_profiles_select" on public.artist_profiles;
create policy "artist_profiles_select" on public.artist_profiles for select to public using (true);
commit;
