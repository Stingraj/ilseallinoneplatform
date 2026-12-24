'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { CHARACTERS, isWho, portraitOf, WHO, type Who } from '@/lib/app/characters';
import { greeting } from '@/lib/app/helper';
import { isQuestion, pickNote } from '@/lib/app/painting';
import type { HelperNote } from '@/lib/app/types';
import { cn } from '@/lib/utils';
import { sendChange } from '@/app/studio/enquiries/reply-box';
import { AnswerNote } from '../phone/helper/answer';
import { Character, play } from '../phone/helper/character';
import { Speech } from '../phone/helper/speech';
import { button } from '../phone/ui';

/* The character on the computer. Its choice is kept in this browser; the phone keeps its own. */

const KEY = 'studio-helper';
interface Kept { who: Who; heard: string[] }
const first: Kept = { who: 'dolphin', heard: [] };
let kept: Kept | null = null;
const listeners = new Set<() => void>();
function read(): Kept {
  if (kept) return kept;
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Kept>; kept = { who: isWho(v.who) ? v.who : first.who, heard: Array.isArray(v.heard) ? v.heard : [] }; } catch { kept = first; }
  return kept;
}
function write(values: Partial<Kept>) {
  kept = { ...read(), ...values };
  try { localStorage.setItem(KEY, JSON.stringify(kept)); } catch { /* only until the page is closed */ }
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

const DONE = 'studio-done';
/** Tells the character on this page that something was finished. */
export const celebrate = (said: { text: string; big: boolean } | null) => { if (said) window.dispatchEvent(new CustomEvent(DONE, { detail: said })); };

export function StudioHelper({ line, go, notes: all }: { /** What it says until something happens. */ line: string; go?: { label: string; href: string }; notes: HelperNote[] }) {
  const { who } = useSyncExternalStore(subscribe, read, () => first);
  const [answered, setAnswered] = useState<string[]>([]);
  const [said, setSaid] = useState<{ text: string; note: HelperNote | null; act: 'love' | 'cheer' | 'nod'; /** The character is not on the screen: it comes to the corner. */ away: boolean } | null>(null);
  const [hello, setHello] = useState('');
  const card = useRef<HTMLElement>(null);
  useEffect(() => { const now = requestAnimationFrame(() => setHello(greeting(new Date()))); return () => cancelAnimationFrame(now); }, []); // the clock of this computer, not the server's
  const react = useCallback((e: Event) => {
    const { text, big } = (e as CustomEvent<{ text: string; big: boolean }>).detail;
    const next = pickNote(all.filter((n) => !answered.includes(n.id)), read().heard);
    if (next) write({ heard: next.heard });
    const act = next ? 'love' : big ? 'cheer' : 'nod';
    const place = card.current?.getBoundingClientRect();
    const away = !place || place.top < 20 || place.top > window.innerHeight - 160;
    setSaid({ text, note: next?.note ?? null, act, away });
    if (!away) play(act);
  }, [all, answered]);
  useEffect(() => { window.addEventListener(DONE, react); return () => window.removeEventListener(DONE, react); }, [react]);
  const asks = said?.note && isQuestion(said.note) ? said.note : null;
  const text = said ? [said.text, said.note?.text].filter(Boolean).join(' ') : '';
  const away = Boolean(said?.away);
  useEffect(() => {
    if (!away || asks) return; // a question waits
    const over = setTimeout(() => setSaid(null), 3500 + text.length * 55);
    return () => clearTimeout(over);
  }, [away, asks, text]);
  const answer = asks && <AnswerNote key={asks.id} note={asks} send={async (words) => { const r = await sendChange({ type: 'note-answer', id: asks.id, text: words }); if (!r.ok) throw new Error(r.error); }} onDone={(done) => { if (done) { setAnswered([...answered, asks.id]); setSaid({ text: 'Thank you for telling me.', note: null, act: 'nod', away }); play('nod'); } else setSaid(null); }} />;

  return (
    <section ref={card} aria-label={`${CHARACTERS[who].name}, your helper`} className="studio-card grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-x-5 gap-y-4 px-5 py-4 font-sans text-ink md:grid-cols-[10rem_minmax(0,36rem)_1fr] md:gap-x-8">
      <Character who={who} name={CHARACTERS[who].name} act="hello" className="h-44 w-full md:h-52" />
      <Speech text={said && !away ? text : `${hello} ${line}`.trim()}>
        {(!said || away) && go && <a href={go.href} className={cn(button('main'), 'px-5')}>{go.label}</a>}
        {!away && answer}
      </Speech>
      {said && away && (
        <div className="fixed bottom-4 right-4 z-40 grid w-[min(27rem,calc(100vw-2rem))] grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-4 rounded-3xl border-2 border-ink bg-white p-4 pl-2">
          <Character who={who} name={CHARACTERS[who].name} act={said.act} className="h-44 w-full" />
          <Speech text={text}>{answer}</Speech>
        </div>
      )}
      <div role="radiogroup" aria-label="Who helps you?" className="col-span-2 flex justify-end gap-2 md:col-span-1">
        {WHO.map((w) => (
          <label key={w} title={CHARACTERS[w].kind} className={cn('cursor-pointer rounded-xl border-2 p-1 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink', w === who ? 'border-ink' : 'border-[#DDD9D3]')}>
            <input type="radio" name="studio-helper" className="sr-only" checked={w === who} onChange={() => { write({ who: w }); setTimeout(() => play('hello'), 300); }} />
            {/* eslint-disable-next-line @next/next/no-img-element -- a small picture of the character */}
            <img src={portraitOf(w)} alt={CHARACTERS[w].kind} className="h-14 w-12 object-contain" />
          </label>
        ))}
      </div>
    </section>
  );
}
