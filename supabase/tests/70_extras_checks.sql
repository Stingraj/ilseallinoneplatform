-- Certificates, quotes, reminders, shares, links, settings and exhibitions: the rules the database itself has to keep.
create or replace function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$ begin if ok is not true then raise exception 'FAILED: %', what; end if; end $$;
-- Runs a statement that has to be refused, and looks at the reason.
create or replace function pg_temp.refused(statement text, reason text, what text) returns void language plpgsql as $$
begin
  begin execute statement; exception when others then
    if sqlerrm not like '%' || reason || '%' then raise exception 'FAILED: % (%)', what, sqlerrm; end if;
    return;
  end;
  raise exception 'FAILED, not refused: %', what;
end $$;
create or replace function pg_temp.act_as(uid text) returns void language sql as $$ select set_config('request.jwt.claim.sub', uid, false), set_config('request.jwt.claims', case when uid = '' then '' else format('{"sub":"%s","aal":"aal1","role":"authenticated"}', uid) end, false); $$;
grant execute on all functions in schema pg_temp to anon, authenticated;
insert into auth.users (id, email) values ('77777777-7777-7777-7777-777777777771', 'extras@example.net'), ('77777777-7777-7777-7777-777777777772', 'stranger@example.net') on conflict do nothing;
insert into public.studio_owners (user_id) values ('77777777-7777-7777-7777-777777777771') on conflict do nothing;
insert into public.artworks (id, title, status, is_public) values ('77777777-0000-0000-0000-000000000001', 'Pond', 'Available', true), ('77777777-0000-0000-0000-000000000002', 'Heath', 'Available', true), ('77777777-0000-0000-0000-000000000003', 'Secret', 'Private', false);
select pg_temp.check((select not public from storage.buckets where id = 'documents'), 'shared files are in a private bucket');

select pg_temp.act_as('77777777-7777-7777-7777-777777777771');
set role authenticated;

-- Settings: exactly one row, and reminders are off
select pg_temp.check((select count(*) = 1 and bool_and(not payment_reminders_enabled) from public.studio_settings), 'one row of settings, reminders off');
select pg_temp.refused('insert into public.studio_settings (id) values (false)', 'check', 'a second row of settings');

-- Certificates
insert into public.artwork_certificates (artwork_id, certificate_number, verify_code, details) values ('77777777-0000-0000-0000-000000000001', 'COA-1999-001', 'abcdefghij_-0123', '{"title":"Pond"}');
select pg_temp.refused($$insert into public.artwork_certificates (certificate_number, verify_code, details) values ('COA-1999-001', 'abcdefghij_-0124', '{}')$$, 'duplicate', 'a number twice');
select pg_temp.refused($$insert into public.artwork_certificates (certificate_number, verify_code, details) values ('COA-1999-002', 'short', '{}')$$, 'check', 'a code that can be guessed');

-- Quotes and invoices keep to their own statuses
insert into public.invoices (id, invoice_number, amount, issue_date, kind, status) values ('77777777-0000-0000-0000-0000000000a1', 'Q-1999-001', 10, '1999-01-01', 'quote', 'open');
insert into public.invoices (id, invoice_number, amount, issue_date) values ('77777777-0000-0000-0000-0000000000a2', 'INV-1999-001', 10, '1999-01-01');
select pg_temp.check((select kind = 'invoice' from public.invoices where invoice_number = 'INV-1999-001'), 'an invoice unless somebody says otherwise');
select pg_temp.refused($$update public.invoices set status = 'paid' where invoice_number = 'Q-1999-001'$$, 'check', 'a quote that is paid');
select pg_temp.refused($$update public.invoices set status = 'open' where invoice_number = 'INV-1999-001'$$, 'check', 'an invoice that is open');

-- Reminders: a stage once, by hand once per hour, and after a failure by hand again
insert into public.invoice_reminders (invoice_id, stage, state) values ('77777777-0000-0000-0000-0000000000a2', 1, 'failed');
select pg_temp.refused($$insert into public.invoice_reminders (invoice_id, stage) values ('77777777-0000-0000-0000-0000000000a2', 1)$$, 'duplicate', 'the same stage twice');
insert into public.invoice_reminders (invoice_id, state) values ('77777777-0000-0000-0000-0000000000a2', 'failed');
insert into public.invoice_reminders (invoice_id) values ('77777777-0000-0000-0000-0000000000a2');
select pg_temp.refused($$insert into public.invoice_reminders (invoice_id) values ('77777777-0000-0000-0000-0000000000a2')$$, 'duplicate', 'two by hand in one hour');

-- Shares: a file belongs to the folder of its own share, and is a file or an artwork
insert into public.file_shares (id, title, token_hash) values ('77777777-0000-0000-0000-0000000000b1', 'Press', 'hash-1'), ('77777777-0000-0000-0000-0000000000b2', 'Other', 'hash-2');
insert into public.file_share_items (share_id, storage_path, file_name) values ('77777777-0000-0000-0000-0000000000b1', 'shares/77777777-0000-0000-0000-0000000000b1/0-a.pdf', 'a.pdf');
insert into public.file_share_items (share_id, artwork_id, file_name) values ('77777777-0000-0000-0000-0000000000b1', '77777777-0000-0000-0000-000000000001', 'Pond.jpg');
select pg_temp.refused($$insert into public.file_share_items (share_id, storage_path, file_name) values ('77777777-0000-0000-0000-0000000000b1', 'shares/77777777-0000-0000-0000-0000000000b2/0-a.pdf', 'a.pdf')$$, 'check', 'a file of another share');
select pg_temp.refused($$insert into public.file_share_items (share_id, storage_path, file_name) values ('77777777-0000-0000-0000-0000000000b1', 'contracts/secret.pdf', 'a.pdf')$$, 'check', 'a file from elsewhere');
select pg_temp.refused($$insert into public.file_share_items (share_id, file_name) values ('77777777-0000-0000-0000-0000000000b1', 'a.pdf')$$, 'check', 'nothing behind the name');

-- Links
insert into public.website_links (label, url, is_visible) values ('Shop', 'https://shop.example.com/', true), ('Not yet', 'https://later.example.com/', false);
select pg_temp.refused($$insert into public.website_links (label, url) values ('Trick', 'javascript:alert(1)')$$, 'check', 'a link that runs a script');

-- Exhibitions: order, an address, unknown works, and somebody else's newer version
do $$
declare show uuid; seen timestamptz; works uuid[] := array['77777777-0000-0000-0000-000000000003', '77777777-0000-0000-0000-000000000002', '77777777-0000-0000-0000-000000000001', '77777777-0000-0000-0000-000000000002']::uuid[];
begin
  show := public.save_exhibition(null, null, '{"title":" Spring ","slug":"spring","is_published":true,"start_date":"2026-01-01"}', works);
  perform pg_temp.check((select title = 'Spring' and slug = 'spring-' || left(id::text, 6) and is_published from public.exhibitions where id = show), 'saved, with an address');
  perform pg_temp.check((select array_agg(artwork_id order by position) from public.exhibition_artworks where exhibition_id = show) = works[1:3], 'the works in order, each once');
  select updated_at into seen from public.exhibitions where id = show;
  perform public.save_exhibition(show, seen, '{"title":"Summer","slug":"summer","is_published":true}', works[2:3]);
  perform pg_temp.check((select title = 'Summer' and slug like 'spring-%' and start_date is null from public.exhibitions where id = show), 'the address stays');
  perform pg_temp.refused(format('select public.save_exhibition(%L, %L, ''{"title":"Autumn"}'', ''{}'')', show, seen), 'stale_edit', 'overwriting a newer version');
  perform pg_temp.refused(format('select public.save_exhibition(%L, null, ''{"title":"Autumn"}'', array[%L]::uuid[])', show, gen_random_uuid()), 'unknown_artwork', 'a work that does not exist');
  perform pg_temp.refused('select public.save_exhibition(null, null, ''{"title":"  "}'', ''{}'')', 'title_required', 'no title');
  perform pg_temp.refused('select public.save_exhibition(null, null, ''{"title":"x","start_date":"2026-02-01","end_date":"2026-01-01"}'', ''{}'')', 'end_before_start', 'closing before opening');
  perform pg_temp.check((select count(*) = 2 from public.exhibition_artworks where exhibition_id = show), 'a refused save changes nothing');
end $$;
reset role;

-- No visitor and no account may write through a view: that would get past the rules of the table behind it
do $$
declare broken text;
begin
  select string_agg(c.relname || ' (' || who || ', ' || what || ')', ', ') into broken
  from pg_class c, unnest(array['anon', 'authenticated']) who, unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) what
  where c.relnamespace = 'public'::regnamespace and c.relkind = 'v' and has_table_privilege(who, c.oid, what);
  perform pg_temp.check(broken is null, 'views that can be written to: ' || coalesce(broken, ''));
end $$;

-- Everybody else ----------------------------------------------------------------------------------------------------
select pg_temp.act_as('77777777-7777-7777-7777-777777777772');
do $$
declare who text; name text; n int;
begin
  foreach who in array array['anon', 'authenticated'] loop
    execute format('set local role %I', who);
    foreach name in array array['studio_settings', 'artwork_certificates', 'invoice_reminders', 'file_shares', 'file_share_items', 'file_share_downloads', 'website_links'] loop
      begin
        execute format('select count(*) from public.%I', name) into n;
        if n > 0 then raise exception 'FAILED: % reads %', who, name; end if;
        execute format('with gone as (delete from public.%I returning 1) select count(*) from gone', name) into n;
        if n > 0 then raise exception 'FAILED: % deletes from %', who, name; end if;
      exception when insufficient_privilege then null; end;
    end loop;
    begin perform public.save_exhibition(null, null, '{"title":"x"}', '{}'); raise exception 'FAILED: % saves an exhibition', who;
    exception when insufficient_privilege then null; when raise_exception then if sqlerrm <> 'not_owner' then raise; end if; end;
    perform pg_temp.check((select array_agg(label) from public.website_links_public) = array['Shop'], who || ' sees the visible links');
    begin update public.website_links_public set url = 'https://bad.example.com/'; raise exception 'FAILED: % changes the links', who; exception when insufficient_privilege then null; end;
    begin delete from public.website_artworks where title = 'Pond'; raise exception 'FAILED: % deletes a work', who; exception when insufficient_privilege then null; end;
    perform pg_temp.check((select array_agg(title order by position) from public.website_exhibition_artworks where exhibition_id = (select id from public.website_exhibitions where title = 'Summer')) = array['Heath', 'Pond'], who || ' sees the public works in order');
    reset role;
  end loop;
end $$;

delete from public.exhibitions where title = 'Summer';
delete from public.invoices where invoice_number in ('Q-1999-001', 'INV-1999-001');
delete from public.file_shares; delete from public.website_links; delete from public.artwork_certificates;
select pg_temp.check((select count(*) from public.file_share_items) + (select count(*) from public.invoice_reminders) = 0, 'items and reminders go with what they belong to');
delete from public.artworks where id::text like '77777777-%';
delete from public.studio_owners where user_id = '77777777-7777-7777-7777-777777777771';
delete from auth.users where id::text like '77777777-7777-%';
select pg_temp.act_as('');
select 'extras checks passed' as result;
