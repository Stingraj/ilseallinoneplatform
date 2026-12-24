'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import type { Answer, Change } from '@/lib/app/types';

/** The same door as the phone app uses, so that a reply is noted in the same way wherever it was written. */
export async function sendChange(change: Change): Promise<Answer> {
  try { return (await (await fetch('/api/app/change', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(change) })).json()) as Answer; } catch { return { ok: false, retry: true, error: 'The studio could not be reached. Try again in a moment.' }; }
}

export function ReplyBox({ id, name, email, subject, from }: { id: string; name: string; email: string; subject: string; /** The address replies go out from, or null when no email service is connected. */ from: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  // After an attempt that got no answer the number stays, so the studio knows it is the same reply. Another text is another reply.
  const [number, setNumber] = useState('');

  async function save(send: boolean) {
    setBusy(true);
    const replyId = number || crypto.randomUUID();
    setNumber(replyId);
    const result = await sendChange({ type: 'reply', id, replyId, text, send });
    setBusy(false);
    if (!result.retry) setNumber('');
    if (!result.ok) { toast.error(result.error ?? 'Your reply was not sent.'); return; }
    toast.success(send ? `Sent to ${email}` : 'Noted');
    setText('');
    setAsked(false);
    setOpen(false);
    router.refresh();
  }

  if (!open) return <Button type="button" size="sm" className="mt-4 bg-slate-900 text-white" onClick={() => setOpen(true)}>Reply</Button>;
  return (
    <form className="mt-4 space-y-3" onSubmit={(e) => { e.preventDefault(); if (from && text.trim()) void save(true); }}>
      <Textarea aria-label={`Reply to ${name}`} value={text} onChange={(e) => { setText(e.target.value); setAsked(false); setNumber(''); }} disabled={busy} rows={5} maxLength={10000} autoFocus />
      <div className="flex flex-wrap items-center gap-2">
        {from ? <Button type="submit" size="sm" disabled={busy || !text.trim()}>{busy ? 'Sending' : 'Send'}</Button>
          : asked ? <Button type="button" size="sm" disabled={busy} onClick={() => void save(false)}>I sent it: note it here</Button>
            : <Button asChild size="sm"><a href={text.trim() ? `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}` : undefined} aria-disabled={!text.trim()} onClick={() => { if (text.trim()) setAsked(true); }} className={text.trim() ? undefined : 'pointer-events-none opacity-50'}>Open in your mail app</a></Button>}
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
        <p className="text-xs text-slate-500">{from ? `Goes out from ${from}.` : 'Connect an email service under Marketing to send from here.'}</p>
      </div>
    </form>
  );
}
