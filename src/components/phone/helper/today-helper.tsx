'use client';

import { useEffect, useMemo, useState } from 'react';
import { CHARACTERS } from '@/lib/app/characters';
import { greeting, lines, praise } from '@/lib/app/helper';
import { getState, onChange, setHelper, type State } from '@/lib/app/store';
import type { Snapshot } from '@/lib/app/types';
import { button, Btn } from '../ui';
import { Character, inSight, play, stage } from './character';
import { Speech } from './speech';

export const nameOf = (helper: State['helper']) => helper.names[helper.who] || CHARACTERS[helper.who].name;

/** Beside the day's list: the most useful next thing, said by the character. */
export function TodayHelper({ studio, helper, offline, unsent }: { studio: Snapshot; helper: State['helper']; offline: boolean; unsent: number }) {
  const { who } = helper;
  const name = nameOf(helper);
  const [now] = useState(() => new Date());
  const [turn, setTurn] = useState(0);
  const [praised, setPraised] = useState<string | null>(null);
  const [isNew] = useState(!helper.met);
  const all = useMemo(() => lines(studio, now, { offline, unsent }), [studio, now, offline, unsent]);
  useEffect(() => { if (isNew) setHelper({ met: true }); }, [isNew]);
  useEffect(() => onChange((job) => {
    const said = praise(job, getState().view!);
    if (said && inSight()) { setPraised(said.text); play(said.big ? 'cheer' : 'nod'); }
  }), []);

  const hello = isNew && turn === 0;
  const line = all[(turn - (isNew ? 1 : 0) + all.length) % all.length];
  const mood = praised || hello ? undefined : line.mood;
  useEffect(() => { void stage().then((s) => s?.feel(mood ?? 'calm')); }, [mood]);
  const text = praised ?? (hello ? `Hello! I am ${name}, and I help you here. ${CHARACTERS[who].hello}` : turn === 0 && !offline ? `${greeting(now)} ${line.text}`.trim() : line.text);
  const next = () => { setPraised(null); if (!praised || hello) setTurn((n) => n + 1); };

  return (
    <section aria-label={`${name}, your helper`} data-helper className="!mt-3 flex items-end gap-5">
      <div className="relative -ml-3 w-[41%] shrink-0">
        <Character who={who} name={name} act="hello" className="-mt-6 h-[13.5rem] w-full" />
        <a href="#helper" className="-mt-1 flex min-h-11 items-center justify-center font-hand text-[20px] font-bold leading-none underline decoration-2 underline-offset-4">{name}</a>
      </div>
      <Speech text={text} className="mb-11 min-w-0 flex-1">
        {!praised && !hello && line.go && <a href={line.go.href} className={button('main') + ' px-5'}>{line.go.label}</a>}
        {(hello || praised || all.length > 1) && <Btn look="quiet" className="px-0" onClick={next}>{hello ? 'What is new?' : praised ? 'What is next?' : 'What else?'}</Btn>}
      </Speech>
    </section>
  );
}
