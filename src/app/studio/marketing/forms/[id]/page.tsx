import { notFound } from 'next/navigation';
import { ResourcesProvider } from '@/components/marketing/resources';
import { requireMarketing } from '@/lib/marketing/context';
import { siteUrl } from '@/lib/marketing/db';
import { countersOf, lastDays } from '@/lib/marketing/reports';
import { loadResources } from '@/lib/marketing/resources';
import type { MkForm } from '@/lib/marketing/types';
import { FormEditor, type Submission } from './form-editor';

export default async function FormPage({ params }: { params: Promise<{ id: string }> }) {
  const m = await requireMarketing();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [{ data }, resources, counts, answers] = await Promise.all([
    m.client.from('mk_forms').select('*').eq('id', id).eq('workspace_id', m.workspace.id).maybeSingle(), loadResources(m), countersOf(m.client, [id]),
    m.client.from('mk_submissions').select('id, data, created_at, contact_id').eq('form_id', id).order('created_at', { ascending: false }).limit(500),
  ]);
  if (!data) notFound();
  return <ResourcesProvider value={resources}><FormEditor form={data as MkForm} site={siteUrl()} counter={counts[id] ?? null} days={lastDays(30)} answers={(answers.data ?? []) as Submission[]} /></ResourcesProvider>;
}
