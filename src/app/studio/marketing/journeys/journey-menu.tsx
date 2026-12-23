'use client';

import { useRouter } from 'next/navigation';
import { Copy, Pause, Play, Trash2 } from 'lucide-react';
import { deleteRow, duplicateRow, setJourney } from '@/app/actions/marketing';
import { ConfirmBtn, IconBtn, useAct } from '@/components/marketing/ui';

export function JourneyMenu({ id, name, status }: { id: string; name: string; status: string }) {
  const { busy, run } = useAct();
  const router = useRouter();
  const active = status === 'active';
  return (
    <div className="flex justify-end">
      <IconBtn label={active ? `Pause ${name}` : `Switch on ${name}`} disabled={busy} onClick={() => run(() => setJourney(id, active ? 'paused' : 'active'), { done: active ? 'Paused. People stay where they are.' : 'Switched on.' })}>{active ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}</IconBtn>
      <IconBtn label={`Duplicate ${name}`} disabled={busy} onClick={() => run(() => duplicateRow('automations', id), { done: 'Copied.', then: (r) => router.push(`/studio/marketing/journeys/${r.id}`) })}><Copy className="h-4 w-4" aria-hidden /></IconBtn>
      <ConfirmBtn small variant="ghost" className="w-9 px-0" aria-label={`Delete ${name}`} title={`Delete “${name}”?`} text="People in it stop getting its messages. Its numbers are deleted too." confirm="Delete journey" busy={busy} onConfirm={() => run(() => deleteRow('automations', id), { done: 'Journey deleted.' })}><Trash2 className="h-4 w-4" aria-hidden /></ConfirmBtn>
    </div>
  );
}
