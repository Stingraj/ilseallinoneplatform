-- The phone app: which phones get notifications, and which message a reply belongs to.
-- Needs 20261025000100 (enquiries) and the marketing files (reminders are sent by the same worker).
-- Rollback: supabase/rollback/20261224000000_phone_app.down.sql

begin;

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

commit;
