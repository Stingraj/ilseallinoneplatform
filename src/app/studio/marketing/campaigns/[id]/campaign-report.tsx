import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { SetupNotice } from '@/components/studio/setup-notice';
import { BarList, Columns, Stat } from '@/components/marketing/charts';
import { cash, compact, percent, when } from '@/components/marketing/style';
import { Badge, Panel, Status } from '@/components/marketing/ui';
import type { Marketing } from '@/lib/marketing/context';
import { countryName, type CampaignStats, type Named } from '@/lib/marketing/reports';
import type { Campaign, Message } from '@/lib/marketing/types';
import { CampaignMenu } from '../campaign-menu';
import { LiveControls, WinnerButton } from './live-controls';

interface Breakdown { links: { url: string; clicks: number; people: number }[]; hours: { hour: string; opens: number; clicks: number }[]; devices: Named[]; countries: Named[] }
const EMPTY = { recipients: 0, sent: 0, delivered: 0, opened: 0, clicked: 0, bounced: 0, complained: 0, unsubscribed: 0, failed: 0, waiting: 0, opens_total: 0, clicks_total: 0, revenue: 0 } as unknown as CampaignStats;

export async function CampaignReport({ m, campaign: c }: { m: Marketing; campaign: Campaign }) {
  const { client, workspace: w, role } = m;
  const { data: issues } = c.kind === 'rss' ? await client.from('mk_campaigns').select('id, name, status, started_at, recipient_count').eq('parent_id', c.id).order('created_at', { ascending: false }).limit(50) : { data: null };
  const [stats, details, failed, readers] = await Promise.all([
    client.rpc('mk_campaign_stats', { p_ids: c.kind === 'rss' ? (issues ?? []).map((i) => i.id) : [c.id] }), client.rpc('mk_campaign_breakdown', { p_campaign: c.id }),
    client.from('mk_messages').select('id, address, status, error').eq('campaign_id', c.id).in('status', ['failed', 'bounced', 'skipped', 'complained']).limit(20),
    client.from('mk_messages').select('id, address, contact_id, status, opened_at, clicked_at, open_count, click_count, revenue').eq('campaign_id', c.id).not('opened_at', 'is', null).order('click_count', { ascending: false }).order('open_count', { ascending: false }).limit(10),
  ]);
  const all = (stats.data ?? []) as CampaignStats[];
  const totals = all.filter((s) => s.variant === null);
  const s = c.kind === 'rss' ? totals.reduce((sum, x) => ({ ...sum, ...Object.fromEntries((Object.keys(EMPTY) as (keyof CampaignStats)[]).map((k) => [k, Number(sum[k]) + Number(x[k])])) }), EMPTY) : totals[0] ?? EMPTY;
  const b = (details.data ?? { links: [], hours: [], devices: [], countries: [] }) as Breakdown;
  const versions = all.filter((x) => x.variant !== null).sort((x, y) => x.variant!.localeCompare(y.variant!));
  const email = c.channel === 'email';
  const variant = (key: string) => c.ab?.variants.find((v) => v.key === key);
  const editor = role !== 'viewer';
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start gap-3">
        <Link href="/studio/marketing/campaigns" aria-label="Back to campaigns" className="grid h-10 w-10 place-items-center rounded-xl border border-slate-300 bg-white hover:bg-slate-50"><ArrowLeft className="h-4 w-4" aria-hidden /></Link>
        <div className="min-w-0 flex-1"><h1 className="truncate font-studio text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{c.name}</h1><p className="mt-1 text-sm text-slate-600">{c.subject && `“${c.subject}” · `}{c.started_at ? `Sent ${when(c.started_at, w.timezone)}` : c.schedule_at ? `Goes out ${when(c.schedule_at, w.timezone)}` : ''}</p></div>
        <Status value={c.status} />
        {editor && <CampaignMenu id={c.id} name={c.name} status={c.status} archived={Boolean(c.archived_at)} />}
      </div>
      {c.error && <SetupNotice title="Something stopped this campaign">{c.error}</SetupNotice>}
      {editor && <LiveControls id={c.id} status={c.status} rss={c.kind === 'rss'} waiting={s.waiting} total={s.recipients} />}
      {(c.started_at || c.kind === 'rss') && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Delivered" value={compact(s.delivered)} hint={`of ${compact(s.recipients)} people${s.bounced ? `, ${s.bounced} bounced` : ''}`} />
          {email && <Stat label="Opened" value={percent(s.opened, s.delivered)} hint={`${compact(s.opened)} people, ${compact(s.opens_total)} times`} />}
          <Stat label="Clicked" value={percent(s.clicked, s.delivered)} hint={`${compact(s.clicked)} people, ${compact(s.clicks_total)} times`} />
          <Stat label="Sales" value={cash(Number(s.revenue), w.currency)} hint={`Orders within ${w.settings.attribution_days ?? 5} days of the message`} />
          {email && <Stat label="Clicked after opening" value={percent(s.clicked, s.opened)} hint="Of the people who opened" />}
          <Stat label="Unsubscribed" value={percent(s.unsubscribed, s.delivered, 2)} hint={`${s.unsubscribed} people`} />
          {email && <Stat label="Marked as spam" value={percent(s.complained, s.delivered, 2)} hint={`${s.complained} people. Stay under 0.1%.`} />}
          <Stat label="Not delivered" value={compact(s.bounced + s.failed)} hint="Bounced, blocked or not reachable" />
        </div>
      )}
      {c.kind === 'rss' && <Panel title="Issues">{issues?.length ? <ul className="divide-y divide-slate-100">{issues.map((i) => <li key={i.id}><Link href={`/studio/marketing/campaigns/${i.id}`} className="flex items-center justify-between gap-3 py-3 text-sm hover:bg-slate-50"><span className="truncate font-semibold text-slate-900">{i.name}</span><span className="flex items-center gap-3 text-slate-600">{when(i.started_at, w.timezone)} <Status value={i.status} /></span></Link></li>)}</ul> : <p className="text-sm text-slate-500">Nothing sent yet. The first issue goes out when your feed has a new post.</p>}</Panel>}
      {versions.length > 0 && (
        <Panel title="Versions">
          <div className="relative overflow-x-auto"><table className="w-full min-w-[620px] text-sm"><thead className="text-left text-xs text-slate-600"><tr><th scope="col" className="py-2 pr-3 font-semibold">Version</th>{['Delivered', 'Opened', 'Clicked', 'Sales'].map((h) => <th key={h} scope="col" className="px-3 py-2 text-right font-semibold">{h}</th>)}<th scope="col"><span className="sr-only">Choose</span></th></tr></thead>
            <tbody className="divide-y divide-slate-100">{versions.map((v) => <tr key={v.variant}><td className="py-3 pr-3"><strong className="text-slate-900">{v.variant}</strong> {c.ab?.winner === v.variant && <Badge tone="green">Best</Badge>}<span className="block max-w-xs truncate text-xs text-slate-500">{variant(v.variant!)?.subject || c.subject}</span></td><td className="px-3 text-right tabular-nums">{v.delivered}</td><td className="px-3 text-right tabular-nums">{percent(v.opened, v.delivered)}</td><td className="px-3 text-right tabular-nums">{percent(v.clicked, v.delivered)}</td><td className="px-3 text-right tabular-nums">{cash(Number(v.revenue), w.currency)}</td><td className="pl-3 text-right">{c.status === 'testing' && editor && <WinnerButton id={c.id} variant={v.variant!} />}</td></tr>)}</tbody></table></div>
          {c.status === 'testing' && <p className="mt-3 text-sm text-slate-600">The version with the most {c.ab?.metric === 'revenue' ? 'sales' : c.ab?.metric} goes to everyone else at {when(c.schedule_at, w.timezone)}. You can also decide now.</p>}
        </Panel>
      )}
      {c.started_at && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Panel><BarList title="Links people clicked" unit="Clicks" rows={b.links.map((l) => ({ name: l.url?.replace(/^https?:\/\/(www\.)?/, '').replace(/[?&]utm_[^#]*/, '') ?? '', value: l.clicks, note: `${l.people} ${l.people === 1 ? 'person' : 'people'}`, href: l.url }))} empty="No clicks yet." /></Panel>
          <Panel>{email ? <Columns title="Opens by hour" unit="Opens" rows={hourly(b.hours, w.timezone)} /> : <BarList title="Countries" unit="People" rows={b.countries.map((x) => ({ name: countryName(x.name), value: x.people }))} />}</Panel>
          {email && <Panel><BarList title="Devices" unit="People" rows={b.devices.map((x) => ({ name: x.name[0].toUpperCase() + x.name.slice(1), value: x.people }))} empty="No opens yet." /></Panel>}
          {email && <Panel><BarList title="Countries" unit="People" rows={b.countries.map((x) => ({ name: countryName(x.name), value: x.people }))} empty="No opens yet." /></Panel>}
          <Panel title="Most interested">{readers.data?.length ? <ul className="divide-y divide-slate-100 text-sm">{(readers.data as unknown as (Message & { open_count: number; click_count: number })[]).map((r) => <li key={r.id} className="flex justify-between gap-3 py-2.5"><Link href={`/studio/marketing/audience/${r.contact_id}`} className="truncate font-medium text-slate-900 hover:underline">{r.address}</Link><span className="shrink-0 tabular-nums text-slate-600">{r.open_count} opens, {r.click_count} clicks</span></li>)}</ul> : <p className="text-sm text-slate-500">Nobody has opened it yet.</p>}</Panel>
          <Panel title="Could not be delivered">{failed.data?.length ? <ul className="divide-y divide-slate-100 text-sm">{(failed.data as unknown as { id: string; address: string; status: string; error: string | null }[]).map((r) => <li key={r.id} className="py-2.5"><div className="flex justify-between gap-3"><span className="truncate font-medium text-slate-900">{r.address}</span><Status value={r.status} /></div>{r.error && <p className="mt-0.5 text-xs text-slate-500">{r.error}</p>}</li>)}</ul> : <p className="text-sm text-slate-500">No problems.</p>}</Panel>
        </div>
      )}
    </div>
  );
}

function hourly(rows: Breakdown['hours'], timeZone: string) {
  const at = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone });
  const sum = Array.from({ length: 24 }, (_, h) => ({ name: `${String(h).padStart(2, '0')}:00`, value: 0 }));
  for (const r of rows) sum[Number(at.format(new Date(r.hour)))].value += r.opens;
  return sum;
}
