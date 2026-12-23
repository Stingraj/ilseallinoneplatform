import { must, service } from '@/lib/marketing/db';
import { hashAddress, verify } from '@/lib/marketing/tokens';
import { ipOf, kick, under } from '@/lib/marketing/public';
import { saveCart } from '@/lib/marketing/shop';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Website activity from /marketing/track.js. The tracking key is public, so it only names the workspace. Who the
 * visitor is comes from the signed token in a message link, and orders are never accepted here: they would be forgeable.
 */
const PUSH_HOSTS = /(^|\.)(googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)$/;
const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET, POST', 'cache-control': 'no-store' };
const answer = (status: number, body: unknown = null) => (body ? Response.json(body, { status, headers }) : new Response(null, { status, headers }));
const byKey = (key: unknown) => (typeof key === 'string' && /^[0-9a-f]{24}$/.test(key) ? must<{ id: string; settings: { vapid_public?: string }; status: string } | null>(service().from('mk_workspaces').select('id, settings, status').eq('tracking_key', key).maybeSingle()) : Promise.resolve(null));

export const OPTIONS = () => answer(204);

export async function GET(request: Request) {
  const workspace = await byKey(new URL(request.url).searchParams.get('key'));
  return workspace ? answer(200, { vapid: workspace.settings.vapid_public ?? null }) : answer(404, { error: 'Unknown key' });
}

export async function POST(request: Request) {
  const text = await request.text();
  if (text.length > 20_000) return answer(413);
  let input: { key?: string; visitor?: string; type?: string; data?: Record<string, unknown> };
  try { input = JSON.parse(text); } catch { return answer(400); }
  const workspace = await byKey(input.key);
  if (!workspace || workspace.status !== 'active') return answer(404);
  if (!(await under(`track:${workspace.id}:${hashAddress(ipOf(request)) ?? 'unknown'}`, 120))) return answer(429);
  const visitor = verify('w', String(input.visitor ?? ''));
  const contact = visitor ? await must<{ id: string } | null>(service().from('mk_contacts').select('id').eq('id', visitor[0]).eq('workspace_id', workspace.id).maybeSingle()) : null;
  if (!contact) return answer(401);

  const data = input.data && typeof input.data === 'object' && !Array.isArray(input.data) ? input.data : {};
  const short = (value: unknown, max = 300) => (typeof value === 'string' ? value.slice(0, max) : typeof value === 'number' || typeof value === 'boolean' ? value : undefined);

  if (input.type === 'push') {
    const { endpoint, keys } = data as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
    let host = '';
    try { const url = new URL(String(endpoint)); if (url.protocol === 'https:') host = url.hostname; } catch { /* refused below */ }
    // The server will call this address later, so only the browser makers' own push services are accepted.
    if (!PUSH_HOSTS.test(host) || !keys?.p256dh || !keys.auth) return answer(400);
    await must(service().from('mk_push_subscriptions').upsert({ workspace_id: workspace.id, contact_id: contact.id, endpoint, keys: { p256dh: String(keys.p256dh).slice(0, 200), auth: String(keys.auth).slice(0, 60) } }, { onConflict: 'endpoint' }).select('id'));
    return answer(204);
  }
  if (input.type === 'cart') {
    const items = (Array.isArray(data.items) ? data.items : []).slice(0, 50).map((i: Record<string, unknown>) => ({ product_id: String(i.product_id ?? i.id ?? '').slice(0, 100), title: String(i.title ?? '').slice(0, 200), quantity: Number(i.quantity) || 1, price: Number(i.price) || 0 }));
    const url = /^https?:\/\//.test(String(data.url)) ? String(data.url).slice(0, 1000) : '';
    await saveCart(workspace.id, { source: 'web', external_id: String(data.id ?? contact.id).slice(0, 100), contact_id: contact.id, items, url, total: Number(data.total) || items.reduce((sum, i) => sum + i.price * i.quantity, 0), currency: /^[A-Z]{3}$/.test(String(data.currency)) ? String(data.currency) : 'USD' });
    return answer(204);
  }
  if (input.type !== 'page_view' && input.type !== 'custom') return answer(400);
  const clean = Object.fromEntries(Object.entries(data).slice(0, 20).map(([k, v]) => [k.slice(0, 60), short(v)]).filter(([, v]) => v !== undefined));
  if (input.type === 'custom' && !clean.name) return answer(400);
  await must(service().from('mk_events').insert({ workspace_id: workspace.id, contact_id: contact.id, type: input.type, data: clean }).select('id'));
  kick();
  return answer(204);
}
