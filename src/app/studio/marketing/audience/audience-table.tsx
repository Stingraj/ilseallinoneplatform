'use client';

import Link from 'next/link';
import { useState } from 'react';
import { bulkContacts } from '@/app/actions/marketing-admin';
import { useResources } from '@/components/marketing/resources';
import { cash, day } from '@/components/marketing/style';
import { Badge, Btn, ConfirmBtn, Status, useAct } from '@/components/marketing/ui';
import type { Contact } from '@/lib/marketing/types';

export const nameOf = (c: Pick<Contact, 'first_name' | 'last_name' | 'email' | 'phone'>) => [c.first_name, c.last_name].filter(Boolean).join(' ') || c.email || c.phone || 'No name';
export function AudienceTable({ contacts, currency, mayEdit }: { contacts: Contact[]; currency: string; mayEdit: boolean }) {
  const { lists } = useResources();
  const [chosen, setChosen] = useState<string[]>([]);
  const [kind, setKind] = useState<'tag' | 'untag' | 'list' | 'unlist'>('tag');
  const [value, setValue] = useState('');
  const { busy, run } = useAct();
  const picked = chosen.filter((id) => contacts.some((c) => c.id === id));
  const done = { done: (n: number) => `${n} ${n === 1 ? 'contact' : 'contacts'} changed.`, then: () => setChosen([]) };
  const onList = kind === 'list' || kind === 'unlist';
  return (
    <>
      {picked.length > 0 && (
        <form className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3" onSubmit={(e) => { e.preventDefault(); run(() => bulkContacts(picked, { type: kind, value }), done); }}>
          <span className="text-sm font-semibold text-slate-900">{picked.length} chosen</span>
          <select aria-label="What to do" value={kind} onChange={(e) => { setKind(e.target.value as 'tag'); setValue(''); }} className="h-9 rounded-lg border border-slate-300 bg-white px-2 pr-7 text-sm"><option value="tag">Add tag</option><option value="untag">Remove tag</option><option value="list">Add to list</option><option value="unlist">Remove from list</option></select>
          {onList ? <select aria-label="List" required value={value} onChange={(e) => setValue(e.target.value)} className="h-9 rounded-lg border border-slate-300 bg-white px-2 pr-7 text-sm"><option value="">Choose a list</option>{lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select> : <input aria-label="Tag" required maxLength={60} value={value} onChange={(e) => setValue(e.target.value)} className="h-9 w-40 rounded-lg border border-slate-300 bg-white px-3 text-sm" />}
          <Btn type="submit" small busy={busy}>Apply</Btn>
          <ConfirmBtn small variant="ghost" busy={busy} title={`Unsubscribe ${picked.length} ${picked.length === 1 ? 'person' : 'people'}?`} text="They get no more marketing emails. Only they can sign up again." confirm="Unsubscribe" onConfirm={() => run(() => bulkContacts(picked, { type: 'unsubscribe' }), done)}>Unsubscribe</ConfirmBtn>
        </form>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="border-b border-slate-200 text-left text-xs text-slate-600"><tr>
            {mayEdit && <th className="w-10 py-3 pl-4"><input type="checkbox" aria-label="Choose everyone on this page" checked={picked.length === contacts.length} onChange={(e) => setChosen(e.target.checked ? contacts.map((c) => c.id) : [])} className="h-4 w-4 accent-slate-900" /></th>}
            <th scope="col" className="px-4 py-3 font-semibold">Contact</th><th scope="col" className="px-3 py-3 font-semibold">Email status</th><th scope="col" className="px-3 py-3 font-semibold">Tags</th><th scope="col" className="px-3 py-3 font-semibold">Stage</th><th scope="col" className="px-3 py-3 text-right font-semibold">Spent</th><th scope="col" className="px-3 py-3 text-right font-semibold">Last opened</th>
          </tr></thead>
          <tbody className="divide-y divide-slate-100">
            {contacts.map((c) => (
              <tr key={c.id} className="hover:bg-slate-50">
                {mayEdit && <td className="py-3 pl-4"><input type="checkbox" aria-label={`Choose ${nameOf(c)}`} checked={picked.includes(c.id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, c.id] : chosen.filter((x) => x !== c.id))} className="h-4 w-4 accent-slate-900" /></td>}
                <td className="max-w-[18rem] px-4 py-3"><Link href={`/studio/marketing/audience/${c.id}`} className="block truncate font-semibold text-slate-900 hover:underline">{nameOf(c)}</Link>{nameOf(c) !== c.email && <span className="block truncate text-xs text-slate-500">{c.email ?? c.phone}</span>}</td>
                <td className="px-3 py-3"><Status value={c.status} /></td>
                <td className="max-w-[14rem] px-3 py-3"><div className="flex flex-wrap gap-1">{c.tags.slice(0, 3).map((t) => <Badge key={t}>{t}</Badge>)}{c.tags.length > 3 && <span className="text-xs text-slate-500">+{c.tags.length - 3}</span>}</div></td>
                <td className="px-3 py-3 capitalize text-slate-700">{c.lifecycle === 'vip' ? 'VIP' : c.lifecycle.replace('_', ' ')}</td><td className="px-3 py-3 text-right tabular-nums">{Number(c.total_spent) ? cash(Number(c.total_spent), currency) : '–'}</td><td className="px-3 py-3 text-right text-slate-600">{day(c.last_open_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
