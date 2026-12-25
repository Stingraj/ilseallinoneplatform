'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { FileText, Mail } from 'lucide-react';
import { toast } from 'sonner';
import { useAct } from '@/components/studio/use-act';
import { Button } from '@/components/ui/button';
import { openInvitationAction, writeInvitationAction } from './invitation';

/** The catalogue of one show, in its order. */
export function Catalogue({ ids, title, subtitle, file }: { ids: string[]; title: string; subtitle: string; file: string }) {
  const [busy, setBusy] = useState(false);
  const make = async () => {
    setBusy(true);
    try {
      const response = await fetch('/api/generate-catalog', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ artworkIds: ids, sortOrder: 'custom', cover: { title, subtitle } }) });
      if (!response.ok) throw new Error((await response.json().catch(() => null))?.error ?? 'The catalogue could not be made.');
      const url = URL.createObjectURL(await response.blob());
      Object.assign(document.createElement('a'), { href: url, download: file }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      toast.success('Catalogue downloaded');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'The catalogue could not be made.');
    } finally { setBusy(false); }
  };
  return (
    <section className="studio-card p-6" aria-labelledby="catalogue">
      <h2 id="catalogue" className="font-studio text-lg font-semibold">Catalogue</h2>
      <p className="mb-4 mt-1 text-sm text-slate-500">{ids.length ? 'A PDF with a page for each work, in the order above.' : 'Add works and save. Then you can download a catalogue.'}</p>
      <Button type="button" variant="outline" disabled={busy || !ids.length} onClick={make}><FileText className="mr-2 h-4 w-4" aria-hidden />{busy ? 'Making the PDF…' : 'Download the catalogue'}</Button>
    </section>
  );
}

export function InvitationCard({ id, campaign, sent }: { id: string; campaign: string | null; sent: boolean }) {
  const router = useRouter();
  const { act, busy } = useAct();
  const go = (work: () => ReturnType<typeof writeInvitationAction>, done: string) => act(work, done, (r) => router.push(`/studio/marketing/campaigns/${r.campaign}`));
  return (
    <section className="studio-card p-6" aria-labelledby="invitation">
      <h2 id="invitation" className="font-studio text-lg font-semibold">Invitation</h2>
      <p className="mb-4 mt-1 text-sm text-slate-500">{sent ? 'The invitation was sent, or is about to be.' : 'Writes an email with the picture, dates and place. It opens as a draft under Marketing, where you choose who gets it. Nothing is sent from here.'}</p>
      <div className="flex flex-wrap gap-2">
        {campaign && <Button type="button" variant="outline" disabled={busy} onClick={() => go(() => openInvitationAction(campaign), 'Opening the invitation')}><Mail className="mr-2 h-4 w-4" aria-hidden />Open the invitation</Button>}
        <Button type="button" variant={campaign ? 'ghost' : 'outline'} disabled={busy} onClick={() => go(() => writeInvitationAction(id), 'Draft written')}>{!campaign && <Mail className="mr-2 h-4 w-4" aria-hidden />}{busy ? 'Working…' : campaign ? 'Write a new one' : 'Write the invitation'}</Button>
      </div>
    </section>
  );
}
