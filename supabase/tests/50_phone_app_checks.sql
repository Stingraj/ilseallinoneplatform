-- The phone app: a phone's address for notifications is only for the server, and a reply belongs to its message.
create or replace function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$ begin if ok is not true then raise exception 'FAILED: %', what; end if; end $$;
insert into auth.users (id, email) values ('55555555-5555-5555-5555-555555555555', 'phone@example.net') on conflict do nothing;
delete from public.app_devices;

set role service_role;
insert into public.app_devices (user_id, endpoint, keys, timezone) values ('55555555-5555-5555-5555-555555555555', 'https://web.push.apple.com/one', '{}', 'Europe/London');
do $$ begin
  begin insert into public.app_devices (user_id, endpoint, keys) values ('55555555-5555-5555-5555-555555555555', 'https://web.push.apple.com/one', '{}'); perform pg_temp.check(false, 'one phone twice'); exception when unique_violation then null; end;
end $$;
reset role;

-- Not even the owner of the studio reads it from a browser
insert into public.studio_owners (user_id) values ('55555555-5555-5555-5555-555555555555') on conflict do nothing;
select set_config('request.jwt.claim.sub', '55555555-5555-5555-5555-555555555555', false), set_config('request.jwt.claims', '{"sub":"55555555-5555-5555-5555-555555555555","aal":"aal1","role":"authenticated"}', false);
do $$
declare who text; what text;
begin
  foreach who in array array['anon', 'authenticated'] loop
    execute format('set local role %I', who);
    foreach what in array array['select 1 from public.app_devices', 'delete from public.app_devices', 'update public.app_devices set timezone = ''UTC''', 'insert into public.app_devices (user_id, endpoint, keys) values (auth.uid(), ''https://web.push.apple.com/two'', ''{}'')'] loop
      begin execute what; raise exception 'FAILED: % could run: %', who, what; exception when insufficient_privilege then null; end;
    end loop;
    reset role;
  end loop;
end $$;

-- A message that is deleted leaves the note with the person
insert into public.contacts (id, name, email) values ('55555555-0000-0000-0000-000000000001', 'Nora', 'nora@example.net');
insert into public.enquiries (id, name, email, message, contact_id) values ('55555555-0000-0000-0000-000000000002', 'Nora', 'nora@example.net', 'Is it still free?', '55555555-0000-0000-0000-000000000001');
insert into public.contact_interactions (contact_id, enquiry_id, kind, summary) values ('55555555-0000-0000-0000-000000000001', '55555555-0000-0000-0000-000000000002', 'email', 'Yes');
set role authenticated;
select pg_temp.check((select count(*) from public.contact_interactions where enquiry_id = '55555555-0000-0000-0000-000000000002') = 1, 'the owner reads the reply with its message');
reset role;
set role anon;
do $$ declare n int; begin select count(*) into n from public.contact_interactions; perform pg_temp.check(n = 0, 'a visitor reads replies'); exception when insufficient_privilege then null; end $$;
reset role;
delete from public.enquiries where id = '55555555-0000-0000-0000-000000000002';
select pg_temp.check((select count(*) from public.contact_interactions where summary = 'Yes' and enquiry_id is null) = 1, 'the note stays');

-- Somebody whose account is deleted takes their phones along
delete from public.contacts where id = '55555555-0000-0000-0000-000000000001';
delete from public.studio_owners where user_id = '55555555-5555-5555-5555-555555555555';
delete from auth.users where id = '55555555-5555-5555-5555-555555555555';
select pg_temp.check((select count(*) from public.app_devices) = 0, 'the phones of a deleted account are gone');
select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false);
select 'phone app checks passed' as result;
