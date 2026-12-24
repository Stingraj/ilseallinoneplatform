#!/usr/bin/env python3
"""Builds supabase/setup/database-setup.sql: every migration of the studio in one file for the SQL editor.

Run it from the root of the project after changing or adding a migration.
"""
import re

NAMES = [
    '20261025000000_studio_owner_security', '20261025000100_studio_additive_schema',
    '20261223000000_marketing_tables', '20261223000100_marketing_functions', '20261223000200_marketing_security',
    '20261223000400_two_step_sign_in', '20261224000000_phone_app', '20261225000000_painting',
]
HEAD = r"""-- Artist Studio: complete database setup in one file. Built from supabase/migrations by scripts/build-database-setup.py.
-- 1. Put the email address you sign in to the studio with on the marked line below.
-- 2. Paste the whole file into Supabase > SQL Editor of the website's project and press Run.
-- It runs completely or not at all. No artwork, contact or sale is changed. A copy of every existing table is kept
-- in the schema studio_backup first. Not included: 20261223000300_private_artist_profile.sql (see DEPLOYMENT.md).

begin;

create temporary table studio_setup (owner_email text) on commit drop;
insert into studio_setup values ('PUT-YOUR-EMAIL-HERE');  -- <<< the owner's email

do $setup$
declare t record;
begin
  if not exists (select 1 from auth.users u, studio_setup s where lower(u.email) = lower(trim(s.owner_email))) then
    raise exception 'Nothing was changed. No account in this project has that email address. Check the marked line at the top.';
  end if;
  if to_regclass('public.studio_owners') is not null or to_regclass('public.mk_workspaces') is not null then
    raise exception 'Nothing was changed. Part of the studio setup is already in this database.';
  end if;
  execute 'create schema studio_backup';
  execute 'revoke all on schema studio_backup from public';
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('create table studio_backup.%I as table public.%I', t.tablename, t.tablename);
  end loop;
end $setup$;
"""
OWNER = r"""
insert into public.studio_owners (user_id)
select u.id from auth.users u, studio_setup s where lower(u.email) = lower(trim(s.owner_email));
"""
TAIL = r"""
notify pgrst, 'reload schema';
commit;

select (select count(*) from public.studio_owners) as owners,
       (select count(*) from pg_tables where schemaname = 'public' and tablename like 'mk\_%') as marketing_tables,
       (select count(*) from public.artworks) as artworks,
       (select count(*) from pg_tables where schemaname = 'studio_backup') as tables_backed_up;
"""

parts = [HEAD]
for name in NAMES:
    sql = open(f'supabase/migrations/{name}.sql').read()
    sql, begins = re.subn(r'^begin;[ \t]*$', '', sql, flags=re.M)
    sql, commits = re.subn(r'^commit;[ \t]*$', '', sql, flags=re.M)
    assert (begins, commits) == (1, 1), name  # one transaction for the whole file
    parts.append(f"\n-- ==== {name} ====\n{sql.strip()}\n")
    if 'owner_security' in name:
        parts.append(OWNER)
parts.append(TAIL)
open('supabase/setup/database-setup.sql', 'w').write(''.join(parts))
