import { PageHeader } from '@/components/studio/page-header';
import { ResourcesProvider } from '@/components/marketing/resources';
import { when } from '@/components/marketing/style';
import { Panel } from '@/components/marketing/ui';
import { requireMarketing } from '@/lib/marketing/context';
import { loadResources } from '@/lib/marketing/resources';
import { ImportWizard } from './import-wizard';

export default async function ImportPage() {
  const m = await requireMarketing('editor');
  const [resources, { data }] = await Promise.all([loadResources(m), m.client.from('mk_imports').select('id, filename, created_count, updated_count, skipped_count, created_at').eq('workspace_id', m.workspace.id).order('created_at', { ascending: false }).limit(10)]);
  return (
    <ResourcesProvider value={resources}>
      <div className="mx-auto max-w-4xl space-y-6">
        <PageHeader title="Import contacts" description="A CSV file from a spreadsheet, another newsletter tool or your address book." />
        <ImportWizard />
        {data && data.length > 0 && <Panel title="Earlier imports"><ul className="divide-y divide-slate-100 text-sm">{data.map((i) => <li key={i.id} className="flex flex-wrap justify-between gap-3 py-2.5"><span className="font-medium text-slate-900">{i.filename}</span><span className="text-slate-600">{i.created_count} new, {i.updated_count} updated, {i.skipped_count} skipped · {when(i.created_at, m.workspace.timezone)}</span></li>)}</ul></Panel>}
      </div>
    </ResourcesProvider>
  );
}
