'use client';

import { useEffect, useState } from 'react';
import type { Who } from '@/lib/app/characters';
import { isQuestion } from '@/lib/app/painting';
import { change, onChange } from '@/lib/app/store';
import { AnswerNote } from './answer';
import { Character, inSight } from './character';
import { react, type Said } from './react';
import { Words } from './speech';

/** A sheet that comes up from below when something good has happened and the character is not on the screen already. */
export function Cheer({ who, name }: { who: Who; name: string }) {
  const [said, setSaid] = useState<Said | null>(null);
  useEffect(() => onChange((job) => { if (inSight()) return; const next = react(job); if (next) setSaid(next); }), []);
  const asks = said?.note && isQuestion(said.note) ? said.note : null;
  useEffect(() => {
    if (!said || asks) return; // a question waits
    const over = setTimeout(() => setSaid(null), 2600 + (said.text.length + (said.note?.text.length ?? 0)) * 55);
    return () => clearTimeout(over);
  }, [said, asks]);
  if (!said) return null;
  const words = 'font-hand text-[26px] font-bold leading-[1.1]';
  return (
    <div key={said.at} className="cheer pointer-events-none fixed inset-x-0 bottom-0 z-30">
      <div className="pointer-events-auto mx-auto max-w-xl rounded-t-3xl border-2 border-b-0 border-ink bg-white pb-[calc(env(safe-area-inset-bottom)+4.75rem)] pl-2 pr-5" onClick={asks ? undefined : () => setSaid(null)}>
        <div className="flex items-end gap-3">
          <Character who={who} name={name} act={said.note ? 'love' : said.big ? 'cheer' : 'hello'} className="-mt-16 h-56 w-40 shrink-0" />
          <div className="flex min-h-36 min-w-0 flex-1 flex-col justify-center gap-1.5 py-4">
            <p role="status" className="sr-only">{said.text} {said.note?.text}</p>
            {said.note ? <><p aria-hidden className="text-[16px] leading-snug text-stone">{said.text}</p><Words text={said.note.text} className={words} /></> : <Words text={said.text} className={words} />}
          </div>
        </div>
        {asks && <div className="pb-4 pl-3 pt-1"><AnswerNote note={asks} send={async (text) => { await change({ kind: 'change', change: { type: 'note-answer', id: asks.id, text } }); }} onDone={(answered) => setSaid(answered ? { text: 'Thank you for telling me.', big: false, note: null, at: `${said.at}-thanks` } : null)} /></div>}
      </div>
    </div>
  );
}
