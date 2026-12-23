import Link from 'next/link';
import { Plus, Workflow } from 'lucide-react';
import { EmptyState } from '@/components/studio/empty-state';
import { PageHeader } from '@/components/studio/page-header';
import { buttonClass, compact, when } from '@/components/marketing/style';
import { Status } from '@/components/marketing/ui';
import { requireMarketing } from '@/lib/marketing/context';
import { flatten, TRIGGER_INFO } from '@/lib/marketing/engine/automation';
import type { Automation } from '@/lib/marketing/types';
import { JourneyMenu } from './journey-menu';

export default async function JourneysPage() {
  const { client, workspace: w, role } = await requireMarketing();
  const { data } = await client.from('mk_automations').select('*').eq('workspace_id', w.id).order('updated_at', { ascending: false }).limit(100);
  const journeys = (data ?? []) as Automation[];
  const counts = await Promise.all(journeys.map(async (j) => { const of = (status?: string) => { const q = client.from('mk_runs').select('id', { count: 'exact', head: true }).eq('automation_id', j.id); return (status ? q.eq('status', status) : q).then((r) => r.count ?? 0); }; const [all, active] = await Promise.all([of(), of('active')]); return { all, active }; }));
  return (
    <div className="space-y-6">
      <PageHeader title="Journeys" description="Messages that send themselves when something happens: a sign-up, a purchase, a birthday." actions={role !== 'viewer' && <Link href="/studio/marketing/journeys/new" className={buttonClass()}><Plus className="h-4 w-4" aria-hidden /> New journey</Link>} />
      {!journeys.length ? <EmptyState icon={Workflow} title="No journeys yet" action={role !== 'viewer' && <Link href="/studio/marketing/journeys/new" className={buttonClass()}>Start from a recipe</Link>}>A welcome series is a good first one. It greets every new subscriber while you work.</EmptyState> : (
        <div className="studio-card relative overflow-x-auto">
          <table className="w-full min-w-[680px] text-sm">
            <thead className="border-b border-slate-200 text-left text-xs text-slate-600"><tr>{['Journey', 'Status', 'Steps', 'In it now', 'Entered', 'Changed'].map((h) => <th key={h} scope="col" className="px-4 py-3 font-semibold">{h}</th>)}<th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {journeys.map((j, i) => (
                <tr key={j.id}>
                  <td className="px-4 py-3"><Link href={`/studio/marketing/journeys/${j.id}`} className="font-semibold text-slate-900 hover:underline">{j.name}</Link><span className="block text-xs text-slate-500">{TRIGGER_INFO[j.trigger.type]?.name ?? 'No start chosen'}</span>{j.error && j.status === 'paused' && <span className="mt-1 block max-w-xs text-xs text-red-800">Paused: {j.error}</span>}</td>
                  <td className="px-4"><Status value={j.status} /></td><td className="px-4 tabular-nums">{flatten(j.steps).length}</td><td className="px-4 tabular-nums">{compact(counts[i].active)}</td><td className="px-4 tabular-nums">{compact(counts[i].all)}</td><td className="px-4 text-slate-600">{when(j.updated_at, w.timezone)}</td>
                  <td className="px-2 text-right">{role !== 'viewer' && <JourneyMenu id={j.id} name={j.name} status={j.status} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
