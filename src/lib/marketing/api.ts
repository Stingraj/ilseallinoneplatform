import { must, service } from './db.ts';
import { sha256 } from './tokens.ts';

/** Scopes of API keys and OAuth apps, in the words shown to the person who grants them. */
export const SCOPES: Record<string, string> = {
  read: 'Read contacts, campaigns, products, orders and reports',
  contacts: 'Add, change and delete contacts',
  events: 'Record orders, carts, products and events',
  campaigns: 'Create drafts, schedule and send campaigns',
  send: 'Send single transactional emails',
};
export interface ApiCaller { workspace: { id: string; name: string; status: string; settings: Record<string, unknown> }; scopes: string[]; keyId: string }

export class ApiError extends Error { constructor(readonly status: number, message: string, readonly headers?: Record<string, string>) { super(message); } }

export async function callerOf(request: Request): Promise<ApiCaller> {
  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!token) throw new ApiError(401, 'Send your key in the header "Authorization: Bearer …".', { 'www-authenticate': 'Bearer' });
  const row = await must<{ id: string; scopes: string[]; expires_at: string | null; revoked_at: string | null; last_used_at: string | null; mk_workspaces: ApiCaller['workspace'] & { mk_plans: { features: { api?: boolean } } } } | null>(service().from('mk_api_keys').select('id, scopes, expires_at, revoked_at, last_used_at, mk_workspaces(id, name, status, settings, mk_plans(features))').eq('key_hash', sha256(token)).maybeSingle());
  if (!row || row.revoked_at || (row.expires_at && new Date(row.expires_at) < new Date())) throw new ApiError(401, 'This key is wrong, expired or revoked.', { 'www-authenticate': 'Bearer' });
  const { mk_plans: plan, ...workspace } = row.mk_workspaces;
  if (workspace.status !== 'active') throw new ApiError(403, 'This workspace is not active.');
  if (!plan.features.api) throw new ApiError(403, 'The API is not part of this plan.');
  if (!row.last_used_at || Date.now() - new Date(row.last_used_at).getTime() > 60_000) await service().from('mk_api_keys').update({ last_used_at: new Date().toISOString() }).eq('id', row.id);
  return { workspace, scopes: row.scopes, keyId: row.id };
}
