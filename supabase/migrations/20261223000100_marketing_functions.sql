-- Marketing platform · functions. Requires ..._marketing_tables.sql.
-- Functions marked "service" run with the service role from server routes only; the security migration revokes them
-- from browsers. The others are SECURITY INVOKER, so row-level security applies to whoever calls them.

begin;

-- 1. Who may do what ----------------------------------------------------------------------------------------------
create function public.mk_role(ws uuid) returns text
language sql stable security definer set search_path = public as $$
  select role from public.mk_members where workspace_id = ws and user_id = auth.uid();
$$;

create function public.mk_can(ws uuid, needed text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.mk_members m
    where m.workspace_id = ws and m.user_id = auth.uid()
      and array_position(array['viewer', 'editor', 'admin', 'owner'], m.role) >= array_position(array['viewer', 'editor', 'admin', 'owner'], needed)
  );
$$;

-- service
create function public.mk_create_workspace(p_name text, p_slug text, p_user uuid, p_email text, p_plan text default 'free', p_studio boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare ws uuid;
begin
  insert into public.mk_workspaces (name, slug, plan_id, is_studio) values (trim(p_name), p_slug, p_plan, p_studio) returning id into ws;
  insert into public.mk_members (workspace_id, user_id, email, role) values (ws, p_user, lower(p_email), 'owner');
  insert into public.mk_lists (workspace_id, name, description, is_public) values (ws, 'Newsletter', 'Everyone who signed up for news', true);
  insert into public.mk_segments (workspace_id, name, description, rules) values
    (ws, 'Engaged readers', 'Opened or clicked in the last 60 days', '{"match":"any","rules":[{"field":"last_open_at","op":"in_last_days","value":60},{"field":"last_click_at","op":"in_last_days","value":60}]}'),
    (ws, 'Gone quiet', 'Subscribed, but no opens for 120 days', '{"match":"all","rules":[{"field":"created_at","op":"not_in_last_days","value":120},{"field":"last_open_at","op":"not_in_last_days","value":120}]}'),
    (ws, 'Likely to buy', 'Predicted from recent orders and engagement', '{"match":"all","rules":[{"field":"purchase_likelihood","op":"eq","value":"high"}]}');
  return ws;
end;
$$;

-- 2. Audience rules → SQL -----------------------------------------------------------------------------------------
create function public.mk_num(v text) returns numeric language sql immutable as $$
  select case when v ~ '^\s*-?\d+(\.\d+)?\s*$' then v::numeric end;
$$;
create function public.mk_ts(v text) returns timestamptz language plpgsql stable as $$
begin
  return v::timestamptz;
exception when others then
  return null;
end;
$$;

/* Turns one rule or a nested group into a boolean SQL expression over alias "c" (mk_contacts). Columns come from a
   fixed list and every value goes through %L, so rules written by a user can never inject SQL. */
create function public.mk_rule_sql(r jsonb, ws uuid) returns text
language plpgsql stable set search_path = public as $$
declare
  f text := r ->> 'field';
  op text := coalesce(r ->> 'op', 'eq');
  v text := r ->> 'value';
  kind text;
  col text;
  parts text[] := '{}';
  child jsonb;
  days numeric;
  cond text;
begin
  if r ? 'rules' then
    for child in select * from jsonb_array_elements(r -> 'rules') loop
      parts := parts || ('(' || public.mk_rule_sql(child, ws) || ')');
    end loop;
    if array_length(parts, 1) is null then return 'true'; end if;
    return array_to_string(parts, case when r ->> 'match' = 'any' then ' or ' else ' and ' end);
  end if;

  if f = 'tag' then
    return format(case when op in ('has_not', 'neq') then 'not (c.tags @> array[%L]::text[])' else 'c.tags @> array[%L]::text[]' end, v);
  elsif f = 'list' then
    return format('%s exists (select 1 from public.mk_list_members lm where lm.contact_id = c.id and lm.list_id = %L::uuid)', case when op in ('has_not', 'neq') then 'not' else '' end, v);
  elsif f = 'segment' then
    select public.mk_rule_sql(s.rules, ws) into cond from public.mk_segments s where s.id = v::uuid and s.workspace_id = ws and not (s.rules::text like '%"segment"%');
    if cond is null then return 'false'; end if;
    return case when op in ('has_not', 'neq') then 'not (' || cond || ')' else '(' || cond || ')' end;
  elsif f = 'activity' then
    -- { field: activity, op: did | did_not, event, campaign_id?, days?, times?, contains? }
    cond := format('select count(*) from public.mk_events e where e.contact_id = c.id and e.type = %L', coalesce(r ->> 'event', 'open'));
    if nullif(r ->> 'campaign_id', '') is not null then cond := cond || format(' and e.campaign_id = %L::uuid', r ->> 'campaign_id'); end if;
    if public.mk_num(r ->> 'days') is not null then cond := cond || format(' and e.created_at > now() - make_interval(days => %s)', public.mk_num(r ->> 'days')::int); end if;
    if nullif(r ->> 'contains', '') is not null then cond := cond || format(' and position(lower(%L) in lower(e.data::text)) > 0', r ->> 'contains'); end if;
    return format('(%s) %s %s', cond, case when op = 'did_not' then '<' else '>=' end, greatest(coalesce(public.mk_num(r ->> 'times'), 1), 1)::int);
  elsif f = 'purchased' then
    cond := format('exists (select 1 from public.mk_orders o, jsonb_array_elements(o.items) i where o.contact_id = c.id and o.status = ''paid'' and (i ->> ''product_id'' = %L or position(lower(%L) in lower(i ->> ''title'')) > 0))', v, v);
    return case when op in ('did_not', 'has_not', 'neq') then 'not ' || cond else cond end;
  end if;

  kind := case
    when f in ('email', 'phone', 'first_name', 'last_name', 'status', 'sms_status', 'whatsapp_status', 'language', 'country', 'city', 'source', 'lifecycle', 'purchase_likelihood', 'churn_risk') then 'text'
    when f in ('score', 'engagement', 'total_spent', 'orders_count', 'predicted_value') then 'number'
    when f in ('created_at', 'last_order_at', 'last_open_at', 'last_click_at', 'last_sent_at', 'consent_at', 'birthday') then 'date'
    when f like 'field:%' then 'custom'
  end;
  if kind is null then raise exception 'Unknown audience rule field: %', f using errcode = '22023'; end if;
  col := case when kind = 'custom' then format('(c.fields ->> %L)', substr(f, 7)) else format('c.%I', f) end;

  if op = 'is_set' then return case when kind in ('text', 'custom') then format('coalesce(%s, '''') <> ''''', col) else col || ' is not null' end; end if;
  if op = 'is_not_set' then return case when kind in ('text', 'custom') then format('coalesce(%s, '''') = ''''', col) else col || ' is null' end; end if;

  if op in ('in_last_days', 'not_in_last_days', 'in_next_days', 'before', 'after', 'anniversary') then
    if kind = 'custom' then col := format('public.mk_ts(%s)', col); end if;
    if kind = 'text' or kind = 'number' then raise exception 'Rule % needs a date field', op using errcode = '22023'; end if;
    days := coalesce(public.mk_num(v), 0);
    return case op
      when 'in_last_days' then format('(%s >= now() - make_interval(days => %s) and %s <= now())', col, days::int, col)
      when 'not_in_last_days' then format('(%s is null or %s < now() - make_interval(days => %s))', col, col, days::int)
      when 'in_next_days' then format('(%s >= now() and %s <= now() + make_interval(days => %s))', col, col, days::int)
      when 'before' then format('%s < public.mk_ts(%L)', col, v)
      when 'after' then format('%s > public.mk_ts(%L)', col, v)
      -- the yearly date falls exactly N days from today (0 = today)
      else format('to_char(%s, ''MM-DD'') = to_char(current_date + %s, ''MM-DD'')', col, days::int)
    end;
  end if;

  if op in ('gt', 'gte', 'lt', 'lte') then
    if kind = 'custom' then col := format('public.mk_num(%s)', col); end if;
    if public.mk_num(v) is null then return 'false'; end if;
    return format('%s %s %s', col, case op when 'gt' then '>' when 'gte' then '>=' when 'lt' then '<' else '<=' end, public.mk_num(v));
  end if;

  if kind = 'number' and op in ('eq', 'neq') then
    return format('%s %s %s', col, case op when 'eq' then '=' else '<>' end, coalesce(public.mk_num(v), 0));
  end if;
  if kind = 'date' and op in ('eq', 'neq') then
    return format('%s::date %s public.mk_ts(%L)::date', col, case op when 'eq' then '=' else 'is distinct from' end, v);
  end if;
  return case op
    when 'eq' then format('lower(%s) = lower(%L)', col, v)
    when 'neq' then format('lower(coalesce(%s, '''')) <> lower(%L)', col, v)
    when 'contains' then format('position(lower(%L) in lower(coalesce(%s, ''''))) > 0', v, col)
    when 'not_contains' then format('position(lower(%L) in lower(coalesce(%s, ''''))) = 0', v, col)
    when 'starts_with' then format('starts_with(lower(coalesce(%s, '''')), lower(%L))', col, v)
    when 'ends_with' then format('right(lower(coalesce(%s, '''')), length(%L)) = lower(%L)', col, v, v)
    else null
  end;
end;
$$;

create function public.mk_segment_count(ws uuid, rules jsonb) returns integer
language plpgsql stable set search_path = public as $$
declare n integer;
begin
  execute format('select count(*) from public.mk_contacts c where c.workspace_id = %L and (%s)', ws, public.mk_rule_sql(rules, ws)) into n;
  return n;
end;
$$;

create function public.mk_segment_contacts(ws uuid, rules jsonb, p_limit integer default 50, p_offset integer default 0)
returns setof public.mk_contacts language plpgsql stable set search_path = public as $$
begin
  return query execute format('select c.* from public.mk_contacts c where c.workspace_id = %L and (%s) order by c.created_at desc, c.id limit %s offset %s',
    ws, public.mk_rule_sql(rules, ws), least(greatest(p_limit, 0), 50000), greatest(p_offset, 0));
end;
$$;

create function public.mk_contact_matches(p_contact uuid, rules jsonb) returns boolean
language plpgsql stable set search_path = public as $$
declare hit boolean; ws uuid;
begin
  select workspace_id into ws from public.mk_contacts where id = p_contact;
  if ws is null then return false; end if;
  execute format('select (%s) from public.mk_contacts c where c.id = %L', public.mk_rule_sql(rules, ws), p_contact) into hit;
  return coalesce(hit, false);
end;
$$;

/* Campaign audience: { all, list_ids, tags, segment_ids, exclude_tags, exclude_segment_ids } → contacts who may
   legally be reached on that channel: subscribed, not suppressed, not over the frequency cap. */
create function public.mk_audience_sql(ws uuid, a jsonb, p_channel text) returns text
language plpgsql stable set search_path = public as $$
declare inc text[] := '{}'; exc text[] := '{}'; x text; cap jsonb; reach text;
begin
  if coalesce((a ->> 'all')::boolean, false) then inc := array['true']; end if;
  for x in select jsonb_array_elements_text(coalesce(a -> 'list_ids', '[]')) loop inc := inc || public.mk_rule_sql(jsonb_build_object('field', 'list', 'value', x), ws); end loop;
  for x in select jsonb_array_elements_text(coalesce(a -> 'tags', '[]')) loop inc := inc || public.mk_rule_sql(jsonb_build_object('field', 'tag', 'value', x), ws); end loop;
  for x in select jsonb_array_elements_text(coalesce(a -> 'segment_ids', '[]')) loop
    inc := inc || coalesce((select '(' || public.mk_rule_sql(s.rules, ws) || ')' from public.mk_segments s where s.id = x::uuid and s.workspace_id = ws), 'false');
  end loop;
  for x in select jsonb_array_elements_text(coalesce(a -> 'exclude_tags', '[]')) loop exc := exc || public.mk_rule_sql(jsonb_build_object('field', 'tag', 'value', x), ws); end loop;
  for x in select jsonb_array_elements_text(coalesce(a -> 'exclude_segment_ids', '[]')) loop
    exc := exc || coalesce((select '(' || public.mk_rule_sql(s.rules, ws) || ')' from public.mk_segments s where s.id = x::uuid and s.workspace_id = ws), 'true');
  end loop;
  if array_length(inc, 1) is null then return 'false'; end if;

  reach := case p_channel
    when 'email' then 'c.status = ''subscribed'' and c.email is not null and not exists (select 1 from public.mk_suppressions s where s.workspace_id = c.workspace_id and s.channel = ''email'' and s.address = c.email)'
    when 'sms' then 'c.sms_status = ''subscribed'' and c.phone is not null and not exists (select 1 from public.mk_suppressions s where s.workspace_id = c.workspace_id and s.channel = ''sms'' and s.address = c.phone)'
    when 'whatsapp' then 'c.whatsapp_status = ''subscribed'' and c.phone is not null and not exists (select 1 from public.mk_suppressions s where s.workspace_id = c.workspace_id and s.channel = ''whatsapp'' and s.address = c.phone)'
    else 'exists (select 1 from public.mk_push_subscriptions p where p.contact_id = c.id)' end;

  select settings -> 'frequency_cap' into cap from public.mk_workspaces where id = ws;
  if public.mk_num(cap ->> 'max') > 0 and public.mk_num(cap ->> 'days') > 0 then
    reach := reach || format(' and (select count(*) from public.mk_messages m where m.contact_id = c.id and m.kind = ''marketing'' and m.sent_at > now() - make_interval(days => %s)) < %s',
      public.mk_num(cap ->> 'days')::int, public.mk_num(cap ->> 'max')::int);
  end if;
  return reach || ' and (' || array_to_string(inc, ' or ') || ')' || case when array_length(exc, 1) is null then '' else ' and not (' || array_to_string(exc, ' or ') || ')' end;
end;
$$;

create function public.mk_audience_count(ws uuid, a jsonb, p_channel text default 'email') returns integer
language plpgsql stable set search_path = public as $$
declare n integer;
begin
  execute format('select count(*) from public.mk_contacts c where c.workspace_id = %L and %s', ws, public.mk_audience_sql(ws, a, p_channel)) into n;
  return n;
end;
$$;

-- 3. Allowances ---------------------------------------------------------------------------------------------------
create function public.mk_allowance(ws uuid) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object(
    'plan', p.id, 'plan_name', p.name, 'features', p.features,
    'contact_limit', p.contact_limit,
    'contacts', (select count(*) from public.mk_contacts c where c.workspace_id = ws and c.status in ('subscribed', 'pending')),
    'monthly_emails', p.monthly_emails,
    'emails_used', coalesce((select amount from public.mk_usage u where u.workspace_id = ws and u.month = date_trunc('month', now())::date and u.metric = 'email'), 0),
    'member_limit', p.member_limit,
    'members', (select count(*) from public.mk_members m where m.workspace_id = ws),
    'credits', coalesce((select sum(amount) from public.mk_credits k where k.workspace_id = ws), 0))
  from public.mk_workspaces w join public.mk_plans p on p.id = w.plan_id where w.id = ws;
$$;

/* How much a workspace can still send, after setting aside messages in the given states. Null means no limit. Service. */
create function public.mk_room(ws uuid, p_reserved text[]) returns table (email bigint, texts bigint)
language plpgsql stable security definer set search_path = public as $$
declare a jsonb := public.mk_allowance(ws); plan bigint; credits bigint; mails bigint; txt bigint;
begin
  if (select is_studio from public.mk_workspaces where id = ws) then return query select null::bigint, null::bigint; return; end if;
  select count(*) filter (where m.channel = 'email'), count(*) filter (where m.channel in ('sms', 'whatsapp')) into mails, txt
  from public.mk_messages m where m.workspace_id = ws and m.status = any(p_reserved) and m.kind <> 'test' and (m.status <> 'sending' or m.locked_until > now());
  credits := greatest((a ->> 'credits')::bigint, 0) - txt * 10;
  if a ->> 'monthly_emails' is null then return query select null::bigint, greatest(credits, 0) / 10; return; end if;
  plan := greatest((a ->> 'monthly_emails')::bigint - (a ->> 'emails_used')::bigint, 0);
  return query select greatest(plan + credits - mails, 0), greatest(credits - greatest(mails - plan, 0), 0) / 10;
end;
$$;

-- service: counts a send, and pays from credits once the plan's monthly emails are used up (or for every text message)
create function public.mk_charge(ws uuid, p_metric text, n integer default 1) returns void
language plpgsql security definer set search_path = public as $$
declare used bigint; cap integer; over integer; studio boolean;
begin
  insert into public.mk_usage (workspace_id, month, metric, amount) values (ws, date_trunc('month', now())::date, p_metric, n)
  on conflict (workspace_id, month, metric) do update set amount = public.mk_usage.amount + excluded.amount returning amount into used;
  select p.monthly_emails, w.is_studio into cap, studio from public.mk_workspaces w join public.mk_plans p on p.id = w.plan_id where w.id = ws;
  if studio then return; end if;
  over := case when p_metric = 'email' then case when cap is null then 0 else least(greatest(used - cap, 0), n) end when p_metric in ('sms', 'whatsapp') then n * 10 else 0 end;
  if over > 0 then insert into public.mk_credits (workspace_id, amount, reason) values (ws, -over, p_metric || ' sent'); end if;
end;
$$;

-- 4. Campaign queue (service) -------------------------------------------------------------------------------------
/* The next moment it is p_hour:00 in the contact's time zone, starting from p_from. */
create function public.mk_next_local(p_from timestamptz, p_tz text, p_hour integer, p_minute integer default 0) returns timestamptz
language plpgsql stable as $$
declare tz text := p_tz; t timestamptz;
begin
  if tz is null or not exists (select 1 from pg_timezone_names where name = tz) then tz := 'UTC'; end if;
  t := (date_trunc('day', p_from at time zone tz) + make_interval(hours => p_hour, mins => p_minute)) at time zone tz;
  if t < p_from then t := t + interval '1 day'; end if;
  return t;
end;
$$;

create function public.mk_enqueue_campaign(p_campaign uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c public.mk_campaigns; w public.mk_workspaces; n integer; keys text[]; test_pct numeric; allow jsonb; room bigint; fallback smallint; addr text;
begin
  select * into c from public.mk_campaigns where id = p_campaign for update;
  if c.id is null then return '{"error":"This campaign no longer exists."}'; end if;
  if c.status not in ('draft', 'scheduled') then return jsonb_build_object('error', 'This campaign is already ' || c.status || '.'); end if;
  select * into w from public.mk_workspaces where id = c.workspace_id for no key update; -- campaigns of one workspace start one after the other, so each sees what the others reserved
  if w.status <> 'active' then return '{"error":"This workspace is suspended."}'; end if;

  n := public.mk_audience_count(c.workspace_id, c.audience, c.channel);
  if n = 0 then
    update public.mk_campaigns set status = 'draft', schedule_at = null, error = 'Nobody in the chosen audience can receive this campaign.', updated_at = now() where id = c.id;
    return '{"error":"Nobody in the chosen audience can receive this campaign."}';
  end if;
  allow := public.mk_allowance(c.workspace_id);
  if not w.is_studio and (allow ->> 'contacts')::bigint > (allow ->> 'contact_limit')::bigint then
    update public.mk_campaigns set status = 'draft', schedule_at = null, error = 'More contacts than the plan includes.', updated_at = now() where id = c.id;
    return jsonb_build_object('error', format('The plan includes %s contacts and this workspace has %s. Upgrade, or remove some contacts.', allow ->> 'contact_limit', allow ->> 'contacts'));
  end if;
  select case when c.channel = 'email' then r.email when c.channel = 'push' then null else r.texts end into room from public.mk_room(c.workspace_id, '{queued,held,sending}') r;
  room := coalesce(room, n); -- null: no limit
  if room < n then
    update public.mk_campaigns set status = 'draft', schedule_at = null, error = 'Not enough sending allowance.', updated_at = now() where id = c.id;
    return jsonb_build_object('error', format('This campaign needs %s sends, but the plan has %s left. Upgrade or add credits.', n, room), 'needed', n, 'left', room);
  end if;

  keys := case when c.kind = 'ab' then array(select x ->> 'key' from jsonb_array_elements(coalesce(c.ab -> 'variants', '[]')) x) else null end;
  test_pct := case when c.kind = 'ab' then coalesce(public.mk_num(c.ab ->> 'test_percent'), 100) end;
  select mode() within group (order by extract(hour from m.opened_at at time zone w.timezone))::smallint into fallback from public.mk_messages m where m.workspace_id = c.workspace_id and m.opened_at is not null;
  addr := case when c.channel = 'email' then 'c.email' when c.channel = 'push' then 'c.id::text' else 'c.phone' end;

  execute format($q$
    insert into public.mk_messages (workspace_id, contact_id, campaign_id, channel, address, variant, status, priority, send_after)
    select a.workspace_id, a.id, %1$L, %2$L, a.address,
      case when %3$L::text[] is null then null when a.pos <= ceil(a.total * %4$L::numeric / 100) then (%3$L::text[])[1 + (a.pos %% array_length(%3$L::text[], 1))] end,
      case when %3$L::text[] is not null and a.pos > ceil(a.total * %4$L::numeric / 100) then 'held' else 'queued' end,
      5,
      case %5$L when 'optimized' then public.mk_next_local(now(), coalesce(a.timezone, %6$L), coalesce(a.best_hour, %7$L::int, 10))
                when 'timewarp' then public.mk_next_local(now(), coalesce(a.timezone, %6$L), extract(hour from coalesce(%8$L::timestamptz, now()) at time zone %6$L)::int, extract(minute from coalesce(%8$L::timestamptz, now()) at time zone %6$L)::int)
                else now() end
    from (select c.workspace_id, c.id, %9$s as address, c.timezone, c.best_hour, row_number() over (order by md5(c.id::text || %1$L)) as pos, count(*) over () as total
          from public.mk_contacts c where c.workspace_id = %10$L and %11$s) a
    on conflict do nothing$q$,
    c.id, c.channel, keys, test_pct, c.delivery, w.timezone, fallback, c.schedule_at, addr, c.workspace_id, public.mk_audience_sql(c.workspace_id, c.audience, c.channel));
  get diagnostics n = row_count;

  update public.mk_campaigns set status = case when keys is not null and test_pct < 100 then 'testing' else 'sending' end,
    recipient_count = n, started_at = now(), error = null, updated_at = now(),
    schedule_at = case when keys is not null and test_pct < 100 then now() + make_interval(mins => (coalesce(public.mk_num(c.ab ->> 'wait_hours'), 4) * 60)::int) else schedule_at end
  where id = c.id;
  return jsonb_build_object('queued', n);
end;
$$;

/* Picks the A/B winner and releases everyone who was held back. */
create function public.mk_release_winner(p_campaign uuid, p_winner text default null) returns text
language plpgsql security definer set search_path = public as $$
declare c public.mk_campaigns; best text := p_winner;
begin
  select * into c from public.mk_campaigns where id = p_campaign and status = 'testing' for update;
  if c.id is null then return null; end if;
  if best is null then
    select variant into best from (
      select variant, count(*) filter (where status in ('sent', 'delivered')) as sent,
        case coalesce(c.ab ->> 'metric', 'opens') when 'clicks' then count(clicked_at)::numeric when 'revenue' then sum(revenue) else count(opened_at)::numeric end as hits
      from public.mk_messages where campaign_id = c.id and variant is not null group by variant) r
    order by hits / greatest(sent, 1) desc, variant limit 1;
  end if;
  update public.mk_messages set status = 'queued', variant = best, send_after = greatest(send_after, now()) where campaign_id = c.id and status = 'held';
  update public.mk_campaigns set status = 'sending', ab = jsonb_set(ab, '{winner}', to_jsonb(best)), updated_at = now() where id = c.id;
  return best;
end;
$$;

/* Workspaces with something to send, and how many messages each may still send this minute. */
create function public.mk_due_workspaces() returns table (workspace_id uuid, room integer)
language sql stable security definer set search_path = public as $$
  select w.id, greatest(coalesce(public.mk_num(w.settings ->> 'rate_per_minute')::int, 600)
      - (select count(*) from public.mk_messages s where s.workspace_id = w.id and (s.sent_at > now() - interval '1 minute' or (s.status = 'sending' and s.locked_until > now())))::int, 0)
  from public.mk_workspaces w
  where w.status = 'active' and exists (
    select 1 from public.mk_messages m where m.workspace_id = w.id and ((m.status = 'queued' and m.send_after <= now()) or (m.status = 'sending' and m.locked_until < now())));
$$;

/* Takes the next messages of one workspace. The plan is checked here as well as when a campaign starts, because
   journeys, receipts and the API send too. One claim at a time per workspace, so two workers cannot both spend what is left. */
create function public.mk_claim_messages(ws uuid, n integer) returns setof public.mk_messages
language plpgsql security definer set search_path = public as $$
declare now_free record; all_free record;
begin
  perform 1 from public.mk_workspaces where id = ws for no key update;
  select * into all_free from public.mk_room(ws, '{}');
  if all_free.email <= 0 or all_free.texts <= 0 then
    update public.mk_messages set status = 'failed', locked_until = null, error = 'The plan has nothing left to send with. Upgrade or add credits.'
    where workspace_id = ws and kind <> 'test' and ((status = 'queued' and send_after <= now()) or (status = 'sending' and locked_until < now()))
      and ((channel = 'email' and all_free.email <= 0) or (channel in ('sms', 'whatsapp') and all_free.texts <= 0));
  end if;
  select * into now_free from public.mk_room(ws, '{sending}');
  return query
  update public.mk_messages set status = 'sending', attempts = attempts + 1, locked_until = now() + interval '5 minutes'
  where id in (
    select r.id from (
      select q.id, q.channel, row_number() over (partition by case q.channel when 'email' then 1 when 'push' then 2 else 3 end order by q.priority, q.send_after) as pos
      from (select m.id, m.channel, m.priority, m.send_after from public.mk_messages m left join public.mk_campaigns c on c.id = m.campaign_id
            where m.workspace_id = ws
              and ((m.status = 'queued' and m.send_after <= now()) or (m.status = 'sending' and m.locked_until < now()))
              and (c.id is null or c.status in ('sending', 'testing') or m.kind = 'test')
            order by m.priority, m.send_after limit n for update of m skip locked) q) r
    where r.channel = 'push' or (r.channel = 'email' and r.pos <= coalesce(now_free.email, n)) or (r.channel in ('sms', 'whatsapp') and r.pos <= coalesce(now_free.texts, n)))
  returning *;
end;
$$;

create function public.mk_finish_campaigns() returns integer
language sql security definer set search_path = public as $$
  with done as (
    update public.mk_campaigns c set status = 'sent', finished_at = now(), updated_at = now()
    where c.status = 'sending' and not exists (select 1 from public.mk_messages m where m.campaign_id = c.id and m.status in ('queued', 'sending', 'held'))
    returning 1)
  select count(*)::int from done;
$$;

create function public.mk_claim_runs(n integer) returns setof public.mk_runs
language sql security definer set search_path = public as $$
  update public.mk_runs set due_at = now() + interval '5 minutes', attempts = attempts + 1
  where id in (
    select r.id from public.mk_runs r join public.mk_automations a on a.id = r.automation_id join public.mk_workspaces w on w.id = r.workspace_id
    where r.status = 'active' and r.due_at <= now() and a.status = 'active' and w.status = 'active'
    order by r.due_at limit n for update of r skip locked)
  returning *;
$$;

create function public.mk_claim_events(n integer) returns setof public.mk_events
language sql security definer set search_path = public as $$
  update public.mk_events set locked_until = now() + interval '5 minutes'
  where id in (select id from public.mk_events where not processed and (locked_until is null or locked_until < now()) order by id limit n for update skip locked)
  returning *;
$$;

create function public.mk_claim_deliveries(n integer) returns setof public.mk_webhook_deliveries
language sql security definer set search_path = public as $$
  update public.mk_webhook_deliveries set attempts = attempts + 1, next_at = now() + interval '5 minutes'
  where id in (select id from public.mk_webhook_deliveries where status = 'queued' and next_at <= now() order by next_at limit n for update skip locked)
  returning *;
$$;

create function public.mk_claim_posts(n integer) returns setof public.mk_social_posts
language sql security definer set search_path = public as $$
  update public.mk_social_posts set status = 'publishing', updated_at = now()
  where id in (select id from public.mk_social_posts where status = 'scheduled' and schedule_at <= now() order by schedule_at limit n for update skip locked)
  returning *;
$$;

-- 5. Journeys that start from a date, a segment or an abandoned cart (service) --------------------------------------
create function public.mk_enter(p_automation uuid, p_contact uuid, p_key text default '', p_context jsonb default '{}') returns boolean
language plpgsql security definer set search_path = public as $$
declare a public.mk_automations; first_step text;
begin
  select * into a from public.mk_automations where id = p_automation and status = 'active';
  if a.id is null then return false; end if;
  first_step := a.steps -> 0 ->> 'id';
  if first_step is null then return false; end if;
  perform 1 from public.mk_contacts where id = p_contact and workspace_id = a.workspace_id for update;
  if not found then return false; end if;
  -- an event that is handled a second time, because a worker stopped halfway, does not let anyone in twice
  if p_context ? '_event' and exists (select 1 from public.mk_runs where automation_id = a.id and contact_id = p_contact and context -> '_event' = p_context -> '_event') then return false; end if;
  if p_key = '' then
    -- journeys can start each other, or themselves through a tag; this is where a circle ends
    if (select count(*) from public.mk_runs where automation_id = a.id and contact_id = p_contact and entered_at > now() - interval '1 day') >= 20 then return false; end if;
    if a.reentry = 'once' and exists (select 1 from public.mk_runs where automation_id = a.id and contact_id = p_contact) then return false; end if;
    if a.reentry = 'after_exit' and exists (select 1 from public.mk_runs where automation_id = a.id and contact_id = p_contact and status = 'active') then return false; end if;
  end if;
  insert into public.mk_runs (workspace_id, automation_id, contact_id, step_id, entry_key, context)
  values (a.workspace_id, a.id, p_contact, first_step, p_key, p_context) on conflict do nothing;
  return found;
end;
$$;

create function public.mk_sweep_triggers() returns integer
language plpgsql security definer set search_path = public as $$
declare a record; who uuid; n integer := 0; rules jsonb; key text;
begin
  for a in select x.* from public.mk_automations x join public.mk_workspaces w on w.id = x.workspace_id
           where x.status = 'active' and w.status = 'active' and x.trigger ->> 'type' in ('birthday', 'date_field', 'segment', 'inactive') loop
    begin
      key := '';
      if a.trigger ->> 'type' = 'segment' then
        select s.rules into rules from public.mk_segments s where s.id = (a.trigger ->> 'segment_id')::uuid and s.workspace_id = a.workspace_id;
        if rules is null then raise exception 'The segment that starts this journey was deleted' using errcode = '22023'; end if;
      elsif a.trigger ->> 'type' = 'inactive' then
        rules := jsonb_build_object('match', 'all', 'rules', jsonb_build_array(
          jsonb_build_object('field', 'last_open_at', 'op', 'not_in_last_days', 'value', coalesce(a.trigger ->> 'days', '90')),
          jsonb_build_object('field', 'created_at', 'op', 'not_in_last_days', 'value', coalesce(a.trigger ->> 'days', '90'))));
      else
        -- "days" before (positive) the date; a yearly key lets the same person in again next year
        rules := jsonb_build_object('match', 'all', 'rules', jsonb_build_array(jsonb_build_object(
          'field', case when a.trigger ->> 'type' = 'birthday' then 'birthday' else 'field:' || (a.trigger ->> 'field') end,
          'op', 'anniversary', 'value', coalesce(a.trigger ->> 'days', '0'))));
        key := to_char(current_date + coalesce(public.mk_num(a.trigger ->> 'days'), 0)::int, 'YYYY');
      end if;
      for who in execute format('select c.id from public.mk_contacts c where c.workspace_id = %L and c.status = ''subscribed'' and (%s) and not exists (select 1 from public.mk_runs r where r.automation_id = %L and r.contact_id = c.id and (%L = '''' or r.entry_key = %L)) limit 5000',
          a.workspace_id, public.mk_rule_sql(rules, a.workspace_id), a.id, key, key) loop
        if public.mk_enter(a.id, who, key) then n := n + 1; end if;
      end loop;
    exception when others then
      -- A journey that cannot be read is paused with the reason; everybody else's carry on. Passing trouble, such as a lock, is tried again next time.
      if sqlstate like '22%' or sqlstate like '42%' or sqlstate = 'P0001' then update public.mk_automations set status = 'paused', error = left(sqlerrm, 300), updated_at = now() where id = a.id;
      else raise warning 'Journey %: %', a.id, sqlerrm; end if;
    end;
  end loop;

  with gone as (
    update public.mk_carts k set status = 'abandoned'
    from public.mk_workspaces w
    where w.id = k.workspace_id and k.status = 'open' and k.contact_id is not null and case when jsonb_typeof(k.items) = 'array' then jsonb_array_length(k.items) > 0 else false end
      and k.updated_at < now() - make_interval(mins => coalesce(public.mk_num(w.settings ->> 'cart_minutes'), 60)::int)
    returning k.*)
  insert into public.mk_events (workspace_id, contact_id, type, data)
  select workspace_id, contact_id, 'cart_abandoned', jsonb_build_object('cart_id', id, 'total', total, 'currency', currency, 'items', items, 'url', url) from gone;
  return n;
end;
$$;

-- 6. Results coming back (service) --------------------------------------------------------------------------------
create function public.mk_track(p_message uuid, p_kind text, p_data jsonb default '{}') returns public.mk_messages
language plpgsql security definer set search_path = public as $$
declare m public.mk_messages; first_time boolean;
begin
  select * into m from public.mk_messages where id = p_message for update;
  if m.id is null then return null; end if;
  if p_kind = 'open' then
    first_time := m.opened_at is null;
    update public.mk_messages set opened_at = coalesce(opened_at, now()), open_count = open_count + 1, device = coalesce(device, p_data ->> 'device'), country = coalesce(country, p_data ->> 'country') where id = m.id returning * into m;
    if m.kind <> 'test' then update public.mk_contacts set last_open_at = now(), country = coalesce(country, p_data ->> 'country') where id = m.contact_id; end if;
  elsif p_kind = 'click' then
    first_time := true;
    -- a click proves the message was opened, even when images were blocked
    update public.mk_messages set clicked_at = coalesce(clicked_at, now()), opened_at = coalesce(opened_at, now()), click_count = click_count + 1, open_count = greatest(open_count, 1), device = coalesce(device, p_data ->> 'device'), country = coalesce(country, p_data ->> 'country') where id = m.id returning * into m;
    if m.kind <> 'test' then update public.mk_contacts set last_click_at = now(), last_open_at = now(), country = coalesce(country, p_data ->> 'country') where id = m.contact_id; end if;
  elsif p_kind = 'delivered' then
    first_time := m.delivered_at is null;
    update public.mk_messages set delivered_at = coalesce(delivered_at, now()), status = case when status in ('sending', 'sent') then 'delivered' else status end where id = m.id returning * into m;
  else
    raise exception 'Unknown tracking kind %', p_kind;
  end if;
  if first_time and m.kind <> 'test' and m.contact_id is not null then
    insert into public.mk_events (workspace_id, contact_id, type, message_id, campaign_id, data) values (m.workspace_id, m.contact_id, p_kind, m.id, m.campaign_id, p_data);
  end if;
  return m;
end;
$$;

create function public.mk_opt_out(p_contact uuid, p_channel text, p_reason text, p_message uuid default null, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare c public.mk_contacts; camp uuid;
begin
  select * into c from public.mk_contacts where id = p_contact for update;
  if c.id is null then return; end if;
  if p_channel = 'email' then
    update public.mk_contacts set status = case when p_reason = 'bounce' then 'cleaned' else 'unsubscribed' end, unsubscribed_at = now(), updated_at = now() where id = c.id;
  elsif p_channel = 'sms' then update public.mk_contacts set sms_status = 'unsubscribed', updated_at = now() where id = c.id;
  elsif p_channel = 'whatsapp' then update public.mk_contacts set whatsapp_status = 'unsubscribed', updated_at = now() where id = c.id;
  end if;
  if p_reason in ('bounce', 'complaint') and p_channel in ('email', 'sms', 'whatsapp') and coalesce(case when p_channel = 'email' then c.email else c.phone end, '') <> '' then
    insert into public.mk_suppressions (workspace_id, channel, address, reason) values (c.workspace_id, p_channel, case when p_channel = 'email' then c.email else c.phone end, p_reason) on conflict do nothing;
  end if;
  if p_message is not null then
    update public.mk_messages set
      unsubscribed_at = case when p_reason = 'unsubscribe' then coalesce(unsubscribed_at, now()) else unsubscribed_at end,
      status = case p_reason when 'bounce' then 'bounced' when 'complaint' then 'complained' else status end,
      sent_at = case when p_reason = 'bounce' then coalesce(sent_at, now()) else sent_at end, -- refused at the door still counts as sent, or bounce rates look too good
      error = case when p_reason = 'bounce' then p_note else error end
    where id = p_message returning campaign_id into camp;
  end if;
  update public.mk_messages set status = 'cancelled', error = 'Contact opted out' where contact_id = c.id and channel = p_channel and kind = 'marketing' and status in ('queued', 'held');
  insert into public.mk_consents (workspace_id, contact_id, channel, granted, source) values (c.workspace_id, c.id, p_channel, false, p_reason);
  insert into public.mk_events (workspace_id, contact_id, type, message_id, campaign_id, data) values (c.workspace_id, c.id, p_reason, p_message, camp, jsonb_strip_nulls(jsonb_build_object('channel', p_channel, 'note', p_note)));
end;
$$;

create function public.mk_soft_bounce(p_message uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare who uuid; n smallint;
begin
  update public.mk_messages set status = 'bounced', error = p_note, sent_at = coalesce(sent_at, now()) where id = p_message returning contact_id into who;
  update public.mk_contacts set soft_bounces = soft_bounces + 1 where id = who returning soft_bounces into n;
  if n >= 5 then perform public.mk_opt_out(who, 'email', 'bounce', p_message, 'Five temporary failures'); end if;
end;
$$;

/* Pauses a workspace whose complaints or bounces would damage everyone's sending reputation. */
create function public.mk_guard_reputation() returns integer
language plpgsql security definer set search_path = public as $$
declare r record; n integer := 0;
begin
  for r in select m.workspace_id, count(*) as sent, count(*) filter (where m.status = 'bounced') as bounced, count(*) filter (where m.status = 'complained') as complained
           from public.mk_messages m join public.mk_workspaces w on w.id = m.workspace_id and w.status = 'active'
           where m.sent_at > now() - interval '24 hours' and m.channel = 'email' and m.kind = 'marketing' group by 1
           having count(*) >= 200 and (count(*) filter (where m.status = 'bounced') > count(*) * 0.08 or count(*) filter (where m.status = 'complained') > count(*) * 0.003) loop
    update public.mk_workspaces set status = 'suspended', suspended_reason = format('Paused automatically: %s bounces and %s complaints in %s emails.', r.bounced, r.complained, r.sent) where id = r.workspace_id;
    insert into public.mk_audit_log (workspace_id, action, detail) values (r.workspace_id, 'workspace.suspended', to_jsonb(r));
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- 7. Commerce (service) -------------------------------------------------------------------------------------------
create function public.mk_record_order(ws uuid, o jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare who uuid; ord uuid; is_new boolean; m public.mk_messages; days integer; cart uuid; amount numeric := coalesce(public.mk_num(o ->> 'total'), 0); placed timestamptz := coalesce(public.mk_ts(o ->> 'placed_at'), now()); em text := lower(trim(o ->> 'email')); st text := coalesce(o ->> 'status', 'paid'); before text;
begin
  if em <> '' then
    insert into public.mk_contacts (workspace_id, email, first_name, last_name, status, source) values (ws, em, o ->> 'first_name', o ->> 'last_name', 'transactional', coalesce(o ->> 'source', 'order'))
    on conflict (workspace_id, email) where email is not null do update set first_name = coalesce(public.mk_contacts.first_name, excluded.first_name), last_name = coalesce(public.mk_contacts.last_name, excluded.last_name)
    returning id into who;
  end if;
  select coalesce(public.mk_num(settings ->> 'attribution_days'), 7)::int into days from public.mk_workspaces where id = ws;
  -- last click wins; an open counts only when nothing was clicked
  select * into m from public.mk_messages where contact_id = who and kind = 'marketing' and coalesce(clicked_at, opened_at) between placed - make_interval(days => days) and placed
    order by (clicked_at is not null) desc, coalesce(clicked_at, opened_at) desc limit 1;

  select status into before from public.mk_orders where workspace_id = ws and source = coalesce(o ->> 'source', 'api') and external_id = o ->> 'external_id';
  insert into public.mk_orders (workspace_id, source, external_id, contact_id, total, currency, status, items, message_id, campaign_id, automation_id, placed_at)
  values (ws, coalesce(o ->> 'source', 'api'), o ->> 'external_id', who, amount, coalesce(o ->> 'currency', 'USD'), st, coalesce(o -> 'items', '[]'), m.id, m.campaign_id, m.automation_id, placed)
  on conflict (workspace_id, source, external_id) do update set status = excluded.status, total = excluded.total,
    items = case when jsonb_array_length(excluded.items) > 0 then excluded.items else public.mk_orders.items end -- a later status update often leaves the items out
  returning id, (xmax = 0) into ord, is_new;

  if who is not null then
    update public.mk_contacts c set
      total_spent = coalesce(t.total, 0), orders_count = t.n, last_order_at = t.latest, updated_at = now(),
      -- right away, so journeys and segments that start with a purchase see a customer; mk_refresh_scores refines it later
      lifecycle = case when t.latest is null or t.latest < now() - interval '30 days' or c.lifecycle = 'vip' then c.lifecycle when t.n = 1 then 'customer' else 'repeat' end
    from (select sum(total) as total, count(*) as n, max(placed_at) as latest from public.mk_orders where contact_id = who and status = 'paid') t where c.id = who;
  end if;
  update public.mk_messages x set revenue = coalesce((select sum(total) from public.mk_orders where message_id = x.id and status = 'paid'), 0)
    where x.id = (select message_id from public.mk_orders where id = ord);

  if st = 'paid' and coalesce(before, '') <> 'paid' and who is not null then
    update public.mk_carts set status = case when status = 'abandoned' then 'recovered' else 'ordered' end
      where workspace_id = ws and contact_id = who and status in ('open', 'abandoned') and (o ->> 'cart_id' is null or external_id = o ->> 'cart_id') returning id into cart;
    insert into public.mk_events (workspace_id, contact_id, type, message_id, campaign_id, data)
    values (ws, who, 'order', m.id, m.campaign_id, jsonb_build_object('order_id', ord, 'total', amount, 'currency', coalesce(o ->> 'currency', 'USD'), 'items', coalesce(o -> 'items', '[]')));
  end if;
  return ord;
end;
$$;

create function public.mk_recommend(ws uuid, p_contact uuid, p_limit integer default 3) returns setof public.mk_products
language sql stable set search_path = public as $$
  with mine as (
    select distinct i ->> 'product_id' as pid, lower(i ->> 'title') as title from public.mk_orders o, jsonb_array_elements(o.items) i where o.contact_id = p_contact and o.workspace_id = ws),
  taste as (
    select distinct p.category from public.mk_products p join mine on mine.pid in (p.id::text, p.external_id) or mine.title = lower(p.title) where p.workspace_id = ws and p.category is not null
    union
    select distinct p.category from public.mk_events e join public.mk_products p on p.workspace_id = ws and p.url is not null and position(p.url in e.data::text) > 0
    where e.contact_id = p_contact and e.type in ('click', 'page_view') and e.created_at > now() - interval '180 days'),
  together as (   -- bought in the same baskets as something this person bought
    select other ->> 'product_id' as pid, count(*) as n from public.mk_orders o, jsonb_array_elements(o.items) i, jsonb_array_elements(o.items) other
    where o.workspace_id = ws and i ->> 'product_id' in (select pid from mine) and other ->> 'product_id' <> i ->> 'product_id' group by 1),
  sold as (select i ->> 'product_id' as pid, count(*) as n from public.mk_orders o, jsonb_array_elements(o.items) i where o.workspace_id = ws and o.placed_at > now() - interval '365 days' group by 1)
  select p.* from public.mk_products p
  left join together t on t.pid in (p.id::text, p.external_id) left join sold s on s.pid in (p.id::text, p.external_id)
  where p.workspace_id = ws and p.in_stock
    and not exists (select 1 from mine where mine.pid in (p.id::text, p.external_id) or mine.title = lower(p.title))
  order by coalesce(t.n, 0) desc, (p.category in (select category from taste)) desc nulls last, coalesce(s.n, 0) desc, p.updated_at desc, p.id
  limit least(p_limit, 12);
$$;

-- 8. Scores and predictions (service). Transparent rules over real activity, not a trained model. -------------------
create function public.mk_refresh_scores(ws uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  with act as (
    select contact_id,
      count(*) filter (where opened_at > now() - interval '90 days') as opens, count(*) filter (where clicked_at > now() - interval '90 days') as clicks,
      count(*) filter (where sent_at > now() - interval '90 days') as sent,
      mode() within group (order by extract(hour from opened_at at time zone coalesce((select timezone from public.mk_contacts c where c.id = m.contact_id), (select timezone from public.mk_workspaces where id = ws)))) filter (where opened_at is not null) as hour,
      count(opened_at) as all_opens
    from public.mk_messages m where workspace_id = ws and contact_id is not null and kind = 'marketing' group by contact_id),
  site as (select contact_id, count(*) as n from public.mk_events where workspace_id = ws and type in ('page_view', 'form') and created_at > now() - interval '90 days' group by contact_id),
  buy as (
    select contact_id, count(*) as n, avg(total) as avg_total, max(placed_at) as latest,
      extract(epoch from max(placed_at) - min(placed_at)) / 86400 / greatest(count(*) - 1, 1) as gap
    from public.mk_orders where workspace_id = ws and status = 'paid' and contact_id is not null group by contact_id),
  calc as (
    select c.id,
      least(coalesce(a.opens, 0) * 2 + coalesce(a.clicks, 0) * 5 + coalesce(s.n, 0) + coalesce(b.n, 0) * 20 + public.mk_manual_score(c.fields), 1000)::int as score,
      case when coalesce(a.sent, 0) = 0 then case when c.last_open_at > now() - interval '90 days' then 3 else 0 end
           when a.clicks >= 3 then 5 when a.clicks >= 1 then 4 when a.opens::numeric / a.sent >= 0.5 then 3 when a.opens >= 1 then 2 else 1 end as engagement,
      case when a.all_opens >= 3 then a.hour end as hour,
      b.n as orders, b.avg_total, b.latest, greatest(coalesce(b.gap, 120), 14) as gap
    from public.mk_contacts c left join act a on a.contact_id = c.id left join site s on s.contact_id = c.id left join buy b on b.contact_id = c.id
    where c.workspace_id = ws),
  spend as (select percentile_cont(0.9) within group (order by total_spent) as p90 from public.mk_contacts where workspace_id = ws and orders_count > 0)
  update public.mk_contacts c set
    score = k.score, engagement = k.engagement, best_hour = coalesce(k.hour::smallint, c.best_hour),
    purchase_likelihood = case when k.orders is null then case when k.engagement >= 4 then 'medium' else 'low' end
      when k.latest > now() - make_interval(days => (k.gap * 1.5)::int) and k.engagement >= 2 then 'high' when k.latest > now() - make_interval(days => (k.gap * 3)::int) then 'medium' else 'low' end,
    churn_risk = case when k.orders is not null then case when k.latest < now() - make_interval(days => (k.gap * 3)::int) then 'high' when k.latest < now() - make_interval(days => (k.gap * 1.5)::int) then 'medium' else 'low' end
      when k.engagement <= 1 and c.created_at < now() - interval '90 days' then 'high' when k.engagement <= 2 then 'medium' else 'low' end,
    -- average order × orders expected in the next year, discounted when they have gone quiet
    predicted_value = case when k.orders is null then null else round(k.avg_total * least(365 / k.gap, 12) * case when k.latest < now() - make_interval(days => (k.gap * 3)::int) then 0.1 when k.latest < now() - make_interval(days => (k.gap * 1.5)::int) then 0.5 else 0.9 end, 2) end,
    lifecycle = case when k.orders is not null and k.latest < now() - make_interval(days => (k.gap * 6)::int) then 'lost'
      when k.orders is not null and k.latest < now() - make_interval(days => (k.gap * 3)::int) then 'at_risk'
      when k.orders >= 3 and c.total_spent >= (select p90 from spend) then 'vip' when k.orders >= 2 then 'repeat' when k.orders = 1 then 'customer' when k.engagement >= 3 then 'engaged' else 'lead' end
  from calc k where k.id = c.id;
  get diagnostics n = row_count;
  return n;
end;
$$;
/* Points added by journeys live in fields._points so that a refresh never loses them. */
create function public.mk_manual_score(f jsonb) returns integer language sql immutable as $$ select least(greatest(coalesce(public.mk_num(f ->> '_points'), 0), -100000), 100000)::int $$;

-- 9. Contacts -----------------------------------------------------------------------------------------------------
create function public.mk_merge_contacts(p_keep uuid, p_drop uuid) returns void
language plpgsql set search_path = public as $$
declare k public.mk_contacts; d public.mk_contacts;
begin
  select * into k from public.mk_contacts where id = p_keep for update;
  select * into d from public.mk_contacts where id = p_drop for update;
  if k.id is null or d.id is null or k.workspace_id <> d.workspace_id or k.id = d.id then raise exception 'These contacts cannot be merged' using errcode = '22023'; end if;
  update public.mk_messages set contact_id = k.id where contact_id = d.id and not exists (select 1 from public.mk_messages x where x.contact_id = k.id and x.campaign_id = mk_messages.campaign_id and x.kind = 'marketing');
  update public.mk_events set contact_id = k.id where contact_id = d.id;
  update public.mk_orders set contact_id = k.id where contact_id = d.id;
  update public.mk_carts set contact_id = k.id where contact_id = d.id;
  update public.mk_submissions set contact_id = k.id where contact_id = d.id;
  update public.mk_push_subscriptions set contact_id = k.id where contact_id = d.id;
  update public.mk_runs set contact_id = k.id where contact_id = d.id and not exists (select 1 from public.mk_runs x where x.contact_id = k.id and x.automation_id = mk_runs.automation_id);
  insert into public.mk_list_members (list_id, contact_id, workspace_id) select list_id, k.id, workspace_id from public.mk_list_members where contact_id = d.id on conflict do nothing;
  delete from public.mk_contacts where id = d.id;
  update public.mk_contacts set
    email = coalesce(k.email, d.email), phone = coalesce(k.phone, d.phone), first_name = coalesce(k.first_name, d.first_name), last_name = coalesce(k.last_name, d.last_name),
    language = coalesce(k.language, d.language), country = coalesce(k.country, d.country), city = coalesce(k.city, d.city), birthday = coalesce(k.birthday, d.birthday), notes = nullif(concat_ws(E'\n', k.notes, d.notes), ''),
    tags = array(select distinct unnest(k.tags || d.tags) order by 1), fields = d.fields || k.fields, studio_contact_id = coalesce(k.studio_contact_id, d.studio_contact_id),
    -- the stricter choice wins: merging never re-subscribes anyone
    status = case when 'cleaned' in (k.status, d.status) and k.email = d.email then 'cleaned' when 'unsubscribed' in (k.status, d.status) then 'unsubscribed' else k.status end,
    total_spent = k.total_spent + d.total_spent, orders_count = k.orders_count + d.orders_count, last_order_at = greatest(k.last_order_at, d.last_order_at), updated_at = now()
  where id = k.id;
end;
$$;

create function public.mk_duplicates(ws uuid) returns table (a uuid, b uuid, reason text)
language sql stable set search_path = public as $$
  select x.id, y.id, 'Same phone number' from public.mk_contacts x join public.mk_contacts y on y.workspace_id = ws and y.phone = x.phone and y.created_at > x.created_at where x.workspace_id = ws and x.phone is not null
  union
  select x.id, y.id, 'Same name' from public.mk_contacts x join public.mk_contacts y on y.workspace_id = ws and lower(y.first_name) = lower(x.first_name) and lower(y.last_name) = lower(x.last_name) and (y.created_at, y.id) > (x.created_at, x.id)
  where x.workspace_id = ws and x.last_name is not null and x.first_name is not null
  union
  -- Gmail ignores dots and anything after "+"
  select x.id, y.id, 'Same Gmail inbox' from public.mk_contacts x join public.mk_contacts y on y.workspace_id = ws and (y.created_at, y.id) > (x.created_at, x.id)
    and replace(split_part(split_part(y.email, '@', 1), '+', 1), '.', '') = replace(split_part(split_part(x.email, '@', 1), '+', 1), '.', '')
  where x.workspace_id = ws and x.email like '%@gmail.com' and y.email like '%@gmail.com'
  limit 200;
$$;

/* Erasure on request: personal data goes, anonymous totals stay, and the address can never be re-imported by accident. */
create function public.mk_erase_contact(p_contact uuid) returns void
language plpgsql set search_path = public as $$
declare c public.mk_contacts;
begin
  select * into c from public.mk_contacts where id = p_contact;
  if c.id is null then return; end if;
  if c.email is not null then insert into public.mk_suppressions (workspace_id, channel, address, reason) values (c.workspace_id, 'email', encode(digest(c.email, 'sha256'), 'hex'), 'erased') on conflict do nothing; end if;
  update public.mk_messages set address = 'erased', payload = null, error = null where contact_id = c.id;
  delete from public.mk_contacts where id = c.id;
end;
$$;

-- service
create function public.mk_count(ws uuid, p_entity uuid, p_variant text, p_views integer, p_conversions integer) returns void
language sql security definer set search_path = public as $$
  insert into public.mk_counters (workspace_id, entity_id, variant, views, conversions) values (ws, p_entity, p_variant, p_views, p_conversions)
  on conflict (entity_id, variant, day) do update set views = public.mk_counters.views + excluded.views, conversions = public.mk_counters.conversions + excluded.conversions;
$$;

create function public.mk_hit(p_bucket text, p_limit integer, p_minutes integer default 1) returns boolean   -- true while under the limit; windows of up to a day
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  insert into public.mk_api_hits (bucket, minute, hits) values (p_bucket, to_timestamp(floor(extract(epoch from now()) / (p_minutes * 60)) * (p_minutes * 60)), 1)
  on conflict (bucket, minute) do update set hits = public.mk_api_hits.hits + 1 returning hits into n;
  return n <= p_limit;
end;
$$;

/* What happens to a contact becomes an event, whichever screen, form or API call caused it. Journeys and webhooks
   listen to events. Bulk work (imports, the first copy of the collectors) sets mk.quiet so nobody gets a surprise
   welcome email. */
create function public.mk_contact_events() returns trigger
language plpgsql security definer set search_path = public as $$
declare x text;
begin
  if current_setting('mk.quiet', true) = '1' then return new; end if;
  if new.status = 'subscribed' and (tg_op = 'INSERT' or old.status <> 'subscribed') then
    insert into public.mk_events (workspace_id, contact_id, type, data) values (new.workspace_id, new.id, 'subscribed', jsonb_build_object('source', new.source));
  end if;
  for x in select unnest(new.tags) except select unnest(case when tg_op = 'INSERT' then '{}'::text[] else old.tags end) loop
    insert into public.mk_events (workspace_id, contact_id, type, data) values (new.workspace_id, new.id, 'tag_added', jsonb_build_object('tag', x));
  end loop;
  return new;
end;
$$;
create trigger mk_contact_events after insert or update of status, tags on public.mk_contacts for each row execute function public.mk_contact_events();

create function public.mk_list_events() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if current_setting('mk.quiet', true) = '1' then return new; end if;
  insert into public.mk_events (workspace_id, contact_id, type, data) values (new.workspace_id, new.contact_id, 'list_joined', jsonb_build_object('list_id', new.list_id));
  return new;
end;
$$;
create trigger mk_list_events after insert on public.mk_list_members for each row execute function public.mk_list_events();

/* CSV rows → contacts. Runs as the signed-in editor. Never changes the status of someone who already opted out, and
   never brings back an address that was erased, bounced or complained. */
create function public.mk_import_contacts(ws uuid, p_rows jsonb, p_status text, p_tags text[] default '{}', p_list uuid default null, p_overwrite boolean default true) returns jsonb
language plpgsql set search_path = public as $$
declare r jsonb; em text; ph text; who uuid; fresh boolean; made int := 0; changed int := 0; skipped int := 0; errs jsonb := '[]'; line int := 0; room int; plan jsonb;
begin
  if p_status not in ('subscribed', 'transactional', 'unsubscribed') then raise exception 'Choose a status for the imported contacts' using errcode = '22023'; end if;
  if not public.mk_can(ws, 'editor') and current_user = 'authenticated' then raise exception 'Not allowed' using errcode = '42501'; end if;
  perform set_config('mk.quiet', '1', true);
  select p.contact_limit - (select count(*) from public.mk_contacts c where c.workspace_id = ws and c.status in ('subscribed', 'pending')) into room from public.mk_workspaces w join public.mk_plans p on p.id = w.plan_id where w.id = ws;
  for r in select * from jsonb_array_elements(p_rows) loop
    line := line + 1;
    em := nullif(lower(trim(r ->> 'email')), ''); ph := nullif(regexp_replace(coalesce(r ->> 'phone', ''), '[^0-9+]', '', 'g'), '');
    if em is null or em !~ '^[^@\s,;<>"]+@[^@\s,;<>"]+\.[^@\s,;<>"]{2,}$' or length(em) > 254 then
      skipped := skipped + 1; if jsonb_array_length(errs) < 50 then errs := errs || jsonb_build_object('row', coalesce((r ->> '_row')::int, line), 'value', left(coalesce(em, ''), 80), 'reason', 'Not a valid email address'); end if; continue;
    end if;
    if exists (select 1 from public.mk_suppressions s where s.workspace_id = ws and s.channel = 'email' and s.address in (em, encode(digest(em, 'sha256'), 'hex'))) then
      skipped := skipped + 1; if jsonb_array_length(errs) < 50 then errs := errs || jsonb_build_object('row', coalesce((r ->> '_row')::int, line), 'value', left(em, 80), 'reason', 'On the do-not-contact list'); end if; continue;
    end if;
    select id into who from public.mk_contacts where workspace_id = ws and email = em;
    fresh := who is null;
    if fresh then
      if room is not null and made >= room and p_status = 'subscribed' then
        skipped := skipped + 1; if jsonb_array_length(errs) < 50 then errs := errs || jsonb_build_object('row', coalesce((r ->> '_row')::int, line), 'value', left(em, 80), 'reason', 'The plan''s contact limit is reached'); end if; continue;
      end if;
      insert into public.mk_contacts (workspace_id, email, phone, first_name, last_name, status, tags, fields, language, country, city, birthday, source, consent_at, consent_source)
      values (ws, em, ph, nullif(r ->> 'first_name', ''), nullif(r ->> 'last_name', ''), p_status, array(select distinct unnest(p_tags || array(select jsonb_array_elements_text(coalesce(r -> 'tags', '[]')))) order by 1), coalesce(r -> 'fields', '{}'),
        nullif(lower(r ->> 'language'), ''), nullif(upper(r ->> 'country'), ''), nullif(r ->> 'city', ''), public.mk_ts(r ->> 'birthday')::date, 'import', case when p_status = 'subscribed' then now() end, case when p_status = 'subscribed' then 'import' end)
      returning id into who;
      made := made + 1;
    else
      update public.mk_contacts c set
        phone = case when p_overwrite then coalesce(ph, c.phone) else coalesce(c.phone, ph) end,
        first_name = case when p_overwrite then coalesce(nullif(r ->> 'first_name', ''), c.first_name) else coalesce(c.first_name, nullif(r ->> 'first_name', '')) end,
        last_name = case when p_overwrite then coalesce(nullif(r ->> 'last_name', ''), c.last_name) else coalesce(c.last_name, nullif(r ->> 'last_name', '')) end,
        language = coalesce(nullif(lower(r ->> 'language'), ''), c.language), country = coalesce(nullif(upper(r ->> 'country'), ''), c.country), city = coalesce(nullif(r ->> 'city', ''), c.city),
        birthday = coalesce(public.mk_ts(r ->> 'birthday')::date, c.birthday), fields = case when p_overwrite then c.fields || coalesce(r -> 'fields', '{}') else coalesce(r -> 'fields', '{}') || c.fields end,
        tags = array(select distinct unnest(c.tags || p_tags || array(select jsonb_array_elements_text(coalesce(r -> 'tags', '[]')))) order by 1),
        status = case when p_status = 'unsubscribed' and c.status <> 'cleaned' then 'unsubscribed' when p_status = 'subscribed' and c.status = 'transactional' then 'subscribed' else c.status end, updated_at = now()
      where c.id = who;
      changed := changed + 1;
    end if;
    if p_list is not null then insert into public.mk_list_members (list_id, contact_id, workspace_id) values (p_list, who, ws) on conflict do nothing; end if;
  end loop;
  return jsonb_build_object('created', made, 'updated', changed, 'skipped', skipped, 'errors', errs);
end;
$$;

/* A person signs up themselves (form, landing page, API). Service. Returns { id, status, isNew }.
   p: email, phone, first_name, last_name, fields, tags, language, country, birthday, source, wording, ip_hash, list_id,
      double (ask for confirmation), consent (true when they agreed to marketing), sms */
create function public.mk_subscribe(ws uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.mk_contacts; em text := nullif(lower(trim(p ->> 'email')), ''); ph text := nullif(regexp_replace(coalesce(p ->> 'phone', ''), '[^0-9+]', '', 'g'), ''); wants boolean := coalesce((p ->> 'consent')::boolean, false); target text; is_new boolean := false; t text[] := array(select jsonb_array_elements_text(coalesce(p -> 'tags', '[]')));
begin
  if em is null and ph is null then raise exception 'An email address or phone number is needed' using errcode = '22023'; end if;
  target := case when not wants then 'transactional' when coalesce((p ->> 'double')::boolean, false) then 'pending' else 'subscribed' end;
  select * into c from public.mk_contacts where workspace_id = ws and ((em is not null and email = em) or (em is null and phone = ph)) order by created_at limit 1 for update;
  if c.id is null then
    insert into public.mk_contacts (workspace_id, email, phone, first_name, last_name, status, tags, fields, language, country, city, timezone, birthday, source, consent_at, consent_source)
    values (ws, em, ph, nullif(p ->> 'first_name', ''), nullif(p ->> 'last_name', ''), target, t, coalesce(p -> 'fields', '{}'), nullif(lower(p ->> 'language'), ''), nullif(p ->> 'country', ''), nullif(p ->> 'city', ''), nullif(p ->> 'timezone', ''), public.mk_ts(p ->> 'birthday')::date,
      coalesce(p ->> 'source', 'form'), case when wants then now() end, case when wants then coalesce(p ->> 'source', 'form') end)
    returning * into c;
    is_new := true;
  else
    update public.mk_contacts x set phone = coalesce(ph, x.phone), first_name = coalesce(nullif(p ->> 'first_name', ''), x.first_name), last_name = coalesce(nullif(p ->> 'last_name', ''), x.last_name),
      fields = x.fields || coalesce(p -> 'fields', '{}'), tags = array(select distinct unnest(x.tags || t) order by 1), language = coalesce(nullif(lower(p ->> 'language'), ''), x.language), country = coalesce(x.country, nullif(p ->> 'country', '')),
      birthday = coalesce(public.mk_ts(p ->> 'birthday')::date, x.birthday),
      -- signing up again is new consent; someone already subscribed is not asked to confirm twice
      status = case when not wants or x.status = 'subscribed' then x.status else target end,
      consent_at = case when wants then now() else x.consent_at end, consent_source = case when wants then coalesce(p ->> 'source', 'form') else x.consent_source end,
      unsubscribed_at = case when wants and target = 'subscribed' then null else x.unsubscribed_at end, updated_at = now()
    where x.id = c.id returning * into c;
  end if;
  if wants then
    if target = 'subscribed' and em is not null then delete from public.mk_suppressions where workspace_id = ws and channel = 'email' and address = em and reason in ('unsubscribe', 'manual', 'bounce'); end if;
    if em is not null then insert into public.mk_consents (workspace_id, contact_id, channel, granted, source, wording, ip_hash) values (ws, c.id, 'email', true, coalesce(p ->> 'source', 'form'), left(p ->> 'wording', 1000), p ->> 'ip_hash'); end if;
  end if;
  if ph is not null and coalesce((p ->> 'sms')::boolean, false) then
    update public.mk_contacts set sms_status = 'subscribed', whatsapp_status = 'subscribed' where id = c.id returning * into c;
    insert into public.mk_consents (workspace_id, contact_id, channel, granted, source, wording, ip_hash) values (ws, c.id, 'sms', true, coalesce(p ->> 'source', 'form'), left(p ->> 'wording', 1000), p ->> 'ip_hash');
  end if;
  if nullif(p ->> 'list_id', '') is not null then
    insert into public.mk_list_members (list_id, contact_id, workspace_id) select l.id, c.id, ws from public.mk_lists l where l.id = (p ->> 'list_id')::uuid and l.workspace_id = ws on conflict do nothing;
  end if;
  return jsonb_build_object('id', c.id, 'status', c.status, 'isNew', is_new);
end;
$$;

create function public.mk_confirm(p_contact uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare c public.mk_contacts;
begin
  select * into c from public.mk_contacts where id = p_contact for update;
  if c.id is null or c.status not in ('pending', 'subscribed') then return false; end if;
  if c.status = 'pending' then
    update public.mk_contacts set status = 'subscribed', unsubscribed_at = null, updated_at = now() where id = c.id;
    delete from public.mk_suppressions where workspace_id = c.workspace_id and channel = 'email' and address = c.email and reason in ('unsubscribe', 'manual', 'bounce');
    insert into public.mk_consents (workspace_id, contact_id, channel, granted, source) values (c.workspace_id, c.id, 'email', true, 'confirmed by email');
  end if;
  return true;
end;
$$;

-- 10. Reports -----------------------------------------------------------------------------------------------------
create function public.mk_campaign_stats(p_ids uuid[]) returns table (
  campaign_id uuid, variant text, recipients bigint, sent bigint, delivered bigint, opened bigint, clicked bigint, bounced bigint, complained bigint, unsubscribed bigint, failed bigint, waiting bigint, opens_total bigint, clicks_total bigint, revenue numeric)
language sql stable set search_path = public as $$
  select campaign_id, variant, count(*), count(sent_at), count(*) filter (where sent_at is not null and status not in ('bounced', 'failed')), count(opened_at), count(clicked_at), count(*) filter (where status = 'bounced'),
    count(*) filter (where status = 'complained'), count(unsubscribed_at), count(*) filter (where status in ('failed', 'skipped')), count(*) filter (where status in ('queued', 'held', 'sending')), coalesce(sum(open_count), 0), coalesce(sum(click_count), 0), coalesce(sum(m.revenue), 0)
  from public.mk_messages m where campaign_id = any (p_ids) and kind = 'marketing' group by grouping sets ((campaign_id), (campaign_id, variant)) having not (grouping(variant) = 0 and variant is null);
$$;

create function public.mk_campaign_breakdown(p_campaign uuid) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object(
    'links', (select coalesce(jsonb_agg(x order by x.clicks desc), '[]') from (select data ->> 'url' as url, count(*) as clicks, count(distinct contact_id) as people from public.mk_events where campaign_id = p_campaign and type = 'click' group by 1) x),
    'hours', (select coalesce(jsonb_agg(x order by x.hour), '[]') from (select date_trunc('hour', created_at) as hour, count(*) filter (where type = 'open') as opens, count(*) filter (where type = 'click') as clicks from public.mk_events where campaign_id = p_campaign and type in ('open', 'click') group by 1 order by 1 limit 168) x),
    'devices', (select coalesce(jsonb_agg(x order by x.people desc), '[]') from (select coalesce(device, 'Unknown') as name, count(*) as people from public.mk_messages where campaign_id = p_campaign and opened_at is not null group by 1) x),
    'countries', (select coalesce(jsonb_agg(x order by x.people desc), '[]') from (select coalesce(m.country, 'Unknown') as name, count(*) as people from public.mk_messages m where campaign_id = p_campaign and opened_at is not null group by 1 order by 2 desc limit 30) x));
$$;

create function public.mk_overview(ws uuid, p_from timestamptz, p_to timestamptz) returns jsonb
language sql stable set search_path = public as $$
  with m as (select * from public.mk_messages where workspace_id = ws and kind = 'marketing' and sent_at >= p_from and sent_at < p_to),
  days as (select generate_series(date_trunc('day', p_from), date_trunc('day', p_to - interval '1 second'), interval '1 day') as day)
  select jsonb_build_object(
    'sent', (select count(*) from m), 'delivered', (select count(*) from m where status not in ('bounced', 'failed')), 'opened', (select count(opened_at) from m), 'clicked', (select count(clicked_at) from m),
    'bounced', (select count(*) from m where status = 'bounced'), 'complained', (select count(*) from m where status = 'complained'), 'unsubscribed', (select count(unsubscribed_at) from m),
    'orders', (select count(*) from public.mk_orders where workspace_id = ws and status = 'paid' and placed_at >= p_from and placed_at < p_to),
    'revenue', (select coalesce(sum(total), 0) from public.mk_orders where workspace_id = ws and status = 'paid' and placed_at >= p_from and placed_at < p_to),
    'attributed', (select coalesce(sum(total), 0) from public.mk_orders where workspace_id = ws and status = 'paid' and message_id is not null and placed_at >= p_from and placed_at < p_to),
    'subscribers', (select count(*) from public.mk_contacts where workspace_id = ws and status = 'subscribed'),
    'contacts', (select count(*) from public.mk_contacts where workspace_id = ws),
    'joined', (select count(*) from public.mk_contacts where workspace_id = ws and created_at >= p_from and created_at < p_to),
    'left', (select count(*) from public.mk_contacts where workspace_id = ws and unsubscribed_at >= p_from and unsubscribed_at < p_to),
    'series', (select jsonb_agg(jsonb_build_object('day', to_char(d.day, 'YYYY-MM-DD'),
        'sent', (select count(*) from m where m.sent_at >= d.day and m.sent_at < d.day + interval '1 day'),
        'opened', (select count(*) from m where m.opened_at >= d.day and m.opened_at < d.day + interval '1 day'),
        'clicked', (select count(*) from m where m.clicked_at >= d.day and m.clicked_at < d.day + interval '1 day'),
        'joined', (select count(*) from public.mk_contacts c where c.workspace_id = ws and c.created_at >= d.day and c.created_at < d.day + interval '1 day'),
        'left', (select count(*) from public.mk_contacts c where c.workspace_id = ws and c.unsubscribed_at >= d.day and c.unsubscribed_at < d.day + interval '1 day'),
        'revenue', (select coalesce(sum(o.total), 0) from public.mk_orders o where o.workspace_id = ws and o.status = 'paid' and o.placed_at >= d.day and o.placed_at < d.day + interval '1 day')) order by d.day) from days d),
    'devices', (select coalesce(jsonb_agg(x order by x.people desc), '[]') from (select coalesce(device, 'Unknown') as name, count(*) as people from m where opened_at is not null group by 1) x),
    'countries', (select coalesce(jsonb_agg(x order by x.people desc), '[]') from (select coalesce(country, 'Unknown') as name, count(*) as people from public.mk_contacts where workspace_id = ws and status = 'subscribed' group by 1 order by 2 desc limit 20) x),
    'lifecycle', (select coalesce(jsonb_agg(x order by x.people desc), '[]') from (select lifecycle as name, count(*) as people, coalesce(sum(total_spent), 0) as spent from public.mk_contacts where workspace_id = ws group by 1) x),
    'sources', (select coalesce(jsonb_agg(x order by x.people desc), '[]') from (select coalesce(source, 'Unknown') as name, count(*) as people from public.mk_contacts where workspace_id = ws group by 1 order by 2 desc limit 12) x));
$$;

create function public.mk_automation_stats(p_automation uuid) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object(
    'entered', (select count(*) from public.mk_runs where automation_id = p_automation), 'active', (select count(*) from public.mk_runs where automation_id = p_automation and status = 'active'),
    'completed', (select count(*) from public.mk_runs where automation_id = p_automation and status = 'completed'), 'exited', (select count(*) from public.mk_runs where automation_id = p_automation and status = 'exited'),
    'failed', (select count(*) from public.mk_runs where automation_id = p_automation and status = 'failed'),
    'revenue', (select coalesce(sum(total), 0) from public.mk_orders where automation_id = p_automation and status = 'paid'),
    'steps', (select coalesce(jsonb_object_agg(step_id, n), '{}') from (select step_id, count(*) as n from public.mk_run_log where automation_id = p_automation group by 1) x),
    'waiting', (select coalesce(jsonb_object_agg(step_id, n), '{}') from (select step_id, count(*) as n from public.mk_runs where automation_id = p_automation and status = 'active' and step_id is not null group by 1) x),
    'messages', (select coalesce(jsonb_object_agg(step_id, jsonb_build_object('sent', sent, 'opened', opened, 'clicked', clicked)), '{}') from (select step_id, count(sent_at) as sent, count(opened_at) as opened, count(clicked_at) as clicked from public.mk_messages where automation_id = p_automation and step_id is not null group by 1) x));
$$;

/* Hiding the platform's name is part of some plans. This holds however the setting or the plan is changed. */
create function public.mk_keep_branding() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce((new.white_label ->> 'hide_branding')::boolean, false) and not new.is_studio
     and not coalesce((select (p.features ->> 'white_label')::boolean from public.mk_plans p where p.id = new.plan_id), false) then
    new.white_label := new.white_label || '{"hide_branding": false}';
  end if;
  return new;
end;
$$;
create trigger mk_workspaces_branding before insert or update of plan_id, white_label on public.mk_workspaces for each row execute function public.mk_keep_branding();

/* Adds and removes tags in one step, so that a person and a journey working on the same contact never undo each other. */
create function public.mk_retag(ws uuid, p_ids uuid[], p_add text[], p_remove text[]) returns integer
language plpgsql set search_path = public as $$
declare n integer;
begin
  update public.mk_contacts c set updated_at = now(),
    tags = (select coalesce(array_agg(distinct t order by t), '{}') from unnest(c.tags || coalesce(p_add, '{}')) t where t <> '' and t <> all (coalesce(p_remove, '{}')))
  where c.workspace_id = ws and c.id = any (p_ids);
  get diagnostics n = row_count;
  return n;
end;
$$;

create function public.mk_tag_counts(ws uuid) returns table (tag text, people bigint)
language sql stable set search_path = public as $$ select t, count(*) from public.mk_contacts c, unnest(c.tags) t where c.workspace_id = ws group by t order by 2 desc, 1 limit 500; $$;

-- 11. One contact list: the studio's collectors and its marketing contacts stay in step ------------------------------
create function public.mk_from_studio_contact() returns trigger
language plpgsql security definer set search_path = public as $$
declare ws uuid; em text := lower(trim(new.email));
begin
  if pg_trigger_depth() > 1 then return new; end if;
  select id into ws from public.mk_workspaces where is_studio;
  if ws is null or em is null or em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return new; end if;
  insert into public.mk_contacts (workspace_id, email, phone, first_name, last_name, status, tags, source, consent_at, consent_source, unsubscribed_at, studio_contact_id)
  values (ws, em, new.phone, nullif(split_part(trim(new.name), ' ', 1), ''), nullif(trim(substr(trim(new.name), length(split_part(trim(new.name), ' ', 1)) + 1)), ''),
    case when new.unsubscribed_at is not null then 'unsubscribed' when new.consent_marketing then 'subscribed' else 'transactional' end,
    array_remove(new.tags || case when new.type is null then '{}'::text[] else array[new.type::text] end, ''), coalesce(new.source, 'collectors'), new.consent_at, 'collectors', new.unsubscribed_at, new.id)
  on conflict (workspace_id, email) where email is not null do update set
    phone = coalesce(excluded.phone, public.mk_contacts.phone), first_name = coalesce(excluded.first_name, public.mk_contacts.first_name), last_name = coalesce(excluded.last_name, public.mk_contacts.last_name),
    tags = array(select distinct unnest(public.mk_contacts.tags || excluded.tags) order by 1), studio_contact_id = coalesce(public.mk_contacts.studio_contact_id, excluded.studio_contact_id),
    status = case when public.mk_contacts.status = 'cleaned' then 'cleaned' when tg_op = 'INSERT' and excluded.status = 'transactional' then public.mk_contacts.status
      when tg_op = 'UPDATE' and old.consent_marketing is not distinct from new.consent_marketing and old.unsubscribed_at is not distinct from new.unsubscribed_at then public.mk_contacts.status else excluded.status end,
    consent_at = coalesce(excluded.consent_at, public.mk_contacts.consent_at), unsubscribed_at = excluded.unsubscribed_at, updated_at = now();
  return new;
end;
$$;
create trigger mk_contacts_from_studio after insert or update of name, email, phone, tags, consent_marketing, unsubscribed_at on public.contacts for each row execute function public.mk_from_studio_contact();

create function public.mk_to_studio_contact() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if pg_trigger_depth() > 1 or new.studio_contact_id is null or old.status = new.status then return new; end if;
  if not exists (select 1 from public.mk_workspaces where id = new.workspace_id and is_studio) then return new; end if; -- customers never reach the artist's collectors
  update public.contacts set consent_marketing = (new.status = 'subscribed'), unsubscribed_at = case when new.status in ('unsubscribed', 'cleaned') then coalesce(new.unsubscribed_at, now()) end where id = new.studio_contact_id;
  return new;
end;
$$;
create trigger mk_contacts_to_studio after update of status on public.mk_contacts for each row execute function public.mk_to_studio_contact();

/* Copies the existing collectors in once the studio workspace exists. */
create function public.mk_link_collectors(ws uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not exists (select 1 from public.mk_workspaces where id = ws and is_studio) then return 0; end if;
  perform set_config('mk.quiet', '1', true);
  update public.contacts set tags = tags where email is not null;
  select count(*) into n from public.mk_contacts where workspace_id = ws and studio_contact_id is not null;
  return n;
end;
$$;

/* Archive artworks → products, so works can be dropped into emails. Only what the public website shows. */
create function public.mk_sync_archive(ws uuid, p_site text) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not exists (select 1 from public.mk_workspaces where id = ws and is_studio) then return 0; end if;
  insert into public.mk_products (workspace_id, source, external_id, title, description, url, image_url, price, currency, category, in_stock, updated_at)
  select ws, 'archive', a.id::text, a.title, concat_ws(', ', a.medium, a.dimensions, a.year::text), p_site || '/artworks/' || a.slug, a.image_url, a.price, coalesce(a.currency, 'USD'), coalesce(a.series, a.collection, a.category), a.availability = 'Available', now()
  from public.website_artworks a
  on conflict (workspace_id, source, external_id) do update set title = excluded.title, description = excluded.description, url = excluded.url, image_url = excluded.image_url, price = excluded.price, currency = excluded.currency, category = excluded.category, in_stock = excluded.in_stock, updated_at = now();
  get diagnostics n = row_count;
  update public.mk_products p set in_stock = false where p.workspace_id = ws and p.source = 'archive' and not exists (select 1 from public.website_artworks a where a.id::text = p.external_id);
  return n;
end;
$$;

commit;
