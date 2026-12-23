import { notFound } from 'next/navigation';
import { ResourcesProvider } from '@/components/marketing/resources';
import { requireMarketing } from '@/lib/marketing/context';
import { loadResources } from '@/lib/marketing/resources';
import type { Design } from '@/lib/marketing/types';
import { TemplateEditor } from './template-editor';

export default async function TemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const m = await requireMarketing();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [{ data }, resources] = await Promise.all([m.client.from('mk_templates').select('id, name, category, description, kind, design, html').eq('id', id).eq('workspace_id', m.workspace.id).maybeSingle(), loadResources(m)]);
  if (!data) notFound();
  return <ResourcesProvider value={resources}><TemplateEditor template={data as { id: string; name: string; category: string; description: string | null; kind: 'email' | 'page'; design: Design | null; html: string | null }} /></ResourcesProvider>;
}
