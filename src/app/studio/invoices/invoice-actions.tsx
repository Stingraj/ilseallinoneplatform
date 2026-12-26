'use client';

import { useState } from 'react';
import { PILL } from '@/components/studio/field';
import { useAct } from '@/components/studio/use-act';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { submitted } from '@/lib/studio/submit';
import { acceptQuoteAction, sendReminderAction, setInvoiceStatusAction } from './actions';

/** became: the quote has its invoice. due: a sensible due date for the invoice that a quote becomes. */
export function InvoiceActions({ id, quote, became, status, number, due, canRemind }: { id: string; quote: boolean; became: boolean; status: string; number: string; due: string; canRemind: boolean }) {
  const { act, busy } = useAct();
  const [accepting, setAccepting] = useState(false);
  if (status === 'accepted') {
    return became ? null : (
      <>
        <p className="w-full text-xs text-amber-800">Accepted, but its invoice is missing. First look whether the buyer has a new invoice in this list. If not, open the quote again.</p>
        <button type="button" disabled={busy} className={PILL} onClick={() => act(() => setInvoiceStatusAction(id, 'open'), `${number} is open again`)}>Open the quote again</button>
      </>
    );
  }

  if (accepting) {
    return (
      <form method="post" onSubmit={submitted((data) => act(() => acceptQuoteAction(id, String(data.get('due') ?? '')), 'Invoice made from the quote'))} className="flex w-full flex-wrap items-end gap-2 rounded-xl bg-slate-50 p-3">
        <label className="text-xs text-slate-600">The invoice is due on<Input name="due" type="date" defaultValue={due} className="mt-1 h-9" /></label>
        <Button type="submit" size="sm" disabled={busy} className="bg-slate-900 text-white">{busy ? 'Working…' : 'Make the invoice'}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setAccepting(false)}>Not yet</Button>
      </form>
    );
  }
  return (
    <>
      <select
        aria-label={`Status of ${number}`}
        value={status}
        disabled={busy}
        onChange={(e) => { const next = e.target.value; act(() => setInvoiceStatusAction(id, next), `${number} is ${next}`); }}
        className="h-8 rounded-full border border-slate-200 bg-white px-3 text-xs font-semibold"
      >
        {(quote ? ['open', 'declined', 'expired'] : ['unpaid', 'paid', 'overdue', 'cancelled']).map((s) => <option key={s} value={s}>{s}</option>)}
      </select>
      {quote && status !== 'declined' && <button type="button" onClick={() => setAccepting(true)} className={PILL}>Accepted: make invoice</button>}
      {!quote && canRemind && ['unpaid', 'overdue'].includes(status) && (
        <button type="button" disabled={busy} className={PILL} onClick={() => confirm(`Email the buyer a friendly reminder of ${number} now?`) && act(() => sendReminderAction(id), 'Reminder sent')}>Send reminder</button>
      )}
    </>
  );
}
