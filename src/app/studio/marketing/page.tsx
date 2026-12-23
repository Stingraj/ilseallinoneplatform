import Link from 'next/link';
import { ArrowRight, Check, Lightbulb } from 'lucide-react';
import { PageHeader } from '@/components/studio/page-header';
import { SetupNotice } from '@/components/studio/setup-notice';
import { LineChart, Stat } from '@/components/marketing/charts';
import { buttonClass, cash, compact, percent } from '@/components/marketing/style';
import { Panel, Status } from '@/components/marketing/ui';
import { requireMarketing } from '@/lib/marketing/context';
import { adviceFrom, condense, dayLabel, rangeOf, type CampaignStats, type Overview } from '@/lib/marketing/reports';
import type { Campaign } from '@/lib/marketing/types';

export default async function MarketingHome({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { client, workspace: w } = await requireMarketing();
  const { error } = await searchParams;
  const range = rangeOf('30');
  const since = new Date(Date.now() - 120 * 86400_000).toISOString();
  const [now, before, recent, journeys, forms, connection, quiet] = await Promise.all([
    client.rpc('mk_overview', { ws: w.id, p_from: range.from, p_to: range.to }), client.rpc('mk_overview', { ws: w.id, p_from: range.before, p_to: range.from }),
    client.from('mk_campaigns').select('id, name, subject, channel, status, started_at, schedule_at, updated_at').eq('workspace_id', w.id).is('archived_at', null).order('updated_at', { ascending: false }).limit(20),
    client.from('mk_automations').select('id, name, status, trigger').eq('workspace_id', w.id).eq('status', 'active'), client.from('mk_forms').select('id', { count: 'exact', head: true }).eq('workspace_id', w.id).eq('status', 'live'),
    client.from('mk_connections').select('status, config').eq('workspace_id', w.id).eq('provider', 'email').maybeSingle(),
    client.from('mk_contacts').select('id', { count: 'exact', head: true }).eq('workspace_id', w.id).eq('status', 'subscribed').lt('created_at', since).or(`last_open_at.is.null,last_open_at.lt.${since}`),
  ]);
  if (now.error) return <SetupNotice title="The numbers could not be loaded">{now.error.message}</SetupNotice>;
  const o = now.data as Overview;
  const p = (before.data ?? o) as Overview;
  const campaigns = (recent.data ?? []) as Campaign[];
  const stats = campaigns.length ? (((await client.rpc('mk_campaign_stats', { p_ids: campaigns.map((c) => c.id) })).data ?? []) as CampaignStats[]).filter((s) => s.variant === null) : [];
  const withStats = campaigns.map((c) => ({ ...c, stats: stats.find((s) => s.campaign_id === c.id) }));
  const advice = adviceFrom(o, withStats, { journeys: (journeys.data ?? []).map((j) => (j.trigger as { type: string }).type), forms: forms.count ?? 0, quiet: quiet.count ?? 0 });
  const series = condense(o.series ?? []);
  const steps = [
    { done: Boolean(w.from_email && w.postal_address), text: 'Say who the emails come from', hint: 'Sender address and postal address', href: '/studio/marketing/settings' },
    { done: Boolean(connection.data), text: 'Connect an email service', hint: 'Or switch on practice mode to try things out', href: '/studio/marketing/integrations' },
    { done: o.subscribers > 0, text: 'Add your contacts', hint: 'Import a file or link your collectors', href: '/studio/marketing/audience/import' },
    { done: campaigns.some((c) => c.started_at), text: 'Send your first campaign', hint: 'Start from a template', href: '/studio/marketing/campaigns/new' },
  ];
  const open = steps.filter((s) => !s.done).length;

  return (
    <div className="space-y-6">
      <PageHeader title={w.white_label.product_name || 'Marketing'} description="The last 30 days, compared with the 30 days before." actions={<Link href="/studio/marketing/reports" className={buttonClass('secondary')}>All reports</Link>} />
      {error === 'role' && <SetupNotice title="Your role does not include that page">Ask an admin of this workspace if you need it.</SetupNotice>}
      {open > 0 && (
        <Panel title={open === 4 ? 'Four steps to your first email' : `${open} ${open === 1 ? 'step' : 'steps'} left`}>
          <ol className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {steps.map((s, i) => (
              <li key={s.text}>
                <Link href={s.href} className="flex h-full gap-3 rounded-xl border border-slate-200 p-4 transition-colors hover:border-slate-900">
                  <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-sm font-semibold ${s.done ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-900 text-white'}`}>{s.done ? <Check className="h-4 w-4" aria-label="Done" /> : i + 1}</span>
                  <span><span className="block text-sm font-semibold text-slate-900">{s.text}</span><span className="mt-0.5 block text-xs text-slate-500">{s.hint}</span></span>
                </Link>
              </li>
            ))}
          </ol>
        </Panel>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Subscribers" value={compact(o.subscribers)} hint={`${compact(o.joined)} joined, ${compact(o.left)} left`} />
        <Stat label="Opened" value={percent(o.opened, o.delivered)} hint={`of ${compact(o.delivered)} delivered`} change={p.delivered ? { now: o.opened / (o.delivered || 1), before: p.opened / p.delivered } : undefined} />
        <Stat label="Clicked" value={percent(o.clicked, o.delivered)} hint={`${compact(o.clicked)} people`} change={p.delivered ? { now: o.clicked / (o.delivered || 1), before: p.clicked / p.delivered } : undefined} />
        <Stat label="Sales from messages" value={cash(Number(o.attributed), w.currency)} hint={`of ${cash(Number(o.revenue), w.currency)} in total`} change={{ now: Number(o.attributed), before: Number(p.attributed) }} />
      </div>
      <div className="grid gap-6 xl:grid-cols-3">
        <Panel className="xl:col-span-2"><LineChart title="Messages per day" labels={series.map((d) => dayLabel(d.day))} series={[{ name: 'Sent', values: series.map((d) => d.sent) }, { name: 'Opened', values: series.map((d) => d.opened) }, { name: 'Clicked', values: series.map((d) => d.clicked) }]} /></Panel>
        <Panel title="Worth doing next">
          {advice.length ? <ul className="space-y-4">{advice.map((a) => <li key={a.text} className="flex gap-3 text-sm text-slate-700"><Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden /><div>{a.text}{a.href && <Link href={a.href} className="mt-1 flex items-center gap-1 font-semibold text-slate-900 hover:underline">{a.action} <ArrowRight className="h-3.5 w-3.5" aria-hidden /></Link>}</div></li>)}</ul> : <p className="text-sm text-slate-500">Nothing stands out. Suggestions appear here once there are enough results to learn from.</p>}
        </Panel>
      </div>
      <Panel title="Recent campaigns" actions={<Link href="/studio/marketing/campaigns" className="text-sm font-semibold text-slate-700 hover:underline">All campaigns</Link>}>
        {withStats.length ? (
          <ul className="divide-y divide-slate-100">
            {withStats.slice(0, 6).map((c) => (
              <li key={c.id}><Link href={`/studio/marketing/campaigns/${c.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3 hover:bg-slate-50"><span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">{c.name}</span>{c.stats && c.stats.delivered > 0 && <span className="text-[13px] tabular-nums text-slate-600">{percent(c.stats.opened, c.stats.delivered, 0)} opened · {percent(c.stats.clicked, c.stats.delivered, 0)} clicked</span>}<Status value={c.status} /></Link></li>
            ))}
          </ul>
        ) : <p className="text-sm text-slate-500">No campaigns yet. <Link href="/studio/marketing/campaigns/new" className="font-semibold text-slate-900 underline underline-offset-4">Create the first one</Link>.</p>}
      </Panel>
    </div>
  );
}
