-- A password alone must open nothing for someone who uses two-step sign-in, whichever way they come in.
\set ON_ERROR_STOP on
reset role;
select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false);
create or replace function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$ begin if ok is not true then raise exception 'FAILED: %', what; end if; end $$;
create or replace function pg_temp.act_as(uid text, aal text) returns void language sql as $$ select set_config('request.jwt.claim.sub', uid, false), set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', aal)::text, false); $$;
/* How many rows of every table with row-level security this session can see, leaving out what every visitor may see. */
create or replace function pg_temp.visible() returns table (name text, rows bigint) language plpgsql as $$
declare r record;
begin
  for r in select c.oid::regclass::text as t from pg_class c where c.relkind = 'r' and c.relrowsecurity and c.relnamespace in ('public'::regnamespace, 'storage'::regnamespace) loop
    begin
      execute format('select %L::text, count(*) from %s', r.t, r.t) into name, rows;
      if rows > 0 then return next; end if;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;
grant execute on all functions in schema pg_temp to anon, authenticated;

create temp table t2 (ws uuid, contact uuid); grant all on t2 to authenticated;
insert into t2 (ws) values (public.mk_create_workspace('Two steps', 'two-steps', '11111111-1111-1111-1111-111111111111', 'owner@example.com', 'studio'));
with c as (insert into public.mk_contacts (workspace_id, email, status) select ws, 'two-step@example.net', 'subscribed' from t2 returning id) update t2 set contact = (select id from c);
insert into public.contacts (name, email) values ('Private collector', 'private@example.net');

-- Not turned on, or only started: nothing changes
set role authenticated;
select pg_temp.act_as('11111111-1111-1111-1111-111111111111', 'aal1');
select pg_temp.check(public.is_studio_owner() and (select public.mk_can(ws, 'owner') from t2), 'without two-step sign-in, a password is enough');
reset role;
insert into auth.mfa_factors (user_id, status) values ('11111111-1111-1111-1111-111111111111', 'unverified');
set role authenticated;
select pg_temp.check(public.is_studio_owner(), 'an authenticator that was never confirmed locks nobody out');

-- Turned on, and only the password given
reset role;
update auth.mfa_factors set status = 'verified' where user_id = '11111111-1111-1111-1111-111111111111';
select set_config('request.jwt.claims', '', false), set_config('request.jwt.claim.sub', '', false);
set role anon;
create temp table seen_by_anyone as select * from pg_temp.visible();
reset role; grant select on seen_by_anyone to authenticated;
set role authenticated;
select pg_temp.act_as('11111111-1111-1111-1111-111111111111', 'aal1');
select pg_temp.check(not public.is_studio_owner(), 'half a sign-in is not the studio owner');
select pg_temp.check((select public.mk_role(ws) is null and not public.mk_can(ws, 'viewer') from t2), 'half a sign-in has no role in the workspace');
do $$
declare extra text;
begin
  select string_agg(v.name || ' (' || v.rows || ')', ', ') into extra from pg_temp.visible() v left join seen_by_anyone a on a.name = v.name
  where v.rows > coalesce(a.rows, 0) and v.name not in ('studio_owners', 'mk_plans');
  perform pg_temp.check(extra is null, 'half a sign-in sees more than a visitor does: ' || coalesce(extra, ''));
end $$;
do $$ declare n int; begin
  update public.mk_contacts set first_name = 'Taken' where id = (select contact from t2); get diagnostics n = row_count;
  perform pg_temp.check(n = 0, 'half a sign-in changes no contact');
  begin perform public.mk_erase((select contact from t2)); perform pg_temp.check(false, 'half a sign-in erased a contact'); exception when insufficient_privilege then null; end;
  begin insert into public.contacts (name) values ('Taken'); perform pg_temp.check(false, 'half a sign-in added a collector'); exception when insufficient_privilege then null; end;
end $$;

-- The code was given
select pg_temp.act_as('11111111-1111-1111-1111-111111111111', 'aal2');
select pg_temp.check(public.is_studio_owner() and (select public.mk_can(ws, 'owner') and public.mk_role(ws) = 'owner' from t2), 'the code opens everything again');
select pg_temp.check((select count(*) from public.mk_contacts where id = (select contact from t2)) = 1, 'the contact is visible again');

-- Two steps make nobody a member of anything
select pg_temp.act_as('44444444-4444-4444-4444-444444444444', 'aal2');
select pg_temp.check(not public.is_studio_owner() and (select public.mk_role(ws) is null from t2), 'a stranger with a code is still a stranger');

-- Recovery codes: for the server only
do $$ begin
  begin perform 1 from public.recovery_codes; perform pg_temp.check(false, 'a session read the recovery codes'); exception when insufficient_privilege then null; end;
end $$;
set role anon;
do $$ begin
  begin perform 1 from public.recovery_codes; perform pg_temp.check(false, 'a visitor read the recovery codes'); exception when insufficient_privilege then null; end;
end $$;
reset role;
delete from auth.mfa_factors; delete from public.contacts where email = 'private@example.net';
select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false);
select 'two-step sign-in checks passed' as result;
