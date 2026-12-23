import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { isStudioOwner } from '@/lib/auth/owner';
import { signedIn } from '@/lib/auth/two-step';
import { isMissingSchema } from '@/lib/studio/data';
import { createClient } from '@/lib/supabase/server';
import { engineReady, service } from './db';
import type { Role, Workspace } from './types';

export const WORKSPACE_COOKIE = 'mk_workspace';
const RANK: Record<Role, number> = { viewer: 0, editor: 1, admin: 2, owner: 3 };
export const atLeast = (role: Role, needed: Role) => RANK[role] >= RANK[needed];

export interface Marketing {
  /** The signed-in session: row-level security applies, so it can only see this person's workspaces. */
  client: SupabaseClient;
  user: User;
  workspace: Workspace;
  role: Role;
  workspaces: { id: string; name: string; role: Role }[];
  /** The person who runs the platform, as opposed to a customer who uses a workspace on it. */
  operator: boolean;
}
export type Session = { state: 'ready'; marketing: Marketing } | { state: 'signed-out' } | { state: 'no-schema' } | { state: 'no-workspace'; user: User; operator: boolean };

export const marketingSession = cache(async (): Promise<Session> => {
  const client = (await createClient()) as unknown as SupabaseClient;
  const { user } = await signedIn(client);
  if (!user) return { state: 'signed-out' };
  const operator = isStudioOwner(user);
  const { data, error } = await client.from('mk_members').select('role, mk_workspaces(*)').eq('user_id', user.id);
  if (error) { if (isMissingSchema(error)) return { state: 'no-schema' }; throw new Error(error.message); }
  const memberships = (data as unknown as { role: Role; mk_workspaces: Workspace }[]).filter((m) => m.mk_workspaces && m.mk_workspaces.status !== 'archived').sort((a, b) => Number(b.mk_workspaces.is_studio) - Number(a.mk_workspaces.is_studio) || a.mk_workspaces.name.localeCompare(b.mk_workspaces.name));
  if (!memberships.length) return { state: 'no-workspace', user, operator };
  const wanted = (await cookies()).get(WORKSPACE_COOKIE)?.value;
  const current = memberships.find((m) => m.mk_workspaces.id === wanted) ?? memberships[0];
  return { state: 'ready', marketing: { client, user, workspace: current.mk_workspaces, role: current.role, operator, workspaces: memberships.map((m) => ({ id: m.mk_workspaces.id, name: m.mk_workspaces.name, role: m.role })) } };
});

/** For pages: the workspace, or a redirect to where the person can get one. */
export async function requireMarketing(needed: Role = 'viewer'): Promise<Marketing> {
  const session = await marketingSession();
  if (session.state === 'signed-out') redirect('/login?next=/studio/marketing');
  if (session.state !== 'ready') redirect('/studio/marketing/start');
  if (!atLeast(session.marketing.role, needed)) redirect('/studio/marketing?error=role');
  return session.marketing;
}

export type Result<T = undefined> = { ok: true; data: T } | { ok: false; error: string };
export class Refused extends Error {}

/** For server actions: checks the role first and turns every failure into a message a person can read. */
export async function act<T>(needed: Role, work: (m: Marketing) => Promise<T>): Promise<Result<T>> {
  try {
    const session = await marketingSession();
    if (session.state !== 'ready') return { ok: false, error: 'Your session has ended. Sign in again.' };
    if (!atLeast(session.marketing.role, needed)) return { ok: false, error: `Only ${needed === 'owner' ? 'the owner' : needed === 'admin' ? 'an admin' : 'an editor'} of this workspace can do that.` };
    return { ok: true, data: await work(session.marketing) };
  } catch (error) {
    if ((error as { digest?: string }).digest?.startsWith('NEXT_')) throw error;
    const message = error instanceof Error ? error.message : String(error);
    if (!(error instanceof Refused)) console.error('Marketing action', message);
    return { ok: false, error: message.slice(0, 400) };
  }
}
/** Reads or writes through the session client, throwing a readable error. */
export async function ask<T>(query: PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>): Promise<T> {
  const { data, error } = await query;
  if (error) throw new Refused(error.code === '42501' || /row-level security|permission denied/i.test(error.message) ? 'Your role does not allow this.' : error.code === '23505' ? 'That already exists.' : error.message);
  return data as T;
}
export async function audit(m: Pick<Marketing, 'workspace' | 'user'>, action: string, target = '', detail: Record<string, unknown> = {}): Promise<void> {
  if (!engineReady()) return;
  await service().from('mk_audit_log').insert({ workspace_id: m.workspace.id, actor_email: m.user.email, action, target: target.slice(0, 200), detail });
}
