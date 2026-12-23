'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ArrowLeft, ArrowRight, Pencil, Plus, Trash2, X } from 'lucide-react';
import { deleteRow, saveRow } from '@/app/actions/marketing';
import { BarList, LineChart, Stat } from '@/components/marketing/charts';
import { cash, compact, percent } from '@/components/marketing/style';
import { Btn, ConfirmBtn, IconBtn, Panel, Segmented, SelectField, TextField, useAct } from '@/components/marketing/ui';
import { newId } from '@/lib/marketing/design';
import { RANGES, type Overview } from '@/lib/marketing/reports';
import { isWidget, STANDARD, WIDGETS, type Widget, type WidgetType } from '@/lib/marketing/widgets';
import { cn } from '@/lib/utils';

type Row = { name: string; value: number; note?: string; href?: string };
export interface ReportData { now: Overview; before: Overview; currency: string; days: number; labels: string[]; series: NonNullable<Overview['series']>; campaigns: Row[]; earners: Row[]; journeys: Row[]; forms: Row[]; pages: Row[]; devices: Row[]; countries: Row[]; lifecycle: Row[]; sources: Row[] }
const SPAN = { 1: '', 2: 'sm:col-span-2', 4: 'sm:col-span-2 xl:col-span-4' } as const;

export function Reports({ data, boards, board, canEdit }: { data: ReportData; boards: { id: string; name: string; widgets: Widget[] }[]; board: string | null; canEdit: boolean }) {
  const router = useRouter();
  const current = boards.find((b) => b.id === board) ?? null;
  const [draft, setDraft] = useState<{ id: string | null; name: string; widgets: Widget[] } | null>(null);
  const [adding, setAdding] = useState<WidgetType>('activity');
  const { busy, run } = useAct();
  const go = (next: { days?: number; board?: string | null }) => router.push(`/studio/marketing/reports?days=${next.days ?? data.days}${(next.board === undefined ? board : next.board) ? `&board=${next.board === undefined ? board : next.board}` : ''}`, { scroll: false });
  const widgets = (draft?.widgets ?? current?.widgets ?? STANDARD).filter((w) => isWidget(w.type));
  const change = (next: Widget[]) => setDraft({ ...draft!, widgets: next });
  const swap = (i: number, by: number) => { const next = [...widgets]; [next[i], next[i + by]] = [next[i + by], next[i]]; change(next); };
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented label="Period" value={String(data.days)} onChange={(d) => go({ days: Number(d) })} options={RANGES} />
        {!draft && boards.length > 0 && <div className="w-56"><SelectField hideLabel label="Dashboard" value={current?.id ?? ''} onChange={(e) => go({ board: e.target.value || null })} options={[{ value: '', label: 'Everything' }, ...boards.map((b) => ({ value: b.id, label: b.name }))]} /></div>}
        {canEdit && !draft && <div className="ml-auto flex gap-2">
          {current && <><Btn variant="secondary" onClick={() => setDraft({ id: current.id, name: current.name, widgets: current.widgets })}><Pencil className="h-4 w-4" aria-hidden /> Change</Btn><ConfirmBtn variant="ghost" busy={busy} title={`Delete “${current.name}”?`} text="Only this selection of charts goes. Your numbers stay." confirm="Delete dashboard" onConfirm={() => run(() => deleteRow('dashboards', current.id), { done: 'Deleted.', then: () => go({ board: null }) })}><Trash2 className="h-4 w-4" aria-hidden /> Delete</ConfirmBtn></>}
          <Btn onClick={() => setDraft({ id: null, name: '', widgets: STANDARD.slice(0, 4).map((w) => ({ ...w, id: newId() })) })}><Plus className="h-4 w-4" aria-hidden /> New dashboard</Btn>
        </div>}
      </div>
      {draft && (
        <Panel title={draft.id ? 'Change dashboard' : 'New dashboard'}>
          <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); run(() => saveRow('dashboards', draft.id, { name: draft.name, widgets: draft.widgets }), { done: 'Dashboard saved.', then: (r) => { setDraft(null); go({ board: r.id }); } }); }}>
            <div className="w-60"><TextField label="Name" required maxLength={120} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></div>
            <div className="w-72"><SelectField label="Add" value={adding} onChange={(e) => setAdding(e.target.value as WidgetType)} options={Object.entries(WIDGETS).map(([value, w]) => ({ value, label: w.name }))} /></div>
            <Btn variant="secondary" disabled={widgets.length >= 24} onClick={() => change([...widgets, { id: newId(), type: adding }])}><Plus className="h-4 w-4" aria-hidden /> Add</Btn>
            <div className="ml-auto flex gap-2"><Btn variant="ghost" onClick={() => setDraft(null)}>Cancel</Btn><Btn type="submit" busy={busy} disabled={!widgets.length}>Save dashboard</Btn></div>
          </form>
        </Panel>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {widgets.map((w, i) => {
          const info = WIDGETS[w.type as WidgetType];
          return (
            <section key={w.id} aria-label={info.name} className={cn('relative min-w-0', SPAN[info.size])}>
              {draft && <div className="mb-1 flex justify-end rounded-lg bg-slate-100"><IconBtn label={`Move ${info.name} back`} className="h-8 w-8" disabled={i === 0} onClick={() => swap(i, -1)}><ArrowLeft className="h-4 w-4" aria-hidden /></IconBtn><IconBtn label={`Move ${info.name} on`} className="h-8 w-8" disabled={i === widgets.length - 1} onClick={() => swap(i, 1)}><ArrowRight className="h-4 w-4" aria-hidden /></IconBtn><IconBtn label={`Remove ${info.name}`} className="h-8 w-8" onClick={() => change(widgets.filter((x) => x.id !== w.id))}><X className="h-4 w-4" aria-hidden /></IconBtn></div>}
              <Show type={w.type as WidgetType} d={data} />
            </section>
          );
        })}
      </div>
    </div>
  );
}

function Show({ type, d }: { type: WidgetType; d: ReportData }) {
  const { now: n, before: b } = d;
  const rate = (label: string, key: 'opened' | 'clicked' | 'unsubscribed' | 'bounced', of: 'delivered' | 'sent', goodWhenUp: boolean) => <Stat label={label} value={percent(n[key], n[of], goodWhenUp ? 1 : 2)} hint={`${compact(n[key])} of ${compact(n[of])}`} goodWhenUp={goodWhenUp} change={b[of] && n[of] ? { now: n[key] / n[of], before: b[key] / b[of] } : undefined} />;
  const money = (x: number) => cash(x, d.currency);
  const lines = (title: string, keys: { key: 'sent' | 'opened' | 'clicked' | 'joined' | 'left' | 'revenue'; name: string }[], format?: (x: number) => string) => <Panel><LineChart title={title} labels={d.labels} series={keys.map((k) => ({ name: k.name, values: d.series.map((s) => Number(s[k.key])) }))} format={format} /></Panel>;
  const list = (title: string, unit: string, rows: Row[], empty: string, format?: (x: number) => string) => <Panel className="h-full"><BarList title={title} unit={unit} rows={rows} empty={empty} format={format} /></Panel>;
  switch (type) {
    case 'subscribers': return <Stat label="Subscribers" value={compact(n.subscribers)} hint={`${compact(n.joined)} joined, ${compact(n.left)} left`} />;
    case 'sent': return <Stat label="Messages delivered" value={compact(n.delivered)} hint={`of ${compact(n.sent)} sent`} change={{ now: n.delivered, before: b.delivered }} />;
    case 'opened': return rate('Open rate', 'opened', 'delivered', true);
    case 'clicked': return rate('Click rate', 'clicked', 'delivered', true);
    case 'left': return rate('Unsubscribe rate', 'unsubscribed', 'delivered', false);
    case 'bounced': return rate('Bounce rate', 'bounced', 'sent', false);
    case 'orders': return <Stat label="Orders" value={compact(n.orders)} change={{ now: n.orders, before: b.orders }} />;
    case 'revenue': return <Stat label="Sales" value={money(Number(n.revenue))} hint={`${money(Number(n.attributed))} through your messages`} change={{ now: Number(n.revenue), before: Number(b.revenue) }} />;
    case 'activity': return lines('Sent, opened and clicked', [{ key: 'sent', name: 'Sent' }, { key: 'opened', name: 'Opened' }, { key: 'clicked', name: 'Clicked' }]);
    case 'growth': return lines('Joined and left', [{ key: 'joined', name: 'Joined' }, { key: 'left', name: 'Left' }]);
    case 'income': return lines('Sales', [{ key: 'revenue', name: 'Sales' }], money);
    case 'campaigns': return list('Best campaigns', 'People who clicked', d.campaigns, 'No clicks in this period.');
    case 'earners': return list('Sales per campaign', 'Sales', d.earners, 'No sales through campaigns in this period.', money);
    case 'journeys': return list('Journeys', 'People who entered', d.journeys, 'Nobody entered a journey in this period.');
    case 'forms': return list('Sign-ups per form', 'Sent in', d.forms, 'No form was seen in this period.');
    case 'pages': return list('Results of landing pages', 'Results', d.pages, 'No page was seen in this period.');
    case 'devices': return list('What people read on', 'People', d.devices, 'Nobody opened a message in this period.');
    case 'countries': return list('Where subscribers are', 'Subscribers', d.countries, 'No subscribers yet.');
    case 'lifecycle': return list('Stages of your contacts', 'Contacts', d.lifecycle, 'No contacts yet.');
    case 'sources': return list('Where contacts came from', 'Contacts', d.sources, 'No contacts yet.');
  }
}
