-- One check for each finding of the security review that the database itself has to prevent.
\set ON_ERROR_STOP on
reset role;
select set_config('request.jwt.claim.sub', '', false);
create or replace function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$ begin if ok is not true then raise exception 'FAILED: %', what; end if; end $$;
create or replace function pg_temp.act_as(uid text) returns void language sql as $$ select set_config('request.jwt.claim.sub', uid, false); $$;
grant execute on all functions in schema pg_temp to anon, authenticated;
insert into auth.users (id, email) values ('55555555-5555-5555-5555-555555555555', 'editor@example.com') on conflict do nothing;
create temp table t (k text primary key, id uuid); grant all on t to authenticated;
insert into t values ('studio', public.mk_create_workspace('Ilse Studio', 'ilse-studio', '11111111-1111-1111-1111-111111111111', 'owner@example.com', 'studio', true));
insert into t values ('free', public.mk_create_workspace('Free', 'free-one', '55555555-5555-5555-5555-555555555555', 'editor@example.com'));
insert into t values ('other', public.mk_create_workspace('Other', 'other-one', '44444444-4444-4444-4444-444444444444', 'rival@example.com'));
update public.mk_workspaces set postal_address = 'Street 1' where id in (select id from t);

-- Sending limits: what is already queued counts, and the plan is checked again when messages leave ----------------------
do $$
declare w uuid := (select id from t where k = 'free'); cap bigint; a uuid; b uuid; r jsonb; n int;
begin
  select monthly_emails into cap from public.mk_plans where id = 'free';
  insert into public.mk_contacts (workspace_id, email, status) select w, 'c' || g || '@example.net', 'subscribed' from generate_series(1, 200) g;
  insert into public.mk_usage (workspace_id, month, metric, amount) values (w, date_trunc('month', now())::date, 'email', cap - 250) on conflict (workspace_id, month, metric) do update set amount = excluded.amount;
  insert into public.mk_campaigns (workspace_id, subject, audience) values (w, 'A', '{"all":true}') returning id into a;
  insert into public.mk_campaigns (workspace_id, subject, audience) values (w, 'B', '{"all":true}') returning id into b;
  r := public.mk_enqueue_campaign(a);
  perform pg_temp.check((r ->> 'queued')::int = 200, 'the first campaign fits: ' || r::text);
  r := public.mk_enqueue_campaign(b);
  perform pg_temp.check(r ->> 'error' like '%needs 200 sends%50 left%', 'a second campaign sees what the first one reserved: ' || r::text);

  update public.mk_usage set amount = cap - 3 where workspace_id = w and metric = 'email';
  select count(*) into n from public.mk_claim_messages(w, 50);
  perform pg_temp.check(n = 3, 'only as many leave as the plan still has, not ' || n);
  select count(*) into n from public.mk_claim_messages(w, 50);
  perform pg_temp.check(n = 0, 'messages on their way are not counted twice');
  update public.mk_messages set status = 'sent', sent_at = now() where workspace_id = w and status = 'sending';
  perform public.mk_charge(w, 'email', 3);
  select count(*) into n from public.mk_claim_messages(w, 50);
  perform pg_temp.check(n = 0 and exists (select 1 from public.mk_messages where workspace_id = w and status = 'failed' and error like 'The plan has nothing left%'), 'at the limit the rest fails with a reason');

  insert into public.mk_credits (workspace_id, amount, reason) values (w, 35, 'test');
  insert into public.mk_messages (workspace_id, channel, kind, address) select w, 'sms', 'transactional', '+1555000' || g from generate_series(1, 9) g;
  select count(*) into n from public.mk_claim_messages(w, 50);
  perform pg_temp.check(n = 3, '35 credits pay for three text messages, not ' || n);
  delete from public.mk_messages where workspace_id = w;

  update public.mk_usage set amount = 0 where workspace_id = w;
  update public.mk_plans set contact_limit = 100 where id = 'free';
  update public.mk_campaigns set status = 'draft' where id = b;
  r := public.mk_enqueue_campaign(b);
  perform pg_temp.check(r ->> 'error' like 'The plan includes 100 contacts and this workspace has 200%', 'too many contacts for the plan: ' || r::text);
  update public.mk_plans set contact_limit = 500 where id = 'free';
end $$;

-- One customer's broken journey, segment or contact does not stop anyone else's -----------------------------------------
do $$
declare f uuid := (select id from t where k = 'free'); o uuid := (select id from t where k = 'other'); bad uuid; bad2 uuid; good uuid; seg uuid; who uuid; n int;
begin
  insert into public.mk_segments (workspace_id, name, rules) values (f, 'Broken', '{"match":"all","rules":[{"field":"no_such_field","op":"is","value":"1"}]}') returning id into seg;
  insert into public.mk_automations (workspace_id, status, trigger, steps) values (f, 'active', jsonb_build_object('type', 'segment', 'segment_id', seg), '[{"id":"x","type":"exit","config":{}}]') returning id into bad;
  insert into public.mk_automations (workspace_id, status, trigger, steps) values (f, 'active', '{"type":"segment","segment_id":"not-an-id"}', '[{"id":"x","type":"exit","config":{}}]') returning id into bad2;
  insert into public.mk_contacts (workspace_id, email, status, birthday) values (o, 'party@example.net', 'subscribed', (current_date - interval '30 years')::date) returning id into who;
  insert into public.mk_automations (workspace_id, status, trigger, steps) values (o, 'active', '{"type":"birthday","days":0}', '[{"id":"x","type":"exit","config":{}}]') returning id into good;
  perform public.mk_sweep_triggers();
  perform pg_temp.check(exists (select 1 from public.mk_runs where automation_id = good and contact_id = who), 'a healthy journey starts although others are broken');
  perform pg_temp.check((select count(*) from public.mk_automations where id in (bad, bad2) and status = 'paused' and error is not null) = 2, 'broken journeys are paused with the reason');

  update public.mk_contacts set fields = '{"_points":"99999999999999"}' where id = who;
  perform public.mk_refresh_scores(o);
  perform pg_temp.check((select score from public.mk_contacts where id = who) between 0 and 200000, 'an absurd number of points does not break the hourly work');

  insert into public.mk_automations (workspace_id, status, trigger, steps, reentry) values (o, 'active', '{"type":"manual"}', '[{"id":"x","type":"exit","config":{}}]', 'always') returning id into good;
  for i in 1..40 loop perform public.mk_enter(good, who); end loop;
  select count(*) into n from public.mk_runs where automation_id = good;
  perform pg_temp.check(n = 20, 'journeys that start each other come to an end, after ' || n);
end $$;

-- Events survive a worker that stops halfway, and are not acted on twice ------------------------------------------------
do $$
declare o uuid := (select id from t where k = 'other'); who uuid; j uuid; e bigint; n int;
begin
  update public.mk_events set processed = true;
  select id into who from public.mk_contacts where email = 'party@example.net';
  insert into public.mk_events (workspace_id, contact_id, type) values (o, who, 'custom') returning id into e;
  select count(*) into n from public.mk_claim_events(10); perform pg_temp.check(n = 1, 'an event is handed out');
  select count(*) into n from public.mk_claim_events(10); perform pg_temp.check(n = 0, 'and not to a second worker at the same time');
  update public.mk_events set locked_until = now() - interval '1 second' where id = e;
  select count(*) into n from public.mk_claim_events(10); perform pg_temp.check(n = 1, 'it comes back when the first worker never finished');
  insert into public.mk_automations (workspace_id, status, trigger, steps, reentry) values (o, 'active', '{"type":"custom"}', '[{"id":"x","type":"exit","config":{}}]', 'always') returning id into j;
  perform pg_temp.check(public.mk_enter(j, who, '', jsonb_build_object('_event', e)) and not public.mk_enter(j, who, '', jsonb_build_object('_event', e)) and public.mk_enter(j, who, '', jsonb_build_object('_event', e + 1)), 'one event lets a person in once');
end $$;

-- A name that nobody has proven blocks nobody ---------------------------------------------------------------------------
do $$
declare f uuid := (select id from t where k = 'free'); o uuid := (select id from t where k = 'other');
begin
  insert into public.mk_domains (workspace_id, hostname, kind) values (f, 'example.net', 'sending'), (o, 'example.net', 'sending');
  update public.mk_domains set status = 'verified' where workspace_id = o;
  begin update public.mk_domains set status = 'verified' where workspace_id = f; raise exception 'FAILED: two workspaces proved the same domain'; exception when unique_violation then null; end;
end $$;

-- A customer cannot reach the artist's collectors through the link column -----------------------------------------------
insert into public.contacts (name, email, type, consent_marketing) values ('Grace Hopper', 'grace@example.com', 'collector', true);
do $$
declare who uuid;
begin
  delete from public.mk_contacts where email = 'grace@example.com'; -- a collector that is not linked yet; linked ones are protected by a unique index as well
  insert into public.mk_contacts (workspace_id, email, status, studio_contact_id) values ((select id from t where k = 'other'), 'x@example.net', 'subscribed', (select id from public.contacts where email = 'grace@example.com')) returning id into who;
  update public.mk_contacts set status = 'unsubscribed' where id = who;
  perform pg_temp.check((select consent_marketing from public.contacts where email = 'grace@example.com'), 'another workspace cannot change a collector');
end $$;

-- What an editor can do with the table API, without any of our screens --------------------------------------------------
insert into public.mk_suppressions (workspace_id, channel, address, reason) select id, 'email', 'c1@example.net', 'complaint' from t where k = 'free';
update public.mk_contacts set status = 'unsubscribed', sms_status = 'unsubscribed' where email = 'c1@example.net';
update public.mk_contacts set status = 'cleaned' where email = 'c2@example.net';
insert into public.mk_campaigns (workspace_id, name, subject, status, schedule_at, audience) select id, 'Planned', 'S', 'scheduled', now() + interval '1 day', '{"all":true}' from t where k = 'free';
set role authenticated;
select pg_temp.act_as('55555555-5555-5555-5555-555555555555');
do $$
declare w uuid := (select id from t where k = 'free'); sql text;
begin
  foreach sql in array array[
    $q$delete from public.mk_suppressions where address = 'c1@example.net'$q$,
    $q$update public.mk_suppressions set address = 'gone@example.net'$q$,
    $q$update public.mk_contacts set status = 'subscribed' where email = 'c1@example.net'$q$,
    $q$update public.mk_contacts set status = 'pending' where email = 'c1@example.net'$q$,
    $q$update public.mk_contacts set sms_status = 'subscribed' where email = 'c1@example.net'$q$,
    $q$update public.mk_contacts set status = 'subscribed' where email = 'c2@example.net'$q$,
    $q$update public.mk_contacts set studio_contact_id = gen_random_uuid() where email = 'c3@example.net'$q$,
    $q$update public.mk_campaigns set from_email = 'someone@else.example' where name = 'Planned'$q$,
    $q$update public.mk_campaigns set rss = null, kind = 'rss' where name = 'Planned'$q$,
    $q$update public.mk_campaigns set status = 'sending' where name = 'Planned'$q$
  ] loop
    begin execute sql; raise exception 'FAILED: allowed: %', sql; exception when insufficient_privilege then null; end;
  end loop;
  begin insert into public.mk_forms (workspace_id, slug) values (w, '(a+)+$'); raise exception 'FAILED: a form address can be a pattern'; exception when check_violation then null; end;
  update public.mk_campaigns set name = 'Planned, renamed', show_in_archive = false where name = 'Planned';
  perform pg_temp.check(found, 'a scheduled campaign can still be renamed');
  update public.mk_contacts set first_name = 'Still fine', status = 'unsubscribed' where email = 'c3@example.net';
  perform pg_temp.check(found, 'ordinary changes still work');
end $$;
reset role;

-- The artist's private contact details -----------------------------------------------------------------------------------
insert into public.artist_profile (full_name, email, phone) select 'Ilse', 'private@example.com', '+4712345678' where not exists (select 1 from public.artist_profile);
set role anon;
select pg_temp.act_as('');
do $$ begin
  begin perform email from public.artist_profile; raise exception 'FAILED: the private profile is public'; exception when insufficient_privilege then null; end;
  perform pg_temp.check((select count(*) from public.website_artist_profile) >= 1, 'the public profile still works');
end $$;
set role authenticated;
select pg_temp.act_as('55555555-5555-5555-5555-555555555555');
do $$ begin
  perform pg_temp.check((select count(*) from public.artist_profile) = 0 and (select count(*) from public.artist_profiles) = 0, 'a customer cannot read the artist''s private profile');
  update public.artist_profile set full_name = 'Defaced'; perform pg_temp.check(not found, 'or change it');
  delete from public.artist_profile; perform pg_temp.check(not found, 'or delete it');
  begin insert into public.artist_profile (full_name) values ('Second artist'); raise exception 'FAILED: a customer added a profile'; exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
  -- A rule that trusts "any signed-in user" was safe when only the artist had an account. Customers have accounts too.
  perform pg_temp.check(not exists (select 1 from pg_policies where schemaname in ('public', 'storage') and cmd <> 'SELECT' and coalesce(qual, '') || coalesce(with_check, '') !~ 'is_studio_owner|mk_can'), 'every rule for writing names the owner or a workspace role');
  perform pg_temp.check(not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity), 'every table has row security');
end $$;
reset role;
select pg_temp.act_as('');
delete from public.mk_workspaces;
delete from public.contacts where email = 'grace@example.com';
select 'marketing security checks passed' as result;
