import { PageHeader } from '@/components/studio/page-header';
import { ResourcesProvider } from '@/components/marketing/resources';
import { requireMarketing } from '@/lib/marketing/context';
import { loadResources } from '@/lib/marketing/resources';
import { Content, type Voice } from './content';

export default async function ContentPage() {
  const m = await requireMarketing();
  const [resources, voices] = await Promise.all([loadResources(m), m.client.from('mk_brand_voices').select('id, name, description, tone, always, never, sample, is_default').eq('workspace_id', m.workspace.id).order('name')]);
  return <ResourcesProvider value={resources}><div className="space-y-6"><PageHeader title="Content & AI" description="Your pictures, your voice, and help with writing." /><Content voices={(voices.data ?? []) as Voice[]} /></div></ResourcesProvider>;
}
