// Shared pieces of the integration tests. They talk to the running app and to the local stack from scripts/local-stack,
// never to a real Supabase project: the check below stops them before the first query.
import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { seal } from '../../src/lib/marketing/tokens.ts';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(url)) throw new Error('Start scripts/local-stack/start.sh first and load the variables it prints. These tests only run against a local stack.');
export const APP = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(APP)) throw new Error('NEXT_PUBLIC_SITE_URL has to be the local app.');

const quiet = { auth: { persistSession: false, autoRefreshToken: false } };
export const db: SupabaseClient = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, quiet);
export const RUN = Date.now().toString(36);

export async function ok<T = Record<string, unknown>,>(query: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data as T;
}
export const add = <T = { id: string },>(table: string, row: Record<string, unknown>) => ok<T>(db.from(table).insert(row).select().single());
export const get = <T = Record<string, unknown>,>(table: string, id: string, columns = '*') => ok<T>(db.from(table).select(columns).eq('id', id).single());

export interface Customer { workspace: string; slug: string; client: SupabaseClient; email: string; password: string }
/** A new workspace with a signed-in owner, a proven sending domain and email delivery to the local catcher. */
export async function customer(name: string): Promise<Customer> {
  const email = `${name}-${RUN}@example.org`;
  const password = randomUUID();
  const user = await db.auth.admin.createUser({ email, password, email_confirm: true });
  if (user.error) throw user.error;
  const slug = `${name}-${RUN}`;
  const workspace = await ok<string>(db.rpc('mk_create_workspace', { p_name: name, p_slug: slug, p_user: user.data.user.id, p_email: email, p_plan: 'studio' }));
  await ok(db.from('mk_workspaces').update({ from_name: name, from_email: `hello@${slug}.example.com`, postal_address: '1 Harbour Street' }).eq('id', workspace).select());
  await add('mk_domains', { workspace_id: workspace, hostname: `${slug}.example.com`, kind: 'sending', status: 'verified' });
  await connect(workspace, 'email', 'smtp', { password: 'local' }, { host: '127.0.0.1', port: '2525', security: 'none', username: 'local' });
  const client = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, quiet);
  const signedIn = await client.auth.signInWithPassword({ email, password });
  if (signedIn.error) throw signedIn.error;
  return { workspace, slug, client, email, password };
}
export const connect = (workspace: string, slot: string, kind: string, secrets: Record<string, string>, config: Record<string, string> = {}) =>
  ok(db.from('mk_connections').upsert({ workspace_id: workspace, provider: slot, status: 'connected', config: { kind, ...config }, secret_enc: seal(secrets) }, { onConflict: 'workspace_id,provider' }).select());

export async function work(times = 1): Promise<{ errors: string[] }> {
  let report = { errors: [] as string[] };
  for (let i = 0; i < times; i++) {
    const response = await fetch(`${APP}/api/marketing/worker`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
    if (!response.ok) throw new Error(`The worker answered ${response.status}.`);
    report = await response.json();
  }
  return report;
}
/** Emails the local catcher received for one address, decoded far enough to search in. */
export async function mailTo(address: string): Promise<string[]> {
  const all = (await (await fetch(`${new URL(url).origin}/__mail`)).json()) as { to: string[]; raw: string }[];
  return all.filter((m) => m.to.includes(address)).map((m) => m.raw.replace(/\r\n[ \t]+/g, ' ').replace(/=\r\n/g, '').replace(/=3D/g, '='));
}
export const hook = async (provider: string, workspace: string, body: string, headers: Record<string, string>) =>
  (await fetch(`${APP}/api/marketing/hooks/${provider}/${workspace}`, { method: 'POST', body, headers })).status;
export const heading = (text: string) => ({ theme: {}, blocks: [{ id: 'a', type: 'heading', props: { text } }, { id: 'b', type: 'button', props: { text: 'Look', href: 'https://example.com/look' } }] });
