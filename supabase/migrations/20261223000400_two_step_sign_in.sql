-- Two-step sign-in. Supabase Auth keeps the authenticator apps and checks the codes. This file makes the database insist
-- on the code as well: a stolen password alone also opens a session, and that session can talk to the API directly,
-- without ever seeing the sign-in page. Nothing changes for people who have not turned two-step sign-in on.
-- Needs the three marketing files. Does not need 20261223000300.
-- Rollback: supabase/rollback/20261223000400_two_step_sign_in.down.sql

begin;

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

commit;
