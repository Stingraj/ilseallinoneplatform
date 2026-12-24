'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { stage } from './character';

const LETTERS = 46; // a second

/** What it says, in a balloon. The words come as it speaks them; screen readers get the sentence at once. */
export function Speech({ text, tail = 'left', className, children }: { text: string; tail?: 'left' | 'top'; className?: string; children?: ReactNode }) {
  return (
    <div className={cn('relative rounded-2xl border-2 border-ink bg-white px-4 py-3', className)}>
      <svg aria-hidden viewBox="0 0 22 20" className={cn('absolute h-5 w-[22px]', tail === 'left' ? '-left-5 bottom-[min(8rem,calc(100%-2.75rem))]' : '-top-[18px] left-1/2 -ml-2.5 rotate-90')}><path d="M22 2 3 13.500 22 18.500" fill="#fff" stroke="#1C1B19" strokeWidth="2" strokeLinejoin="round" /><path d="M22 1.500v17.500" stroke="#fff" strokeWidth="3" /></svg>
      <p role="status" className="sr-only">{text}</p>
      <Words key={text} text={text} />
      {children && <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1">{children}</div>}
    </div>
  );
}

export function Words({ text, className = 'text-[17px] leading-snug' }: { text: string; className?: string }) {
  const [said, setSaid] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { const all = requestAnimationFrame(() => setSaid(text.length)); return () => cancelAnimationFrame(all); }
    const from = performance.now();
    let frame = 0;
    let quiet = false;
    const talk = (on: boolean) => { void stage().then((s) => { if (!on || !quiet) s?.talk(on); }); };
    const tick = (now: number) => {
      const n = Math.min(text.length, Math.floor(((now - from) / 1000) * LETTERS));
      setSaid(n);
      if (n < text.length) frame = requestAnimationFrame(tick); else { quiet = true; talk(false); }
    };
    talk(true);
    frame = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(frame); if (!quiet) { quiet = true; talk(false); } };
  }, [text]);
  // The rest is there already, unseen, so that nothing moves while it talks.
  return <p aria-hidden className={cn('text-ink', className)}>{text.slice(0, said)}<span className="invisible">{text.slice(said)}</span></p>;
}
