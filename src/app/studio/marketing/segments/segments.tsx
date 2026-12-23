'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Copy, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { deleteRow, duplicateRow, previewSegment, saveRow } from '@/app/actions/marketing';
import { useResources } from '@/components/marketing/resources';
import { RuleBuilder } from '@/components/marketing/rule-builder';
import { compact } from '@/components/marketing/style';
import { Btn, ConfirmBtn, IconBtn, Panel, TextField, useAct } from '@/components/marketing/ui';
import type { RuleGroup } from '@/lib/marketing/types';

interface Row { id: string; name: string; description: string | null; rules: RuleGroup; count: number | null }
const IDEAS: { name: string; description: string; rules: RuleGroup }[] = [
  { name: 'Likely buyers', description: 'Predicted from visits, clicks and earlier orders', rules: { match: 'all', rules: [{ field: 'purchase_likelihood', op: 'eq', value: 'high' }] } },
  { name: 'Slipping away', description: 'Good customers who have gone quiet', rules: { match: 'any', rules: [{ field: 'churn_risk', op: 'eq', value: 'high' }, { field: 'lifecycle', op: 'eq', value: 'at_risk' }] } },
  { name: 'Clicked, never bought', description: 'Interested in the last 60 days', rules: { match: 'all', rules: [{ field: 'activity', op: 'did', event: 'click', days: 60 }, { field: 'orders_count', op: 'eq', value: 0 }] } },
  { name: 'Best customers', description: 'Three orders or more', rules: { match: 'all', rules: [{ field: 'orders_count', op: 'gte', value: 3 }] } },
];

export function Segments({ rows }: { rows: Row[] }) {
  const { canEdit } = useResources();
  const [edit, setEdit] = useState<{ id: string | null; name: string; description: string; rules: RuleGroup } | null>(null);
  const [found, setFound] = useState<{ count: number; people: { id: string; email: string | null; first_name: string | null; last_name: string | null }[] } | null>(null);
  const [error, setError] = useState('');
  const { busy, run } = useAct();
  const key = edit ? JSON.stringify(edit.rules) : '';
  useEffect(() => {
    if (!key) return;
    let on = true;
    const timer = setTimeout(async () => { const r = await previewSegment(JSON.parse(key)).catch(() => ({ ok: false as const, error: 'The count is not available right now.' })); if (!on) return; setFound(r.ok ? r.data : null); setError(r.ok ? '' : /uuid|syntax/.test(r.error) ? 'Choose a value in every rule.' : r.error); }, 400);
    return () => { on = false; clearTimeout(timer); };
  }, [key]);

  if (edit) return (
    <form className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_300px]" onSubmit={(e) => { e.preventDefault(); run(() => saveRow('segments', edit.id, { name: edit.name, description: edit.description, rules: edit.rules }), { done: 'Segment saved.', then: () => setEdit(null) }); }}>
      <Panel>
        <div className="mb-6 grid gap-4 sm:grid-cols-2"><TextField label="Name" required autoFocus value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /><TextField label="Description" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></div>
        <RuleBuilder value={edit.rules} onChange={(rules) => setEdit({ ...edit, rules })} />
        <div className="mt-6 flex gap-2"><Btn type="submit" busy={busy}>Save segment</Btn><Btn variant="ghost" onClick={() => setEdit(null)}>Cancel</Btn></div>
      </Panel>
      <Panel title="Right now"><div aria-live="polite">{error ? <p className="text-sm text-amber-900">{error}</p> : found ? <><p className="text-3xl font-semibold text-slate-900">{compact(found.count)}</p><p className="mb-4 text-sm text-slate-600">{found.count === 1 ? 'person matches' : 'people match'}</p><ul className="space-y-2 text-sm">{found.people.map((p) => <li key={p.id} className="truncate text-slate-700">{[p.first_name, p.last_name].filter(Boolean).join(' ') || p.email}</li>)}</ul></> : <p className="text-sm text-slate-500">Counting…</p>}</div></Panel>
    </form>
  );
  const blank = { id: null, name: '', description: '', rules: { match: 'all', rules: [] } as RuleGroup };
  return (
    <div className="space-y-8">
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {rows.map((s) => (
          <li key={s.id} className="studio-card flex flex-col p-5">
            <h2 className="font-studio text-base font-semibold text-slate-900">{s.name}</h2><p className="mt-1 flex-1 text-sm text-slate-600">{s.description}</p>
            <div className="mt-4 flex items-center justify-between"><Link href={`/studio/marketing/audience?segment=${s.id}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900 hover:underline"><Users className="h-4 w-4" aria-hidden />{s.count === null ? 'See people' : `${compact(s.count)} ${s.count === 1 ? 'person' : 'people'}`}</Link>
              {canEdit && <div className="flex"><IconBtn label={`Change ${s.name}`} onClick={() => { setFound(null); setEdit({ id: s.id, name: s.name, description: s.description ?? '', rules: s.rules }); }}><Pencil className="h-4 w-4" aria-hidden /></IconBtn><IconBtn label={`Duplicate ${s.name}`} disabled={busy} onClick={() => run(() => duplicateRow('segments', s.id), { done: 'Copied.' })}><Copy className="h-4 w-4" aria-hidden /></IconBtn><ConfirmBtn small variant="ghost" className="w-9 px-0" aria-label={`Delete ${s.name}`} title={`Delete “${s.name}”?`} text="The people stay. Drafts that use this segment reach nobody through it any more." confirm="Delete segment" onConfirm={() => run(() => deleteRow('segments', s.id), { done: 'Segment deleted.' })}><Trash2 className="h-4 w-4" aria-hidden /></ConfirmBtn></div>}</div>
          </li>
        ))}
        {canEdit && <li><button type="button" onClick={() => { setFound(null); setEdit(blank); }} className="flex h-full min-h-[9rem] w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 p-5 text-sm font-semibold text-slate-700 hover:border-slate-900"><Plus className="h-5 w-5" aria-hidden /> New segment</button></li>}
      </ul>
      {canEdit && <section><h2 className="mb-3 font-studio text-lg font-semibold text-slate-900">Ideas to start from</h2><ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{IDEAS.filter((i) => !rows.some((r) => r.name === i.name)).map((i) => <li key={i.name}><button type="button" onClick={() => { setFound(null); setEdit({ id: null, ...i }); }} className="h-full w-full rounded-xl border border-slate-200 bg-white p-4 text-left hover:border-slate-900"><span className="block text-sm font-semibold text-slate-900">{i.name}</span><span className="mt-0.5 block text-xs text-slate-500">{i.description}</span></button></li>)}</ul></section>}
    </div>
  );
}
