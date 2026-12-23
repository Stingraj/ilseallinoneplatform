import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Door } from '@/components/marketing/door';
import { SCOPES } from '@/lib/marketing/api';
import { atLeast, marketingSession } from '@/lib/marketing/context';
import { engineReady, must, service } from '@/lib/marketing/db';
import { Consent } from './consent';

export const metadata: Metadata = { title: 'Give access', robots: { index: false } };
const Stop = ({ children }: { children: string }) => <Door title="This request cannot be granted"><p className="text-sm text-slate-600">{children}</p></Door>;

/** OAuth 2.0 authorization endpoint. Problems are shown here and never sent on, because the return address may not be trustworthy. */
export default async function AuthorizePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const q = (key: string) => (typeof raw[key] === 'string' ? (raw[key] as string) : '');
  if (!engineReady()) return <Stop>The API is not set up on this website yet.</Stop>;
  const app = await must<{ name: string; redirect_uris: string[] } | null>(service().from('mk_oauth_apps').select('name, redirect_uris').eq('client_id', q('client_id')).maybeSingle());
  if (!app) return <Stop>The app that sent you here is not registered.</Stop>;
  if (!app.redirect_uris.includes(q('redirect_uri'))) return <Stop>The app asked to be answered at an address it did not register.</Stop>;
  if (q('response_type') !== 'code') return <Stop>The app asked in a way that is not supported. Its maker needs to use response_type=code.</Stop>;
  if (q('code_challenge') && q('code_challenge_method') !== 'S256') return <Stop>The app must use the S256 method for its code challenge.</Stop>;
  const scopes = [...new Set((q('scope') || 'read').split(/[\s,]+/).filter(Boolean))];
  if (scopes.some((s) => !Object.hasOwn(SCOPES, s))) return <Stop>The app asked for a permission that does not exist.</Stop>;
  const request = { client_id: q('client_id'), redirect_uri: q('redirect_uri'), scope: scopes.join(' '), state: q('state'), code_challenge: q('code_challenge') };
  const session = await marketingSession();
  if (session.state === 'signed-out') redirect(`/login?next=${encodeURIComponent(`/oauth/authorize?${new URLSearchParams({ response_type: 'code', ...request, ...(request.code_challenge ? { code_challenge_method: 'S256' } : {}) })}`)}`);
  if (session.state !== 'ready') return <Stop>Your account has no workspace yet.</Stop>;
  const { workspace, workspaces } = session.marketing;
  const mine = workspaces.filter((w) => atLeast(w.role, 'admin'));
  if (!mine.length) return <Stop>Only an admin of a workspace can give an app access to it.</Stop>;
  return (
    <Door title={`Give “${app.name}” access?`}>
      <p className="text-sm text-slate-600">After you allow it, you return to <strong className="break-all text-slate-900">{new URL(request.redirect_uri).host}</strong>. The app can then:</p>
      <ul className="list-disc space-y-1 pl-5 text-sm text-slate-800">{scopes.map((s) => <li key={s}>{SCOPES[s]}</li>)}</ul>
      <Consent request={request} workspaces={mine.map(({ id, name }) => ({ id, name }))} current={workspace.id} />
      <p className="text-xs text-slate-500">Only continue if you know this app and started this yourself. You can take the access back under Developers.</p>
    </Door>
  );
}
