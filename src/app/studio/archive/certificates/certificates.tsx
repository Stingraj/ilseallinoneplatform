'use client';

import { useState } from 'react';
import { Field, PILL, Select } from '@/components/studio/field';
import { useAct } from '@/components/studio/use-act';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { submitted } from '@/lib/studio/submit';
import { issueCertificateAction, withdrawCertificateAction } from './actions';

interface Option { id: string; name: string }

export function IssueCertificate({ artworks, contacts, chosen, today }: { artworks: Option[]; contacts: Option[]; chosen?: string; today: string }) {
  const { act, busy } = useAct();
  if (!artworks.length) return <p className="text-sm text-slate-500">Add the work to the archive first.</p>;
  return (
    <form
      method="post"
      onSubmit={submitted((data, form) => act(() => issueCertificateAction(data), 'Certificate made', ({ id }) => {
        form.reset();
        Object.assign(document.createElement('a'), { href: `/api/studio/certificates/${id}/pdf`, download: '' }).click();
      }))}
      className="grid gap-4 sm:grid-cols-2"
    >
      <Field id="coa-artwork" label="Artwork" wide>
        <Select id="coa-artwork" name="artwork_id" defaultValue={artworks.some((a) => a.id === chosen) ? chosen : ''} required>
          <option value="" disabled>Choose a work</option>
          {artworks.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </Select>
      </Field>
      <Field id="coa-contact" label="Collector (optional)">
        <Select id="coa-contact" name="contact_id" defaultValue=""><option value="">Nobody yet</option>{contacts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
      </Field>
      <Field id="coa-date" label="Day of issue"><Input id="coa-date" name="issued_on" type="date" defaultValue={today} required /></Field>
      <Field id="coa-name" label="Name on the certificate (optional)" hint="Leave it empty to use the collector's name." wide><Input id="coa-name" name="issued_to" maxLength={200} /></Field>
      <div className="space-y-3 sm:col-span-2">
        <Button type="submit" disabled={busy} className="bg-slate-900 text-white">{busy ? 'Working…' : 'Make and download'}</Button>
        <p className="text-xs text-slate-500">It describes the work as it is in the archive today. Print it, sign it by hand and give it to the buyer.</p>
      </div>
    </form>
  );
}

export function WithdrawCertificate({ id, number }: { id: string; number: string }) {
  const { act, busy } = useAct();
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" onClick={() => setOpen(true)} className={PILL}>Withdraw</button>;
  return (
    <form method="post" onSubmit={submitted((data) => act(() => withdrawCertificateAction(id, String(data.get('reason') ?? '')), 'Certificate withdrawn'))} className="flex w-full flex-wrap gap-2 rounded-xl bg-slate-50 p-3">
      <label htmlFor={`why-${id}`} className="w-full text-xs text-slate-600">Its check page will say that {number} was withdrawn. The reason stays private.</label>
      <Input id={`why-${id}`} name="reason" maxLength={500} placeholder="Reason (optional)" className="h-9 min-w-40 flex-1" autoFocus />
      <Button type="submit" size="sm" variant="destructive" disabled={busy}>Withdraw</Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Keep it</Button>
    </form>
  );
}
