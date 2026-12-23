import type { Metadata } from 'next';
import { Door } from '@/components/marketing/door';
import { signedIn } from '@/lib/auth/two-step';
import { engineReady, must, service } from '@/lib/marketing/db';
import { under } from '@/lib/marketing/public';
import { sha256 } from '@/lib/marketing/tokens';
import { createClient } from '@/lib/supabase/server';
import { JoinForm } from './join-form';

export const metadata: Metadata = { title: 'Invitation', robots: { index: false }, referrer: 'no-referrer' };
const ROLES: Record<string, string> = { admin: 'an admin', editor: 'an editor', viewer: 'a viewer' };

export default async function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const known = engineReady() && /^[\w-]{20,100}$/.test(token) && (await under(`join-page:${sha256(token).slice(0, 20)}`, 60));
  const invite = known ? await must<{ email: string; role: string; mk_workspaces: { name: string } } | null>(service().from('mk_invites').select('email, role, mk_workspaces(name)').eq('token_hash', sha256(token)).is('accepted_at', null).gt('expires_at', new Date().toISOString()).maybeSingle()) : null;
  if (!invite) return <Door title="This invitation no longer works"><p className="text-sm text-slate-600">It has expired or was already used. Ask the person who invited you for a new one.</p></Door>;
  const { user } = await signedIn(await createClient());
  const mine = user?.email?.toLowerCase() === invite.email;
  return (
    <Door title={`Join ${invite.mk_workspaces.name}`}>
      <p className="text-sm text-slate-600">You are invited as {ROLES[invite.role] ?? invite.role}, with the address <strong className="text-slate-900">{invite.email}</strong>.</p>
      {user && !mine ? <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">You are signed in with another address, {user.email}. Sign out first, then open this link again.</p> : <JoinForm token={token} email={invite.email} signedIn={mine} />}
    </Door>
  );
}
