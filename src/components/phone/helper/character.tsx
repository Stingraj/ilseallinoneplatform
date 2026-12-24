'use client';

import { useEffect, useRef, useState } from 'react';
import { CHARACTERS, portraitOf, type Who } from '@/lib/app/characters';
import { keepNow } from '@/lib/app/store';
import { cn } from '@/lib/utils';
import type { Act, Stage } from './stage';

/** The stage, loaded the first time somebody needs it. null: this phone cannot draw in 3D. */
let loading: Promise<Stage | null> | null = null;
export const stage = () => (loading ??= import('./stage').then((m) => m.getStage()).catch((error) => { console.warn('No 3D here', error); loading = null; return null; }));
export const play = (act: Act | 'love') => { void stage().then((s) => s?.play(act)); };

/** Whether the character on this screen can be seen right now. If not, it comes up from below to say something. */
export const inSight = () => { const r = document.querySelector('[data-helper]')?.getBoundingClientRect(); return Boolean(r && r.bottom > 90 && r.top < window.innerHeight - 160); };

let kept: Who | null = null;

/**
 * A character, live. Until it has loaded, and on phones without 3D, its picture stands there instead. Press it and it
 * reacts, draw a finger across it and it turns.
 */
export function Character({ who, name, act, className, onPress }: { who: Who; name: string; /** What it does when it appears. */ act?: Act | 'love'; className?: string; onPress?: () => void }) {
  const box = useRef<HTMLSpanElement>(null);
  const [live, setLive] = useState<Who | null>(null);
  const [mine, setMine] = useState(false);
  const finger = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const presses = useRef(0);
  const enter = useRef(act);

  useEffect(() => {
    const here = box.current!;
    let gone = false;
    let s: Stage | null = null;
    void stage().then((ready) => { if (gone || !ready) return; s = ready; s.attach(here, setMine); });
    return () => { gone = true; s?.detach(here); };
  }, []);
  useEffect(() => {
    let gone = false;
    void stage().then(async (s) => {
      if (!s) return;
      await s.show(who);
      if (gone) return;
      setLive(who);
      if (enter.current) { s.play(enter.current); enter.current = undefined; }
      if (kept !== who) { kept = who; keepNow(); }
    }).catch((error) => console.warn('The character did not load', error)); // without a signal, before it was ever here
    return () => { gone = true; };
  }, [who]);

  const press = () => { presses.current += 1; play(presses.current % 4 === 0 ? 'trick' : 'poke'); onPress?.(); };
  const shown = mine && live === who;
  return (
    <button type="button" aria-label={`${name}, ${CHARACTERS[who].kind.toLowerCase()}. Press for a reaction.`} className={cn('relative block touch-pan-y select-none rounded-3xl [-webkit-tap-highlight-color:transparent]', className)}
      onClick={(e) => { if (e.detail && finger.current?.moved) return; press(); }}
      onPointerDown={(e) => { finger.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false }; }}
      onPointerMove={(e) => {
        const f = finger.current;
        if (!f || f.id !== e.pointerId || !e.buttons) return;
        const by = e.clientX - f.x;
        if (!f.moved && Math.abs(by) < 8) return;
        if (!f.moved) { f.moved = true; e.currentTarget.setPointerCapture(e.pointerId); }
        f.x = e.clientX;
        void stage().then((s) => s?.spin(by * 0.013, true));
      }}
      onPointerUp={() => { if (finger.current?.moved) void stage().then((s) => s?.spin(0, false)); }}
      onPointerCancel={() => { finger.current = null; void stage().then((s) => s?.spin(0, false)); }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a small file that the service worker keeps */}
      <img src={portraitOf(who)} alt="" draggable={false} className={cn('absolute inset-0 h-full w-full object-contain', shown && 'invisible')} />
      <span ref={box} className={cn('absolute inset-0 block', !shown && 'invisible')} />
    </button>
  );
}
