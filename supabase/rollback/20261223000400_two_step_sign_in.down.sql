-- The database stops asking for the second step. Run this BEFORE the marketing rollback. Recovery codes are lost, so
-- people who use two-step sign-in should turn it off first; the website keeps asking for their code.
begin;
create or replace function public.is_studio_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.studio_owners where user_id = auth.uid());
$$;
create or replace function public.mk_role(ws uuid) returns text
language sql stable security definer set search_path = public as $$
  select role from public.mk_members where workspace_id = ws and user_id = auth.uid();
$$;
create or replace function public.mk_can(ws uuid, needed text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.mk_members m
    where m.workspace_id = ws and m.user_id = auth.uid()
      and array_position(array['viewer', 'editor', 'admin', 'owner'], m.role) >= array_position(array['viewer', 'editor', 'admin', 'owner'], needed)
  );
$$;
drop policy if exists mk_members_read on public.mk_members;
create policy mk_members_read on public.mk_members for select to authenticated using (user_id = auth.uid() or public.mk_can(workspace_id, 'viewer'));
drop table if exists public.recovery_codes;
commit;
