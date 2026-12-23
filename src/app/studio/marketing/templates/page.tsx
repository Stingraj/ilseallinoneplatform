import { PageHeader } from '@/components/studio/page-header';
import { requireMarketing } from '@/lib/marketing/context';
import { STARTERS } from '@/lib/marketing/design';
import { thumbnail } from '@/lib/marketing/thumbnails';
import type { Design } from '@/lib/marketing/types';
import { Templates, type TemplateRow } from './templates';

export default async function TemplatesPage() {
  const { client, workspace: w, role, operator } = await requireMarketing();
  const [{ data }, { data: products }] = await Promise.all([client.from('mk_templates').select('id, workspace_id, name, category, description, kind, design, html').or(`workspace_id.eq.${w.id},workspace_id.is.null`).order('updated_at', { ascending: false }).limit(200), client.from('mk_products').select('title, image_url, price, currency, url').eq('workspace_id', w.id).not('image_url', 'is', null).limit(6)]);
  const examples = products ?? [];
  const rows: TemplateRow[] = [
    ...((data ?? []) as { id: string; workspace_id: string | null; name: string; category: string; description: string | null; kind: 'email' | 'page'; design: Design | null; html: string | null }[]).map((t) => ({ id: t.id, own: t.workspace_id !== null, name: t.name, category: t.category, description: t.description ?? '', kind: t.kind, html: t.design ? thumbnail(t.design, w, t.kind, examples) : t.html ?? '' })),
    ...STARTERS.map((s) => ({ id: `starter:${s.key}`, own: false, name: s.name, category: s.category, description: s.description, kind: s.kind, html: thumbnail(s.build(), w, s.kind, examples) })),
  ];
  return <div className="space-y-6"><PageHeader title="Templates" description="Designs to start from: your own, and the ones ready for everybody." /><Templates rows={rows} canEdit={role !== 'viewer'} operator={operator} /></div>;
}
