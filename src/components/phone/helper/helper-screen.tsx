'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import { CHARACTERS, portraitOf, WHO, type Who } from '@/lib/app/characters';
import { lines, QUESTIONS, type Line } from '@/lib/app/helper';
import { setHelper, type State } from '@/lib/app/store';
import type { Snapshot } from '@/lib/app/types';
import { cn } from '@/lib/utils';
import { back } from '../nav';
import { Btn, button, Field, Heading, Title, Toggle } from '../ui';
import { Character, play, stage } from './character';
import { Speech } from './speech';
import { nameOf } from './today-helper';

/** The character, large. Here Ilse asks it things, plays with it, and chooses another one. */
export function HelperScreen({ studio, helper, offline, unsent }: { studio: Snapshot; helper: State['helper']; offline: boolean; unsent: number }) {
  const { who } = helper;
  const name = nameOf(helper);
  const [said, setSaid] = useState<Pick<Line, 'text' | 'go'>>(() => ({ text: `Hello! What can I do for you?` }));
  const [turn, setTurn] = useState(0);
  const [now] = useState(() => new Date());
  const top = useRef<HTMLDivElement>(null);
  const before = useRef('');
  const all = useMemo(() => lines(studio, now, { offline, unsent }), [studio, now, offline, unsent]);
  useEffect(() => { void stage().then((s) => s?.feel('calm')); }, []);

  const tell = (line: Pick<Line, 'text' | 'go'>, act: 'nod' | 'hello' | 'trick' = 'nod') => {
    setSaid(line);
    play(act);
    top.current?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  const choose = (next: Who) => {
    if (next === who) { play('hello'); return; }
    setHelper({ who: next });
    void stage().then(async (s) => { await s?.show(next); s?.play('hello'); }).catch(() => undefined);
    setSaid({ text: `Hello! I am ${helper.names[next] || CHARACTERS[next].name}. ${CHARACTERS[next].hello}` });
    top.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  return (
    <div ref={top} data-helper className="scroll-mt-6 space-y-9">
      <div>
        <Btn look="quiet" className="-ml-2 gap-2 no-underline" onClick={() => back('today')}><ArrowLeft className="h-5 w-5" aria-hidden />Back</Btn>
        <Title className="text-center">{name}</Title>
        <Character who={who} name={name} act="hello" className="mx-auto h-[21rem] w-full max-w-[22rem]" />
        <Speech tail="top" text={said.text} className="mt-3">{said.go && <a href={said.go.href} className={button('main') + ' px-5'}>{said.go.label}</a>}</Speech>
        <div className="mt-4 flex flex-wrap justify-center gap-3">
          <Btn onClick={() => { tell(all[turn % all.length]); setTurn(turn + 1); }}>What should I do next?</Btn>
          <Btn onClick={() => play('trick')}>{CHARACTERS[who].trick}</Btn>
        </div>
      </div>

      <section aria-labelledby="ask">
        <Heading id="ask">Ask {name}</Heading>
        <ul className="mt-1 divide-y divide-[#DDD9D3]">{QUESTIONS.map((q) => <li key={q.id}><button type="button" onClick={() => tell({ text: q.answer, go: q.go })} className="flex min-h-14 w-full items-center justify-between gap-3 py-2 text-left text-[17px] leading-snug">{q.ask}<ChevronRight className="h-5 w-5 shrink-0 text-stone" aria-hidden /></button></li>)}</ul>
      </section>

      <section aria-labelledby="who">
        <Heading id="who">Who helps you?</Heading>
        <div role="radiogroup" aria-labelledby="who" className="mt-4 grid grid-cols-3 gap-2.5">
          {WHO.map((w) => (
            <label key={w} className={cn('flex cursor-pointer flex-col items-center rounded-2xl border-2 px-1.5 pb-3 pt-2 text-center has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink', w === who ? 'border-ink' : 'border-[#DDD9D3]')}>
              <input type="radio" name="who" className="sr-only" checked={w === who} onChange={() => choose(w)} onClick={() => { if (w === who) choose(w); }} />
              {/* eslint-disable-next-line @next/next/no-img-element -- a small file that the service worker keeps */}
              <img src={portraitOf(w)} alt="" className="h-28 w-full object-contain" />
              <span className="mt-1 font-hand text-[21px] font-bold leading-none">{helper.names[w] || CHARACTERS[w].name}</span>
              <span className="mt-1.5 text-[15px] leading-tight text-stone">{CHARACTERS[w].kind}</span>
            </label>
          ))}
        </div>
        <p className="mt-3 text-[16px] text-stone">{CHARACTERS[who].about}</p>
        <Field key={who} label={`Another name for ${CHARACTERS[who].kind.toLowerCase()}`} className="mt-4" defaultValue={helper.names[who] ?? ''} placeholder={CHARACTERS[who].name} maxLength={20} autoComplete="off" enterKeyHint="done" onChange={(e) => setHelper({ names: { ...helper.names, [who]: e.target.value.trim() || undefined } })} onFocus={(e) => { before.current = e.target.value.trim(); }} onBlur={(e) => { const now = e.target.value.trim(); if (now && now !== before.current) tell({ text: `${now}. I like that name.` }, 'hello'); }} />
      </section>

      <section aria-labelledby="company" className="space-y-3">
        <Heading id="company">Company</Heading>
        <Toggle label="Keep me company" hint={`${name} is there on Today, and comes by when something good happens.`} checked={helper.on} onChange={(on) => setHelper({ on })} />
      </section>
    </div>
  );
}
