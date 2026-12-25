import { PageHeader } from '@/components/studio/page-header';
import { requireMarketing } from '@/lib/marketing/context';
import type { CampaignStats } from '@/lib/marketing/reports';
import { Compare } from './compare';

export default async function ComparePage() {
  const { client, workspace: w } = await requireMarketing();
  const { data } = await client.from('mk_campaigns').select('id, name, subject, channel, started_at').eq('workspace_id', w.id).not('started_at', 'is', null).order('started_at', { ascending: false }).limit(60);
  const campaigns = data ?? [];
  const { data: stats } = campaigns.length ? await client.rpc('mk_campaign_stats', { p_ids: campaigns.map((c) => c.id) }) : { data: [] };
  const rows = campaigns.flatMap((c) => { const s = ((stats ?? []) as CampaignStats[]).find((x) => x.campaign_id === c.id && x.variant === null); return s ? [{ ...c, stats: { ...s, revenue: Number(s.revenue) } }] : []; });
  return <div className="space-y-6"><PageHeader title="Compare campaigns" description="Choose a measure and see which campaigns did best." /><Compare rows={rows} currency={w.currency} timezone={w.timezone} /></div>;
}
