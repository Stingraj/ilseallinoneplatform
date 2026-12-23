import { notFound } from 'next/navigation';
import { requireMarketing } from '@/lib/marketing/context';
import { allowanceOf, loadResources } from '@/lib/marketing/resources';
import { emailsLeft } from '@/lib/marketing/campaigns';
import { ResourcesProvider } from '@/components/marketing/resources';
import type { Campaign } from '@/lib/marketing/types';
import { CampaignEditor } from './campaign-editor';
import { CampaignReport } from './campaign-report';

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const m = await requireMarketing();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { data } = await m.client.from('mk_campaigns').select('*').eq('id', id).eq('workspace_id', m.workspace.id).maybeSingle();
  if (!data) notFound();
  const campaign = data as Campaign;
  if (campaign.status !== 'draft') return <CampaignReport m={m} campaign={campaign} />;
  const [resources, allowance, { data: readers }] = await Promise.all([loadResources(m), allowanceOf(m), m.client.from('mk_contacts').select('id, email, first_name, last_name').eq('workspace_id', m.workspace.id).not('email', 'is', null).order('created_at', { ascending: false }).limit(20)]);
  return (
    <ResourcesProvider value={resources}>
      <CampaignEditor campaign={campaign} me={m.user.email ?? ''} left={allowance ? emailsLeft(allowance) : null} mayTest={Boolean(allowance?.features.ab)} readers={(readers ?? []) as { id: string; email: string; first_name: string | null; last_name: string | null }[]}
        sender={{ name: m.workspace.from_name || m.workspace.name, email: m.workspace.from_email ?? '', reply: m.workspace.reply_to ?? '' }} />
    </ResourcesProvider>
  );
}
