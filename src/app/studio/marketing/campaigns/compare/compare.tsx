'use client';

import { useState } from 'react';
import { BarList } from '@/components/marketing/charts';
import { cash, day } from '@/components/marketing/style';
import { CheckField, Panel, Segmented } from '@/components/marketing/ui';
import type { CampaignStats } from '@/lib/marketing/reports';

interface Row { id: string; name: string; subject: string; channel: string; started_at: string; stats: CampaignStats }
const share = (a: number, b: number) => (b ? (a / b) * 100 : 0);
const pc = (n: number) => `${n.toFixed(1)}%`;
export function Compare({ rows, currency, timezone }: { rows: Row[]; currency: string; timezone: string }) {
  const [metric, setMetric] = useState<'open' | 'click' | 'cto' | 'unsub' | 'revenue'>('open');
  const [chosen, setChosen] = useState<string[]>(rows.slice(0, 6).map((r) => r.id));
  const measure = { open: { label: 'Opened', unit: 'Share', of: (s: CampaignStats) => share(s.opened, s.delivered), format: pc }, click: { label: 'Clicked', unit: 'Share', of: (s: CampaignStats) => share(s.clicked, s.delivered), format: pc }, cto: { label: 'Clicked after opening', unit: 'Share', of: (s: CampaignStats) => share(s.clicked, s.opened), format: pc }, unsub: { label: 'Unsubscribed', unit: 'Share', of: (s: CampaignStats) => share(s.unsubscribed, s.delivered), format: (n: number) => `${n.toFixed(2)}%` }, revenue: { label: 'Sales', unit: 'Amount', of: (s: CampaignStats) => s.revenue, format: (n: number) => cash(n, currency) } }[metric];
  const shown = rows.filter((r) => chosen.includes(r.id));
  if (!rows.length) return <Panel><p className="text-sm text-slate-600">Send a campaign first. Its results appear here.</p></Panel>;
  return (
    <div className="space-y-5">
      <Segmented label="Measure" value={metric} onChange={setMetric} options={[{ value: 'open', label: 'Opened' }, { value: 'click', label: 'Clicked' }, { value: 'cto', label: 'Clicked after opening' }, { value: 'unsub', label: 'Unsubscribed' }, { value: 'revenue', label: 'Sales' }]} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Panel><BarList title={measure.label} unit={measure.unit} format={measure.format} limit={20} rows={shown.map((r) => ({ name: r.name, note: `${day(r.started_at, timezone)}, ${r.stats.delivered} delivered`, value: measure.of(r.stats) })).sort((a, b) => b.value - a.value)} empty="Choose campaigns on the right." /></Panel>
        <Panel title="Campaigns"><div className="max-h-[28rem] space-y-3 overflow-y-auto">{rows.map((r) => <CheckField key={r.id} label={r.name} hint={r.subject} checked={chosen.includes(r.id)} onChange={(on) => setChosen(on ? [...chosen, r.id] : chosen.filter((x) => x !== r.id))} />)}</div></Panel>
      </div>
    </div>
  );
}
