-- Certificates of authenticity, quotes and payment reminders, private file sharing, link in bio, studio settings, and
-- exhibitions that keep the order of their works. Safe to run twice.
-- Needs the files before it (20261223000300 is not one of them).
-- Rollback: supabase/rollback/20261226000000_studio_extras.down.sql

begin;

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

commit;
