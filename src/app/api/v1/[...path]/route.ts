import { z } from 'zod';
import { ApiError, callerOf, type ApiCaller } from '@/lib/marketing/api';
import { must, rpc, service } from '@/lib/marketing/db';
import { publicContact } from '@/lib/marketing/engine/worker';
import { checkCampaign, emailsLeft, type Allowance } from '@/lib/marketing/campaigns';
import { queueMessage, sendConfirmation } from '@/lib/marketing/engine/send';
import { kick, under } from '@/lib/marketing/public';
import { saveCart, saveOrder, saveProducts } from '@/lib/marketing/shop';
import type { Contact } from '@/lib/marketing/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** The public REST API. Every handler is given the caller's workspace and must use it in every query. */
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PATCH, DELETE', 'cache-control': 'no-store' };

const text = (max = 200) => z.string().trim().max(max);
const email = z.email().max(254).transform((x) => x.toLowerCase());
const money = z.coerce.number().min(0).max(1e10);
const currency = z.string().regex(/^[A-Z]{3}$/).default('USD');
const item = z.object({ product_id: z.coerce.string().max(100).default(''), title: text(300), quantity: z.coerce.number().min(0).max(1e6).default(1), price: money.default(0) });
const fields = z.record(z.string().regex(/^[a-z0-9_]{1,60}$/), z.union([z.string().max(1000), z.number(), z.boolean()]).transform(String));

const contactInput = z.object({
  email: email.optional(), phone: text(30).optional(), first_name: text(80).optional(), last_name: text(80).optional(), tags: z.array(text(60)).max(50).optional(), fields: fields.optional(),
  language: text(10).optional(), country: z.string().regex(/^[A-Z]{2}$/).optional(), city: text(100).optional(), birthday: z.iso.date().optional(), list_id: z.uuid().optional(), source: text(100).optional(),
  consent: z.boolean().default(false), sms_consent: z.boolean().default(false), double_opt_in: z.boolean().optional(),
}).refine((x) => x.email || x.phone, 'Give an email address or a phone number.');
const contactPatch = z.object({ first_name: text(80), last_name: text(80), language: text(10), city: text(100), country: z.string().regex(/^[A-Z]{2}$/), birthday: z.iso.date(), notes: text(2000), tags_add: z.array(text(60)).max(50), tags_remove: z.array(text(60)).max(50), fields, unsubscribe: z.literal(true) }).partial();
const orderInput = z.object({ id: z.coerce.string().min(1).max(100), email, first_name: text(80).optional(), last_name: text(80).optional(), total: money, currency, status: z.enum(['paid', 'pending', 'refunded', 'cancelled']).default('paid'), placed_at: z.iso.datetime({ offset: true }).optional(), cart_id: text(100).optional(), items: z.array(item).max(200).default([]) });
const cartInput = z.object({ id: z.coerce.string().min(1).max(100), email, total: money, currency, url: z.url().refine((u) => /^https?:/.test(u)), items: z.array(item).max(50) });
const productInput = z.object({ id: z.coerce.string().min(1).max(100), title: text(300).min(1), description: text(2000).nullish(), url: z.url().nullish(), image_url: z.url().nullish(), price: money.nullish(), currency, category: text(100).nullish(), in_stock: z.boolean().default(true) });
const campaignInput = z.object({ name: text(200).min(1), channel: z.enum(['email', 'sms']).default('email'), subject: text(300).default(''), preheader: text(300).default(''), html: z.string().max(500_000).optional(), body: text(1600).optional(), template_id: z.uuid().optional(), audience: z.object({ all: z.boolean().optional(), list_ids: z.array(z.uuid()).optional(), tags: z.array(text(60)).optional(), segment_ids: z.array(z.uuid()).optional(), exclude_tags: z.array(text(60)).optional() }).default({ all: true }) });
const emailInput = z.object({ to: email, subject: text(300).min(1), html: z.string().max(500_000).optional(), text: z.string().max(100_000).optional(), template_id: z.uuid().optional(), data: fields.optional(), reply_to: email.optional() }).refine((x) => x.html || x.text || x.template_id, 'Give html, text or template_id.');

type Handler = (c: { caller: ApiCaller; ws: string; id: string; query: URLSearchParams; input: unknown }) => Promise<unknown>;
const ROUTES: Record<string, { scope: string; run: Handler }> = {};
const route = (name: string, scope: string, run: Handler) => { ROUTES[name] = { scope, run }; };

const uuid = (value: string) => { if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value)) throw new ApiError(404, 'Not found.'); return value; };
const page = (q: URLSearchParams) => { const limit = Math.min(Math.max(Number(q.get('limit')) || 50, 1), 200); const offset = Math.max(Number(q.get('offset')) || 0, 0); return { limit, offset, to: offset + limit - 1 }; };
async function list(table: string, columns: string, ws: string, q: URLSearchParams, order = 'created_at', filter?: (query: Query) => Query) {
  const p = page(q);
  let query = base(table, columns).eq('workspace_id', ws);
  if (filter) query = filter(query);
  const { data, error, count } = await query.order(order, { ascending: false }).range(p.offset, p.to);
  if (error) throw new Error(error.message);
  return { data: data as unknown[], total: count, limit: p.limit, offset: p.offset };
}
interface Query extends PromiseLike<{ data: unknown; error: { message: string } | null; count: number | null }> { eq(column: string, value: unknown): Query; contains(column: string, value: string[]): Query; gte(column: string, value: string): Query; order(column: string, options: { ascending: boolean }): Query; range(from: number, to: number): Query }
const base = (table: string, columns: string) => service().from(table).select(columns, { count: 'exact' }) as unknown as Query;
const one = async <T>(table: string, columns: string, ws: string, id: string): Promise<T> => { const row = await must<T | null>(service().from(table).select(columns).eq('workspace_id', ws).eq('id', uuid(id)).maybeSingle()); if (!row) throw new ApiError(404, 'Not found.'); return row; };

route('GET me', 'read', async ({ caller }) => ({ workspace: { id: caller.workspace.id, name: caller.workspace.name }, scopes: caller.scopes }));

route('GET contacts', 'read', async ({ ws, query }) => {
  const result = await list('mk_contacts', '*', ws, query, 'created_at', (all) => {
    let x = all;
    if (query.get('email')) x = x.eq('email', query.get('email')!.toLowerCase());
    if (query.get('status')) x = x.eq('status', query.get('status')!);
    if (query.get('tag')) x = x.contains('tags', [query.get('tag')!]);
    if (query.get('updated_since') && !Number.isNaN(Date.parse(query.get('updated_since')!))) x = x.gte('updated_at', new Date(query.get('updated_since')!).toISOString());
    return x;
  });
  return { ...result, data: (result.data as Contact[]).map(publicContact) };
});
route('GET contacts/:id', 'read', async ({ ws, id }) => publicContact(await one<Contact>('mk_contacts', '*', ws, id)));
route('POST contacts', 'contacts', async ({ caller, ws, input }) => {
  const { sms_consent: sms, double_opt_in: double, ...x } = contactInput.parse(input);
  const result = await rpc<{ id: string; status: string; isNew: boolean }>('mk_subscribe', { ws, p: { ...x, source: x.source ?? 'API', sms, double: double ?? caller.workspace.settings.double_opt_in ?? false, list_id: x.list_id ?? '' } });
  if (result.status === 'pending' && x.email && result.isNew) {
    await sendConfirmation(await must(service().from('mk_workspaces').select('*').eq('id', ws).single()), { id: result.id, email: x.email }, null);
  }
  return { ...publicContact(await one<Contact>('mk_contacts', '*', ws, result.id)), created: result.isNew };
});
route('PATCH contacts/:id', 'contacts', async ({ ws, id, input }) => {
  const contact = await one<Contact>('mk_contacts', '*', ws, id);
  const { tags_add: add = [], tags_remove: remove = [], fields: extra, unsubscribe, ...rest } = contactPatch.parse(input);
  await must(service().from('mk_contacts').update({ ...rest, fields: { ...contact.fields, ...extra }, updated_at: new Date().toISOString() }).eq('id', contact.id).select('id'));
  if (add.length || remove.length) await rpc('mk_retag', { ws, p_ids: [contact.id], p_add: add, p_remove: remove });
  if (unsubscribe && contact.status === 'subscribed') await rpc('mk_opt_out', { p_contact: contact.id, p_channel: 'email', p_reason: 'unsubscribe', p_note: 'API' });
  return publicContact(await one<Contact>('mk_contacts', '*', ws, id));
});
route('DELETE contacts/:id', 'contacts', async ({ ws, id }) => { const contact = await one<Contact>('mk_contacts', 'id', ws, id); await rpc('mk_erase_contact', { p_contact: contact.id }); return { deleted: true }; });

route('GET lists', 'read', ({ ws, query }) => list('mk_lists', 'id, name, description, is_public, created_at', ws, query));
route('GET segments', 'read', ({ ws, query }) => list('mk_segments', 'id, name, description, created_at', ws, query));
route('GET campaigns', 'read', ({ ws, query }) => list('mk_campaigns', 'id, name, channel, kind, status, subject, schedule_at, started_at, finished_at, recipient_count, created_at', ws, query));
route('GET campaigns/:id', 'read', async ({ ws, id }) => {
  const campaign = await one<{ id: string }>('mk_campaigns', 'id, name, channel, kind, status, subject, preheader, schedule_at, started_at, finished_at, recipient_count, error, created_at', ws, id);
  const stats = await rpc<{ variant: string | null }[]>('mk_campaign_stats', { p_ids: [campaign.id] });
  return { ...campaign, stats: stats.find((s) => s.variant === null) ?? null };
});
route('POST campaigns', 'campaigns', async ({ ws, input }) => {
  const { template_id: template, ...x } = campaignInput.parse(input);
  let design = null;
  if (template) design = (await must<{ design: unknown } | null>(service().from('mk_templates').select('design').eq('id', template).or(`workspace_id.eq.${ws},workspace_id.is.null`).maybeSingle()))?.design ?? null;
  if (template && !design) throw new ApiError(404, 'There is no such template.');
  return must(service().from('mk_campaigns').insert({ ...x, workspace_id: ws, design, html: design ? null : x.html ?? null, body: x.body ?? null }).select('id, name, status, created_at').single());
});
route('POST campaigns/:id/send', 'campaigns', async ({ ws, id, input }) => {
  const { schedule_at: at } = z.object({ schedule_at: z.iso.datetime({ offset: true }).optional() }).parse(input ?? {});
  const campaign = await one<{ id: string; status: string }>('mk_campaigns', 'id, status', ws, id);
  if (campaign.status !== 'draft') throw new ApiError(409, `This campaign is already ${campaign.status}.`);
  const problems = await checkCampaign(campaign.id);
  if (problems.length) throw new ApiError(422, problems.join(' '));
  if (at && new Date(at) > new Date()) { await must(service().from('mk_campaigns').update({ status: 'scheduled', schedule_at: at }).eq('id', campaign.id).eq('status', 'draft').select('id')); return { status: 'scheduled', schedule_at: at }; }
  const result = await rpc<{ queued?: number; error?: string }>('mk_enqueue_campaign', { p_campaign: campaign.id });
  if (result.error) throw new ApiError(422, result.error);
  kick();
  return { status: 'sending', queued: result.queued };
});

route('GET products', 'read', ({ ws, query }) => list('mk_products', 'id, source, external_id, title, description, url, image_url, price, currency, category, in_stock, updated_at', ws, query, 'updated_at'));
route('POST products', 'events', async ({ ws, input }) => {
  const rows = z.union([z.array(productInput).min(1).max(500), productInput.transform((x) => [x])]).parse(input);
  return { saved: await saveProducts(ws, 'api', rows.map(({ id, ...p }) => ({ ...p, external_id: id, description: p.description ?? null, url: p.url ?? null, image_url: p.image_url ?? null, price: p.price ?? null, category: p.category ?? null }))) };
});
route('GET orders', 'read', ({ ws, query }) => list('mk_orders', 'id, source, external_id, contact_id, total, currency, status, items, campaign_id, automation_id, placed_at', ws, query, 'placed_at'));
route('POST orders', 'events', async ({ ws, input }) => { const { id, ...o } = orderInput.parse(input); return { id: await saveOrder(ws, { ...o, source: 'api', external_id: id } as Parameters<typeof saveOrder>[1]) }; });
route('POST carts', 'events', async ({ ws, input }) => { const { id, ...cart } = cartInput.parse(input); return { saved: await saveCart(ws, { ...cart, source: 'api', external_id: id }) }; });
route('POST events', 'events', async ({ ws, input }) => {
  const x = z.object({ email, name: text(60).min(1), data: fields.optional() }).parse(input);
  const contact = await must<{ id: string } | null>(service().from('mk_contacts').select('id').eq('workspace_id', ws).eq('email', x.email).maybeSingle());
  if (!contact) throw new ApiError(404, 'There is no contact with this address.');
  await must(service().from('mk_events').insert({ workspace_id: ws, contact_id: contact.id, type: 'custom', data: { ...x.data, name: x.name } }).select('id'));
  return { recorded: true };
});
route('POST emails', 'send', async ({ ws, input }) => {
  const x = emailInput.parse(input);
  const template = x.template_id ? await must<{ design: unknown; html: string | null } | null>(service().from('mk_templates').select('design, html').eq('id', x.template_id).or(`workspace_id.eq.${ws},workspace_id.is.null`).maybeSingle()) : null;
  if (x.template_id && !template) throw new ApiError(404, 'There is no such template.');
  if (emailsLeft(await rpc<Allowance>('mk_allowance', { ws })) === 0) throw new ApiError(402, 'The sending allowance of this month is used up.');
  const contact = await must<{ id: string } | null>(service().from('mk_contacts').select('id').eq('workspace_id', ws).eq('email', x.to).maybeSingle());
  const id = await queueMessage({ workspaceId: ws, contactId: contact?.id, to: x.to, kind: 'transactional', payload: { subject: x.subject, html: x.html ?? template?.html ?? undefined, design: (template?.design as never) ?? null, body: x.text, data: x.data, reply_to: x.reply_to } });
  return { id, status: 'queued' };
});
route('GET emails/:id', 'read', ({ ws, id }) => one('mk_messages', 'id, channel, kind, address, status, error, sent_at, delivered_at, opened_at, clicked_at, created_at', ws, id));
route('GET reports/overview', 'read', async ({ ws, query }) => {
  const from = query.get('from') && !Number.isNaN(Date.parse(query.get('from')!)) ? new Date(query.get('from')!) : new Date(Date.now() - 30 * 86400_000);
  const to = query.get('to') && !Number.isNaN(Date.parse(query.get('to')!)) ? new Date(query.get('to')!) : new Date();
  return rpc('mk_overview', { ws, p_from: from.toISOString(), p_to: to.toISOString() });
});

async function handle(request: Request, { params }: { params: Promise<{ path: string[] }> }): Promise<Response> {
  const reply = (status: number, body: unknown, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { ...cors, ...headers } });
  try {
    const caller = await callerOf(request);
    if (!(await under(`api:${caller.keyId}`, 300))) throw new ApiError(429, 'Slow down: 300 requests a minute are allowed.', { 'retry-after': '60' });
    const { path } = await params;
    const id = path.length > 1 && path[0] !== 'reports' ? path[1] : '';
    const name = `${request.method} ${id ? [path[0], ':id', ...path.slice(2)].join('/') : path.join('/')}`;
    const found = ROUTES[name];
    if (!found) throw new ApiError(404, 'There is no such address in this API.');
    if (!caller.scopes.includes(found.scope)) throw new ApiError(403, `This key does not have the "${found.scope}" permission.`);
    let input: unknown;
    if (request.method !== 'GET' && request.method !== 'DELETE') {
      const raw = await request.text();
      if (raw.length > 4_000_000) throw new ApiError(413, 'Too large.');
      if (raw) try { input = JSON.parse(raw); } catch { throw new ApiError(400, 'The body is not valid JSON.'); }
    }
    const result = await found.run({ caller, ws: caller.workspace.id, id, query: new URL(request.url).searchParams, input });
    if (request.method !== 'GET') kick();
    return reply(request.method === 'POST' ? 201 : 200, result);
  } catch (error) {
    if (error instanceof ApiError) return reply(error.status, { error: error.message }, error.headers);
    if (error instanceof z.ZodError) return reply(422, { error: 'Some values are not right.', details: error.issues.map((i) => ({ field: i.path.join('.'), problem: i.message })) });
    console.error('API', error);
    return reply(500, { error: 'Something went wrong on our side.' });
  }
}
export { handle as GET, handle as POST, handle as PATCH, handle as DELETE };
export const OPTIONS = () => new Response(null, { status: 204, headers: cors });
