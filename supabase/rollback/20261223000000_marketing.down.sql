-- Removes everything the three marketing migrations created. All marketing data is lost; the studio's own tables
-- (contacts, artworks, sales…) are untouched. Files in the marketing-assets bucket must be emptied in the dashboard first.
begin;
drop trigger if exists mk_contacts_from_studio on public.contacts;
drop policy if exists "marketing_assets_insert" on storage.objects;
drop policy if exists "marketing_assets_delete" on storage.objects;
delete from storage.buckets where id = 'marketing-assets' and not exists (select 1 from storage.objects where bucket_id = 'marketing-assets');
do $$
declare r record;
begin
  for r in select tablename from pg_tables where schemaname = 'public' and tablename like 'mk\_%' loop execute format('drop table if exists public.%I cascade', r.tablename); end loop;
  for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'mk\_%' loop execute format('drop function if exists %s cascade', r.sig); end loop;
end;
$$;
commit;
