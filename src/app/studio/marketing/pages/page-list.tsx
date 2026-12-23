'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Copy, Plus, Trash2 } from 'lucide-react';
import { deleteRow, duplicateRow, saveRow } from '@/app/actions/marketing';
import { TemplateCard } from '@/components/marketing/template-card';
import { Btn, ConfirmBtn, IconBtn, TextField, useAct } from '@/components/marketing/ui';
import { emptyDesign, STARTERS } from '@/lib/marketing/design';
import type { Theme } from '@/lib/marketing/types';

export const slugOf = (name: string) => name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70) || 'page';

export function NewPage({ starters, open: start, brand }: { starters: { key: string; name: string; description: string; html: string }[]; open: boolean; brand: Partial<Theme> }) {
  const [open, setOpen] = useState(start);
  const [name, setName] = useState('');
  const { busy, run } = useAct();
  const router = useRouter();
  if (!open) return <Btn onClick={() => setOpen(true)}><Plus className="h-4 w-4" aria-hidden /> New page</Btn>;
  const make = (key: string | null) => {
    const starter = STARTERS.find((s) => s.key === key);
    const title = name.trim() || starter?.name || 'New page';
    const design = starter ? { ...starter.build() } : { ...emptyDesign(brand), theme: { ...emptyDesign(brand).theme, width: 820 } };
    run(() => saveRow('pages', null, { name: title, slug: `${slugOf(title)}-${Math.random().toString(36).slice(2, 5)}`, kind: key === 'page-thanks' ? 'thank_you' : key === 'page-signup' ? 'lead' : 'landing', design, seo: { title } }), { then: (r) => router.push(`/studio/marketing/pages/${r.id}`) });
  };
  return (
    <div className="space-y-4">
      <div className="max-w-md"><TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Opening night, spring 2027" /></div>
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {starters.map((s) => <li key={s.key}><TemplateCard name={s.name} description={s.description} html={s.html} busy={busy} onPick={() => make(s.key)} /></li>)}
        <li><button type="button" disabled={busy} onClick={() => make(null)} className="flex h-full min-h-[11rem] w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 p-5 text-sm font-semibold text-slate-700 hover:border-slate-900"><Plus className="h-5 w-5" aria-hidden /> Empty page</button></li>
      </ul>
    </div>
  );
}
export function PageMenu({ id, name }: { id: string; name: string }) {
  const { busy, run } = useAct();
  const router = useRouter();
  return <div className="flex justify-end"><IconBtn label={`Duplicate ${name}`} disabled={busy} onClick={() => run(() => duplicateRow('pages', id), { done: 'Copied.', then: (r) => router.push(`/studio/marketing/pages/${r.id}`) })}><Copy className="h-4 w-4" aria-hidden /></IconBtn><ConfirmBtn small variant="ghost" className="w-9 px-0" busy={busy} aria-label={`Delete ${name}`} title={`Delete “${name}”?`} text="Its address stops working at once." confirm="Delete page" onConfirm={() => run(() => deleteRow('pages', id), { done: 'Page deleted.' })}><Trash2 className="h-4 w-4" aria-hidden /></ConfirmBtn></div>;
}
