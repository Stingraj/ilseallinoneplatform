-- Behavioural checks for the marketing platform. Each block raises an exception if a rule is broken.
\set ON_ERROR_STOP on
reset role;
select set_config('request.jwt.claim.sub', '', false);
create or replace function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$ begin if ok is not true then raise exception 'FAILED: %', what; end if; end $$;
create or replace function pg_temp.act_as(uid text) returns void language sql as $$ select set_config('request.jwt.claim.sub', uid, false); $$;
grant execute on all functions in schema pg_temp to anon, authenticated;

insert into auth.users (id, email) values
  ('33333333-3333-3333-3333-333333333333', 'viewer@example.com'), ('44444444-4444-4444-4444-444444444444', 'rival@example.com') on conflict do nothing;

create temp table t (k text primary key, id uuid); grant all on t to authenticated;
insert into t values ('studio', public.mk_create_workspace('Ilse Studio', 'ilse-studio', '11111111-1111-1111-1111-111111111111', 'owner@example.com', 'studio', true));
insert into t values ('rival', public.mk_create_workspace('Rival', 'rival', '44444444-4444-4444-4444-444444444444', 'rival@example.com'));
insert into public.mk_members (workspace_id, user_id, email, role) select id, '33333333-3333-3333-3333-333333333333', 'viewer@example.com', 'viewer' from t where k = 'studio';

-- 1. Collectors flow into the studio workspace, with consent respected ---------------------------------------------
insert into public.contacts (name, email, type, consent_marketing) values ('Ada Lovelace', 'Ada@Example.com', 'collector', true), ('No Consent', 'noconsent@example.com', 'collector', false);
do $$ declare c public.mk_contacts; begin
  select * into c from public.mk_contacts where email = 'ada@example.com';
  perform pg_temp.check(c.status = 'subscribed' and c.first_name = 'Ada' and c.last_name = 'Lovelace' and 'collector' = any (c.tags), 'a consenting collector is subscribed and tagged');
  perform pg_temp.check((select status from public.mk_contacts where email = 'noconsent@example.com') = 'transactional', 'a collector without consent is never subscribed');
  perform public.mk_opt_out(c.id, 'email', 'unsubscribe');
  perform pg_temp.check((select not consent_marketing and unsubscribed_at is not null from public.contacts where lower(email) = 'ada@example.com'), 'unsubscribing reaches the collectors list');
  update public.contacts set name = 'Ada King' where lower(email) = 'ada@example.com';
  perform pg_temp.check((select status = 'unsubscribed' and last_name = 'King' from public.mk_contacts where id = c.id), 'editing a collector does not resubscribe them');
end $$;

-- 2. Tenant isolation and roles ------------------------------------------------------------------------------------
insert into public.mk_connections (workspace_id, provider, secret_enc) select id, 'resend', 'ciphertext' from t where k = 'studio';
set role authenticated;
select pg_temp.act_as('44444444-4444-4444-4444-444444444444');
do $$ declare s uuid := (select id from t where k = 'studio'); begin
  perform pg_temp.check((select count(*) from public.mk_contacts where workspace_id = s) = 0, 'another tenant cannot read contacts');
  perform pg_temp.check((select count(*) from public.mk_workspaces) = 1, 'a user sees only their own workspaces');
  perform pg_temp.check(public.mk_segment_count(s, '{"rules":[]}') = 0, 'segment functions obey row security');
  perform pg_temp.check((select (public.mk_overview(s, now() - interval '30 days', now()) ->> 'contacts')::int) = 0, 'reports obey row security');
  begin insert into public.mk_contacts (workspace_id, email) values (s, 'spy@example.com'); raise exception 'FAILED: wrote into another tenant'; exception when insufficient_privilege then null; end;
  begin perform public.mk_merge((select id from t where k = 'studio'), (select id from t where k = 'studio')); raise exception 'FAILED: merge without a role'; exception when insufficient_privilege then null; end;
  begin perform public.mk_opt_out(gen_random_uuid(), 'email', 'bounce'); raise exception 'FAILED: service function open to users'; exception when insufficient_privilege then null; end;
  begin perform public.mk_create_workspace('x', 'x-x', auth.uid(), 'x'); raise exception 'FAILED: workspace creation open to users'; exception when insufficient_privilege then null; end;
  begin update public.mk_workspaces set plan_id = 'premium'; raise exception 'FAILED: users can upgrade themselves'; exception when insufficient_privilege then null; end;
  begin insert into public.mk_credits (workspace_id, amount, reason) values ((select id from t where k = 'rival'), 1000, 'free'); raise exception 'FAILED: users can add credits'; exception when insufficient_privilege then null; end;
end $$;
select pg_temp.act_as('33333333-3333-3333-3333-333333333333');
do $$ declare s uuid := (select id from t where k = 'studio'); begin
  perform pg_temp.check((select count(*) from public.mk_contacts where workspace_id = s) >= 2, 'a viewer reads contacts');
  begin insert into public.mk_contacts (workspace_id, email) values (s, 'v@example.com'); raise exception 'FAILED: a viewer can write'; exception when insufficient_privilege then null; end;
  update public.mk_contacts set first_name = 'Hacked'; perform pg_temp.check(not found, 'a viewer cannot edit');
  perform pg_temp.check((select count(id) from public.mk_connections) = 0, 'a viewer cannot see connections');
end $$;
select pg_temp.act_as('11111111-1111-1111-1111-111111111111');
do $$ declare s uuid := (select id from t where k = 'studio'); c uuid; begin
  perform pg_temp.check((select count(id) from public.mk_connections) = 1, 'the owner sees that a provider is connected');
  begin perform secret_enc from public.mk_connections; raise exception 'FAILED: secrets are readable'; exception when insufficient_privilege then null; end;
  begin insert into public.mk_campaigns (workspace_id, status) values (s, 'sending'); raise exception 'FAILED: a campaign can skip the send action'; exception when insufficient_privilege then null; end;
  insert into public.mk_campaigns (workspace_id, name) values (s, 'Draft') returning id into c;
  update public.mk_campaigns set subject = 'Hello' where id = c; perform pg_temp.check(found, 'an editor edits drafts');
  begin update public.mk_campaigns set status = 'sent' where id = c; raise exception 'FAILED: status can be forged'; exception when insufficient_privilege then null; end;
  begin update public.mk_contacts set workspace_id = (select id from t where k = 'rival') where workspace_id = s; raise exception 'FAILED: rows can change tenant'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select pg_temp.act_as('');
set role anon;
do $$ begin
  begin perform count(*) from public.mk_contacts; raise exception 'FAILED: anonymous visitors can read contacts'; exception when insufficient_privilege then null; end;
  begin perform public.mk_track(gen_random_uuid(), 'open'); raise exception 'FAILED: anonymous visitors can call the engine'; exception when insufficient_privilege then null; end;
end $$;
reset role;

-- 3. Audience rules ------------------------------------------------------------------------------------------------
insert into public.mk_contacts (workspace_id, email, first_name, status, tags, fields, country, birthday, score, last_open_at)
select t.id, 'p' || g || '@example.com', 'Person ' || g, case when g % 10 = 0 then 'unsubscribed' else 'subscribed' end, case when g % 2 = 0 then array['even'] else array['odd'] end,
  jsonb_build_object('budget', (g * 100)::text, 'city', 'Oslo ''%s'), case when g <= 30 then 'NO' else 'GB' end, current_date - interval '30 years', g, case when g <= 50 then now() - interval '5 days' end
from t, generate_series(1, 100) g where k = 'rival';
do $body$ declare w uuid := (select id from t where k = 'rival'); n int; bad text; begin
  perform pg_temp.check(public.mk_segment_count(w, '{"match":"all","rules":[{"field":"tag","op":"has","value":"even"},{"field":"country","op":"eq","value":"no"}]}') = 15, 'tag and country');
  perform pg_temp.check(public.mk_segment_count(w, '{"match":"any","rules":[{"field":"score","op":"gt","value":95},{"match":"all","rules":[{"field":"country","op":"eq","value":"NO"},{"field":"tag","op":"has_not","value":"even"}]}]}') = 20, 'nested groups');
  perform pg_temp.check(public.mk_segment_count(w, '{"rules":[{"field":"field:budget","op":"gte","value":"9000"}]}') = 11, 'custom number field');
  perform pg_temp.check(public.mk_segment_count(w, '{"rules":[{"field":"last_open_at","op":"in_last_days","value":60}]}') = 50, 'recent openers');
  perform pg_temp.check(public.mk_segment_count(w, '{"rules":[{"field":"last_open_at","op":"not_in_last_days","value":2}]}') = 100, 'never opened counts as not recent');
  perform pg_temp.check(public.mk_segment_count(w, '{"rules":[{"field":"birthday","op":"anniversary","value":0}]}') = 100, 'birthday today');
  perform pg_temp.check(public.mk_segment_count(w, '{"rules":[{"field":"email","op":"ends_with","value":"@example.com"}]}') = 100, 'ends with');
  perform pg_temp.check(public.mk_segment_count(w, '{"rules":[{"field":"first_name","op":"neq","value":"Person 1"}]}') = 99, 'is not');
  -- injection attempts through every free-text position
  foreach bad in array array['x'') or true --', '''; drop table mk_contacts; --', '%s%L%I', '\'' or 1=1 --', '$$ or true $$'] loop
    perform pg_temp.check(public.mk_segment_count(w, jsonb_build_object('rules', jsonb_build_array(jsonb_build_object('field', 'first_name', 'op', 'eq', 'value', bad)))) = 0, 'injection in value ' || bad);
    perform pg_temp.check(public.mk_segment_count(w, jsonb_build_object('rules', jsonb_build_array(jsonb_build_object('field', 'tag', 'op', 'has', 'value', bad)))) = 0, 'injection in tag ' || bad);
    perform pg_temp.check(public.mk_segment_count(w, jsonb_build_object('rules', jsonb_build_array(jsonb_build_object('field', 'field:' || bad, 'op', 'eq', 'value', 'x')))) = 0, 'injection in custom field ' || bad);
    perform pg_temp.check(public.mk_segment_count(w, jsonb_build_object('rules', jsonb_build_array(jsonb_build_object('field', 'activity', 'op', 'did', 'event', bad, 'contains', bad)))) = 0, 'injection in event ' || bad);
    perform pg_temp.check(public.mk_segment_count(w, jsonb_build_object('rules', jsonb_build_array(jsonb_build_object('field', 'purchased', 'op', 'eq', 'value', bad)))) = 0, 'injection in product ' || bad);
    begin perform public.mk_segment_count(w, jsonb_build_object('rules', jsonb_build_array(jsonb_build_object('field', bad, 'op', 'eq', 'value', 'x')))); raise exception 'FAILED: unknown field accepted'; exception when invalid_parameter_value then null; end;
  end loop;
  -- a filter that looks like it selects nobody must not silently select everybody
  perform pg_temp.check(public.mk_audience_count(w, '{}') = 0, 'an empty audience is empty');
  perform pg_temp.check(public.mk_audience_count(w, '{"all":true}') = 90, 'everyone who is subscribed');
  perform pg_temp.check(public.mk_audience_count(w, '{"all":true,"exclude_tags":["even"]}') = 50, 'exclusions');
  insert into public.mk_suppressions (workspace_id, address, reason) values (w, 'p1@example.com', 'complaint');
  perform pg_temp.check(public.mk_audience_count(w, '{"all":true,"exclude_tags":["even"]}') = 49, 'suppressed addresses are skipped');
  delete from public.mk_suppressions;
end $body$;

-- 4. Sending queue, A/B testing and allowances ---------------------------------------------------------------------
do $$ declare w uuid := (select id from t where k = 'rival'); c uuid; r jsonb; m public.mk_messages; n int; begin
  insert into public.mk_campaigns (workspace_id, name, subject, kind, audience, ab) values (w, 'AB', 'A', 'ab', '{"all":true}', '{"metric":"clicks","test_percent":20,"wait_hours":1,"variants":[{"key":"a"},{"key":"b"}]}') returning id into c;
  r := public.mk_enqueue_campaign(c);
  perform pg_temp.check((r ->> 'queued')::int = 90, 'everyone is queued once: ' || r::text);
  perform pg_temp.check((select count(*) from public.mk_messages where campaign_id = c and status = 'queued') = 18 and (select count(*) from public.mk_messages where campaign_id = c and status = 'held') = 72, '20 percent tested, the rest held');
  perform pg_temp.check((select count(distinct variant) from public.mk_messages where campaign_id = c and variant is not null) = 2 and (select max(q) - min(q) from (select count(*) as q from public.mk_messages where campaign_id = c and variant is not null group by variant) x) <= 1, 'variants are balanced');
  perform pg_temp.check(public.mk_enqueue_campaign(c) ? 'error', 'a campaign cannot be sent twice');
  select count(*) into n from public.mk_claim_messages(w, 100); perform pg_temp.check(n = 18, 'held messages are not claimed');
  select count(*) into n from public.mk_claim_messages(w, 100); perform pg_temp.check(n = 0, 'a claimed message is not claimed again');
  update public.mk_messages set status = 'sent', sent_at = now() where campaign_id = c and status = 'sending';
  for m in select * from public.mk_messages where campaign_id = c and variant = 'b' and status = 'sent' limit 3 loop perform public.mk_track(m.id, 'click', '{"url":"https://example.com"}'); end loop;
  perform pg_temp.check(public.mk_release_winner(c) = 'b', 'the variant with more clicks wins');
  perform pg_temp.check((select count(*) from public.mk_messages where campaign_id = c and variant = 'b') = 81 and (select status from public.mk_campaigns where id = c) = 'sending', 'the winner goes to everyone else');
  select * into m from public.mk_messages where campaign_id = c and clicked_at is not null limit 1;
  perform pg_temp.check(m.opened_at is not null, 'a click implies an open');

  -- opting out cancels what is still queued
  select * into m from public.mk_messages where campaign_id = c and status = 'queued' limit 1;
  perform public.mk_opt_out(m.contact_id, 'email', 'unsubscribe');
  perform pg_temp.check((select status from public.mk_messages where id = m.id) = 'cancelled', 'an opt-out stops queued messages');
  update public.mk_messages set status = 'sent', sent_at = now() where campaign_id = c and status = 'queued';
  perform public.mk_finish_campaigns(); perform pg_temp.check((select status from public.mk_campaigns where id = c) = 'sent', 'the campaign finishes');

  -- plan limit: the free plan has 500 emails
  insert into public.mk_usage (workspace_id, month, metric, amount) values (w, date_trunc('month', now())::date, 'email', 480) on conflict (workspace_id, month, metric) do update set amount = 480;
  insert into public.mk_campaigns (workspace_id, name, subject, audience) values (w, 'Too many', 'A', '{"all":true}') returning id into c;
  perform pg_temp.check(public.mk_enqueue_campaign(c) ->> 'error' like '%needs 89 sends%20 left%', 'the monthly limit is enforced');
  update public.mk_workspaces set white_label = '{"hide_branding": true, "product_name": "Mine"}' where id = w and not is_studio;
  perform pg_temp.check(not exists (select 1 from public.mk_workspaces x join public.mk_plans p on p.id = x.plan_id where not x.is_studio and (x.white_label ->> 'hide_branding')::boolean and not (p.features ->> 'white_label')::boolean), 'the name of the platform can only be hidden on a plan that includes it');
  insert into public.mk_credits (workspace_id, amount, reason) values (w, 100, 'purchase');
  perform pg_temp.check((public.mk_enqueue_campaign(c) ->> 'queued')::int = 89, 'credits extend the plan');
  perform public.mk_charge(w, 'email', 30);
  perform pg_temp.check((select sum(amount) from public.mk_credits where workspace_id = w) = 90, 'only emails above the plan use credits');
  delete from public.mk_messages where campaign_id = c;
end $$;

-- 5. Bounces, orders, scores, merging, erasure ---------------------------------------------------------------------
do $$ declare w uuid := (select id from t where k = 'rival'); a uuid; b uuid; m uuid; o uuid; n int; begin
  select contact_id, id into a, m from public.mk_messages where workspace_id = w and clicked_at is not null order by id limit 1;
  o := public.mk_record_order(w, jsonb_build_object('external_id', '1001', 'source', 'shopify', 'email', (select email from public.mk_contacts where id = a), 'total', '250.50', 'items', '[{"product_id":"P1","title":"Print","quantity":1,"price":250.5}]'::jsonb));
  perform pg_temp.check((select message_id from public.mk_orders where id = o) = m, 'the order is credited to the clicked email');
  perform public.mk_record_order(w, jsonb_build_object('external_id', '1001', 'source', 'shopify', 'email', (select email from public.mk_contacts where id = a), 'total', '250.50', 'items', '[]'::jsonb));
  perform pg_temp.check((select orders_count = 1 and total_spent = 250.50 from public.mk_contacts where id = a) and (select revenue from public.mk_messages where id = m) = 250.50, 'a repeated webhook does not count twice');
  perform pg_temp.check((select count(*) from public.mk_events where contact_id = a and type = 'order') = 1, 'one order event');
  perform public.mk_record_order(w, jsonb_build_object('external_id', '1001', 'source', 'shopify', 'email', (select email from public.mk_contacts where id = a), 'total', '250.50', 'status', 'refunded'));
  perform pg_temp.check((select total_spent = 0 from public.mk_contacts where id = a) and (select revenue from public.mk_messages where id = m) = 0, 'a refund removes the revenue');
  perform public.mk_record_order(w, '{"external_id":"life-1","email":"fresh@shop.com","total":10,"items":[{"title":"Card","quantity":1}]}');
  perform public.mk_record_order(w, '{"external_id":"life-1","email":"fresh@shop.com","total":10}');
  perform pg_temp.check((select lifecycle from public.mk_contacts where email = 'fresh@shop.com' and workspace_id = w) = 'customer' and (select items ->> 0 is not null and count(*) over () = 1 from public.mk_orders where external_id = 'life-1' and workspace_id = w), 'a buyer is a customer at once, and an update without items keeps them');
  perform public.mk_erase_contact((select id from public.mk_contacts where email = 'fresh@shop.com' and workspace_id = w));
  perform public.mk_record_order(w, '{"external_id":"2","email":"stranger@shop.com","total":10}');
  perform pg_temp.check((select status from public.mk_contacts where email = 'stranger@shop.com' and workspace_id = w) = 'transactional', 'buying something is not marketing consent');
  perform pg_temp.check(public.mk_refresh_scores(w) > 90, 'scores refresh');
  perform pg_temp.check((select engagement >= 4 from public.mk_contacts where id = a), 'a clicker is highly engaged');

  select id into b from public.mk_contacts where workspace_id = w and status = 'subscribed' and id <> a limit 1;
  insert into public.mk_messages (workspace_id, contact_id, address, status) select w, b, email, 'sending' from public.mk_contacts where id = b returning id into m;
  perform public.mk_opt_out(b, 'email', 'bounce', m, 'mailbox does not exist');
  perform pg_temp.check((select status = 'bounced' and sent_at is not null from public.mk_messages where id = m), 'a message refused at the door counts in the bounce rate');
  perform pg_temp.check((select status from public.mk_contacts where id = b) = 'cleaned' and exists (select 1 from public.mk_suppressions s join public.mk_contacts c on c.email = s.address where c.id = b), 'a hard bounce cleans and suppresses');
  perform public.mk_retag(w, array[a], array['x', 'y', 'x'], array['y']);
  perform pg_temp.check((select 'x' = any (tags) and not 'y' = any (tags) from public.mk_contacts where id = a) and public.mk_retag(gen_random_uuid(), array[a], array['z'], null) = 0, 'tags change in one step, in their own workspace only');
  perform public.mk_merge_contacts(a, b);
  perform pg_temp.check(not exists (select 1 from public.mk_contacts where id = b) and exists (select 1 from public.mk_contacts where id = a), 'merge keeps one contact');
  insert into public.mk_contacts (workspace_id, email, first_name, last_name, created_at) values (w, 'jo.smith+news@gmail.com', 'Jo', 'Smith', now() - interval '1 day'), (w, 'josmith@gmail.com', 'J', 'S', now());
  perform pg_temp.check(exists (select 1 from public.mk_duplicates(w) where reason = 'Same Gmail inbox'), 'Gmail aliases are found as duplicates');
  perform public.mk_erase_contact(a);
  perform pg_temp.check(not exists (select 1 from public.mk_contacts where id = a) and (select address from public.mk_messages where id = m) = 'erased', 'erasure removes personal data and keeps totals');
end $$;

-- 6. Journeys -------------------------------------------------------------------------------------------------------
do $$ declare w uuid := (select id from t where k = 'rival'); j uuid; who uuid; n int; begin
  select id into who from public.mk_contacts where workspace_id = w and status = 'subscribed' limit 1;
  insert into public.mk_automations (workspace_id, name, status, trigger, steps) values (w, 'Birthday', 'active', '{"type":"birthday","days":0}', '[{"id":"s1","type":"email"}]') returning id into j;
  perform pg_temp.check(public.mk_sweep_triggers() > 50, 'birthdays start the journey');
  perform pg_temp.check(public.mk_sweep_triggers() = 0, 'only once a year');
  insert into public.mk_automations (workspace_id, name, status, steps, reentry) values (w, 'Welcome', 'active', '[{"id":"s1","type":"email"}]', 'once') returning id into j;
  perform pg_temp.check(public.mk_enter(j, who) and not public.mk_enter(j, who), 'a contact enters once');
  select count(*) into n from public.mk_claim_runs(1000); perform pg_temp.check(n > 50, 'due runs are claimed');
  select count(*) into n from public.mk_claim_runs(1000); perform pg_temp.check(n = 0, 'and not claimed twice');
  insert into public.mk_carts (workspace_id, external_id, contact_id, items, updated_at) values (w, 'c1', who, '[{"title":"Print"}]', now() - interval '3 hours');
  perform public.mk_sweep_triggers();
  perform pg_temp.check(exists (select 1 from public.mk_events where type = 'cart_abandoned' and contact_id = who), 'an abandoned cart raises an event');
  perform pg_temp.check(public.mk_next_local('2026-06-01 12:00+00', 'Europe/London', 9) = '2026-06-02 08:00+00', 'send time follows the contact''s clock');
  perform pg_temp.check(public.mk_hit('test', 2) and public.mk_hit('test', 2) and not public.mk_hit('test', 2), 'rate limit');
end $$;

-- 7. Archive works become products; private works never do ----------------------------------------------------------
do $$ declare s uuid := (select id from t where k = 'studio'); begin
  perform pg_temp.check(public.mk_sync_archive(s, 'https://example.com') = (select count(*) from public.website_artworks), 'public works sync');
  perform pg_temp.check(not exists (select 1 from public.mk_products where title = 'Private work'), 'private works stay private');
  perform pg_temp.check(public.mk_sync_archive((select id from t where k = 'rival'), 'x') = 0, 'other tenants cannot pull the archive');
end $$;

-- 8. Sign-ups, imports and events ----------------------------------------------------------------------------------
do $$ declare w uuid := (select id from t where k = 'rival'); r jsonb; n int; who uuid; begin
  r := public.mk_subscribe(w, '{"email":"New@Person.com","consent":true,"double":true,"tags":["site"],"wording":"Yes please"}'); who := (r ->> 'id')::uuid;
  perform pg_temp.check(r ->> 'status' = 'pending' and not exists (select 1 from public.mk_events where contact_id = who and type = 'subscribed'), 'double opt-in waits for confirmation');
  perform pg_temp.check(public.mk_confirm(who), 'the confirmation is accepted');
  perform pg_temp.check((select status from public.mk_contacts where id = who) = 'subscribed' and exists (select 1 from public.mk_events where contact_id = who and type = 'subscribed'), 'confirming subscribes and raises the event');
  perform pg_temp.check((select count(*) from public.mk_consents where contact_id = who and granted) = 2, 'consent is recorded with its wording');
  perform public.mk_opt_out(who, 'email', 'unsubscribe');
  r := public.mk_subscribe(w, '{"email":"new@person.com","consent":false}');
  perform pg_temp.check(r ->> 'status' = 'unsubscribed', 'filling in a form without consent never resubscribes');
  r := public.mk_subscribe(w, '{"email":"new@person.com","consent":true}'); perform pg_temp.check(r ->> 'status' = 'subscribed', 'asking again resubscribes');
  perform public.mk_opt_out(who, 'email', 'complaint'); perform public.mk_erase_contact(who);
  r := public.mk_import_contacts(w, '[{"email":"new@person.com"},{"email":"nope"},{"email":"Fresh@Import.com","first_name":"Fresh","tags":["vip"],"fields":{"budget":"5"}},{"email":"p10@example.com","first_name":"Ten"}]', 'subscribed', array['fair']);
  perform pg_temp.check((r ->> 'created')::int = 1 and (r ->> 'updated')::int = 1 and (r ->> 'skipped')::int = 2, 'import counts: ' || r::text);
  perform pg_temp.check((select status from public.mk_contacts where email = 'p10@example.com' and workspace_id = w) = 'unsubscribed', 'an import never resubscribes');
  perform pg_temp.check(not exists (select 1 from public.mk_events e join public.mk_contacts c on c.id = e.contact_id where c.email = 'fresh@import.com'), 'imports are quiet');
end $$;
set role authenticated;
select pg_temp.act_as('44444444-4444-4444-4444-444444444444');
do $$ begin
  begin perform public.mk_import_contacts((select id from t where k = 'studio'), '[{"email":"x@example.com"}]', 'subscribed'); raise exception 'FAILED: import into another tenant'; exception when insufficient_privilege then null; end;
  begin insert into storage.objects (bucket_id, name) values ('marketing-assets', (select id from t where k = 'studio') || '/x.png'); raise exception 'FAILED: upload into another tenant'; exception when insufficient_privilege then null; end;
  insert into storage.objects (bucket_id, name) values ('marketing-assets', (select id from t where k = 'rival') || '/x.png');
end $$;
reset role;
select pg_temp.act_as('');
delete from storage.objects where bucket_id = 'marketing-assets';
delete from public.mk_workspaces;
select 'marketing checks passed' as result;
