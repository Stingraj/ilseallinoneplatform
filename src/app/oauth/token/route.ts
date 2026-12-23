import { createHash } from 'node:crypto';
import { must, service } from '@/lib/marketing/db';
import { randomToken, sameText, sha256 } from '@/lib/marketing/tokens';
import { ipOf, readBody, under } from '@/lib/marketing/public';

export const dynamic = 'force-dynamic';

/** OAuth 2.0 authorization code exchange (RFC 6749, with PKCE). Codes live ten minutes and work once. */
const fail = (error: string, status = 400) => Response.json({ error }, { status, headers: { 'cache-control': 'no-store' } });

export async function POST(request: Request) {
  if (!(await under(`oauth:${ipOf(request) ?? 'unknown'}`, 30))) return fail('slow_down', 429);
  const body = await readBody(request).catch(() => ({}) as Record<string, string>);
  const basic = /^Basic (.+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  const [basicId, basicSecret] = basic ? Buffer.from(basic, 'base64').toString().split(':').map(decodeURIComponent) : [];
  const clientId = basicId ?? body.client_id;
  const secret = basicSecret ?? body.client_secret;
  if (body.grant_type !== 'authorization_code') return fail('unsupported_grant_type');
  const app = clientId ? await must<{ id: string; name: string; secret_hash: string } | null>(service().from('mk_oauth_apps').select('id, name, secret_hash').eq('client_id', clientId).maybeSingle()) : null;
  if (!app || !secret || !sameText(sha256(secret), app.secret_hash)) return fail('invalid_client', 401);
  // Deleting while reading makes the code usable only once, even when two requests race.
  const [code] = await must<{ app_id: string; workspace_id: string; redirect_uri: string; scopes: string[]; challenge: string | null; expires_at: string }[]>(service().from('mk_oauth_codes').delete().eq('code_hash', sha256(body.code ?? '')).select('*'));
  if (!code || code.app_id !== app.id || new Date(code.expires_at) < new Date() || code.redirect_uri !== body.redirect_uri) return fail('invalid_grant');
  if (code.challenge && !sameText(createHash('sha256').update(body.code_verifier ?? '').digest('base64url'), code.challenge)) return fail('invalid_grant');
  const token = `mk_${randomToken(30)}`;
  await must(service().from('mk_api_keys').insert({ workspace_id: code.workspace_id, oauth_app_id: app.id, name: app.name, prefix: token.slice(0, 10), key_hash: sha256(token), scopes: code.scopes }).select('id'));
  return Response.json({ access_token: token, token_type: 'Bearer', scope: code.scopes.join(' ') }, { headers: { 'cache-control': 'no-store' } });
}
