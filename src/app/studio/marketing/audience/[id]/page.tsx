import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { Picture } from '@/components/marketing/picture';
import { ResourcesProvider } from '@/components/marketing/resources';
import { buttonClass, cash, day, personName as nameOf, when } from '@/components/marketing/style';
import { Badge, Panel, Status } from '@/components/marketing/ui';
import { requireMarketing } from '@/lib/marketing/context';
import { countryName } from '@/lib/marketing/reports';
import { loadResources } from '@/lib/marketing/resources';
import type { Contact } from '@/lib/marketing/types';
import { ContactForm, ContactTools } from './contact-form';

interface Event { id: string; type: string; created_at: string; campaign_id: string | null; data: Record<string, unknown> | null }
const text = (v: unknown) => (typeof v === 'string' ? v : '');
function describe(e: Event, names: Record<string, string>, listNames: Record<string, string>, currency: string): string {
  const d = e.data ?? {};
  const campaign = e.campaign_id ? names[e.campaign_id] : '';
  switch (e.type) {
    case 'open': return `Opened ${campaign ? `“${campaign}”` : 'an email'}`;
    case 'click': return `Clicked ${text(d.url).replace(/^https?:\/\//, '').slice(0, 80)}`;
    case 'bounce': return 'An email bounced';
    case 'complaint': return 'Marked an email as spam';
    case 'subscribed': return 'Subscribed';
    case 'unsubscribe': case 'unsubscribed': return `Unsubscribed${text(d.channel) && d.channel !== 'email' ? ` from ${text(d.channel)}` : ''}`;
    case 'tag_added': return `Got the tag “${text(d.tag)}”`;
    case 'list_joined': return `Joined ${listNames[text(d.list_id)] ? `“${listNames[text(d.list_id)]}”` : 'a list'}`;
    case 'form': return `Filled in “${text(d.form)}”`;
    case 'page_view': return `Visited ${text(d.title) || text(d.url)}`;
    case 'order': return `Ordered for ${cash(Number(d.total) || 0, text(d.currency) || currency)}`;
    case 'cart_abandoned': return `Left a basket of ${cash(Number(d.total) || 0, text(d.currency) || currency)}`;
    case 'custom': return `“${text(d.name)}”`;
    default: return e.type.replace(/_/g, ' ');
  }
}

export default async function ContactPage({ params }: { params: Promise<{ id: string }> }) {
  const m = await requireMarketing();
  const { client, workspace: w, role } = m;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { data } = await client.from('mk_contacts').select('*').eq('id', id).eq('workspace_id', w.id).maybeSingle();
  if (!data) notFound();
  const c = data as Contact;
  const [resources, events, orders, consents, lists, runs, suggested] = await Promise.all([
    loadResources(m), client.from('mk_events').select('id, type, created_at, campaign_id, data').eq('contact_id', id).order('created_at', { ascending: false }).limit(60), client.from('mk_orders').select('id, total, currency, status, placed_at, items').eq('contact_id', id).order('placed_at', { ascending: false }).limit(20),
    client.from('mk_consents').select('id, channel, granted, source, wording, created_at').eq('contact_id', id).order('created_at', { ascending: false }).limit(20), client.from('mk_list_members').select('mk_lists(id, name)').eq('contact_id', id),
    client.from('mk_runs').select('id, status, mk_automations(id, name)').eq('contact_id', id).order('entered_at', { ascending: false }).limit(10), client.rpc('mk_recommend', { ws: w.id, p_contact: id, p_limit: 3 }),
  ]);
  const names = Object.fromEntries(resources.campaigns.map((x) => [x.id, x.name]));
  const listNames = Object.fromEntries(resources.lists.map((x) => [x.id, x.name]));
  const facts: [string, string][] = [['Lifecycle', c.lifecycle === 'vip' ? 'VIP' : c.lifecycle.replace('_', ' ')], ['Lead score', String(c.score)], ['Engagement', c.engagement ? `${c.engagement} of 5` : '–'], ['Total spent', cash(Number(c.total_spent), w.currency)], ['Orders', String(c.orders_count)], ['Predicted value', c.predicted_value === null ? '–' : cash(Number(c.predicted_value), w.currency)], ['Likely to buy', c.purchase_likelihood ?? '–'], ['Risk of losing them', c.churn_risk ?? '–'], ['Usually opens at', c.best_hour === null ? '–' : `${String(c.best_hour).padStart(2, '0')}:00`], ['Last opened', day(c.last_open_at, w.timezone)]];
  return (
    <ResourcesProvider value={resources}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-start gap-3">
          <Link href="/studio/marketing/audience" aria-label="Back to the audience" className="grid h-10 w-10 place-items-center rounded-xl border border-slate-300 bg-white hover:bg-slate-50"><ArrowLeft className="h-4 w-4" aria-hidden /></Link>
          <div className="min-w-0 flex-1"><h1 className="truncate font-studio text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{nameOf(c)}</h1><p className="mt-1 text-sm text-slate-600">{[c.email, c.phone, c.city, c.country && countryName(c.country)].filter(Boolean).join(' · ')}</p></div>
          <Status value={c.status} />
        </div>
        <dl className="studio-card grid grid-cols-2 gap-x-6 gap-y-5 p-5 sm:grid-cols-3 lg:grid-cols-5">{facts.map(([k, v]) => <div key={k}><dt className="text-xs text-slate-500">{k}</dt><dd className="mt-0.5 text-sm font-semibold text-slate-900 first-letter:uppercase">{v}</dd></div>)}</dl>
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="space-y-6">
            <ContactForm contact={c} />
            <Panel title="Permission">
              <ul className="space-y-2 text-sm text-slate-700">{(consents.data ?? []).map((x) => <li key={x.id}><Badge tone={x.granted ? 'green' : 'gray'}>{x.granted ? 'Agreed' : 'Withdrew'}</Badge> {x.channel}, {when(x.created_at, w.timezone)}{x.source && `, through ${x.source}`}{x.wording && <span className="mt-1 block text-xs text-slate-500">“{x.wording}”</span>}</li>)}{!consents.data?.length && <li>{c.consent_at ? `Agreed ${day(c.consent_at, w.timezone)}${c.consent_source ? `, through ${c.consent_source}` : ''}.` : 'No permission for marketing is recorded.'}</li>}</ul>
            </Panel>
            <ContactTools id={c.id} status={c.status} mayErase={role === 'owner' || role === 'admin'} mayEdit={role !== 'viewer'} />
          </div>
          <div className="space-y-6">
            <Panel title="History" actions={<a href={`/studio/marketing/export?what=contact&id=${c.id}`} className={buttonClass('secondary', true)}>Download</a>}>
              <ol className="space-y-3">{((events.data ?? []) as Event[]).map((e) => <li key={e.id} className="flex justify-between gap-4 text-sm"><span className="min-w-0 break-words text-slate-800">{describe(e, names, listNames, w.currency)}</span><time className="shrink-0 text-xs leading-5 text-slate-500">{when(e.created_at, w.timezone)}</time></li>)}{!events.data?.length && <li className="text-sm text-slate-500">Nothing yet.</li>}</ol>
            </Panel>
            <Panel title="Orders"><ul className="divide-y divide-slate-100 text-sm">{(orders.data ?? []).map((o) => <li key={o.id} className="py-2.5"><div className="flex justify-between gap-3"><span className="font-semibold text-slate-900">{cash(Number(o.total), o.currency)}</span><span className="flex items-center gap-2 text-slate-500">{day(o.placed_at, w.timezone)} <Status value={o.status} /></span></div><p className="mt-0.5 text-xs text-slate-600">{(Array.isArray(o.items) ? (o.items as { title?: string; quantity?: number }[]) : []).map((i) => `${i.quantity && i.quantity > 1 ? `${i.quantity} × ` : ''}${i.title ?? ''}`).join(', ')}</p></li>)}{!orders.data?.length && <li className="text-slate-500">No orders.</li>}</ul></Panel>
            <Panel title="Would probably like"><ul className="grid grid-cols-3 gap-3">{((suggested.data ?? []) as { id: string; title: string; image_url: string | null }[]).map((p) => <li key={p.id} className="text-xs text-slate-700"><Picture src={p.image_url} className="mb-1.5 aspect-square w-full rounded-lg" />{p.title}</li>)}</ul>{!suggested.data?.length && <p className="text-sm text-slate-500">Suggestions appear once there are products.</p>}</Panel>
            <Panel title="Lists and journeys"><div className="flex flex-wrap gap-1.5">{((lists.data ?? []) as unknown as { mk_lists: { id: string; name: string } }[]).map((l) => <Badge key={l.mk_lists.id}>{l.mk_lists.name}</Badge>)}{!lists.data?.length && <span className="text-sm text-slate-500">On no list.</span>}</div><ul className="mt-3 space-y-2 text-sm">{((runs.data ?? []) as unknown as { id: string; status: string; mk_automations: { id: string; name: string } }[]).map((r) => <li key={r.id} className="flex justify-between gap-3"><Link className="font-medium text-slate-900 hover:underline" href={`/studio/marketing/journeys/${r.mk_automations.id}`}>{r.mk_automations.name}</Link><Status value={r.status} /></li>)}</ul></Panel>
          </div>
        </div>
      </div>
    </ResourcesProvider>
  );
}
