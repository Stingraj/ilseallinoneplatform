'use client';

import { useRouter } from 'next/navigation';
import { Archive, ArchiveRestore, Copy, Trash2 } from 'lucide-react';
import { archiveCampaign, deleteRow, duplicateRow } from '@/app/actions/marketing';
import { ConfirmBtn, IconBtn, useAct } from '@/components/marketing/ui';

export function CampaignMenu({ id, name, status, archived }: { id: string; name: string; status: string; archived: boolean }) {
  const { busy, run } = useAct();
  const router = useRouter();
  return (
    <div className="flex justify-end">
      <IconBtn label={`Duplicate ${name}`} disabled={busy} onClick={() => run(() => duplicateRow('campaigns', id), { then: (row) => router.push(`/studio/marketing/campaigns/${row.id}`) })}><Copy className="h-4 w-4" aria-hidden /></IconBtn>
      {status === 'draft'
        ? <ConfirmBtn variant="ghost" small className="w-9 px-0" busy={busy} aria-label={`Delete ${name}`} title="Delete this draft?" text={`“${name}” will be gone for good.`} confirm="Delete draft" onConfirm={() => run(() => deleteRow('campaigns', id), { done: 'Draft deleted.' })}><Trash2 className="h-4 w-4" aria-hidden /></ConfirmBtn>
        : <IconBtn label={archived ? `Bring back ${name}` : `Archive ${name}`} disabled={busy} onClick={() => run(() => archiveCampaign(id, !archived), { done: archived ? 'Back in the list.' : 'Archived. Its results are kept.' })}>{archived ? <ArchiveRestore className="h-4 w-4" aria-hidden /> : <Archive className="h-4 w-4" aria-hidden />}</IconBtn>}
    </div>
  );
}
