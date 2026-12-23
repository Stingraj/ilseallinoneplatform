'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { addToJourney } from '@/app/actions/marketing';
import { bulkContacts, eraseContact, saveContact } from '@/app/actions/marketing-admin';
import { useResources } from '@/components/marketing/resources';
import { AreaField, Btn, ConfirmBtn, Panel, SelectField, TagsField, TextField, useAct } from '@/components/marketing/ui';
import type { Contact } from '@/lib/marketing/types';

export function ContactForm({ contact: c }: { contact: Contact }) {
  const { tags, fields, canEdit } = useResources();
  const [v, setV] = useState({ first_name: c.first_name ?? '', last_name: c.last_name ?? '', phone: c.phone ?? '', language: c.language ?? '', country: c.country ?? '', city: c.city ?? '', timezone: c.timezone ?? '', birthday: c.birthday ?? '', notes: c.notes ?? '', tags: c.tags, fields: Object.fromEntries(fields.map((f) => [f.key, c.fields[f.key] ?? ''])) });
  const { busy, run } = useAct();
  const input = (key: 'first_name' | 'last_name' | 'phone' | 'language' | 'country' | 'city' | 'timezone' | 'birthday', label: string, type = 'text', placeholder?: string) => <TextField label={label} type={type} placeholder={placeholder} value={v[key]} onChange={(e) => setV({ ...v, [key]: key === 'country' ? e.target.value.toUpperCase().slice(0, 2) : e.target.value })} />;
  const setField = (key: string, value: string) => setV({ ...v, fields: { ...v.fields, [key]: value } });
  return (
    <Panel title="Details">
      <form onSubmit={(e) => { e.preventDefault(); run(() => saveContact(c.id, v), { done: 'Contact saved.' }); }}>
        <fieldset disabled={!canEdit} className="grid gap-4 border-0 p-0 sm:grid-cols-2">
          {input('first_name', 'First name')}{input('last_name', 'Last name')}{input('phone', 'Phone', 'tel', '+47…')}{input('birthday', 'Birthday', 'date')}{input('city', 'City')}{input('country', 'Country', 'text', 'NO')}{input('language', 'Language', 'text', 'en')}{input('timezone', 'Time zone', 'text', 'Europe/Oslo')}
          {fields.map((f) => (f.type === 'dropdown' ? <SelectField key={f.key} label={f.label} value={v.fields[f.key]} onChange={(e) => setField(f.key, e.target.value)} options={['', ...f.options].map((o) => ({ value: o, label: o || 'Not set' }))} /> : f.type === 'boolean' ? <SelectField key={f.key} label={f.label} value={v.fields[f.key]} onChange={(e) => setField(f.key, e.target.value)} options={[{ value: '', label: 'Not set' }, { value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }]} /> : <TextField key={f.key} label={f.label} type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : f.type === 'url' ? 'url' : 'text'} step="any" value={v.fields[f.key]} onChange={(e) => setField(f.key, e.target.value)} />))}
          <div className="sm:col-span-2"><TagsField label="Tags" value={v.tags} suggestions={tags} onChange={(t) => setV({ ...v, tags: t })} /></div>
          <div className="sm:col-span-2"><AreaField label="Notes" value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} hint="Only your team sees these." /></div>
          <div className="sm:col-span-2"><Btn type="submit" busy={busy}>Save contact</Btn></div>
        </fieldset>
      </form>
    </Panel>
  );
}
export function ContactTools({ id, status, mayErase, mayEdit }: { id: string; status: string; mayErase: boolean; mayEdit: boolean }) {
  const { journeys } = useResources();
  const live = journeys.filter((j) => j.status === 'active');
  const [journey, setJourney] = useState('');
  const { busy, run } = useAct();
  const router = useRouter();
  if (!mayEdit) return null;
  return (
    <Panel title="More">
      {live.length > 0 && <form className="mb-5 flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); run(() => addToJourney(journey, id), { done: (added) => (added ? 'They are in the journey now.' : 'They are in it already, or went through it before.') }); }}><div className="flex-1"><SelectField label="Add to a journey" required value={journey} onChange={(e) => setJourney(e.target.value)} options={[{ value: '', label: 'Choose…' }, ...live.map((j) => ({ value: j.id, label: j.name }))]} /></div><Btn type="submit" variant="secondary" busy={busy}>Add</Btn></form>}
      <div className="flex flex-wrap gap-2">
        {['subscribed', 'pending'].includes(status) && <ConfirmBtn busy={busy} title="Unsubscribe this person?" text="They get no more marketing emails. Only they can sign up again." confirm="Unsubscribe" onConfirm={() => run(() => bulkContacts([id], { type: 'unsubscribe' }), { done: 'Unsubscribed.' })}>Unsubscribe</ConfirmBtn>}
        {mayErase && <ConfirmBtn variant="danger" busy={busy} title="Erase this person?" text="Their name, address and history are deleted for good. A scrambled code of the address is kept, so they are not added again by mistake." confirm="Erase" onConfirm={() => run(() => eraseContact(id), { done: 'Erased.', then: () => router.push('/studio/marketing/audience') })}>Erase personal data</ConfirmBtn>}
      </div>
    </Panel>
  );
}
