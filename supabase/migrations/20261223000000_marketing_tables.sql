-- Marketing platform · tables. Additive: nothing existing is changed or dropped.
-- Requires 20261025000000_studio_owner_security.sql and 20261025000100_studio_additive_schema.sql.
-- Reverse with ../rollback/20261223000000_marketing.down.sql. Row-level security is in ..._marketing_security.sql;
-- apply all three marketing files together.
--
-- Every row belongs to a workspace (tenant). Money is in the currency's normal unit (numeric), except plan prices (cents).

begin;

-- 1. Tenancy ------------------------------------------------------------------------------------------------------
create table public.mk_plans (
  id text primary key,
  name text not null,
  description text,
  price_cents integer not null default 0,
  currency text not null default 'USD',
  contact_limit integer,                       -- null = unlimited
  monthly_emails integer,                      -- null = unlimited
  member_limit integer,
  features jsonb not null default '{}',
  stripe_price_id text,
  is_public boolean not null default true,
  sort_order integer not null default 0
);

create table public.mk_workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,60}$'),
  is_studio boolean not null default false,    -- the artist's own workspace, linked to the collectors list
  status text not null default 'active' check (status in ('active', 'suspended', 'archived')),
  suspended_reason text,
  plan_id text not null default 'free' references public.mk_plans (id),
  timezone text not null default 'UTC',
  currency text not null default 'USD',
  from_name text,
  from_email text,
  reply_to text,
  postal_address text,                         -- required in every marketing email (CAN-SPAM)
  brand jsonb not null default '{}',           -- colours, font, logo used by new emails and pages
  white_label jsonb not null default '{}',     -- product_name, logo_url, accent, hide_branding
  settings jsonb not null default '{}',        -- frequency_cap, attribution_days, rate_per_minute, double_opt_in…
  tracking_key text not null unique default encode(gen_random_bytes(12), 'hex'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index mk_workspaces_one_studio on public.mk_workspaces (is_studio) where is_studio;

create table public.mk_members (
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  email text not null,
  role text not null default 'viewer' check (role in ('owner', 'admin', 'editor', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index mk_members_user_idx on public.mk_members (user_id);

create table public.mk_invites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  email text not null,
  role text not null check (role in ('admin', 'editor', 'viewer')),
  token_hash text not null unique,
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.mk_audit_log (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  actor_email text,
  action text not null,
  target text,
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index mk_audit_log_ws_idx on public.mk_audit_log (workspace_id, created_at desc);

create table public.mk_subscriptions (
  workspace_id uuid primary key references public.mk_workspaces (id) on delete cascade,
  status text not null default 'none',
  stripe_customer_id text unique,
  stripe_subscription_id text unique,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  updated_at timestamptz not null default now()
);

create table public.mk_usage (
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  month date not null,
  metric text not null,                        -- email, sms, whatsapp, push, ai
  amount bigint not null default 0,
  primary key (workspace_id, month, metric)
);

create table public.mk_credits (               -- ledger; balance = sum(amount)
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  amount integer not null,
  reason text not null,
  reference text unique,                       -- payment id, so a repeated webhook cannot credit twice
  created_at timestamptz not null default now()
);
create index mk_credits_ws_idx on public.mk_credits (workspace_id);

-- 2. Audience -----------------------------------------------------------------------------------------------------
create table public.mk_contacts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  email text check (email is null or email = lower(trim(email))),
  phone text,
  first_name text,
  last_name text,
  status text not null default 'subscribed' check (status in ('subscribed', 'pending', 'unsubscribed', 'cleaned', 'transactional')),
  sms_status text not null default 'none' check (sms_status in ('none', 'subscribed', 'unsubscribed')),
  whatsapp_status text not null default 'none' check (whatsapp_status in ('none', 'subscribed', 'unsubscribed')),
  tags text[] not null default '{}',
  fields jsonb not null default '{}',
  language text,
  country text,
  city text,
  timezone text,
  birthday date,
  source text,
  notes text,
  score integer not null default 0,
  lifecycle text not null default 'lead' check (lifecycle in ('lead', 'engaged', 'customer', 'repeat', 'vip', 'at_risk', 'lost')),
  engagement smallint not null default 0 check (engagement between 0 and 5),
  purchase_likelihood text check (purchase_likelihood in ('low', 'medium', 'high')),
  churn_risk text check (churn_risk in ('low', 'medium', 'high')),
  predicted_value numeric(14, 2),
  best_hour smallint check (best_hour between 0 and 23),
  total_spent numeric(14, 2) not null default 0,
  orders_count integer not null default 0,
  last_order_at timestamptz,
  last_sent_at timestamptz,
  last_open_at timestamptz,
  last_click_at timestamptz,
  soft_bounces smallint not null default 0,
  consent_at timestamptz,
  consent_source text,
  unsubscribed_at timestamptz,
  external_id text,
  studio_contact_id uuid references public.contacts (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (email is not null or phone is not null or external_id is not null)
);
create unique index mk_contacts_email_key on public.mk_contacts (workspace_id, email) where email is not null;
create unique index mk_contacts_studio_key on public.mk_contacts (studio_contact_id) where studio_contact_id is not null;
create index mk_contacts_phone_idx on public.mk_contacts (workspace_id, phone) where phone is not null;
create index mk_contacts_status_idx on public.mk_contacts (workspace_id, status, created_at desc);
create index mk_contacts_tags_idx on public.mk_contacts using gin (tags);

create table public.mk_fields (                -- custom contact fields
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  key text not null check (key ~ '^[a-z][a-z0-9_]{0,40}$'),
  label text not null,
  type text not null default 'text' check (type in ('text', 'number', 'date', 'dropdown', 'boolean', 'url')),
  options text[] not null default '{}',
  created_at timestamptz not null default now(),
  unique (workspace_id, key)
);

create table public.mk_lists (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  name text not null,
  description text,
  is_public boolean not null default false,    -- offered on the preferences page
  created_at timestamptz not null default now(),
  unique (workspace_id, name)
);
create table public.mk_list_members (
  list_id uuid not null references public.mk_lists (id) on delete cascade,
  contact_id uuid not null references public.mk_contacts (id) on delete cascade,
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (list_id, contact_id)
);
create index mk_list_members_contact_idx on public.mk_list_members (contact_id);

create table public.mk_segments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  name text not null,
  description text,
  rules jsonb not null default '{"match":"all","rules":[]}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.mk_consents (              -- proof of consent, append-only
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  contact_id uuid not null references public.mk_contacts (id) on delete cascade,
  channel text not null check (channel in ('email', 'sms', 'whatsapp', 'push')),
  granted boolean not null,
  source text,
  wording text,
  ip_hash text,
  created_at timestamptz not null default now()
);
create index mk_consents_contact_idx on public.mk_consents (contact_id, created_at desc);

create table public.mk_suppressions (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  channel text not null default 'email' check (channel in ('email', 'sms', 'whatsapp')),
  address text not null,
  reason text not null check (reason in ('bounce', 'complaint', 'unsubscribe', 'manual', 'erased')),
  created_at timestamptz not null default now(),
  unique (workspace_id, channel, address)
);

create table public.mk_imports (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  filename text,
  created_count integer not null default 0,
  updated_count integer not null default 0,
  skipped_count integer not null default 0,
  errors jsonb not null default '[]',
  created_at timestamptz not null default now()
);

-- 3. Content ------------------------------------------------------------------------------------------------------
create table public.mk_templates (             -- workspace_id null = shared template marketplace
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.mk_workspaces (id) on delete cascade,
  name text not null,
  category text not null default 'General',
  description text,
  kind text not null default 'email' check (kind in ('email', 'page')),
  design jsonb,
  html text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index mk_templates_ws_idx on public.mk_templates (workspace_id);

create table public.mk_saved_blocks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  name text not null,
  block jsonb not null,
  created_at timestamptz not null default now()
);

create table public.mk_assets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  name text not null,
  folder text not null default '',
  url text not null,
  path text,                                   -- storage path; null when the file lives elsewhere (archive photographs)
  mime text,
  bytes integer,
  width integer,
  height integer,
  alt text,
  created_at timestamptz not null default now()
);
create index mk_assets_ws_idx on public.mk_assets (workspace_id, created_at desc);

create table public.mk_brand_voices (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  name text not null,
  description text,
  tone text,
  always text,
  never text,
  sample text,
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);

-- 4. Campaigns, automations and the message queue -----------------------------------------------------------------
create table public.mk_campaigns (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  name text not null default 'Untitled campaign',
  channel text not null default 'email' check (channel in ('email', 'sms', 'whatsapp', 'push')),
  kind text not null default 'regular' check (kind in ('regular', 'ab', 'rss')),
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'sending', 'testing', 'paused', 'sent', 'cancelled')),
  archived_at timestamptz,
  audience jsonb not null default '{"all":false}',
  subject text not null default '',
  preheader text not null default '',
  from_name text,
  from_email text,
  reply_to text,
  design jsonb,
  html text,                                   -- set when the author works in raw HTML instead of the builder
  body text,                                   -- SMS, WhatsApp and push text
  link_url text,                               -- push click target
  translations jsonb not null default '{}',    -- { "fr": { subject, preheader, design|body } }
  ab jsonb,                                    -- { metric, test_percent, wait_hours, winner, variants: [...] }
  rss jsonb,                                   -- { url, every, weekday, monthday, hour, last_guid, next_at }
  parent_id uuid references public.mk_campaigns (id) on delete set null,
  schedule_at timestamptz,
  delivery text not null default 'normal' check (delivery in ('normal', 'timewarp', 'optimized')),
  track_opens boolean not null default true,
  track_clicks boolean not null default true,
  utm boolean not null default true,
  show_in_archive boolean not null default false,
  recipient_count integer not null default 0,
  error text,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index mk_campaigns_ws_idx on public.mk_campaigns (workspace_id, created_at desc);
create index mk_campaigns_due_idx on public.mk_campaigns (schedule_at) where status in ('scheduled', 'testing');

create table public.mk_automations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  name text not null default 'Untitled journey',
  status text not null default 'draft' check (status in ('draft', 'active', 'paused')),
  trigger jsonb not null default '{"type":"subscribed"}',
  steps jsonb not null default '[]',
  reentry text not null default 'once' check (reentry in ('once', 'after_exit', 'always')),
  exit_rules jsonb,                            -- leave the journey as soon as the contact matches
  error text,                                  -- why the engine paused it
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index mk_automations_active_idx on public.mk_automations (workspace_id) where status = 'active';

create table public.mk_runs (                  -- one contact travelling through one automation
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  automation_id uuid not null references public.mk_automations (id) on delete cascade,
  contact_id uuid not null references public.mk_contacts (id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'completed', 'exited', 'failed')),
  step_id text,                                -- next step to execute
  due_at timestamptz not null default now(),
  waiting_for jsonb,                           -- { event, url?, campaign? }: an event wakes the run before due_at
  context jsonb not null default '{}',
  entry_key text not null default '',          -- e.g. '2027' for a yearly birthday journey
  attempts smallint not null default 0,
  error text,
  entered_at timestamptz not null default now(),
  finished_at timestamptz
);
create index mk_runs_due_idx on public.mk_runs (due_at) where status = 'active';
create index mk_runs_contact_idx on public.mk_runs (automation_id, contact_id);
create unique index mk_runs_entry_key on public.mk_runs (automation_id, contact_id, entry_key) where entry_key <> '';

create table public.mk_run_log (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  automation_id uuid not null references public.mk_automations (id) on delete cascade,
  run_id uuid not null references public.mk_runs (id) on delete cascade,
  step_id text not null,
  outcome text not null,
  created_at timestamptz not null default now()
);
create index mk_run_log_step_idx on public.mk_run_log (automation_id, step_id);

create table public.mk_messages (              -- queue and permanent delivery record in one
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  contact_id uuid references public.mk_contacts (id) on delete set null,
  campaign_id uuid references public.mk_campaigns (id) on delete cascade,
  automation_id uuid references public.mk_automations (id) on delete cascade,
  run_id uuid references public.mk_runs (id) on delete set null,
  step_id text,
  channel text not null default 'email' check (channel in ('email', 'sms', 'whatsapp', 'push')),
  kind text not null default 'marketing' check (kind in ('marketing', 'transactional', 'test')),
  address text not null,
  variant text,
  payload jsonb,                               -- content of transactional and test messages
  status text not null default 'queued' check (status in ('held', 'queued', 'sending', 'sent', 'delivered', 'bounced', 'complained', 'failed', 'skipped', 'cancelled')),
  priority smallint not null default 5,
  send_after timestamptz not null default now(),
  locked_until timestamptz,
  attempts smallint not null default 0,
  provider text,
  provider_id text,
  error text,
  sent_at timestamptz,
  delivered_at timestamptz,
  opened_at timestamptz,
  clicked_at timestamptz,
  unsubscribed_at timestamptz,
  open_count integer not null default 0,
  click_count integer not null default 0,
  revenue numeric(14, 2) not null default 0,
  device text,
  country text,
  created_at timestamptz not null default now()
);
create unique index mk_messages_campaign_once on public.mk_messages (campaign_id, contact_id) where campaign_id is not null and kind = 'marketing';
create unique index mk_messages_step_once on public.mk_messages (run_id, step_id) where run_id is not null;
create index mk_messages_queue_idx on public.mk_messages (workspace_id, priority, send_after) where status in ('queued', 'sending');
create index mk_messages_campaign_idx on public.mk_messages (campaign_id, status);
create index mk_messages_automation_idx on public.mk_messages (automation_id, step_id) where automation_id is not null;
create index mk_messages_contact_idx on public.mk_messages (contact_id, sent_at desc);
create index mk_messages_provider_idx on public.mk_messages (provider_id) where provider_id is not null;
create index mk_messages_sent_idx on public.mk_messages (workspace_id, sent_at desc) where sent_at is not null;

create table public.mk_events (                -- activity timeline and outbox: the worker reads unprocessed rows
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  contact_id uuid references public.mk_contacts (id) on delete cascade,
  type text not null,
  message_id uuid references public.mk_messages (id) on delete set null,
  campaign_id uuid references public.mk_campaigns (id) on delete set null,
  data jsonb not null default '{}',
  processed boolean not null default false,
  locked_until timestamptz,                    -- a worker is busy with it; after this moment another one may take over
  created_at timestamptz not null default now()
);
create index mk_events_outbox_idx on public.mk_events (id) where not processed;
create index mk_events_contact_idx on public.mk_events (contact_id, created_at desc);
create index mk_events_ws_idx on public.mk_events (workspace_id, type, created_at desc);
create index mk_events_campaign_idx on public.mk_events (campaign_id, type) where campaign_id is not null;

-- 5. Forms, pages, domains ----------------------------------------------------------------------------------------
create table public.mk_domains (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  hostname text not null check (hostname = lower(hostname)),
  kind text not null check (kind in ('sending', 'web')),
  status text not null default 'pending' check (status in ('pending', 'verified', 'failed')),
  verify_token text not null default encode(gen_random_bytes(12), 'hex'),
  dkim_selector text,
  dkim_public text,
  dkim_private_enc text,
  checks jsonb not null default '{}',
  checked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (workspace_id, hostname, kind)
);
-- Anyone can type a name; only one workspace can have proven it. A name without proof never blocks its real owner.
create unique index mk_domains_proven on public.mk_domains (hostname, kind) where status = 'verified';

create table public.mk_forms (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  name text not null default 'Untitled form',
  slug text not null unique default encode(gen_random_bytes(6), 'hex') check (slug ~ '^[a-z0-9-]{4,60}$'),
  kind text not null default 'embedded' check (kind in ('embedded', 'popup', 'survey')),
  status text not null default 'draft' check (status in ('draft', 'live')),
  fields jsonb not null default '[]',
  content jsonb not null default '{}',         -- heading, text, button, success, image, colours, consent wording
  settings jsonb not null default '{}',        -- list_id, tags, double_opt_in, redirect_url, popup { after, scroll, exit }
  variant jsonb,                               -- A/B: { content, split }
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index mk_forms_ws_idx on public.mk_forms (workspace_id);

create table public.mk_submissions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  form_id uuid not null references public.mk_forms (id) on delete cascade,
  contact_id uuid references public.mk_contacts (id) on delete cascade,
  data jsonb not null,
  variant text,
  ip_hash text,
  created_at timestamptz not null default now()
);
create index mk_submissions_form_idx on public.mk_submissions (form_id, created_at desc);
create index mk_submissions_ip_idx on public.mk_submissions (ip_hash, created_at desc);

create table public.mk_pages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  name text not null default 'Untitled page',
  slug text not null check (slug ~ '^[a-z0-9][a-z0-9-]{0,80}$'),
  kind text not null default 'landing' check (kind in ('landing', 'lead', 'thank_you')),
  status text not null default 'draft' check (status in ('draft', 'live')),
  design jsonb,
  variant jsonb,                               -- A/B: { design, split }
  seo jsonb not null default '{}',             -- title, description, image, noindex
  domain_id uuid references public.mk_domains (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, slug)
);

create table public.mk_counters (              -- views and conversions of forms and pages, per day and variant
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  entity_id uuid not null,
  variant text not null default 'a',
  day date not null default current_date,
  views integer not null default 0,
  conversions integer not null default 0,
  primary key (entity_id, variant, day)
);

-- 6. Channels and connections -------------------------------------------------------------------------------------
create table public.mk_connections (           -- one per provider and workspace; secrets are encrypted by the app
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  provider text not null,
  config jsonb not null default '{}',
  secret_enc text,
  status text not null default 'untested' check (status in ('untested', 'connected', 'error', 'disabled')),
  last_error text,
  checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, provider)
);

create table public.mk_social_posts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  body text not null default '',
  media_url text,
  link_url text,
  networks text[] not null default '{}',
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'publishing', 'published', 'partial', 'failed')),
  schedule_at timestamptz,
  results jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index mk_social_posts_due_idx on public.mk_social_posts (schedule_at) where status = 'scheduled';

create table public.mk_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  contact_id uuid references public.mk_contacts (id) on delete cascade,
  endpoint text not null unique,
  keys jsonb not null,
  created_at timestamptz not null default now()
);
create index mk_push_subscriptions_contact_idx on public.mk_push_subscriptions (contact_id);

create table public.mk_ad_audiences (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  name text not null,
  provider text not null check (provider in ('meta', 'google')),
  segment_id uuid references public.mk_segments (id) on delete cascade,
  remote_id text,
  last_count integer,
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);

-- 7. Commerce -----------------------------------------------------------------------------------------------------
create table public.mk_products (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  source text not null default 'manual' check (source in ('manual', 'archive', 'shopify', 'woocommerce', 'feed', 'api')),
  external_id text not null default gen_random_uuid()::text,
  title text not null,
  description text,
  url text,
  image_url text,
  price numeric(14, 2),
  currency text not null default 'USD',
  category text,
  in_stock boolean not null default true,
  updated_at timestamptz not null default now(),
  unique (workspace_id, source, external_id)
);

create table public.mk_orders (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  source text not null default 'api',
  external_id text not null,
  contact_id uuid references public.mk_contacts (id) on delete set null,
  total numeric(14, 2) not null,
  currency text not null default 'USD',
  status text not null default 'paid' check (status in ('paid', 'pending', 'refunded', 'cancelled')),
  items jsonb not null default '[]',           -- [{ product_id, title, quantity, price }]
  message_id uuid references public.mk_messages (id) on delete set null,
  campaign_id uuid references public.mk_campaigns (id) on delete set null,
  automation_id uuid references public.mk_automations (id) on delete set null,
  placed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (workspace_id, source, external_id)
);
create index mk_orders_contact_idx on public.mk_orders (contact_id, placed_at desc);
create index mk_orders_ws_idx on public.mk_orders (workspace_id, placed_at desc);

create table public.mk_carts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  source text not null default 'api',
  external_id text not null,
  contact_id uuid references public.mk_contacts (id) on delete cascade,
  total numeric(14, 2) not null default 0,
  currency text not null default 'USD',
  items jsonb not null default '[]',
  url text,
  status text not null default 'open' check (status in ('open', 'abandoned', 'recovered', 'ordered')),
  updated_at timestamptz not null default now(),
  unique (workspace_id, source, external_id)
);
create index mk_carts_open_idx on public.mk_carts (updated_at) where status = 'open';

-- 8. Developers and reports ---------------------------------------------------------------------------------------
create table public.mk_oauth_apps (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  name text not null,
  client_id text not null unique,
  secret_hash text not null,
  redirect_uris text[] not null,
  created_at timestamptz not null default now()
);
create table public.mk_oauth_codes (
  code_hash text primary key,
  app_id uuid not null references public.mk_oauth_apps (id) on delete cascade,
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  redirect_uri text not null,
  scopes text[] not null,
  challenge text,
  expires_at timestamptz not null
);
create table public.mk_api_keys (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  oauth_app_id uuid references public.mk_oauth_apps (id) on delete cascade,
  name text not null,
  prefix text not null,
  key_hash text not null unique,
  scopes text[] not null default '{read}',
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create table public.mk_api_hits (              -- fixed windows for rate limiting, one minute unless asked otherwise
  bucket text not null,
  minute timestamptz not null,
  hits integer not null default 0,
  primary key (bucket, minute)
);

create table public.mk_webhooks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  url text not null,
  events text[] not null default '{}',         -- empty = every event
  secret_enc text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.mk_webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  webhook_id uuid not null references public.mk_webhooks (id) on delete cascade,
  event text not null,
  body jsonb not null,
  status text not null default 'queued' check (status in ('queued', 'delivered', 'failed')),
  attempts smallint not null default 0,
  next_at timestamptz not null default now(),
  response_status integer,
  error text,
  created_at timestamptz not null default now()
);
create index mk_webhook_deliveries_due_idx on public.mk_webhook_deliveries (next_at) where status = 'queued';

create table public.mk_dashboards (            -- custom report boards
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.mk_workspaces (id) on delete cascade,
  name text not null,
  widgets jsonb not null default '[]',
  created_at timestamptz not null default now()
);

create table public.mk_heartbeat (             -- lets the studio show whether the background worker is running
  id text primary key,
  ran_at timestamptz not null,
  detail jsonb not null default '{}'
);

-- 9. Plans --------------------------------------------------------------------------------------------------------
insert into public.mk_plans (id, name, description, price_cents, contact_limit, monthly_emails, member_limit, features, is_public, sort_order) values
  ('studio', 'Studio', 'The artist''s own workspace. No limits.', 0, null, null, null, '{"automations":true,"ab":true,"api":true,"white_label":true,"ai":true}', false, 0),
  ('free', 'Free', 'Try everything with a small list.', 0, 250, 500, 1, '{"automations":false,"ab":false,"api":false,"white_label":false,"ai":false}', true, 1),
  ('essentials', 'Essentials', 'For regular newsletters.', 1500, 2500, 25000, 3, '{"automations":true,"ab":true,"api":false,"white_label":false,"ai":true}', true, 2),
  ('standard', 'Standard', 'Journeys, testing and the API.', 3500, 10000, 120000, 5, '{"automations":true,"ab":true,"api":true,"white_label":false,"ai":true}', true, 3),
  ('premium', 'Premium', 'White label and large audiences.', 19900, 100000, 1500000, null, '{"automations":true,"ab":true,"api":true,"white_label":true,"ai":true}', true, 4)
on conflict (id) do nothing;

commit;
