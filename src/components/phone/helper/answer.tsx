'use client';

import { useId, useState } from 'react';
import type { HelperNote } from '@/lib/app/types';
import { Btn, input } from '../ui';

/** Under a question. The answer is kept in the studio, and that is what it says. */
export function AnswerNote({ note, send, onDone }: { note: HelperNote; send: (text: string) => Promise<void>; onDone: (answered: boolean) => void }) {
  const id = useId();
  const [text, setText] = useState('');
  const [failed, setFailed] = useState(false);
  return (
    <form className="w-full space-y-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { setFailed(false); send(text.trim()).then(() => onDone(true), () => setFailed(true)); } }}>
      <label htmlFor={id} className="sr-only">Your answer to: {note.text}</label>
      <input id={id} value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} autoComplete="off" enterKeyHint="send" placeholder="Your answer" className={input} />
      <p className="text-[14px] leading-snug text-stone">{failed ? 'That was not saved. Try again.' : 'Your answer is kept in the studio, with the question.'}</p>
      <div className="flex gap-4"><Btn type="submit" look="main" className="px-5" disabled={!text.trim()}>Answer</Btn><Btn look="quiet" className="px-0" onClick={() => onDone(false)}>Later</Btn></div>
    </form>
  );
}
