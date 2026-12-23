import { notFound } from 'next/navigation';
import { ResourcesProvider } from '@/components/marketing/resources';
import { requireMarketing } from '@/lib/marketing/context';
import { siteUrl } from '@/lib/marketing/db';
import { countersOf, lastDays } from '@/lib/marketing/reports';
import { loadResources } from '@/lib/marketing/resources';
import type { MkPage } from '@/lib/marketing/types';
import { PageEditor } from './page-editor';

export default async function LandingPageEditor({ params }: { params: Promise<{ id: string }> }) {
  const m = await requireMarketing();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [{ data }, resources, counts, domains] = await Promise.all([
    m.client.from('mk_pages').select('*').eq('id', id).eq('workspace_id', m.workspace.id).maybeSingle(), loadResources(m), countersOf(m.client, [id]),
    m.client.from('mk_domains').select('id, hostname').eq('workspace_id', m.workspace.id).eq('kind', 'web').eq('status', 'verified'),
  ]);
  if (!data) notFound();
  return <ResourcesProvider value={resources}><PageEditor page={data as MkPage} base={`${siteUrl()}/p/${m.workspace.slug}`} counter={counts[id] ?? null} days={lastDays(30)} domains={domains.data ?? []} /></ResourcesProvider>;
}
