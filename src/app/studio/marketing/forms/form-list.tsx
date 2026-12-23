'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ClipboardList, Copy, FormInput, MessageSquareText, PanelTop, Plus, Trash2 } from 'lucide-react';
import { deleteRow, duplicateRow, saveRow } from '@/app/actions/marketing';
import { Btn, ConfirmBtn, IconBtn, useAct } from '@/components/marketing/ui';
import { FORM_STARTERS } from '@/lib/marketing/form-starters';

const ICONS = { signup: FormInput, popup: PanelTop, enquiry: MessageSquareText, survey: ClipboardList } as const;

export function NewForm({ open: start }: { open: boolean }) {
  const [open, setOpen] = useState(start);
  const { busy, run } = useAct();
  const router = useRouter();
  if (!open) return <Btn onClick={() => setOpen(true)}><Plus className="h-4 w-4" aria-hidden /> New form</Btn>;
  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {FORM_STARTERS.map((f) => { const Icon = ICONS[f.key as keyof typeof ICONS]; return <li key={f.key}><button type="button" disabled={busy} onClick={() => run(() => saveRow('forms', null, { name: f.name, kind: f.kind, status: 'draft', fields: f.fields, content: f.content, settings: f.settings ?? {} }), { then: (r) => router.push(`/studio/marketing/forms/${r.id}`) })} className="studio-card flex h-full w-full flex-col items-start p-5 text-left transition-shadow hover:shadow-md"><span className="grid h-10 w-10 place-items-center rounded-xl bg-amber-100 text-amber-900"><Icon className="h-5 w-5" aria-hidden /></span><span className="mt-4 font-studio text-base font-semibold text-slate-900">{f.name}</span><span className="mt-1 text-sm text-slate-600">{f.hint}</span></button></li>; })}
    </ul>
  );
}
export function FormMenu({ id, name }: { id: string; name: string }) {
  const { busy, run } = useAct();
  const router = useRouter();
  return <div className="flex justify-end"><IconBtn label={`Duplicate ${name}`} disabled={busy} onClick={() => run(() => duplicateRow('forms', id), { done: 'Copied.', then: (r) => router.push(`/studio/marketing/forms/${r.id}`) })}><Copy className="h-4 w-4" aria-hidden /></IconBtn><ConfirmBtn small variant="ghost" className="w-9 px-0" busy={busy} aria-label={`Delete ${name}`} title={`Delete “${name}”?`} text="Its answers are deleted too. Contacts stay. Websites that show this form will show nothing there." confirm="Delete form" onConfirm={() => run(() => deleteRow('forms', id), { done: 'Form deleted.' })}><Trash2 className="h-4 w-4" aria-hidden /></ConfirmBtn></div>;
}
