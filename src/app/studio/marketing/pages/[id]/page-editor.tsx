'use client';

import Link from 'next/link';
import { useCallback, useState } from 'react';
import { ArrowLeft, ExternalLink } from 'lucide-react';
import { previewPage, saveRow } from '@/app/actions/marketing';
import { PictureField } from '@/components/marketing/asset-picker';
import { SaveState, useAutosave } from '@/components/marketing/autosave';
import { LineChart, Stat } from '@/components/marketing/charts';
import { DesignEditor } from '@/components/marketing/editor/design-editor';
import { useResources } from '@/components/marketing/resources';
import { buttonClass, compact, percent } from '@/components/marketing/style';
import { AreaField, Btn, CheckField, CopyText, Panel, Segmented, SelectField, Status, TextField, useAct } from '@/components/marketing/ui';
import { emptyDesign } from '@/lib/marketing/design';
import { significance, type Counter } from '@/lib/marketing/reports';
import type { MkPage } from '@/lib/marketing/types';
import { slugOf } from '../page-list';

type Draft = Pick<MkPage, 'name' | 'slug' | 'kind' | 'design' | 'variant' | 'seo' | 'domain_id'>;

export function PageEditor({ page, base, counter, days, domains }: { page: MkPage; base: string; counter: Counter | null; days: string[]; domains: { id: string; hostname: string }[] }) {
  const { canEdit, brand } = useResources();
  const [d, setDraft] = useState<Draft>({ name: page.name, slug: page.slug, kind: page.kind, design: page.design ?? emptyDesign(brand), variant: page.variant, seo: page.seo, domain_id: page.domain_id });
  const set = (next: Partial<Draft>) => setDraft((now) => ({ ...now, ...next }));
  const save = useCallback((v: Draft) => (v.slug ? saveRow('pages', page.id, v as unknown as Record<string, unknown>) : Promise.resolve({ ok: false as const, error: 'The page needs an address.' })), [page.id]);
  const auto = useAutosave(d, save, canEdit);
  const [tab, setTab] = useState<'design' | 'settings' | 'numbers'>('design');
  const [side, setSide] = useState<'a' | 'b'>('a');
  const { busy, run } = useAct();
  const live = page.status === 'live';
  const host = domains.find((x) => x.id === d.domain_id)?.hostname;
  const url = host ? `https://${host}/${d.slug}` : `${base}/${d.slug}`;
  const design = side === 'b' && d.variant ? d.variant.design : d.design!;
  const seo = (next: Partial<MkPage['seo']>) => set({ seo: { ...d.seo, ...next } });
  const n = counter ?? { views: 0, conversions: 0, variants: {}, days: {} };
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/studio/marketing/pages" aria-label="Back to landing pages" className="grid h-10 w-10 place-items-center rounded-xl border border-slate-300 bg-white hover:bg-slate-50"><ArrowLeft className="h-4 w-4" aria-hidden /></Link>
        <input aria-label="Page name" value={d.name} disabled={!canEdit} maxLength={200} onChange={(e) => set({ name: e.target.value })} className="min-w-0 flex-1 rounded-lg bg-transparent px-1 font-studio text-2xl font-bold tracking-tight text-slate-900 outline-offset-4" />
        <Status value={page.status} />{canEdit && <SaveState state={auto.state} error={auto.error} retry={auto.flush} />}
        {live && <a href={url} target="_blank" rel="noreferrer" className={buttonClass('secondary')}><ExternalLink className="h-4 w-4" aria-hidden /> Open</a>}
        {canEdit && <Btn variant={live ? 'secondary' : 'primary'} busy={busy} onClick={async () => { if (await auto.flush()) run(() => saveRow('pages', page.id, { status: live ? 'draft' : 'live' }), { done: live ? 'The page is offline.' : 'The page is live.' }); }}>{live ? 'Take offline' : 'Go live'}</Btn>}
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <Segmented label="Part" value={tab} onChange={setTab} options={[{ value: 'design', label: 'Design' }, { value: 'settings', label: 'Address & search' }, { value: 'numbers', label: 'Numbers' }]} />
        {tab === 'design' && d.variant && <><Segmented label="Version" value={side} onChange={setSide} options={[{ value: 'a', label: 'Version A' }, { value: 'b', label: 'Version B' }]} /><label className="flex items-center gap-2 text-sm text-slate-700">Share that sees B <input type="range" min={5} max={95} step={5} disabled={!canEdit} value={d.variant.split} onChange={(e) => set({ variant: { ...d.variant!, split: Number(e.target.value) } })} className="accent-slate-900" /> {d.variant.split}%</label></>}
        {tab === 'design' && canEdit && <Btn small variant="secondary" onClick={() => { if (d.variant) { set({ design, variant: null }); setSide('a'); } else { set({ variant: { design: structuredClone(d.design!), split: 50 } }); setSide('b'); } }}>{d.variant ? `Keep version ${side.toUpperCase()}, end the test` : 'Test a second version'}</Btn>}
      </div>
      {tab === 'design' && <DesignEditor key={side} kind="page" design={design} onChange={(next) => (side === 'b' && d.variant ? set({ variant: { ...d.variant, design: next } }) : set({ design: next }))} preview={async (x) => { const r = await previewPage(x, d.seo.title || d.name); return r.ok ? { ok: true, data: { html: r.data } } : r; }} previewKey={side} />}
      {tab === 'settings' && (
        <fieldset disabled={!canEdit} className="grid min-w-0 gap-5 border-0 p-0 lg:grid-cols-2">
          <Panel title="Address"><div className="space-y-4"><TextField label="Last part of the address" value={d.slug} maxLength={80} onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })} onBlur={() => set({ slug: d.slug ? slugOf(d.slug) : slugOf(d.name) })} /><SelectField label="Domain" value={d.domain_id ?? ''} onChange={(e) => set({ domain_id: e.target.value || null })} options={[{ value: '', label: base.replace(/^https?:\/\//, '') }, ...domains.map((x) => ({ value: x.id, label: x.hostname }))]} hint={domains.length ? undefined : 'Connect your own under Settings, Domains.'} /><SelectField label="Kind of page" value={d.kind} onChange={(e) => set({ kind: e.target.value as MkPage['kind'] })} options={[{ value: 'landing', label: 'Landing page' }, { value: 'lead', label: 'Lead capture page' }, { value: 'thank_you', label: 'Thank-you page' }]} /><CopyText value={url} block /></div></Panel>
          <Panel title="In search results and when shared"><div className="space-y-4"><TextField label="Title" value={d.seo.title ?? ''} maxLength={200} onChange={(e) => seo({ title: e.target.value })} hint={`${(d.seo.title ?? '').length} characters. Around 60 are shown.`} /><AreaField label="Description" value={d.seo.description ?? ''} maxLength={400} onChange={(e) => seo({ description: e.target.value })} hint={`${(d.seo.description ?? '').length} characters. Around 155 are shown.`} /><PictureField label="Picture when shared" value={d.seo.image ?? ''} onChange={(image) => seo({ image })} /><CheckField label="Hide from search engines" checked={d.seo.noindex ?? false} onChange={(noindex) => seo({ noindex })} />
            <div className="rounded-xl border border-slate-200 p-4"><p className="truncate text-xs text-slate-600">{url.replace(/^https?:\/\//, '')}</p><p className="truncate text-lg text-blue-800">{d.seo.title || d.name}</p><p className="line-clamp-2 text-sm text-slate-600">{d.seo.description || 'Your description appears here.'}</p></div></div></Panel>
        </fieldset>
      )}
      {tab === 'numbers' && (
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-3"><Stat label="Visits" value={compact(n.views)} /><Stat label="Forms sent" value={compact(n.conversions)} /><Stat label="Rate" value={percent(n.conversions, n.views)} /></div>
          <div className="studio-card p-5"><LineChart title="Last 30 days" labels={days} series={[{ name: 'Visits', values: days.map((x) => n.days[x]?.views ?? 0) }, { name: 'Forms sent', values: days.map((x) => n.days[x]?.conversions ?? 0) }]} /></div>
          {(page.variant || n.variants.b) && <Panel title="The two versions"><table className="w-full text-sm"><thead className="text-left text-xs text-slate-600"><tr>{['Version', 'Visits', 'Forms sent', 'Rate'].map((h) => <th key={h} scope="col" className="py-2 font-semibold">{h}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{['a', 'b'].map((v) => { const x = n.variants[v] ?? { views: 0, conversions: 0 }; return <tr key={v}><td className="py-2 font-semibold uppercase">{v}</td><td>{x.views}</td><td>{x.conversions}</td><td>{percent(x.conversions, x.views)}</td></tr>; })}</tbody></table><p className="mt-3 text-xs text-slate-500">{significance(n.variants.a, n.variants.b)}</p></Panel>}
        </div>
      )}
    </div>
  );
}
