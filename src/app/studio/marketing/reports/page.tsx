import { PageHeader } from '@/components/studio/page-header';
import { SetupNotice } from '@/components/studio/setup-notice';
import { buttonClass } from '@/components/marketing/style';
import { requireMarketing } from '@/lib/marketing/context';
import { condense, countersOf, countryName, dayLabel, rangeOf, type CampaignStats, type Overview } from '@/lib/marketing/reports';
import type { Widget } from '@/lib/marketing/widgets';
import { Reports, type ReportData } from './reports';

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ days?: string; board?: string }> }) {
  const { client, workspace: w, role } = await requireMarketing();
  const { days, board } = await searchParams;
  const range = rangeOf(days);
  const [now, before, sent, journeys, forms, pages, boards] = await Promise.all([
    client.rpc('mk_overview', { ws: w.id, p_from: range.from, p_to: range.to }), client.rpc('mk_overview', { ws: w.id, p_from: range.before, p_to: range.from }),
    client.from('mk_campaigns').select('id, name').eq('workspace_id', w.id).gte('started_at', range.from).order('started_at', { ascending: false }).limit(100),
    client.from('mk_automations').select('id, name').eq('workspace_id', w.id).neq('status', 'draft').limit(30), client.from('mk_forms').select('id, name').eq('workspace_id', w.id).limit(100), client.from('mk_pages').select('id, name').eq('workspace_id', w.id).limit(100),
    client.from('mk_dashboards').select('id, name, widgets').eq('workspace_id', w.id).order('name'),
  ]);
  if (now.error) return <SetupNotice title="The numbers could not be loaded">{now.error.message}</SetupNotice>;
  const o = now.data as Overview;
  const p = (before.data ?? o) as Overview;
  const campaigns = sent.data ?? [];
  const counted = [...(forms.data ?? []), ...(pages.data ?? [])].map((x) => x.id);
  const [stats, counters, entered] = await Promise.all([
    campaigns.length ? client.rpc('mk_campaign_stats', { p_ids: campaigns.map((c) => c.id) }).then((r) => ((r.data ?? []) as CampaignStats[]).filter((s) => s.variant === null)) : [], countersOf(client, counted),
    Promise.all((journeys.data ?? []).map(async (j) => ({ name: j.name, value: (await client.from('mk_runs').select('id', { count: 'exact', head: true }).eq('automation_id', j.id).gte('entered_at', range.from)).count ?? 0, href: `/studio/marketing/journeys/${j.id}` }))),
  ]);
  const results = (list: { id: string; name: string }[], path: string) => list.map((x) => {
    const inRange = Object.entries(counters[x.id]?.days ?? {}).filter(([day]) => day >= range.from.slice(0, 10)).map(([, c]) => c);
    const views = inRange.reduce((n, c) => n + c.views, 0);
    return { name: x.name, value: inRange.reduce((n, c) => n + c.conversions, 0), note: `${views} ${views === 1 ? 'view' : 'views'}`, href: `/studio/marketing/${path}/${x.id}` };
  }).filter((r) => r.value || r.note !== '0 views').sort((a, b) => b.value - a.value);
  const perCampaign = (value: (s: CampaignStats) => number, note: (s: CampaignStats) => string) => campaigns.flatMap((c) => { const s = stats.find((x) => x.campaign_id === c.id); return s && value(s) > 0 ? [{ name: c.name, value: value(s), note: note(s), href: `/studio/marketing/campaigns/${c.id}` }] : []; }).sort((a, b) => b.value - a.value);
  const series = condense(o.series ?? []);
  const named = (rows: { name: string; people: number }[], label: (name: string) => string = (x) => x) => rows.map((r) => ({ name: label(r.name), value: r.people }));
  const data: ReportData = {
    now: o, before: p, currency: w.currency, days: range.days, labels: series.map((s) => dayLabel(s.day)), series, journeys: entered.filter((j) => j.value > 0).sort((a, b) => b.value - a.value),
    campaigns: perCampaign((s) => s.clicked, (s) => `${s.delivered} delivered`), earners: perCampaign((s) => Number(s.revenue), (s) => `${s.delivered} delivered`), forms: results(forms.data ?? [], 'forms'), pages: results(pages.data ?? [], 'pages'),
    devices: named(o.devices, (x) => x.charAt(0).toUpperCase() + x.slice(1)), countries: named(o.countries, countryName), sources: named(o.sources), lifecycle: named(o.lifecycle, (x) => x.charAt(0).toUpperCase() + x.slice(1).replace('_', ' ')),
  };
  return (
    <div className="space-y-6">
      <PageHeader title="Reports" description="How your messages, forms and sales are doing." actions={<><a href={`/studio/marketing/export?what=daily&days=${range.days}`} className={buttonClass('secondary')}>Days as CSV</a><a href="/studio/marketing/export?what=campaigns" className={buttonClass('secondary')}>Campaigns as CSV</a></>} />
      <Reports key={board ?? 'standard'} data={data} boards={(boards.data ?? []) as { id: string; name: string; widgets: Widget[] }[]} board={board ?? null} canEdit={role !== 'viewer'} />
    </div>
  );
}
