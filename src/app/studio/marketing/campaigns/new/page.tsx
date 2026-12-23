import { PageHeader } from '@/components/studio/page-header';
import { STARTERS } from '@/lib/marketing/design';
import { requireMarketing } from '@/lib/marketing/context';
import { thumbnail } from '@/lib/marketing/thumbnails';
import type { Design } from '@/lib/marketing/types';
import { NewCampaign, type Choice } from './new-campaign';

export default async function NewCampaignPage({ searchParams }: { searchParams: Promise<{ template?: string }> }) {
  const { client, workspace: w } = await requireMarketing('editor');
  const { template } = await searchParams;
  const { data } = await client.from('mk_templates').select('id, workspace_id, name, description, category, design, html').eq('kind', 'email').or(`workspace_id.eq.${w.id},workspace_id.is.null`).order('updated_at', { ascending: false }).limit(60);
  const { data: products } = await client.from('mk_products').select('title, image_url, price, currency, url').eq('workspace_id', w.id).not('image_url', 'is', null).limit(6);
  const examples = products ?? [];
  const rows = (data ?? []) as { id: string; workspace_id: string | null; name: string; description: string | null; category: string; design: Design | null; html: string | null }[];
  const own: Choice[] = rows.filter((t) => t.workspace_id && (t.design || t.html)).map((t) => ({ key: t.id, name: t.name, description: t.description, group: 'Your templates', design: t.design, html: t.design ? null : t.html, picture: t.design ? thumbnail(t.design, w, 'email', examples) : t.html ?? '' }));
  const ready: Choice[] = STARTERS.filter((s) => s.kind === 'email').map((s) => { const design = s.build(); return { key: s.key, name: s.name, description: s.description, group: 'Ready-made', design, html: null, picture: thumbnail(design, w, 'email', examples) }; });
  return (
    <div className="space-y-6">
      <PageHeader title="New campaign" description="Choose how it goes out, then a starting point. Everything can be changed afterwards." />
      <NewCampaign choices={[...own, ...ready]} first={template ?? null} />
    </div>
  );
}
