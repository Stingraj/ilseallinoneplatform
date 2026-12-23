import { rangeOf, type Overview } from '@/lib/marketing/reports';
import { requireMarketing } from '@/lib/marketing/context';
import { toCsv } from '@/lib/marketing/csv';
import { likeOf } from '@/lib/marketing/export';
import type { Contact, RuleGroup } from '@/lib/marketing/types';

export const maxDuration = 300;
const PAGE = 1000;
const file = (name: string, type: string, body: BodyInit) => new Response(body, { headers: { 'content-type': type, 'content-disposition': `attachment; filename="${name}"`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
const today = () => new Date().toISOString().slice(0, 10);

/** Downloads, read with the signed-in person's own rights and streamed page by page. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const what = params.get('what');
  const { client, workspace: w } = await requireMarketing(what === 'workspace' ? 'admin' : 'viewer');
  const encoder = new TextEncoder();

  if (what === 'contacts') {
    const { data: fields } = await client.from('mk_fields').select('key, label').eq('workspace_id', w.id).order('label');
    const columns = ['email', 'phone', 'first_name', 'last_name', 'status', 'sms_status', 'whatsapp_status', 'tags', 'language', 'country', 'city', 'birthday', 'lifecycle', 'score', 'engagement', 'total_spent', 'orders_count', 'source', 'consent_at', 'consent_source', 'unsubscribed_at', 'created_at'] as const;
    let rules: RuleGroup | null = null;
    if (params.get('segment')) rules = ((await client.from('mk_segments').select('rules').eq('id', params.get('segment')!).eq('workspace_id', w.id).maybeSingle()).data?.rules as RuleGroup | undefined) ?? null;
    const page = async (offset: number): Promise<Contact[]> => {
      if (rules) return ((await client.rpc('mk_segment_contacts', { ws: w.id, rules, p_limit: PAGE, p_offset: offset })).data ?? []) as Contact[];
      const list = params.get('list');
      let query = client.from('mk_contacts').select(list ? '*, mk_list_members!inner(list_id)' : '*').eq('workspace_id', w.id);
      if (list) query = query.eq('mk_list_members.list_id', list);
      if (params.get('status')) query = query.eq('status', params.get('status')!);
      if (params.get('tag')) query = query.contains('tags', [params.get('tag')!]);
      if (params.get('q')) { const like = likeOf(params.get('q')!); query = query.or(`email.ilike.${like},first_name.ilike.${like},last_name.ilike.${like},phone.ilike.${like}`); }
      const { data, error } = await query.order('id').range(offset, offset + PAGE - 1);
      if (error) throw new Error(error.message);
      return data as unknown as Contact[];
    };
    let offset = 0;
    return file(`contacts-${today()}.csv`, 'text/csv; charset=utf-8', new ReadableStream({
      start(out) { out.enqueue(encoder.encode(toCsv([[...columns, ...(fields ?? []).map((f) => f.label)]]))); },
      async pull(out) {
        const rows = await page(offset);
        if (rows.length) out.enqueue(encoder.encode(toCsv(rows.map((c) => [...columns.map((k) => (k === 'tags' ? c.tags.join(', ') : c[k])), ...(fields ?? []).map((f) => c.fields?.[f.key])])).slice(1))); // without a second byte-order mark
        offset += PAGE;
        if (rows.length < PAGE) out.close();
      },
    }));
  }
  if (what === 'contact') {
    const id = params.get('id') ?? '';
    const { data: contact } = await client.from('mk_contacts').select('*, mk_list_members(mk_lists(name))').eq('id', id).eq('workspace_id', w.id).maybeSingle();
    if (!contact) return new Response('Not found', { status: 404 });
    const [consents, events, messages, orders, submissions] = await Promise.all(['mk_consents', 'mk_events', 'mk_messages', 'mk_orders', 'mk_submissions'].map((t) => client.from(t).select(t === 'mk_messages' ? 'channel, kind, address, status, sent_at, opened_at, clicked_at' : '*').eq('contact_id', id).limit(5000).then((r) => r.data ?? [])));
    return file(`contact-${today()}.json`, 'application/json', JSON.stringify({ exported_at: new Date().toISOString(), from: w.name, contact, consents, events, messages, orders, form_answers: submissions }, null, 2));
  }
  if (what === 'campaigns') {
    const { data: campaigns } = await client.from('mk_campaigns').select('id, name, subject, channel, started_at').eq('workspace_id', w.id).not('started_at', 'is', null).order('started_at', { ascending: false }).limit(500);
    const { data: stats } = campaigns?.length ? await client.rpc('mk_campaign_stats', { p_ids: campaigns.map((c) => c.id) }) : { data: [] };
    const keys = ['recipients', 'delivered', 'opened', 'clicked', 'bounced', 'complained', 'unsubscribed', 'failed', 'opens_total', 'clicks_total', 'revenue'];
    return file(`campaigns-${today()}.csv`, 'text/csv; charset=utf-8', toCsv([['Campaign', 'Subject', 'Channel', 'Sent', ...keys], ...(campaigns ?? []).map((c) => { const s = ((stats ?? []) as Record<string, unknown>[]).find((x) => x.campaign_id === c.id && x.variant === null) ?? {}; return [c.name, c.subject, c.channel, c.started_at, ...keys.map((k) => s[k] ?? 0)]; })]));
  }
  if (what === 'daily') {
    const range = rangeOf(params.get('days') ?? undefined);
    const { data } = await client.rpc('mk_overview', { ws: w.id, p_from: range.from, p_to: range.to });
    const keys = ['sent', 'opened', 'clicked', 'joined', 'left', 'revenue'] as const;
    return file(`days-${today()}.csv`, 'text/csv; charset=utf-8', toCsv([['Day', ...keys], ...((data as Overview | null)?.series ?? []).map((d) => [d.day, ...keys.map((k) => d[k])])]));
  }
  if (what === 'answers') {
    const { data: form } = await client.from('mk_forms').select('id, name, fields').eq('id', params.get('id') ?? '').eq('workspace_id', w.id).maybeSingle();
    if (!form) return new Response('Not found', { status: 404 });
    const { data } = await client.from('mk_submissions').select('created_at, data').eq('form_id', form.id).order('created_at', { ascending: false }).limit(10_000);
    const asked = form.fields as { key: string; label: string }[];
    return file(`answers-${today()}.csv`, 'text/csv; charset=utf-8', toCsv([['Date', ...asked.map((f) => f.label)], ...(data ?? []).map((s) => [s.created_at, ...asked.map((f) => { const v = (s.data as Record<string, unknown>)[f.key]; return Array.isArray(v) ? v.join(', ') : v; })])]));
  }
  if (what === 'workspace') {
    const tables = ['mk_contacts', 'mk_lists', 'mk_list_members', 'mk_segments', 'mk_fields', 'mk_consents', 'mk_suppressions', 'mk_templates', 'mk_campaigns', 'mk_automations', 'mk_forms', 'mk_submissions', 'mk_pages', 'mk_products', 'mk_orders', 'mk_social_posts', 'mk_brand_voices', 'mk_events'];
    let t = 0;
    let offset = 0;
    return file(`workspace-${today()}.json`, 'application/json', new ReadableStream({
      start(out) { out.enqueue(encoder.encode(`{"exported_at":${JSON.stringify(new Date().toISOString())},"workspace":${JSON.stringify(w.name)}`)); },
      async pull(out) {
        const table = tables[t];
        const { data, error } = await client.from(table).select('*').eq('workspace_id', w.id).order(table === 'mk_list_members' ? 'contact_id' : table === 'mk_fields' ? 'key' : 'id').range(offset, offset + PAGE - 1);
        if (error) throw new Error(`${table}: ${error.message}`);
        out.enqueue(encoder.encode(`${offset ? '' : `,\n${JSON.stringify(table.slice(3))}:[`}${offset && data.length ? ',' : ''}${data.map((r) => JSON.stringify(r)).join(',\n')}`));
        if (data.length === PAGE) { offset += PAGE; return; }
        out.enqueue(encoder.encode(']'));
        offset = 0;
        t += 1;
        if (t === tables.length) { out.enqueue(encoder.encode('}\n')); out.close(); }
      },
    }));
  }
  return new Response('Unknown download', { status: 400 });
}
