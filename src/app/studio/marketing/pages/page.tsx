import Link from 'next/link';
import { ExternalLink } from 'lucide-react';
import { PageHeader } from '@/components/studio/page-header';
import { compact, day, percent } from '@/components/marketing/style';
import { Badge, Status } from '@/components/marketing/ui';
import { requireMarketing } from '@/lib/marketing/context';
import { siteUrl } from '@/lib/marketing/db';
import { STARTERS } from '@/lib/marketing/design';
import { countersOf } from '@/lib/marketing/reports';
import { thumbnail } from '@/lib/marketing/thumbnails';
import type { MkPage } from '@/lib/marketing/types';
import { NewPage, PageMenu } from './page-list';

const KINDS = { landing: 'Landing page', lead: 'Lead capture', thank_you: 'Thank-you page' };

export default async function PagesPage() {
  const { client, workspace: w, role } = await requireMarketing();
  const [{ data }, { data: products }] = await Promise.all([client.from('mk_pages').select('id, name, slug, kind, status, variant, updated_at').eq('workspace_id', w.id).order('updated_at', { ascending: false }).limit(200), client.from('mk_products').select('title, image_url, price, currency, url').eq('workspace_id', w.id).not('image_url', 'is', null).limit(6)]);
  const pages = (data ?? []) as MkPage[];
  const counts = await countersOf(client, pages.map((p) => p.id));
  const starters = STARTERS.filter((s) => s.kind === 'page').map((s) => ({ key: s.key, name: s.name, description: s.description, html: thumbnail(s.build(), w, 'page', products ?? []) }));
  return (
    <div className="space-y-6">
      <PageHeader title="Landing pages" description="Single pages for an exhibition, an offer or a sign-up." />
      {role !== 'viewer' && <NewPage starters={starters} open={!pages.length} brand={w.brand} />}
      {pages.length > 0 && (
        <div className="studio-card relative overflow-x-auto"><table className="w-full min-w-[720px] text-sm">
          <thead className="border-b border-slate-200 text-left text-xs text-slate-600"><tr>{['Page', 'Kind', 'Status', 'Visits', 'Forms sent', 'Rate', 'Changed'].map((h) => <th key={h} scope="col" className="px-4 py-3 font-semibold">{h}</th>)}<th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody className="divide-y divide-slate-100">{pages.map((p) => { const n = counts[p.id] ?? { views: 0, conversions: 0 }; return <tr key={p.id}><td className="px-4 py-3"><Link href={`/studio/marketing/pages/${p.id}`} className="font-semibold text-slate-900 hover:underline">{p.name}</Link>{p.variant && <span className="ml-2"><Badge tone="blue">A/B test</Badge></span>}{p.status === 'live' && <a href={`${siteUrl()}/p/${w.slug}/${p.slug}`} target="_blank" rel="noreferrer" className="mt-0.5 flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900">/p/{w.slug}/{p.slug} <ExternalLink className="h-3 w-3" aria-hidden /></a>}</td><td className="px-4 text-slate-600">{KINDS[p.kind]}</td><td className="px-4"><Status value={p.status} /></td><td className="px-4 tabular-nums">{compact(n.views)}</td><td className="px-4 tabular-nums">{compact(n.conversions)}</td><td className="px-4 tabular-nums">{percent(n.conversions, n.views)}</td><td className="px-4 text-slate-600">{day(p.updated_at, w.timezone)}</td><td className="px-2 text-right">{role !== 'viewer' && <PageMenu id={p.id} name={p.name} />}</td></tr>; })}</tbody>
        </table></div>
      )}
    </div>
  );
}
