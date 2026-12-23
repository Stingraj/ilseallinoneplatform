import { PageHeader } from '@/components/studio/page-header';
import { ResourcesProvider } from '@/components/marketing/resources';
import { requireMarketing } from '@/lib/marketing/context';
import { loadResources } from '@/lib/marketing/resources';
import type { RuleGroup } from '@/lib/marketing/types';
import { Segments } from './segments';

export default async function SegmentsPage() {
  const m = await requireMarketing();
  const [resources, { data }] = await Promise.all([loadResources(m), m.client.from('mk_segments').select('id, name, description, rules').eq('workspace_id', m.workspace.id).order('name')]);
  const rows = (data ?? []) as { id: string; name: string; description: string | null; rules: RuleGroup }[];
  const counts = await Promise.all(rows.slice(0, 40).map((s) => m.client.rpc('mk_segment_count', { ws: m.workspace.id, rules: s.rules }).then((r) => (r.error ? null : Number(r.data)))));
  return (
    <ResourcesProvider value={resources}>
      <div className="space-y-6">
        <PageHeader title="Segments" description="Groups that keep themselves up to date. People come and go as they match the rules." />
        <Segments rows={rows.map((s, i) => ({ ...s, count: counts[i] ?? null }))} />
      </div>
    </ResourcesProvider>
  );
}
