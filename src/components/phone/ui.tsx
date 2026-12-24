'use client';

import { useId, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import type { Status } from '@/lib/app/types';
import { cn } from '@/lib/utils';

/** One thing at a time: a second press, while the phone still stores the first, does nothing. */
export function useOne() {
  const running = useRef(false);
  return async (work: () => Promise<void>) => { if (running.current) return; running.current = true; try { await work(); } finally { running.current = false; } };
}

/* Ilse frames paintings with bottle caps. In the app a cap marks what a work is (red for sold, like the dots in a
   gallery), and the big one in the middle of the bar adds a new work. */

const crimps = (r: number) => Array.from({ length: 126 }, (_, i) => {
  const a = (i / 126) * Math.PI * 2;
  const d = r * (1 + 0.05 * Math.cos(a * 21));
  return `${i ? 'L' : 'M'}${(32 + d * Math.cos(a)).toFixed(1)} ${(32 + d * Math.sin(a)).toFixed(1)}`;
}).join('') + 'Z';
const EDGE = crimps(29);

export function Cap({ color = 'currentColor', className, children }: { color?: string; className?: string; children?: ReactNode }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden focusable="false" className={className}>
      <path d={EDGE} fill={color} />
      <circle cx="32" cy="32" r="23" fill="none" stroke="#fff" strokeOpacity=".45" strokeWidth="2" />
      {children}
    </svg>
  );
}

/** The little house of the website on a pink cap: the studio's sign. */
export const StudioCap = ({ className }: { className?: string }) => <Cap color="#D6009A" className={className}><g transform="translate(32 31.5) scale(.96) translate(-16.200 -16)" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" stroke="#fff"><path d="M5.200 14.600 15.600 4.400c.4-.4.9-.3 1.300.1l10 10.300M7.600 13.200c-.3 4.400-.2 9-.1 14.100 5.600.3 11.400.2 17-.1.2-4.600.2-9.400-.2-13.900M13.200 27c-.2-3-.2-5.600.1-8.300 1.900-.2 3.700-.2 5.500.1.2 2.800.1 5.400 0 8.200M21.300 8.600c0-1.500 0-2.600.1-3.900h2.500c.1 2.100 0 4.200 0 6.400" /></g></Cap>;

export const STATUS: Record<Status, { color: string; label: string }> = {
  Available: { color: '#2E8F57', label: 'Available' },
  Reserved: { color: '#D99A00', label: 'Reserved' },
  Sold: { color: '#CC0000', label: 'Sold' },
  'On Loan': { color: '#1F7FB8', label: 'On loan' },
  Private: { color: '#6F6B66', label: 'Private' },
  Archived: { color: '#A8A39C', label: 'Archived' },
};
export function StatusMark({ status }: { status: Status }) {
  const s = STATUS[status] ?? STATUS.Available;
  return <span className="inline-flex items-center gap-1.5 text-[15px] text-stone"><Cap color={s.color} className="h-3.5 w-3.5 shrink-0" />{s.label}</span>;
}

export function Btn({ look = 'plain', className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { look?: 'main' | 'plain' | 'quiet' }) {
  return <button type="button" {...rest} className={cn(button(look), className)} />;
}
export const button = (look: 'main' | 'plain' | 'quiet' = 'plain') => cn(
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-6 text-center text-[17px] font-medium leading-tight transition-transform active:scale-[.98] disabled:opacity-50',
  look === 'main' && 'bg-ink text-white', look === 'plain' && 'border-2 border-ink bg-white text-ink', look === 'quiet' && 'px-2 text-ink underline underline-offset-4',
);

export const input = 'block min-h-12 w-full rounded-lg border border-[#8E8982] bg-white px-3.5 py-2.5 text-[17px] text-ink placeholder:text-[#77726B] focus:border-ink focus:outline focus:outline-2 focus:outline-ink';

export function Field({ label, hint, error, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string | null }) {
  const own = useId();
  const id = rest.id ?? own;
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-[15px] font-medium text-ink">{label}</label>
      <input aria-describedby={error || hint ? `${id}-note` : undefined} aria-invalid={error ? true : undefined} {...rest} id={id} className={cn(input, error && 'border-signal')} />
      {(error || hint) && <p id={`${id}-note`} className={cn('mt-1.5 text-[15px]', error ? 'text-signal' : 'text-stone')}>{error || hint}</p>}
    </div>
  );
}

export function Toggle({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="flex min-h-12 items-center justify-between gap-4">
      <div>
        <p id={id} className="text-[17px] text-ink">{label}</p>
        {hint && <p id={`${id}-hint`} className="mt-0.5 text-[15px] text-stone">{hint}</p>}
      </div>
      <button type="button" role="switch" aria-checked={checked} aria-labelledby={id} aria-describedby={hint ? `${id}-hint` : undefined} disabled={disabled} onClick={() => onChange(!checked)} className="-m-2 shrink-0 p-2 disabled:opacity-50">
        <span className={cn('flex h-8 w-14 items-center rounded-full border-2 px-0.5 transition-colors', checked ? 'border-ink bg-ink' : 'border-[#8E8982] bg-white')}>
          <Cap color={checked ? '#fff' : '#8E8982'} className={cn('h-6 w-6 transition-transform', checked && 'translate-x-[22px] rotate-180')} />
        </span>
      </button>
    </div>
  );
}

export function Notice({ children, tone = 'plain' }: { children: ReactNode; tone?: 'plain' | 'problem' }) {
  return <div role={tone === 'problem' ? 'alert' : 'status'} className={cn('rounded-lg border-l-4 bg-[#F6F4F1] px-4 py-3 text-[16px] leading-snug text-ink', tone === 'problem' ? 'border-signal' : 'border-ink')}>{children}</div>;
}

export const Heading = ({ children, id }: { children: ReactNode; id?: string }) => <h2 id={id} className="font-hand text-[26px] font-bold leading-none text-ink">{children}</h2>;
export const Title = ({ children, className }: { children: ReactNode; className?: string }) => <h1 tabIndex={-1} className={cn('font-hand text-[40px] font-bold leading-[.95] text-ink outline-none', className)}>{children}</h1>;
export const Picture = ({ src, alt, className, eager }: { src: string | null; alt: string; className?: string; eager?: boolean }) =>
  // eslint-disable-next-line @next/next/no-img-element -- the address is chosen so that the service worker can keep it
  src ? <img src={src} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async" className={className} /> : <span role={alt ? 'img' : undefined} aria-label={alt || undefined} className={cn(className, 'grid place-items-center border border-dashed border-[#B9B4AC] text-[14px] text-stone')}>No photo</span>;
