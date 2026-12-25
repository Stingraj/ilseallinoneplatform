'use client';

import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { deleteRow, saveRow } from '@/app/actions/marketing';
import { importContacts } from '@/app/actions/marketing-admin';
import { useFilters } from '@/components/marketing/list-tools';
import { useResources } from '@/components/marketing/resources';
import { Btn, CheckField, ConfirmBtn, IconBtn, Panel, SelectField, TagsField, TextField, useAct } from '@/components/marketing/ui';
import { cn } from '@/lib/utils';
import { slugify } from '@/lib/slug';

export function AddContact() {
  const { lists, tags } = useResources();
  const empty = { email: '', first_name: '', last_name: '', tags: [] as string[], list: '', agreed: false };
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(empty);
  const { busy, run } = useAct();
  if (!open) return <Btn variant="secondary" className="w-full" onClick={() => setOpen(true)}><Plus className="h-4 w-4" aria-hidden /> Add one contact</Btn>;
  return (
    <Panel title="New contact">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run(() => importContacts([{ email: v.email, first_name: v.first_name, last_name: v.last_name }], { status: v.agreed ? 'subscribed' : 'transactional', tags: v.tags, listId: v.list || null, overwrite: false }), { done: (r) => (r.created ? 'Contact added.' : r.updated ? 'This contact existed already and was updated.' : `Not added: ${r.errors[0]?.reason ?? 'skipped'}`), then: (r) => { if (r.created || r.updated) { setV(empty); setOpen(false); } } }); }}>
        <TextField label="Email" type="email" required autoFocus value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} />
        <TextField label="First name" value={v.first_name} onChange={(e) => setV({ ...v, first_name: e.target.value })} /><TextField label="Last name" value={v.last_name} onChange={(e) => setV({ ...v, last_name: e.target.value })} />
        <TagsField label="Tags" value={v.tags} suggestions={tags} onChange={(t) => setV({ ...v, tags: t })} />
        <SelectField label="List" value={v.list} onChange={(e) => setV({ ...v, list: e.target.value })} options={[{ value: '', label: 'No list' }, ...lists.map((l) => ({ value: l.id, label: l.name }))]} />
        <CheckField label="They agreed to marketing emails" hint="Without this they only get receipts and other personal messages." checked={v.agreed} onChange={(agreed) => setV({ ...v, agreed })} />
        <div className="flex gap-2"><Btn type="submit" busy={busy}>Add</Btn><Btn variant="ghost" onClick={() => setOpen(false)}>Cancel</Btn></div>
      </form>
    </Panel>
  );
}

const TYPES = [{ value: 'text', label: 'Text' }, { value: 'number', label: 'Number' }, { value: 'date', label: 'Date' }, { value: 'dropdown', label: 'Choice' }, { value: 'boolean', label: 'Yes or no' }, { value: 'url', label: 'Link' }];
export function ListsPanel({ lists, fields, current }: { lists: { id: string; name: string }[]; fields: { key: string; label: string; type: string }[]; current: string }) {
  const { canEdit } = useResources();
  const { set } = useFilters();
  const [list, setList] = useState('');
  const [field, setField] = useState({ label: '', type: 'text', options: '' });
  const { busy, run } = useAct();
  return (
    <>
      <Panel title="Lists">
        <ul className="space-y-1">
          {[{ id: '', name: 'Everyone' }, ...lists].map((l) => (
            <li key={l.id} className="flex items-center"><button type="button" aria-pressed={current === l.id} onClick={() => set({ list: l.id, segment: '' })} className={cn('min-w-0 flex-1 truncate rounded-lg px-3 py-2 text-left text-sm', current === l.id ? 'bg-slate-900 font-semibold text-white' : 'text-slate-700 hover:bg-slate-100')}>{l.name}</button>
              {l.id && canEdit && <ConfirmBtn variant="ghost" small className="w-9 px-0" aria-label={`Delete list ${l.name}`} title={`Delete “${l.name}”?`} text="The contacts stay. Only the list goes." confirm="Delete list" onConfirm={() => run(() => deleteRow('lists', l.id), { done: 'List deleted.' })}><Trash2 className="h-4 w-4" aria-hidden /></ConfirmBtn>}</li>
          ))}
        </ul>
        {canEdit && <form className="mt-3 flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); run(() => saveRow('lists', null, { name: list }), { done: 'List added.', then: () => setList('') }); }}><div className="flex-1"><TextField hideLabel label="New list" placeholder="New list" required value={list} onChange={(e) => setList(e.target.value)} /></div><IconBtn type="submit" label="Add list" disabled={busy}><Plus className="h-4 w-4" aria-hidden /></IconBtn></form>}
      </Panel>
      <Panel title="Your own fields">
        <p className="mb-3 text-xs text-slate-500">Extra details per contact, for segments and personal text.</p>
        <ul className="mb-3 space-y-1.5 text-sm text-slate-700">{fields.map((f) => <li key={f.key} className="flex justify-between gap-2"><span className="truncate">{f.label}</span><code className="text-xs text-slate-500">{f.key}</code></li>)}{!fields.length && <li className="text-slate-500">None yet.</li>}</ul>
        {canEdit && (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); const key = slugify(field.label).replace(/-/g, '_').replace(/^[^a-z]+|_+$/g, '').slice(0, 40) || 'field'; run(() => saveRow('fields', null, { key, label: field.label, type: field.type, options: field.options.split(',').map((o) => o.trim()).filter(Boolean) }), { done: 'Field added.', then: () => setField({ label: '', type: 'text', options: '' }) }); }}>
            <TextField label="Name" required value={field.label} placeholder="Favourite medium" onChange={(e) => setField({ ...field, label: e.target.value })} /><SelectField label="Kind" value={field.type} options={TYPES} onChange={(e) => setField({ ...field, type: e.target.value })} />
            {field.type === 'dropdown' && <TextField label="Choices, with commas" value={field.options} onChange={(e) => setField({ ...field, options: e.target.value })} />}
            <Btn type="submit" small variant="secondary" busy={busy}>Add field</Btn>
          </form>
        )}
      </Panel>
    </>
  );
}
