-- Marketing platform · row-level security. Requires the two migrations before it.
-- Members see only their own workspaces. Viewers read, editors change content and contacts, admins manage the workspace.
-- Secrets (encrypted keys, hashes) are never readable by a browser session, whatever the role.

begin;

do $$
declare t text;
begin
  -- content and audience: everyone in the workspace reads, editors write
  foreach t in array array['mk_contacts', 'mk_fields', 'mk_lists', 'mk_list_members', 'mk_segments', 'mk_suppressions', 'mk_imports', 'mk_saved_blocks', 'mk_assets', 'mk_brand_voices',
    'mk_campaigns', 'mk_automations', 'mk_forms', 'mk_pages', 'mk_social_posts', 'mk_products', 'mk_dashboards', 'mk_ad_audiences'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.mk_can(workspace_id, ''viewer''))', t || '_read', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.mk_can(workspace_id, ''editor''))', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.mk_can(workspace_id, ''editor'')) with check (public.mk_can(workspace_id, ''editor''))', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.mk_can(workspace_id, ''editor''))', t || '_delete', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
  -- records written by the engine: members read only
  foreach t in array array['mk_messages', 'mk_events', 'mk_consents', 'mk_runs', 'mk_run_log', 'mk_submissions', 'mk_counters', 'mk_orders', 'mk_carts', 'mk_usage', 'mk_push_subscriptions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.mk_can(workspace_id, ''viewer''))', t || '_read', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke insert, update, delete, truncate on public.%I from authenticated', t);
  end loop;
  -- administration: admins read, and only server routes write
  foreach t in array array['mk_invites', 'mk_audit_log', 'mk_subscriptions', 'mk_credits', 'mk_domains', 'mk_connections', 'mk_api_keys', 'mk_oauth_apps', 'mk_webhooks', 'mk_webhook_deliveries'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.mk_can(workspace_id, ''admin''))', t || '_read', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke insert, update, delete, truncate on public.%I from authenticated', t);
  end loop;
  -- service role only
  foreach t in array array['mk_oauth_codes', 'mk_api_hits', 'mk_heartbeat'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end;
$$;

-- Credits balance is needed by editors who send; the ledger itself stays with admins (mk_allowance reads it for them).
alter function public.mk_allowance(uuid) security definer;

alter table public.mk_workspaces enable row level security;
create policy mk_workspaces_read on public.mk_workspaces for select to authenticated using (public.mk_can(id, 'viewer'));
revoke all on public.mk_workspaces from anon;
revoke insert, update, delete, truncate on public.mk_workspaces from authenticated;

alter table public.mk_members enable row level security;
create policy mk_members_read on public.mk_members for select to authenticated using (user_id = auth.uid() or public.mk_can(workspace_id, 'viewer'));
revoke all on public.mk_members from anon;
revoke insert, update, delete, truncate on public.mk_members from authenticated;

alter table public.mk_plans enable row level security;
create policy mk_plans_read on public.mk_plans for select to anon, authenticated using (true);
revoke insert, update, delete, truncate on public.mk_plans from anon, authenticated;

alter table public.mk_templates enable row level security;
create policy mk_templates_read on public.mk_templates for select to authenticated using (workspace_id is null or public.mk_can(workspace_id, 'viewer'));
create policy mk_templates_insert on public.mk_templates for insert to authenticated with check (public.mk_can(workspace_id, 'editor'));
create policy mk_templates_update on public.mk_templates for update to authenticated using (public.mk_can(workspace_id, 'editor')) with check (public.mk_can(workspace_id, 'editor'));
create policy mk_templates_delete on public.mk_templates for delete to authenticated using (public.mk_can(workspace_id, 'editor'));
revoke all on public.mk_templates from anon;

-- Column rules: secrets are invisible, and engine-owned columns cannot be edited from a browser session.
revoke select on public.mk_connections, public.mk_domains, public.mk_api_keys, public.mk_oauth_apps, public.mk_webhooks, public.mk_invites from authenticated;
grant select (id, workspace_id, provider, config, status, last_error, checked_at, created_at, updated_at) on public.mk_connections to authenticated;
grant select (id, workspace_id, hostname, kind, status, verify_token, dkim_selector, dkim_public, checks, checked_at, created_at) on public.mk_domains to authenticated;
grant select (id, workspace_id, oauth_app_id, name, prefix, scopes, last_used_at, expires_at, revoked_at, created_at) on public.mk_api_keys to authenticated;
grant select (id, workspace_id, name, client_id, redirect_uris, created_at) on public.mk_oauth_apps to authenticated;
grant select (id, workspace_id, url, events, is_active, created_at) on public.mk_webhooks to authenticated;
grant select (id, workspace_id, email, role, expires_at, accepted_at, created_at) on public.mk_invites to authenticated;

-- A campaign's life cycle belongs to the engine; editors change drafts, and pause or cancel through server actions.
create function public.mk_campaign_guard() returns trigger language plpgsql as $$
begin
  if current_user = 'authenticated' then
    if tg_op = 'INSERT' and new.status <> 'draft' then raise exception 'New campaigns start as drafts' using errcode = '42501'; end if;
    if tg_op = 'UPDATE' and new.status is distinct from old.status then raise exception 'Use the send, pause and cancel actions' using errcode = '42501'; end if;
    -- once it has left the draft stage only its name, folder and place in the public archive may change
    if tg_op = 'UPDATE' and old.status <> 'draft' and to_jsonb(new) - '{name,archived_at,show_in_archive,updated_at}'::text[] is distinct from to_jsonb(old) - '{name,archived_at,show_in_archive,updated_at}'::text[] then raise exception 'Only drafts can be edited' using errcode = '42501'; end if;
  end if;
  return new;
end;
$$;
create trigger mk_campaign_guard before insert or update on public.mk_campaigns for each row execute function public.mk_campaign_guard();

-- Switching a journey on checks the plan and that every step is complete, so it goes through the server action too.
create function public.mk_automation_guard() returns trigger language plpgsql as $$
begin
  if current_user = 'authenticated' then
    if tg_op = 'INSERT' and new.status <> 'draft' then raise exception 'New journeys start as drafts' using errcode = '42501'; end if;
    if tg_op = 'UPDATE' and new.status is distinct from old.status then raise exception 'Use the switch on and pause actions' using errcode = '42501'; end if;
  end if;
  return new;
end;
$$;
create trigger mk_automation_guard before insert or update on public.mk_automations for each row execute function public.mk_automation_guard();

-- Opting out is the reader's decision: nobody in the workspace can take it back for them. Signing up again goes through
-- mk_subscribe, which records the new consent. The link to the artist's collectors belongs to the engine.
create function public.mk_contact_guard() returns trigger language plpgsql as $$
begin
  if current_user = 'authenticated' then
    if new.studio_contact_id is distinct from (case when tg_op = 'UPDATE' then old.studio_contact_id end) then raise exception 'This link is managed by the studio' using errcode = '42501'; end if;
    if tg_op = 'UPDATE' and ((old.status in ('unsubscribed', 'cleaned') and new.status in ('subscribed', 'pending'))
      or (old.sms_status = 'unsubscribed' and new.sms_status = 'subscribed') or (old.whatsapp_status = 'unsubscribed' and new.whatsapp_status = 'subscribed')) then
      raise exception 'People who opted out have to sign up again themselves' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
create trigger mk_contact_guard before insert or update on public.mk_contacts for each row execute function public.mk_contact_guard();
revoke insert, update, delete, truncate on public.mk_suppressions from authenticated;

-- A row can never be moved to another workspace, not even by someone who belongs to both.
create function public.mk_fixed_workspace() returns trigger language plpgsql as $$
begin
  if new.workspace_id is distinct from old.workspace_id then raise exception 'Rows cannot change workspace' using errcode = '42501'; end if;
  return new;
end;
$$;
do $$
declare t text;
begin
  foreach t in array array['mk_contacts', 'mk_fields', 'mk_lists', 'mk_segments', 'mk_assets', 'mk_campaigns', 'mk_automations', 'mk_forms', 'mk_pages', 'mk_social_posts', 'mk_products', 'mk_templates', 'mk_saved_blocks'] loop
    execute format('create trigger mk_fixed_workspace before update of workspace_id on public.%I for each row execute function public.mk_fixed_workspace()', t);
  end loop;
end;
$$;

-- List membership must stay inside one workspace.
create function public.mk_same_workspace() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.mk_lists where id = new.list_id and workspace_id = new.workspace_id) or not exists (select 1 from public.mk_contacts where id = new.contact_id and workspace_id = new.workspace_id) then
    raise exception 'List and contact belong to different workspaces' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger mk_same_workspace before insert or update on public.mk_list_members for each row execute function public.mk_same_workspace();

-- Functions: closed by default, then opened one by one.
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'mk\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in (
    'mk_role', 'mk_can', 'mk_retag', 'mk_num', 'mk_ts', 'mk_rule_sql', 'mk_segment_count', 'mk_segment_contacts', 'mk_contact_matches', 'mk_audience_sql', 'mk_audience_count', 'mk_recommend',
    'mk_merge_contacts', 'mk_duplicates', 'mk_erase_contact', 'mk_campaign_stats', 'mk_campaign_breakdown', 'mk_overview', 'mk_automation_stats', 'mk_tag_counts', 'mk_import_contacts') loop
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end;
$$;
-- mk_allowance is SECURITY DEFINER, so it is called through the server only (never granted to authenticated).

-- Customers get accounts from here on, so the archive's old "any signed-in user" rules on the artist's profile have to be gone.
drop policy if exists "artist_profile_insert" on public.artist_profile;
drop policy if exists "artist_profile_update" on public.artist_profile;
drop policy if exists "artist_profile_delete" on public.artist_profile;

-- Merging and erasing touch engine-owned rows, so they run with elevated rights after checking the role themselves.
create function public.mk_merge(p_keep uuid, p_drop uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.mk_can((select workspace_id from public.mk_contacts where id = p_keep), 'editor') then raise exception 'Not allowed' using errcode = '42501'; end if;
  perform public.mk_merge_contacts(p_keep, p_drop);
end; $$;
create function public.mk_erase(p_contact uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.mk_can((select workspace_id from public.mk_contacts where id = p_contact), 'admin') then raise exception 'Not allowed' using errcode = '42501'; end if;
  perform public.mk_erase_contact(p_contact);
end; $$;
revoke all on function public.mk_merge(uuid, uuid), public.mk_erase(uuid) from public, anon;
grant execute on function public.mk_merge(uuid, uuid), public.mk_erase(uuid) to authenticated, service_role;
revoke all on function public.mk_merge_contacts(uuid, uuid), public.mk_erase_contact(uuid) from authenticated;

-- Files: public to read (they appear in emails), writable by editors inside their own workspace folder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('marketing-assets', 'marketing-assets', true, 10485760, array['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;
create policy "marketing_assets_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'marketing-assets' and split_part(name, '/', 1) ~ '^[0-9a-f-]{36}$' and public.mk_can(split_part(name, '/', 1)::uuid, 'editor'));
create policy "marketing_assets_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'marketing-assets' and split_part(name, '/', 1) ~ '^[0-9a-f-]{36}$' and public.mk_can(split_part(name, '/', 1)::uuid, 'editor'));

commit;
