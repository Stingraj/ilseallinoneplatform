-- Artist Studio: complete database setup in one file. Built from supabase/migrations by scripts/build-database-setup.py.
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

-- ==== 20261025000000_studio_owner_security ====
-- Artist Studio · security fixes S1–S5 (see DATABASE_CHANGES.md).
-- Apply to a Supabase branch / staging copy first. Reverse with ../rollback/20261025000000_studio_owner_security.down.sql.
--
-- Before this migration "authenticated" meant "admin": any account that could sign in had full access. After it, only
-- users listed in public.studio_owners can change anything. Seed the owner IN THE SAME SESSION, before the dashboard
-- is used, otherwise the studio is read-only for everyone:
--
--   insert into public.studio_owners (user_id)
--   select id from auth.users where lower(email) = lower('<owner email>');
--
-- Kept on purpose until the old deployments are retired (cutover migration):
--   * public SELECT on artist_profile and the public_artworks view, which the old portfolio page still reads.



-- 1. Owner registry ----------------------------------------------------------------------------------------------
create table if not exists public.studio_owners (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.studio_owners enable row level security;
revoke all on public.studio_owners from anon, authenticated;

create or replace function public.is_studio_owner()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.studio_owners where user_id = auth.uid());
$$;
revoke all on function public.is_studio_owner() from public;
grant execute on function public.is_studio_owner() to anon, authenticated;

drop policy if exists "studio_owners_self_read" on public.studio_owners;
create policy "studio_owners_self_read" on public.studio_owners for select to authenticated using (user_id = auth.uid());

-- 2. S2 · artworks: no direct anonymous reads of the base table ---------------------------------------------------
-- Public pages read the public_artworks / website_artworks views, which expose an allow-list of columns.
drop policy if exists "artworks_public_select" on public.artworks;
drop policy if exists "artworks_authenticated_select" on public.artworks;
drop policy if exists "artworks_admin_all" on public.artworks;
drop policy if exists "artworks_owner_all" on public.artworks;
create policy "artworks_owner_all" on public.artworks for all to authenticated
  using (public.is_studio_owner()) with check (public.is_studio_owner());

-- 3. S3 · artist_profile: RLS back on; anyone may read (until cutover), only the owner may write ------------------
alter table public.artist_profile enable row level security;
drop policy if exists "artist_profile_public_read" on public.artist_profile;
drop policy if exists "artist_profile_owner_write" on public.artist_profile;
-- left from the archive: these let every signed-in account change the profile
drop policy if exists "artist_profile_insert" on public.artist_profile;
drop policy if exists "artist_profile_update" on public.artist_profile;
drop policy if exists "artist_profile_delete" on public.artist_profile;
create policy "artist_profile_public_read" on public.artist_profile for select to anon, authenticated using (true);
create policy "artist_profile_owner_write" on public.artist_profile for all to authenticated
  using (public.is_studio_owner()) with check (public.is_studio_owner());
revoke insert, update, delete, truncate on public.artist_profile from anon;

drop policy if exists "artist_profiles_insert" on public.artist_profiles;
drop policy if exists "artist_profiles_update" on public.artist_profiles;
create policy "artist_profiles_insert" on public.artist_profiles for insert to authenticated with check (public.is_studio_owner());
create policy "artist_profiles_update" on public.artist_profiles for update to authenticated
  using (public.is_studio_owner()) with check (public.is_studio_owner());

-- 4. S1 · owner-only writes everywhere that previously trusted any signed-in user ---------------------------------
drop policy if exists "artwork_images_select" on public.artwork_images;
drop policy if exists "artwork_images_insert" on public.artwork_images;
drop policy if exists "artwork_images_update" on public.artwork_images;
drop policy if exists "artwork_images_delete" on public.artwork_images;
create policy "artwork_images_select" on public.artwork_images for select to anon, authenticated
  using (
    public.is_studio_owner()
    or exists (select 1 from public.artworks a where a.id = artwork_images.artwork_id and a.status = 'Available')
  );
drop policy if exists "artwork_images_owner_write" on public.artwork_images;
create policy "artwork_images_owner_write" on public.artwork_images for all to authenticated
  using (public.is_studio_owner()) with check (public.is_studio_owner());

drop policy if exists "exhibitions_insert" on public.exhibitions;
drop policy if exists "exhibitions_update" on public.exhibitions;
drop policy if exists "exhibitions_delete" on public.exhibitions;
drop policy if exists "exhibitions_owner_write" on public.exhibitions;
create policy "exhibitions_owner_write" on public.exhibitions for all to authenticated
  using (public.is_studio_owner()) with check (public.is_studio_owner());

drop policy if exists "exhibition_artworks_insert" on public.exhibition_artworks;
drop policy if exists "exhibition_artworks_delete" on public.exhibition_artworks;
drop policy if exists "exhibition_artworks_owner_write" on public.exhibition_artworks;
create policy "exhibition_artworks_owner_write" on public.exhibition_artworks for all to authenticated
  using (public.is_studio_owner()) with check (public.is_studio_owner());

drop policy if exists "Allow authenticated full access to contacts" on public.contacts;
drop policy if exists "contacts_owner_all" on public.contacts;
create policy "contacts_owner_all" on public.contacts for all to authenticated
  using (public.is_studio_owner()) with check (public.is_studio_owner());

drop policy if exists "Allow authenticated full access to sales" on public.sales;
drop policy if exists "sales_owner_all" on public.sales;
create policy "sales_owner_all" on public.sales for all to authenticated
  using (public.is_studio_owner()) with check (public.is_studio_owner());

drop policy if exists "Allow authenticated full access to invoices" on public.invoices;
drop policy if exists "invoices_owner_all" on public.invoices;
create policy "invoices_owner_all" on public.invoices for all to authenticated
  using (public.is_studio_owner()) with check (public.is_studio_owner());

drop policy if exists "Allow authenticated full access to reminders" on public.reminders;
drop policy if exists "reminders_owner_all" on public.reminders;
create policy "reminders_owner_all" on public.reminders for all to authenticated
  using (public.is_studio_owner()) with check (public.is_studio_owner());

drop policy if exists "Allow authenticated full access to documents" on public.documents;
drop policy if exists "documents_owner_all" on public.documents;
create policy "documents_owner_all" on public.documents for all to authenticated
  using (public.is_studio_owner()) with check (public.is_studio_owner());

drop policy if exists "site_settings_authenticated_read" on public.site_settings;
drop policy if exists "site_settings_authenticated_update" on public.site_settings;
drop policy if exists "site_settings_owner_read" on public.site_settings;
create policy "site_settings_owner_read" on public.site_settings for select to authenticated using (public.is_studio_owner());
drop policy if exists "site_settings_owner_update" on public.site_settings;
create policy "site_settings_owner_update" on public.site_settings for update to authenticated
  using (public.is_studio_owner()) with check (public.is_studio_owner());

-- 5. S4 · private rooms: no public listing (passcodes were readable by anyone) ------------------------------------
-- Viewing rooms are opened server-side after the link token is checked.
drop policy if exists "Allow public select on private_rooms" on public.private_rooms;
drop policy if exists "Allow authenticated full access to private_rooms" on public.private_rooms;
drop policy if exists "private_rooms_owner_all" on public.private_rooms;
create policy "private_rooms_owner_all" on public.private_rooms for all to authenticated
  using (public.is_studio_owner()) with check (public.is_studio_owner());

drop policy if exists "Allow public select on private_room_artworks" on public.private_room_artworks;
drop policy if exists "Allow authenticated full access to private_room_artworks" on public.private_room_artworks;
drop policy if exists "private_room_artworks_owner_all" on public.private_room_artworks;
create policy "private_room_artworks_owner_all" on public.private_room_artworks for all to authenticated
  using (public.is_studio_owner()) with check (public.is_studio_owner());

-- 6. S5 · storage: documents bucket private; uploads and deletes owner-only ---------------------------------------
update storage.buckets set public = false where id = 'documents';

drop policy if exists "Allow public select on documents storage" on storage.objects;
drop policy if exists "Allow authenticated full access to documents storage" on storage.objects;
drop policy if exists "documents_storage_owner_all" on storage.objects;
create policy "documents_storage_owner_all" on storage.objects for all to authenticated
  using (bucket_id = 'documents' and public.is_studio_owner())
  with check (bucket_id = 'documents' and public.is_studio_owner());

drop policy if exists "artwork_images_authenticated_insert" on storage.objects;
drop policy if exists "artwork_images_authenticated_update" on storage.objects;
drop policy if exists "artwork_images_authenticated_delete" on storage.objects;
drop policy if exists "artwork_images_owner_insert" on storage.objects;
create policy "artwork_images_owner_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'artwork-images' and public.is_studio_owner());
drop policy if exists "artwork_images_owner_update" on storage.objects;
create policy "artwork_images_owner_update" on storage.objects for update to authenticated
  using (bucket_id = 'artwork-images' and public.is_studio_owner()) with check (bucket_id = 'artwork-images' and public.is_studio_owner());
drop policy if exists "artwork_images_owner_delete" on storage.objects;
create policy "artwork_images_owner_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'artwork-images' and public.is_studio_owner());

drop policy if exists "artist_profile_authenticated_insert" on storage.objects;
drop policy if exists "artist_profile_authenticated_update" on storage.objects;
drop policy if exists "artist_profile_authenticated_delete" on storage.objects;
drop policy if exists "artist_profile_owner_insert" on storage.objects;
create policy "artist_profile_owner_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'artist-profile' and public.is_studio_owner());
drop policy if exists "artist_profile_owner_update" on storage.objects;
create policy "artist_profile_owner_update" on storage.objects for update to authenticated
  using (bucket_id = 'artist-profile' and public.is_studio_owner()) with check (bucket_id = 'artist-profile' and public.is_studio_owner());
drop policy if exists "artist_profile_owner_delete" on storage.objects;
create policy "artist_profile_owner_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'artist-profile' and public.is_studio_owner());

drop policy if exists "artworks_storage_insert" on storage.objects;
drop policy if exists "artworks_storage_update" on storage.objects;
drop policy if exists "artworks_storage_delete" on storage.objects;
drop policy if exists "artworks_storage_owner_insert" on storage.objects;
create policy "artworks_storage_owner_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'artworks' and public.is_studio_owner());
drop policy if exists "artworks_storage_owner_update" on storage.objects;
create policy "artworks_storage_owner_update" on storage.objects for update to authenticated
  using (bucket_id = 'artworks' and public.is_studio_owner()) with check (bucket_id = 'artworks' and public.is_studio_owner());
drop policy if exists "artworks_storage_owner_delete" on storage.objects;
create policy "artworks_storage_owner_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'artworks' and public.is_studio_owner());

insert into public.studio_owners (user_id)
select u.id from auth.users u, studio_setup s where lower(u.email) = lower(trim(s.owner_email));

-- ==== 20261025000100_studio_additive_schema ====
-- Artist Studio · additive schema for the website, CRM, enquiries, invoices, viewing rooms, campaigns and analytics.
-- Only adds columns, tables, views and policies; nothing existing is dropped or renamed.
-- Requires 20261025000000_studio_owner_security.sql (public.is_studio_owner()).
-- Reverse with ../rollback/20261025000100_studio_additive_schema.down.sql.



-- 1. Artworks: website publishing --------------------------------------------------------------------------------
alter table public.artworks
  add column if not exists slug text,
  add column if not exists is_public boolean;

-- Backfill: only works that are already publicly readable today (status = Available) start out public.
-- Sold, reserved and private works stay off the website until the artist publishes them.
update public.artworks set is_public = (status = 'Available') where is_public is null;
alter table public.artworks alter column is_public set default false;
alter table public.artworks alter column is_public set not null;

-- Stable, readable URLs: title + first 6 characters of the existing ID (IDs are never changed).
update public.artworks
set slug = trim(both '-' from regexp_replace(lower(coalesce(title, 'artwork')), '[^a-z0-9]+', '-', 'g')) || '-' || left(id::text, 6)
where slug is null;
create unique index if not exists artworks_slug_key on public.artworks (slug);

create or replace function public.artworks_set_slug()
returns trigger
language plpgsql
as $$
begin
  if new.slug is null or new.slug = '' then
    new.slug := trim(both '-' from regexp_replace(lower(coalesce(new.title, 'artwork')), '[^a-z0-9]+', '-', 'g'))
      || '-' || left(new.id::text, 6);
  end if;
  return new;
end;
$$;
drop trigger if exists artworks_set_slug on public.artworks;
create trigger artworks_set_slug before insert or update of slug on public.artworks
  for each row execute function public.artworks_set_slug();

-- Website projection: an explicit allow-list. Never add cost, insurance_value, notes, internal_notes, location,
-- consignment_location, acquisition_* or provenance here.
create or replace view public.website_artworks as
select
  a.id,
  a.slug,
  a.title,
  a.medium,
  a.dimensions,
  a.year,
  case when a.status in ('Sold') then 'Sold'
       when a.status in ('Reserved', 'On Loan') then 'Reserved'
       else 'Available' end as availability,
  a.series,
  a.category,
  a.collection,
  a.description,
  a.image_url,
  a.is_featured,
  a.featured_order,
  case when a.is_price_visible and a.status = 'Available' then a.price else null end as price,
  a.currency,
  a.created_at,
  a.updated_at
from public.artworks a
where a.is_public = true
  and a.status not in ('Private', 'Archived');

grant select on public.website_artworks to anon, authenticated;

create or replace view public.website_artwork_images as
select i.id, i.artwork_id, i.image_url, i.thumbnail_url, i.alt_text, i.is_primary, i.sort_order
from public.artwork_images i
join public.artworks a on a.id = i.artwork_id
where a.is_public = true and a.status not in ('Private', 'Archived');

grant select on public.website_artwork_images to anon, authenticated;

-- Some copies of the archive never got these columns, and the view below reads them.
alter table public.artist_profile
  add column if not exists nationality text,
  add column if not exists instagram text,
  add column if not exists website text,
  add column if not exists biography text,
  add column if not exists artist_statement text;

-- Public artist profile without private contact fields (email, phone, studio_address).
create or replace view public.website_artist_profile as
select
  p.id,
  p.full_name,
  coalesce(p.bio, p.biography) as bio,
  coalesce(p.statement, p.artist_statement) as statement,
  p.location,
  p.nationality,
  p.birth_year,
  p.instagram,
  p.website,
  p.profile_photo_url,
  p.updated_at
from public.artist_profile p;

grant select on public.website_artist_profile to anon, authenticated;

-- 2. Exhibitions: publishing --------------------------------------------------------------------------------------
alter table public.exhibitions
  add column if not exists slug text,
  add column if not exists is_published boolean not null default false,
  add column if not exists cover_image_url text,
  add column if not exists external_url text;

update public.exhibitions
set slug = trim(both '-' from regexp_replace(lower(title), '[^a-z0-9]+', '-', 'g')) || '-' || left(id::text, 6)
where slug is null;
create unique index if not exists exhibitions_slug_key on public.exhibitions (slug);

create or replace view public.website_exhibitions as
select e.id, e.slug, e.title, e.venue, e.location, e.start_date, e.end_date, e.description, e.cover_image_url, e.external_url
from public.exhibitions e
where e.is_published = true;

grant select on public.website_exhibitions to anon, authenticated;

create or replace view public.website_exhibition_artworks as
select ea.exhibition_id, w.*
from public.exhibition_artworks ea
join public.exhibitions e on e.id = ea.exhibition_id and e.is_published = true
join public.website_artworks w on w.id = ea.artwork_id;

grant select on public.website_exhibition_artworks to anon, authenticated;

-- 3. Collectors (existing contacts table) -------------------------------------------------------------------------
alter table public.contacts
  add column if not exists location text,
  add column if not exists interests text[] not null default '{}',
  add column if not exists tags text[] not null default '{}',
  add column if not exists source text,
  add column if not exists consent_marketing boolean not null default false,
  add column if not exists consent_at timestamptz,
  add column if not exists unsubscribed_at timestamptz,
  add column if not exists last_contacted_at timestamptz;

-- Not unique: existing rows may already contain duplicates. The app de-duplicates by email before inserting.
create index if not exists contacts_email_lower_idx on public.contacts (lower(email));

create table if not exists public.contact_interactions (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references public.contacts (id) on delete cascade,
  kind text not null default 'note' check (kind in ('note', 'email', 'call', 'meeting', 'enquiry', 'sale', 'viewing_room')),
  summary text not null,
  artwork_id uuid references public.artworks (id) on delete set null,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists contact_interactions_contact_idx on public.contact_interactions (contact_id, occurred_at desc);

-- 4. Enquiries ----------------------------------------------------------------------------------------------------
create table if not exists public.enquiries (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid references public.contacts (id) on delete set null,
  artwork_id uuid references public.artworks (id) on delete set null,
  name text not null,
  email text not null,
  message text not null,
  source_page text,
  status text not null default 'new' check (status in ('new', 'replied', 'follow_up', 'closed', 'spam')),
  ip_hash text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists enquiries_created_idx on public.enquiries (created_at desc);
create index if not exists enquiries_ip_recent_idx on public.enquiries (ip_hash, created_at desc);

-- 5. Invoices: line items and snapshots ---------------------------------------------------------------------------
alter table public.invoices
  add column if not exists contact_id uuid references public.contacts (id) on delete set null,
  add column if not exists currency text not null default 'USD',
  add column if not exists seller jsonb,
  add column if not exists buyer jsonb,
  add column if not exists tax_label text,
  add column if not exists tax_rate numeric(6, 3) not null default 0,
  add column if not exists notes text;

create table if not exists public.invoice_items (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices (id) on delete cascade,
  artwork_id uuid references public.artworks (id) on delete set null,
  description text not null,
  quantity numeric(10, 2) not null default 1,
  unit_amount numeric(12, 2) not null,
  sort_order integer not null default 0
);

-- 6. Viewing rooms (existing private_rooms) -----------------------------------------------------------------------
alter table public.private_rooms
  add column if not exists slug text,
  add column if not exists token_hash text,
  add column if not exists contact_id uuid references public.contacts (id) on delete set null,
  add column if not exists revoked_at timestamptz,
  add column if not exists intro text;
create unique index if not exists private_rooms_token_hash_key on public.private_rooms (token_hash) where token_hash is not null;

create table if not exists public.viewing_room_access_log (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.private_rooms (id) on delete cascade,
  accessed_at timestamptz not null default now(),
  user_agent text
);

-- 7. Email campaign history and analytics ---------------------------------------------------------------------------
create table if not exists public.email_campaign_log (
  id uuid primary key default gen_random_uuid(),
  subject text not null,
  recipient_count integer not null,
  dispatch_mode text not null check (dispatch_mode in ('test', 'live')),
  http_status integer,
  succeeded boolean not null default false,
  created_at timestamptz not null default now()
);

-- Consent-aware, anonymous counts only: no names, emails or IP addresses.
create table if not exists public.analytics_events (
  id bigint generated always as identity primary key,
  event text not null check (event in ('page_view', 'artwork_view', 'enquiry', 'newsletter_signup', 'viewing_room_open')),
  path text,
  artwork_id uuid references public.artworks (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists analytics_events_created_idx on public.analytics_events (created_at desc);
create index if not exists analytics_events_artwork_idx on public.analytics_events (artwork_id, created_at desc);

-- 8. RLS for the new tables: owner-only. Public writes (enquiries, events, room log) go through validated server
--    routes that use the service role key, so anon gets no table access at all.
alter table public.contact_interactions enable row level security;
alter table public.enquiries enable row level security;
alter table public.invoice_items enable row level security;
alter table public.viewing_room_access_log enable row level security;
alter table public.email_campaign_log enable row level security;
alter table public.analytics_events enable row level security;

do $$
declare t text;
begin
  foreach t in array array['contact_interactions', 'enquiries', 'invoice_items', 'viewing_room_access_log', 'email_campaign_log', 'analytics_events']
  loop
    execute format('drop policy if exists %I on public.%I', t || '_owner_all', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (public.is_studio_owner()) with check (public.is_studio_owner())',
      t || '_owner_all', t
    );
    execute format('revoke all on public.%I from anon', t);
  end loop;
end;
$$;

-- ==== 20261223000000_marketing_tables ====
-- Marketing platform · tables. Additive: nothing existing is changed or dropped.
-- Requires 20261025000000_studio_owner_security.sql and 20261025000100_studio_additive_schema.sql.
-- Reverse with ../rollback/20261223000000_marketing.down.sql. Row-level security is in ..._marketing_security.sql;
-- apply all three marketing files together.
--
-- Every row belongs to a workspace (tenant). Money is in the currency's normal unit (numeric), except plan prices (cents).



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

-- ==== 20261223000100_marketing_functions ====
-- Marketing platform · functions. Requires ..._marketing_tables.sql.
-- Functions marked "service" run with the service role from server routes only; the security migration revokes them
-- from browsers. The others are SECURITY INVOKER, so row-level security applies to whoever calls them.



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

-- ==== 20261223000200_marketing_security ====
-- Marketing platform · row-level security. Requires the two migrations before it.
-- Members see only their own workspaces. Viewers read, editors change content and contacts, admins manage the workspace.
-- Secrets (encrypted keys, hashes) are never readable by a browser session, whatever the role.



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

-- ==== 20261223000400_two_step_sign_in ====
-- Two-step sign-in. Supabase Auth keeps the authenticator apps and checks the codes. This file makes the database insist
-- on the code as well: a stolen password alone also opens a session, and that session can talk to the API directly,
-- without ever seeing the sign-in page. Nothing changes for people who have not turned two-step sign-in on.
-- Needs the three marketing files. Does not need 20261223000300.
-- Rollback: supabase/rollback/20261223000400_two_step_sign_in.down.sql



-- Every rule on the studio's and the marketing platform's tables, functions and files asks one of these three. The last
-- condition is the new one: the session has passed the second step, or the person does not use one. It is written out
-- each time, because these run once per row, and calling a shared function from them made long lists eight times slower.
create or replace function public.is_studio_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.studio_owners where user_id = auth.uid())
    and (coalesce(auth.jwt() ->> 'aal', '') = 'aal2' or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified'));
$$;
create or replace function public.mk_role(ws uuid) returns text
language sql stable security definer set search_path = public as $$
  select role from public.mk_members where workspace_id = ws and user_id = auth.uid()
    and (coalesce(auth.jwt() ->> 'aal', '') = 'aal2' or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified'));
$$;
create or replace function public.mk_can(ws uuid, needed text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.mk_members m
    where m.workspace_id = ws and m.user_id = auth.uid()
      and array_position(array['viewer', 'editor', 'admin', 'owner'], m.role) >= array_position(array['viewer', 'editor', 'admin', 'owner'], needed)
  ) and (coalesce(auth.jwt() ->> 'aal', '') = 'aal2' or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified'));
$$;
-- The one rule that looked at the person directly. mk_can covers everyone's own membership too.
drop policy if exists mk_members_read on public.mk_members;
create policy mk_members_read on public.mk_members for select to authenticated using (public.mk_can(workspace_id, 'viewer'));

-- For a lost phone. One code per person, stored as a hash. Using it removes the authenticator and the code.
create table public.recovery_codes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  code_hash text not null,
  created_at timestamptz not null default now()
);
alter table public.recovery_codes enable row level security;
revoke all on public.recovery_codes from anon, authenticated;
grant all on public.recovery_codes to service_role;
comment on table public.recovery_codes is 'Two-step sign-in: hashed recovery codes. Reached by the server only; no session may read it.';

-- ==== 20261224000000_phone_app ====
-- The phone app: which phones get notifications, and which message a reply belongs to.
-- Needs 20261025000100 (enquiries) and the marketing files (reminders are sent by the same worker).
-- Rollback: supabase/rollback/20261224000000_phone_app.down.sql



create table if not exists public.app_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- The address of this phone at Apple, Google, Mozilla or Microsoft, and the keys only that phone can read with.
  endpoint text not null unique check (length(endpoint) between 10 and 1000),
  keys jsonb not null,
  timezone text not null default 'UTC' check (length(timezone) <= 60),
  -- The last day on which the morning reminder was looked at, in the phone's own time zone.
  reminded_on date,
  created_at timestamptz not null default now(),
  seen_at timestamptz not null default now()
);
create index if not exists app_devices_user_idx on public.app_devices (user_id);

-- Only the server reads and writes this table: with an address and its keys, anyone could send notifications.
alter table public.app_devices enable row level security;
revoke all on public.app_devices from anon, authenticated;
grant all on public.app_devices to service_role;

alter table public.contact_interactions add column if not exists enquiry_id uuid references public.enquiries (id) on delete set null;
create index if not exists contact_interactions_enquiry_idx on public.contact_interactions (enquiry_id) where enquiry_id is not null;

-- ==== 20261225000000_painting ====
-- Painting: a diary with a photo a day, the times to be reminded of painting, and the notes the helper passes on.
-- Needs 20261224000000_phone_app.sql.
-- Rollback: supabase/rollback/20261225000000_painting.down.sql



create table if not exists public.painting_diary (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(title) between 1 and 300),
  started_on date not null,
  days smallint not null default 30 check (days between 1 and 365),
  finished_on date,
  created_at timestamptz not null default now()
);
-- The picture itself is in the bucket below, as <diary_id>/<id>.jpg.
create table if not exists public.painting_photos (
  id uuid primary key,
  diary_id uuid not null references public.painting_diary (id) on delete cascade,
  taken_on date not null,
  created_at timestamptz not null default now()
);
create index if not exists painting_photos_diary_idx on public.painting_photos (diary_id, taken_on);

-- One row. 0 is Sunday. The time is the one on the phone's own clock.
create table if not exists public.painting_times (
  id text primary key default 'times' check (id = 'times'),
  is_on boolean not null default false,
  days smallint[] not null default '{}' check (days <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]),
  at time not null default '10:00',
  updated_at timestamptz not null default now()
);
-- The last day on which this phone was told that it is time to paint.
alter table public.app_devices add column if not exists painting_on date;

-- What somebody close wants the helper to say. A note that ends with a question mark can be answered once.
create table if not exists public.helper_notes (
  id uuid primary key default gen_random_uuid(),
  text text not null check (length(text) between 1 and 300),
  answer text check (length(answer) <= 2000),
  answered_at timestamptz,
  created_at timestamptz not null default now()
);

-- Only the owner of the studio, and never a visitor.
do $$
declare name text;
begin
  foreach name in array array['painting_diary', 'painting_photos', 'painting_times', 'helper_notes'] loop
    execute format('alter table public.%I enable row level security', name);
    execute format('revoke all on public.%I from anon', name);
    execute format('grant select, insert, update, delete on public.%I to authenticated', name);
    execute format('grant all on public.%I to service_role', name);
    execute format('drop policy if exists %I on public.%I', name || '_owner_all', name);
    execute format('create policy %I on public.%I for all to authenticated using (public.is_studio_owner()) with check (public.is_studio_owner())', name || '_owner_all', name);
  end loop;
end $$;

-- Unfinished paintings are nobody's business yet: a private bucket.
insert into storage.buckets (id, name, public) values ('painting-diary', 'painting-diary', false) on conflict (id) do update set public = false;
drop policy if exists "painting_diary_storage_owner_all" on storage.objects;
create policy "painting_diary_storage_owner_all" on storage.objects for all to authenticated
  using (bucket_id = 'painting-diary' and public.is_studio_owner()) with check (bucket_id = 'painting-diary' and public.is_studio_owner());

-- ==== 20261226000000_studio_extras ====
-- Certificates of authenticity, quotes and payment reminders, private file sharing, link in bio, studio settings, and
-- exhibitions that keep the order of their works. Safe to run twice.
-- Needs the files before it (20261223000300 is not one of them).
-- Rollback: supabase/rollback/20261226000000_studio_extras.down.sql



-- 1. Settings: one row -------------------------------------------------------------------------------------------
create table if not exists public.studio_settings (
  id boolean primary key default true check (id),
  timezone text not null default 'UTC' check (length(timezone) between 1 and 64),
  locale text not null default 'en-GB' check (length(locale) between 2 and 16),
  -- Off until the owner turns them on. The days are counted from the due date.
  payment_reminders_enabled boolean not null default false,
  payment_reminder_days integer[] not null default '{3,10,21}' check (cardinality(payment_reminder_days) between 1 and 10),
  updated_at timestamptz not null default now()
);
insert into public.studio_settings (id) values (true) on conflict do nothing;

-- 2. Certificates of authenticity --------------------------------------------------------------------------------
-- The code is printed on the certificate. It is random, so that nobody can go through all certificates by counting.
create table if not exists public.artwork_certificates (
  id uuid primary key default gen_random_uuid(),
  artwork_id uuid references public.artworks (id) on delete set null,
  certificate_number text not null unique,
  verify_code text not null unique check (verify_code ~ '^[A-Za-z0-9_-]{16}$'),
  details jsonb not null,                      -- the work as it was described on the day of issue
  contact_id uuid references public.contacts (id) on delete set null,
  issued_to text check (length(issued_to) <= 200),
  issued_on date not null default current_date,
  revoked_at timestamptz,
  revoke_reason text check (length(revoke_reason) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists artwork_certificates_artwork_idx on public.artwork_certificates (artwork_id, created_at desc);

-- 3. Quotes, the day of payment, reminders -----------------------------------------------------------------------
alter table public.invoices
  add column if not exists kind text not null default 'invoice' check (kind in ('invoice', 'quote')),
  add column if not exists valid_until date,
  add column if not exists paid_at timestamptz,
  add column if not exists converted_invoice_id uuid references public.invoices (id) on delete set null;
alter table public.invoices drop constraint if exists invoices_status_check;
alter table public.invoices add constraint invoices_status_check check (
  (kind = 'invoice' and status in ('unpaid', 'paid', 'overdue', 'cancelled'))
  or (kind = 'quote' and status in ('open', 'accepted', 'declined', 'expired'))
);

-- A row is written before the email goes out. A stage can be claimed once per invoice, and by hand once per hour.
create table if not exists public.invoice_reminders (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices (id) on delete cascade,
  stage smallint check (stage between 1 and 365),  -- how many days after the due date it was due; null: sent by hand
  state text not null default 'sending' check (state in ('sending', 'sent', 'failed')),
  error text,
  created_at timestamptz not null default now()
);
create unique index if not exists invoice_reminders_stage_key on public.invoice_reminders (invoice_id, stage) where stage is not null;
create unique index if not exists invoice_reminders_hour_key on public.invoice_reminders (invoice_id, date_trunc('hour', created_at at time zone 'UTC')) where stage is null and state <> 'failed';

-- 4. Private file sharing ----------------------------------------------------------------------------------------
-- Only a hash of the link is kept, as with viewing rooms.
create table if not exists public.file_shares (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 1 and 200),
  message text check (length(message) <= 4000),
  token_hash text not null unique,
  passcode text check (length(passcode) between 6 and 200),
  contact_id uuid references public.contacts (id) on delete set null,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
-- Either a file in the private bucket "documents", or the picture of an artwork.
create table if not exists public.file_share_items (
  id uuid primary key default gen_random_uuid(),
  share_id uuid not null references public.file_shares (id) on delete cascade,
  storage_path text,
  artwork_id uuid references public.artworks (id) on delete cascade,
  file_name text not null check (length(file_name) between 1 and 200),
  size_bytes bigint,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  check ((storage_path is not null) <> (artwork_id is not null)),
  check (storage_path like 'shares/' || share_id || '/%')
);
create index if not exists file_share_items_share_idx on public.file_share_items (share_id, sort_order);
create table if not exists public.file_share_downloads (
  id uuid primary key default gen_random_uuid(),
  share_id uuid not null references public.file_shares (id) on delete cascade,
  item_id uuid references public.file_share_items (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists file_share_downloads_share_idx on public.file_share_downloads (share_id, created_at desc);
insert into storage.buckets (id, name, public) values ('documents', 'documents', false) on conflict (id) do update set public = false;

-- 5. Link in bio -------------------------------------------------------------------------------------------------
create table if not exists public.website_links (
  id uuid primary key default gen_random_uuid(),
  label text not null check (length(btrim(label)) between 1 and 80),
  url text not null check (url ~ '^(https://|mailto:)' and length(url) <= 500),
  sort_order integer not null default 0,
  is_visible boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create or replace view public.website_links_public as
  select label, url, sort_order from public.website_links where is_visible;
grant select on public.website_links_public to anon, authenticated;

-- 6. Exhibitions -------------------------------------------------------------------------------------------------
alter table public.exhibition_artworks add column if not exists position integer not null default 0;
alter table public.exhibitions
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists invitation_campaign_id uuid references public.mk_campaigns (id) on delete set null;

-- Saves a show and the complete, ordered list of its works together, or nothing. p_seen is the "updated_at" the editor
-- had on screen: when somebody saved in the meantime, their work is not overwritten.
-- The errors are plain (P0001) on purpose: the data API repeats a call by itself when it sees a serialization error.
create or replace function public.save_exhibition(p_id uuid, p_seen timestamptz, p_fields jsonb, p_artwork_ids uuid[]) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_id uuid := p_id;
  v_current timestamptz;
  v_start date := nullif(p_fields ->> 'start_date', '')::date;
  v_end date := nullif(p_fields ->> 'end_date', '')::date;
  v_title text := btrim(coalesce(p_fields ->> 'title', ''));
begin
  if not public.is_studio_owner() then raise exception 'not_owner'; end if;
  if v_title = '' then raise exception 'title_required'; end if;
  if v_start > v_end then raise exception 'end_before_start'; end if;
  if exists (select 1 from unnest(p_artwork_ids) a where not exists (select 1 from public.artworks w where w.id = a)) then raise exception 'unknown_artwork'; end if;

  if p_id is null then
    insert into public.exhibitions (title) values (v_title) returning id into v_id;
  else
    select updated_at into v_current from public.exhibitions where id = p_id for update;
    if not found then raise exception 'not_found'; end if;
    if p_seen is not null and v_current is distinct from p_seen then raise exception 'stale_edit'; end if;
  end if;
  update public.exhibitions set
    title = v_title, start_date = v_start, end_date = v_end,
    slug = coalesce(slug, nullif(p_fields ->> 'slug', '') || '-' || left(id::text, 6)), -- an address never changes
    venue = nullif(p_fields ->> 'venue', ''), location = nullif(p_fields ->> 'location', ''),
    description = nullif(p_fields ->> 'description', ''),
    cover_image_url = nullif(p_fields ->> 'cover_image_url', ''), external_url = nullif(p_fields ->> 'external_url', ''),
    is_published = coalesce((p_fields ->> 'is_published')::boolean, false), updated_at = clock_timestamp()
  where id = v_id;

  delete from public.exhibition_artworks where exhibition_id = v_id;
  insert into public.exhibition_artworks (exhibition_id, artwork_id, position)
  select v_id, a, min(i) from unnest(p_artwork_ids) with ordinality t (a, i) group by a;
  return v_id;
end $$;
revoke all on function public.save_exhibition(uuid, timestamptz, jsonb, uuid[]) from public, anon;
grant execute on function public.save_exhibition(uuid, timestamptz, jsonb, uuid[]) to authenticated;

create or replace view public.website_exhibition_artworks as
select ea.exhibition_id, w.*, ea.position
from public.exhibition_artworks ea
join public.exhibitions e on e.id = ea.exhibition_id and e.is_published = true
join public.website_artworks w on w.id = ea.artwork_id;

-- 7. Only the owner of the studio, and never a visitor. The public pages ask the server, which checks the link or code.
do $$
declare name text;
begin
  foreach name in array array['studio_settings', 'artwork_certificates', 'invoice_reminders', 'file_shares', 'file_share_items', 'file_share_downloads', 'website_links'] loop
    execute format('alter table public.%I enable row level security', name);
    execute format('revoke all on public.%I from anon', name);
    execute format('grant select, insert, update, delete on public.%I to authenticated', name);
    execute format('grant all on public.%I to service_role', name);
    execute format('drop policy if exists %I on public.%I', name || '_owner_all', name);
    execute format('create policy %I on public.%I for all to authenticated using (public.is_studio_owner()) with check (public.is_studio_owner())', name || '_owner_all', name);
  end loop;
end $$;

-- 8. The public views are for reading only -----------------------------------------------------------------------
-- Supabase lets every visitor write to new views as well, and a view on a single table hands such a change on to the
-- table, past its access rules. That goes for the views of the earlier files too, and for the one of the old site.
do $$
declare name text;
begin
  for name in select viewname from pg_views where schemaname = 'public' and (viewname like 'website\_%' or viewname = 'public_artworks') loop
    execute format('revoke insert, update, delete, truncate, references, trigger on public.%I from public, anon, authenticated', name);
  end loop;
end $$;

notify pgrst, 'reload schema';
commit;

select 'SETUP COMPLETE' as result,
       (select string_agg(u.email, ', ') from public.studio_owners o join auth.users u on u.id = o.user_id) as owner,
       (select count(*) from pg_tables where schemaname = 'public' and tablename like 'mk\_%') as marketing_tables,
       (select count(*) from public.artworks) as artworks,
       (select count(*) from pg_tables where schemaname = 'studio_backup') as tables_backed_up;
