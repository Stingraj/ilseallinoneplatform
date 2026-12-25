'use client';

import { useOptimistic, useState } from 'react';
import { ArrowDown, ArrowUp, Link2 } from 'lucide-react';
import { EmptyState } from '@/components/studio/empty-state';
import { Badge, Field, PILL } from '@/components/studio/field';
import { useAct } from '@/components/studio/use-act';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { submitted } from '@/lib/studio/submit';
import { cn } from '@/lib/utils';
import { moveId } from '@/lib/website/links';
import { deleteLinkAction, orderLinksAction, saveLinkAction, showLinkAction } from './actions';

interface Row { id: string; label: string; url: string; is_visible: boolean }

function LinkForm({ row, onDone }: { row?: Row; onDone?: () => void }) {
  const { act, busy } = useAct();
  const id = row?.id ?? 'new';
  return (
    <form method="post" onSubmit={submitted((data, form) => act(() => saveLinkAction(row?.id ?? null, data), row ? 'Link saved' : 'Link added', () => { form.reset(); onDone?.(); }))} className="space-y-4">
      <Field id={`label-${id}`} label="Name"><Input id={`label-${id}`} name="label" maxLength={80} defaultValue={row?.label} placeholder="Prints for sale" required /></Field>
      <Field id={`url-${id}`} label="Address"><Input id={`url-${id}`} name="url" maxLength={500} defaultValue={row?.url} placeholder="shop.example.com or mailto:you@example.com" autoCapitalize="none" required /></Field>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy} className="bg-slate-900 text-white">{busy ? 'Working…' : row ? 'Save' : 'Add link'}</Button>
        {onDone && <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>}
      </div>
    </form>
  );
}

export function Links({ rows }: { rows: Row[] }) {
  const { act, busy } = useAct();
  const [shown, move] = useOptimistic(rows, (now, order: string[]) => order.map((id) => now.find((r) => r.id === id)!));
  const [editing, setEditing] = useState<string | null>(null);
  const reorder = (id: string, direction: 'up' | 'down') => {
    const order = moveId(shown.map((r) => r.id), id, direction);
    act(() => { move(order); return orderLinksAction(order); }, 'Order saved');
  };
  return (
    <div className="grid gap-6 xl:grid-cols-5">
      <section className="studio-card h-fit p-6 xl:col-span-2" aria-labelledby="add"><h2 id="add" className="mb-5 font-studio text-lg font-semibold">New link</h2><LinkForm /></section>
      <section className="xl:col-span-3" aria-labelledby="yours">
        <h2 id="yours" className="sr-only">Your links</h2>
        {shown.length === 0 ? <EmptyState icon={Link2} title="No links of your own yet">Add a shop, a gallery, an article or an event.</EmptyState> : (
          <ul className="space-y-3">
            {shown.map((row, i) => (
              <li key={row.id} className="studio-card p-4">
                {editing === row.id ? <LinkForm row={row} onDone={() => setEditing(null)} /> : (
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900">{row.label} {!row.is_visible && <Badge>Hidden</Badge>}</p>
                      <p className="truncate text-xs text-slate-500">{row.url.replace(/^(https:\/\/|mailto:)/, '')}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button type="button" className={PILL} disabled={busy || i === 0} onClick={() => reorder(row.id, 'up')} aria-label={`Move ${row.label} up`}><ArrowUp className="h-3.5 w-3.5" aria-hidden /></button>
                      <button type="button" className={PILL} disabled={busy || i === shown.length - 1} onClick={() => reorder(row.id, 'down')} aria-label={`Move ${row.label} down`}><ArrowDown className="h-3.5 w-3.5" aria-hidden /></button>
                      <button type="button" className={PILL} onClick={() => setEditing(row.id)}>Change</button>
                      <button type="button" className={PILL} disabled={busy} onClick={() => act(() => showLinkAction(row.id, !row.is_visible), row.is_visible ? 'Link hidden' : 'Link shown')}>{row.is_visible ? 'Hide' : 'Show'}</button>
                      <button type="button" className={cn(PILL, 'text-red-700')} disabled={busy} onClick={() => confirm(`Delete “${row.label}”?`) && act(() => deleteLinkAction(row.id), 'Link deleted')}>Delete</button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
