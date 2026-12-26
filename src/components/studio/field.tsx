import type { ReactNode, SelectHTMLAttributes } from 'react';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

export function Field({ id, label, hint, wide, children }: { id: string; label: string; hint?: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={cn('space-y-1.5', wide && 'sm:col-span-2')}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export const Select = ({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) => <select {...props} className={cn('h-10 w-full rounded-md border border-input bg-background px-3 text-sm', className)} />;

/** The small round buttons and links at the end of a row. */
export const PILL = 'inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-full border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60';

const TONES = { good: 'bg-emerald-100 text-emerald-800', late: 'bg-amber-100 text-amber-900', bad: 'bg-red-100 text-red-800', quiet: 'bg-slate-100 text-slate-600' };
export function Badge({ tone = 'quiet', children }: { tone?: keyof typeof TONES; children: ReactNode }) {
  return <span className={cn('inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold', TONES[tone])}>{children}</span>;
}
