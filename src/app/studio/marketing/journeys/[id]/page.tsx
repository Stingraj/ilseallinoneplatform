import { notFound } from 'next/navigation';
import { ResourcesProvider } from '@/components/marketing/resources';
import { requireMarketing } from '@/lib/marketing/context';
import { loadResources } from '@/lib/marketing/resources';
import type { Automation } from '@/lib/marketing/types';
import { JourneyEditor, type JourneyStats } from './journey-editor';

export default async function JourneyPage({ params }: { params: Promise<{ id: string }> }) {
  const m = await requireMarketing();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [{ data }, resources, stats, people] = await Promise.all([
    m.client.from('mk_automations').select('*').eq('id', id).eq('workspace_id', m.workspace.id).maybeSingle(), loadResources(m), m.client.rpc('mk_automation_stats', { p_automation: id }),
    m.client.from('mk_runs').select('id, status, step_id, due_at, entered_at, error, mk_contacts(id, email, first_name, last_name)').eq('automation_id', id).order('entered_at', { ascending: false }).limit(25),
  ]);
  if (!data) notFound();
  const journey = data as Automation;
  return (
    <ResourcesProvider value={resources}>
      <JourneyEditor key={journey.id} journey={journey} stats={stats.data as JourneyStats} me={m.user.email ?? ''} people={(people.data ?? []) as never} />
    </ResourcesProvider>
  );
}
