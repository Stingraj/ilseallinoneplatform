'use client';

import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';

export type MenuItem = { label: string; href: string; active: boolean };

/** A small dropdown of links. Built on <details>, so it opens without JavaScript; Escape and clicks outside close it. */
export function FilterMenu({ label, items, current, align = 'left' }: { label: string; items: MenuItem[]; current?: string; align?: 'left' | 'right' }) {
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const close = () => ref.current?.removeAttribute('open');
    const onPointer = (event: PointerEvent) => {
      if (ref.current?.open && !ref.current.contains(event.target as Node)) close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !ref.current?.open) return;
      close();
      ref.current.querySelector('summary')?.focus();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  return (
    <details ref={ref} name="works-menu" className="group relative">
      <summary className="flex h-11 cursor-pointer list-none items-center gap-1.5 whitespace-nowrap hover:underline hover:underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink [&::-webkit-details-marker]:hidden">
        <span>{label}{current && <span className="font-bold">: {current}</span>}</span>
        <svg aria-hidden viewBox="0 0 10 6" className="h-1.5 w-2.5 transition-transform group-open:rotate-180">
          <path d="m1 1 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.3" />
        </svg>
      </summary>
      <ul className={cn('absolute top-full z-20 max-h-[60vh] w-max min-w-44 max-w-[min(20rem,85vw)] overflow-y-auto border border-ink/15 bg-paper py-2 shadow-lg', align === 'right' ? 'right-0' : 'left-0')}>
        {items.map((item) => (
          <li key={item.href + item.label}>
            <Link
              href={item.href}
              scroll={false}
              aria-current={item.active ? 'true' : undefined}
              onClick={() => ref.current?.removeAttribute('open')}
              className={cn('block px-4 py-2.5 hover:bg-ink/5 focus-visible:bg-ink/5 focus-visible:outline-none', item.active && 'font-bold')}
            >
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}
