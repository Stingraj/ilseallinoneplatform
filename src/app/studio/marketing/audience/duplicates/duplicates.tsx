'use client';

import { mergeContacts } from '@/app/actions/marketing-admin';
import { day, personName as nameOf } from '@/components/marketing/style';
import { Badge, ConfirmBtn, Panel, Status, useAct } from '@/components/marketing/ui';
import type { Contact } from '@/lib/marketing/types';

export function Duplicates({ pairs, timezone }: { pairs: { a: Contact; b: Contact; reason: string }[]; timezone: string }) {
  const { busy, run } = useAct();
  if (!pairs.length) return <Panel><p className="text-sm text-slate-600">No duplicates were found.</p></Panel>;
  return (
    <ul className="space-y-4">
      {pairs.map(({ a, b, reason }) => (
        <li key={`${a.id}${b.id}`} className="studio-card p-5">
          <p className="mb-3"><Badge tone="amber">{reason}</Badge></p>
          <div className="grid gap-4 sm:grid-cols-2">
            {[[a, b], [b, a]].map(([keep, drop]) => (
              <div key={keep.id} className="rounded-xl border border-slate-200 p-4">
                <p className="font-semibold text-slate-900">{nameOf(keep)}</p><p className="break-all text-sm text-slate-600">{keep.email ?? 'No email'}{keep.phone && ` · ${keep.phone}`}</p>
                <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500"><Status value={keep.status} /> {keep.orders_count} orders, last opened {day(keep.last_open_at, timezone)}, since {day(keep.created_at, timezone)}</p>
                <ConfirmBtn small className="mt-3" busy={busy} title={`Keep ${nameOf(keep)}?`} text={`The address ${drop.email ?? drop.phone ?? ''} is removed. Orders, history, tags and lists move to the one you keep.`} confirm="Merge" onConfirm={() => run(() => mergeContacts(keep.id, drop.id), { done: 'Merged.' })}>Keep this one</ConfirmBtn>
              </div>
            ))}
          </div>
        </li>
      ))}
    </ul>
  );
}
