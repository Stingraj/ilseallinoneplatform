-- Painting: a diary with a photo a day, the times to be reminded of painting, and the notes the helper passes on.
-- Needs 20261224000000_phone_app.sql.
-- Rollback: supabase/rollback/20261225000000_painting.down.sql

begin;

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

commit;
