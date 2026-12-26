#!/usr/bin/env python3
"""Builds supabase/setup/database-setup.sql: every migration of the studio in one file for the SQL editor.

Run it from the root of the project after changing or adding a migration.
"""
import re

NAMES = [
    '20261025000000_studio_owner_security', '20261025000100_studio_additive_schema',
    '20261223000000_marketing_tables', '20261223000100_marketing_functions', '20261223000200_marketing_security',
    '20261223000400_two_step_sign_in', '20261224000000_phone_app', '20261225000000_painting', '20261226000000_studio_extras',
]
HEAD = r"""-- Artist Studio: complete database setup in one file. Built from supabase/migrations by scripts/build-database-setup.py.
-- 1. Paste the whole file into an empty query in Supabase > SQL Editor of the website's project. Select nothing, press Run.
-- 2. Only if it answers that there are several accounts: put the owner's email address on the marked line, run it again.
-- It worked only if the result says SETUP COMPLETE.
-- It runs completely or not at all. No artwork, contact or sale is changed. A copy of every existing table is kept
-- in the schema studio_backup first. Not included: 20261223000300_private_artist_profile.sql (see DEPLOYMENT.md).

begin;

create temporary table studio_setup (owner_email text) on commit drop;
insert into studio_setup values ('PUT-YOUR-EMAIL-HERE');  -- <<< only if there are several accounts

do $setup$
declare t record;
begin
  -- One account only: that is the owner.
  if (select count(*) from auth.users where email is not null) = 1 then
    update studio_setup set owner_email = (select u.email from auth.users u where u.email is not null)
    where owner_email = 'PUT-YOUR' || '-EMAIL-HERE';
  end if;
  if not exists (select 1 from auth.users u, studio_setup s where lower(u.email) = lower(trim(s.owner_email))) then
    raise exception 'Nothing was changed. Put the email address of the owner on the marked line at the top. Accounts in this project: %',
      coalesce((select string_agg(email, ', ') from (select email from auth.users where email is not null order by created_at limit 20) a), 'none yet, create one under Authentication > Users');
  end if;
  if to_regclass('public.studio_owners') is not null or to_regclass('public.mk_workspaces') is not null then
    if to_regclass('public.painting_diary') is not null and to_regclass('public.studio_settings') is null then
      raise exception 'Nothing was changed. This database already has the setup of 25 December. Run supabase/migrations/20261226000000_studio_extras.sql instead: it adds what is new.';
    end if;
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

select 'SETUP COMPLETE' as result,
       (select string_agg(u.email, ', ') from public.studio_owners o join auth.users u on u.id = o.user_id) as owner,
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
