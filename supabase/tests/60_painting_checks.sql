-- Painting: the owner can do everything, everybody else nothing, and the pictures are private.
create or replace function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$ begin if ok is not true then raise exception 'FAILED: %', what; end if; end $$;
insert into auth.users (id, email) values ('66666666-6666-6666-6666-666666666666', 'painter@example.net'), ('66666666-6666-6666-6666-666666666667', 'other@example.net') on conflict do nothing;
insert into public.studio_owners (user_id) values ('66666666-6666-6666-6666-666666666666') on conflict do nothing;
select pg_temp.check((select not public from storage.buckets where id = 'painting-diary'), 'the bucket is private');

select set_config('request.jwt.claim.sub', '66666666-6666-6666-6666-666666666666', false), set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666","aal":"aal1","role":"authenticated"}', false);
set role authenticated;
insert into public.painting_diary (id, title, started_on) values ('66666666-0000-0000-0000-000000000001', 'Harbour', '2026-12-24');
insert into public.painting_photos (id, diary_id, taken_on) values ('66666666-0000-0000-0000-000000000002', '66666666-0000-0000-0000-000000000001', '2026-12-24');
insert into public.painting_times (is_on, days, at) values (true, '{1,3}', '10:00');
insert into public.helper_notes (id, text) values ('66666666-0000-0000-0000-000000000003', 'Well done');
insert into storage.objects (bucket_id, name) values ('painting-diary', '66666666-0000-0000-0000-000000000001/66666666-0000-0000-0000-000000000002.jpg');
select pg_temp.check((select days from public.painting_diary) = 30, 'thirty days unless somebody says otherwise');
do $$ begin
  begin insert into public.painting_times (id) values ('second'); perform pg_temp.check(false, 'two sets of times'); exception when check_violation then null; end;
  begin update public.painting_times set days = '{7}'; perform pg_temp.check(false, 'an eighth day'); exception when check_violation then null; end;
end $$;
reset role;

select set_config('request.jwt.claim.sub', '66666666-6666-6666-6666-666666666667', false), set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666667","aal":"aal1","role":"authenticated"}', false);
do $$
declare who text; name text; n int;
begin
  foreach who in array array['anon', 'authenticated'] loop
    execute format('set local role %I', who);
    foreach name in array array['painting_diary', 'painting_photos', 'painting_times', 'helper_notes'] loop
      begin
        execute format('select count(*) from public.%I', name) into n;
        if n > 0 then raise exception 'FAILED: % reads %', who, name; end if;
        execute format('with gone as (delete from public.%I returning 1) select count(*) from gone', name) into n;
        if n > 0 then raise exception 'FAILED: % deletes from %', who, name; end if;
      exception when insufficient_privilege then null; end;
    end loop;
    begin insert into public.helper_notes (text) values ('x'); raise exception 'FAILED: % writes a note', who; exception when insufficient_privilege then null; end;
    select count(*) into n from storage.objects where bucket_id = 'painting-diary';
    if n > 0 then raise exception 'FAILED: % sees the pictures', who; end if;
    reset role;
  end loop;
end $$;

delete from public.painting_diary where id = '66666666-0000-0000-0000-000000000001';
select pg_temp.check((select count(*) from public.painting_photos) = 0, 'the photos go with the painting');
delete from storage.objects where bucket_id = 'painting-diary';
delete from public.painting_times; delete from public.helper_notes;
delete from public.studio_owners where user_id = '66666666-6666-6666-6666-666666666666';
delete from auth.users where id in ('66666666-6666-6666-6666-666666666666', '66666666-6666-6666-6666-666666666667');
select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false);
select 'painting checks passed' as result;
