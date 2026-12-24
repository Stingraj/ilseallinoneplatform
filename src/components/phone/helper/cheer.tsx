'use client';

import { useEffect, useState } from 'react';
import type { Who } from '@/lib/app/characters';
import { praise } from '@/lib/app/helper';
import { getState, onChange } from '@/lib/app/store';
import { Character, inSight } from './character';
import { Words } from './speech';

/** A sheet that comes up from below when something good has happened and the character is not on the screen already. */
export function Cheer({ who, name }: { who: Who; name: string }) {
  const [said, setSaid] = useState<{ text: string; big: boolean; at: string } | null>(null);
  useEffect(() => onChange((job) => { const p = praise(job, getState().view!); if (p && !inSight()) setSaid({ ...p, at: job.key }); }), []);
  useEffect(() => {
    if (!said) return;
    const over = setTimeout(() => setSaid(null), 2600 + said.text.length * 55);
    return () => clearTimeout(over);
  }, [said]);
  if (!said) return null;
  return (
    <div key={said.at} className="cheer pointer-events-none fixed inset-x-0 bottom-0 z-30">
      <div className="pointer-events-auto mx-auto flex max-w-xl items-end gap-3 rounded-t-3xl border-2 border-b-0 border-ink bg-white pb-[calc(env(safe-area-inset-bottom)+4.75rem)] pl-2 pr-5" onClick={() => setSaid(null)}>
        <Character who={who} name={name} act={said.big ? 'cheer' : 'hello'} className="-mt-16 h-56 w-40 shrink-0" />
        <div className="flex min-h-36 min-w-0 flex-1 items-center">
          <p role="status" className="sr-only">{said.text}</p>
          <Words text={said.text} className="font-hand text-[26px] font-bold leading-[1.1]" />
        </div>
      </div>
    </div>
  );
}
