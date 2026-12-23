import Link from 'next/link';
import { GitCompareArrows, Mail, Plus } from 'lucide-react';
import { EmptyState } from '@/components/studio/empty-state';
import { PageHeader } from '@/components/studio/page-header';
import { FilterSelect, Pager, SearchBox } from '@/components/marketing/list-tools';
import { buttonClass, percent, when } from '@/components/marketing/style';
import { Badge, Status } from '@/components/marketing/ui';
import { requireMarketing } from '@/lib/marketing/context';
import type { CampaignStats } from '@/lib/marketing/reports';
import type { Campaign } from '@/lib/marketing/types';
import { CampaignMenu } from './campaign-menu';

const SIZE = 25;
export const CHANNELS: Record<string, string> = { email: 'Email', sms: 'Text message', whatsapp: 'WhatsApp', push: 'Notification' };

export default async function CampaignsPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; channel?: string; page?: string }> }) {
  const { client, workspace: w, role } = await requireMarketing();
  const f = await searchParams;
  const page = Math.max(Number(f.page) || 1, 1);
  let query = client.from('mk_campaigns').select('id, name, subject, channel, kind, status, recipient_count, schedule_at, started_at, updated_at, archived_at, error', { count: 'exact' }).eq('workspace_id', w.id).is('parent_id', null);
  query = f.status === 'archived' ? query.not('archived_at', 'is', null) : query.is('archived_at', null);
  if (f.status && f.status !== 'archived') query = query.eq('status', f.status);
  if (f.channel) query = query.eq('channel', f.channel);
  if (f.q) query = query.ilike('name', `%${f.q.replace(/[%_\\]/g, '\\$&')}%`);
  const { data, count } = await query.order('updated_at', { ascending: false }).range((page - 1) * SIZE, page * SIZE - 1);
  const campaigns = (data ?? []) as Campaign[];
  const stats = campaigns.length ? (((await client.rpc('mk_campaign_stats', { p_ids: campaigns.map((c) => c.id) })).data ?? []) as CampaignStats[]).filter((s) => s.variant === null) : [];
  const filtered = Boolean(f.q || f.status || f.channel);
  return (
    <div className="space-y-6">
      <PageHeader title="Campaigns" description="One message to many people: emails, text messages, WhatsApp and notifications." actions={<><Link href="/studio/marketing/campaigns/compare" className={buttonClass('secondary')}><GitCompareArrows className="h-4 w-4" aria-hidden /> Compare</Link>{role !== 'viewer' && <Link href="/studio/marketing/campaigns/new" className={buttonClass()}><Plus className="h-4 w-4" aria-hidden /> New campaign</Link>}</>} />
      <div className="flex flex-wrap gap-3">
        <SearchBox label="Search campaigns" />
        <FilterSelect name="status" label="Status" options={[{ value: '', label: 'All but archived' }, ...['draft', 'scheduled', 'sending', 'testing', 'paused', 'sent', 'cancelled'].map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) })), { value: 'archived', label: 'Archived' }]} />
        <FilterSelect name="channel" label="Channel" options={[{ value: '', label: 'All channels' }, ...Object.entries(CHANNELS).map(([value, label]) => ({ value, label }))]} />
      </div>
      {!campaigns.length ? (
        <EmptyState icon={Mail} title={filtered ? 'Nothing matches' : 'No campaigns yet'} action={!filtered && role !== 'viewer' && <Link href="/studio/marketing/campaigns/new" className={buttonClass()}>Create a campaign</Link>}>{filtered ? 'Try another word or status.' : 'Pick a template, write your text and choose who gets it.'}</EmptyState>
      ) : (
        <div className="studio-card overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="border-b border-slate-200 text-left text-xs text-slate-600"><tr><th scope="col" className="px-5 py-3 font-semibold">Campaign</th><th scope="col" className="px-3 py-3 font-semibold">Status</th><th scope="col" className="px-3 py-3 text-right font-semibold">Sent</th><th scope="col" className="px-3 py-3 text-right font-semibold">Opened</th><th scope="col" className="px-3 py-3 text-right font-semibold">Clicked</th><th scope="col" className="px-3 py-3"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {campaigns.map((c) => {
                const s = stats.find((x) => x.campaign_id === c.id);
                return (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="max-w-[24rem] px-5 py-3.5"><Link href={`/studio/marketing/campaigns/${c.id}`} className="block truncate font-semibold text-slate-900 hover:underline">{c.name}</Link><span className="mt-0.5 block truncate text-xs text-slate-500">{CHANNELS[c.channel]} · {c.started_at ? `Sent ${when(c.started_at, w.timezone)}` : c.schedule_at ? `Goes out ${when(c.schedule_at, w.timezone)}` : `Changed ${when(c.updated_at, w.timezone)}`}</span>{c.error && <span className="mt-0.5 block text-xs font-medium text-red-800">{c.error}</span>}</td>
                    <td className="px-3 py-3.5"><Status value={c.status} />{c.kind !== 'regular' && <span className="ml-1.5"><Badge>{c.kind === 'ab' ? 'A/B test' : 'From RSS'}</Badge></span>}</td>
                    <td className="px-3 py-3.5 text-right tabular-nums">{s?.sent ?? '–'}</td><td className="px-3 py-3.5 text-right tabular-nums">{s && c.channel === 'email' ? percent(s.opened, s.delivered) : '–'}</td><td className="px-3 py-3.5 text-right tabular-nums">{s && c.channel !== 'whatsapp' ? percent(s.clicked, s.delivered) : '–'}</td>
                    <td className="px-3 py-2 text-right">{role !== 'viewer' && <CampaignMenu id={c.id} name={c.name} status={c.status} archived={Boolean(c.archived_at)} />}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <Pager page={page} size={SIZE} total={count ?? 0} />
        </div>
      )}
    </div>
  );
}
