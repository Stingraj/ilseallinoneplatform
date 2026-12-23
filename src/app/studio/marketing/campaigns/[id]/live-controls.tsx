'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Pause, Play, Undo2, X } from 'lucide-react';
import { chooseWinner, steerCampaign } from '@/app/actions/marketing';
import { Btn, ConfirmBtn, useAct } from '@/components/marketing/ui';

export function LiveControls({ id, status, rss, waiting, total }: { id: string; status: string; rss: boolean; waiting: number; total: number }) {
  const { busy, run } = useAct();
  const router = useRouter();
  const live = ['sending', 'testing'].includes(status);
  useEffect(() => { if (!live) return; const timer = setInterval(() => router.refresh(), 5000); return () => clearInterval(timer); }, [live, router]);
  const go = (to: 'draft' | 'paused' | 'sending' | 'cancelled', done: string) => () => run(() => steerCampaign(id, to), { done });
  if (!['scheduled', 'sending', 'testing', 'paused'].includes(status)) return null;
  const share = total ? Math.round(((total - waiting) / total) * 100) : 0;
  return (
    <div className="studio-card flex flex-wrap items-center gap-4 p-5">
      {status !== 'scheduled' && <div className="min-w-[14rem] flex-1"><p className="mb-2 text-sm text-slate-700" aria-live="polite">{total - waiting} of {total} handled{status === 'paused' ? ', paused' : ''}</p><div role="progressbar" aria-label="Sent" aria-valuenow={share} aria-valuemin={0} aria-valuemax={100} className="h-2 overflow-hidden rounded-full bg-sky-100"><div className="h-full rounded-full bg-sky-600 transition-[width]" style={{ width: `${share}%` }} /></div></div>}
      {status === 'scheduled' && <><p className="flex-1 text-sm text-slate-700">{rss ? 'Watching your feed. New posts are sent by themselves.' : 'Waiting for its time. Take it back to change it.'}</p><Btn variant="secondary" busy={busy} onClick={go('draft', 'Back to draft.')}><Undo2 className="h-4 w-4" aria-hidden /> {rss ? 'Switch off' : 'Back to draft'}</Btn></>}
      {live && <Btn variant="secondary" busy={busy} onClick={go('paused', 'Paused.')}><Pause className="h-4 w-4" aria-hidden /> Pause</Btn>}
      {status === 'paused' && <Btn busy={busy} onClick={go('sending', 'Sending again.')}><Play className="h-4 w-4" aria-hidden /> Resume</Btn>}
      {status !== 'scheduled' && <ConfirmBtn busy={busy} title="Stop this campaign for good?" text="Everyone who has not received it yet will not get it. What was already sent cannot be taken back." confirm="Stop it" onConfirm={go('cancelled', 'Stopped.')}><X className="h-4 w-4" aria-hidden /> Stop</ConfirmBtn>}
    </div>
  );
}
export function WinnerButton({ id, variant }: { id: string; variant: string }) {
  const { busy, run } = useAct();
  return <ConfirmBtn small busy={busy} variant="secondary" title={`Send version ${variant} to everyone else?`} text="The test ends now." confirm={`Choose ${variant}`} onConfirm={() => run(() => chooseWinner(id, variant), { done: `Version ${variant} is on its way.` })}>Choose</ConfirmBtn>;
}
