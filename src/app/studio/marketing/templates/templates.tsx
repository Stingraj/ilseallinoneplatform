'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Copy, Pencil, Plus, Share2, Trash2 } from 'lucide-react';
import { deleteRow, duplicateRow, saveRow } from '@/app/actions/marketing';
import { shareTemplate, unshareTemplate } from '@/app/actions/marketing-admin';
import { TemplateCard } from '@/components/marketing/template-card';
import { Btn, ConfirmBtn, IconBtn, Segmented, SelectField, TextField, useAct } from '@/components/marketing/ui';
import { emptyDesign, STARTERS } from '@/lib/marketing/design';

export interface TemplateRow { id: string; own: boolean; name: string; category: string; description: string; kind: 'email' | 'page'; html: string }

export function Templates({ rows, canEdit, operator }: { rows: TemplateRow[]; canEdit: boolean; operator: boolean }) {
  const [tab, setTab] = useState<'own' | 'market'>(rows.some((r) => r.own) ? 'own' : 'market');
  const [kind, setKind] = useState('');
  const [category, setCategory] = useState('');
  const [q, setQ] = useState('');
  const { busy, run } = useAct();
  const router = useRouter();
  const mine = rows.filter((r) => r.own === (tab === 'own'));
  const shown = mine.filter((r) => (!kind || r.kind === kind) && (!category || r.category === category) && `${r.name} ${r.description}`.toLowerCase().includes(q.toLowerCase()));
  const open = (id: string) => router.push(`/studio/marketing/templates/${id}`);
  /** From the marketplace, a copy is made, so the original stays as it is. */
  const use = (r: TemplateRow) => {
    const starter = STARTERS.find((s) => `starter:${s.key}` === r.id);
    run(() => (starter ? saveRow('templates', null, { name: starter.name, category: starter.category, description: starter.description, kind: starter.kind, design: starter.build() }) : duplicateRow('templates', r.id)), { done: 'Copied to your templates.', then: (made) => open(made.id) });
  };
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        <Segmented label="Templates" value={tab} onChange={(t) => { setTab(t); setCategory(''); }} options={[{ value: 'own', label: 'Yours' }, { value: 'market', label: 'Marketplace' }]} />
        <div className="w-56"><TextField hideLabel label="Search templates" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="w-40"><SelectField hideLabel label="Kind" value={kind} onChange={(e) => setKind(e.target.value)} options={[{ value: '', label: 'Emails and pages' }, { value: 'email', label: 'Emails' }, { value: 'page', label: 'Pages' }]} /></div>
        <div className="w-44"><SelectField hideLabel label="Category" value={category} onChange={(e) => setCategory(e.target.value)} options={[{ value: '', label: 'All categories' }, ...[...new Set(mine.map((r) => r.category))].sort()]} /></div>
        {canEdit && <Btn className="ml-auto" busy={busy} onClick={() => run(() => saveRow('templates', null, { name: 'New template', category: 'General', kind: 'email', design: emptyDesign() }), { then: (r) => open(r.id) })}><Plus className="h-4 w-4" aria-hidden /> New template</Btn>}
      </div>
      {!shown.length ? <p className="studio-card p-8 text-center text-sm text-slate-600">{tab === 'own' && !mine.length ? 'You have no templates yet. Copy one from the marketplace, or press “Save as template” while you write a campaign.' : 'Nothing matches.'}</p> : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {shown.map((r) => (
            <li key={r.id}><TemplateCard name={r.name} description={r.description || r.category} html={r.html} busy={busy} onPick={canEdit ? () => (r.own ? open(r.id) : use(r)) : undefined} footer={canEdit && (
              <div className="flex">
                {r.own ? <><IconBtn label={`Change ${r.name}`} onClick={() => open(r.id)}><Pencil className="h-4 w-4" aria-hidden /></IconBtn><IconBtn label={`Duplicate ${r.name}`} disabled={busy} onClick={() => run(() => duplicateRow('templates', r.id), { done: 'Copied.' })}><Copy className="h-4 w-4" aria-hidden /></IconBtn>{operator && <IconBtn label={`Offer ${r.name} to every workspace`} disabled={busy} onClick={() => run(() => shareTemplate(r.id), { done: 'It is in the marketplace now.' })}><Share2 className="h-4 w-4" aria-hidden /></IconBtn>}<ConfirmBtn small variant="ghost" className="w-9 px-0" busy={busy} aria-label={`Delete ${r.name}`} title={`Delete “${r.name}”?`} text="Campaigns that started from it stay as they are." confirm="Delete template" onConfirm={() => run(() => deleteRow('templates', r.id), { done: 'Template deleted.' })}><Trash2 className="h-4 w-4" aria-hidden /></ConfirmBtn></>
                  : <><Btn small variant="secondary" disabled={busy} onClick={() => use(r)}>Use a copy</Btn>{operator && !r.id.startsWith('starter:') && <ConfirmBtn small variant="ghost" className="w-9 px-0" busy={busy} aria-label={`Remove ${r.name} from the marketplace`} title={`Remove “${r.name}”?`} text="Workspaces keep the copies they made." confirm="Remove" onConfirm={() => run(() => unshareTemplate(r.id), { done: 'Removed.' })}><Trash2 className="h-4 w-4" aria-hidden /></ConfirmBtn>}</>}
              </div>
            )} /></li>
          ))}
        </ul>
      )}
    </div>
  );
}
