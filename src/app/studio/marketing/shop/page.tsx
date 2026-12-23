import Link from 'next/link';
import { PageHeader } from '@/components/studio/page-header';
import { ResourcesProvider } from '@/components/marketing/resources';
import { cash, compact } from '@/components/marketing/style';
import { Stat } from '@/components/marketing/charts';
import { requireMarketing } from '@/lib/marketing/context';
import { siteUrl } from '@/lib/marketing/db';
import { daysAgo } from '@/lib/marketing/reports';
import { loadResources } from '@/lib/marketing/resources';
import type { Product } from '@/lib/marketing/types';
import { Shop, type AdAudience, type Cart, type Order } from './shop';

export default async function ShopPage() {
  const m = await requireMarketing();
  const { client, workspace: w } = m;
  const of = (table: string) => client.from(table).select('*').eq('workspace_id', w.id);
  const [resources, products, orders, carts, audiences, count, recent] = await Promise.all([
    loadResources(m), of('mk_products').order('updated_at', { ascending: false }).limit(300), of('mk_orders').order('placed_at', { ascending: false }).limit(100), of('mk_carts').order('updated_at', { ascending: false }).limit(100), of('mk_ad_audiences').order('name'),
    client.from('mk_products').select('id', { count: 'exact', head: true }).eq('workspace_id', w.id), client.from('mk_orders').select('total, message_id, campaign_id, automation_id').eq('workspace_id', w.id).eq('status', 'paid').gte('placed_at', daysAgo(90)).limit(5000),
  ]);
  const paid = recent.data ?? [];
  const sum = (rows: { total: number | string }[]) => rows.reduce((n, r) => n + Number(r.total), 0);
  const known = (carts.data ?? []) as Cart[];
  const names = [...new Set([...((orders.data ?? []) as Order[]), ...known].map((o) => o.contact_id).filter((x): x is string => Boolean(x)))];
  const { data: people } = names.length ? await client.from('mk_contacts').select('id, first_name, last_name, email, phone').in('id', names) : { data: [] };
  return (
    <ResourcesProvider value={resources}>
      <div className="space-y-6">
        <PageHeader title="Shop" description="Products for your emails, orders and baskets for your journeys." />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"><Stat label="Sales in 90 days" value={cash(sum(paid), w.currency)} hint={`${compact(paid.length)} orders`} /><Stat label="Through your messages" value={cash(sum(paid.filter((o) => o.message_id || o.campaign_id || o.automation_id)), w.currency)} /><Stat label="Baskets left behind" value={compact(known.filter((c) => c.status === 'abandoned').length)} hint={`${known.filter((c) => c.status === 'recovered').length} came back`} /><Stat label="Products" value={compact(count.count ?? 0)} /></div>
        {!resources.connected.some((c) => ['shopify', 'woocommerce'].includes(c)) && !w.is_studio && <p className="rounded-xl bg-slate-100 px-4 py-3 text-sm text-slate-700">Connect Shopify or WooCommerce under <Link href="/studio/marketing/integrations" className="font-semibold text-slate-900 underline">Integrations</Link>, or read a product feed below.</p>}
        <Shop products={(products.data ?? []) as Product[]} total={count.count ?? 0} orders={(orders.data ?? []) as Order[]} carts={known} audiences={(audiences.data ?? []) as AdAudience[]} people={Object.fromEntries((people ?? []).map((p) => [p.id, p]))} studio={w.is_studio} admin={m.role === 'owner' || m.role === 'admin'} site={siteUrl()} />
      </div>
    </ResourcesProvider>
  );
}
