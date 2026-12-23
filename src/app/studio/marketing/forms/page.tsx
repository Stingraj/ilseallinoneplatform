import Link from 'next/link';
import { PageHeader } from '@/components/studio/page-header';
import { compact, day, percent } from '@/components/marketing/style';
import { Badge, Status } from '@/components/marketing/ui';
import { requireMarketing } from '@/lib/marketing/context';
import type { MkForm } from '@/lib/marketing/types';
import { countersOf } from '@/lib/marketing/reports';
import { FormMenu, NewForm } from './form-list';

const KINDS = { embedded: 'On a page', popup: 'Pop-up', survey: 'Survey' };

export default async function FormsPage() {
  const { client, workspace: w, role } = await requireMarketing();
  const { data } = await client.from('mk_forms').select('*').eq('workspace_id', w.id).order('updated_at', { ascending: false }).limit(200);
  const forms = (data ?? []) as MkForm[];
  const counts = await countersOf(client, forms.map((f) => f.id));
  return (
    <div className="space-y-6">
      <PageHeader title="Forms & surveys" description="Collect sign-ups, enquiries and answers. Every reply becomes a contact." />
      {role !== 'viewer' && <NewForm open={!forms.length} />}
      {forms.length > 0 && (
        <div className="studio-card relative overflow-x-auto"><table className="w-full min-w-[680px] text-sm">
          <thead className="border-b border-slate-200 text-left text-xs text-slate-600"><tr>{['Form', 'Kind', 'Status', 'Seen', 'Sent', 'Rate', 'Changed'].map((h) => <th key={h} scope="col" className="px-4 py-3 font-semibold">{h}</th>)}<th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody className="divide-y divide-slate-100">{forms.map((f) => { const n = counts[f.id] ?? { views: 0, conversions: 0 }; return <tr key={f.id}><td className="px-4 py-3"><Link href={`/studio/marketing/forms/${f.id}`} className="font-semibold text-slate-900 hover:underline">{f.name}</Link>{f.variant && <span className="ml-2"><Badge tone="blue">A/B test</Badge></span>}</td><td className="px-4 text-slate-600">{KINDS[f.kind]}</td><td className="px-4"><Status value={f.status} /></td><td className="px-4 tabular-nums">{compact(n.views)}</td><td className="px-4 tabular-nums">{compact(n.conversions)}</td><td className="px-4 tabular-nums">{percent(n.conversions, n.views)}</td><td className="px-4 text-slate-600">{day(f.updated_at, w.timezone)}</td><td className="px-2 text-right">{role !== 'viewer' && <FormMenu id={f.id} name={f.name} />}</td></tr>; })}</tbody>
        </table></div>
      )}
    </div>
  );
}
