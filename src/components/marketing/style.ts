import { cn } from '@/lib/utils';

/** Plain helpers, usable in server and client components alike. */
export const VARIANTS = {
  primary: 'bg-slate-900 text-white hover:bg-slate-700 disabled:bg-slate-400',
  secondary: 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:text-slate-400',
  ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:text-slate-400',
  danger: 'bg-red-700 text-white hover:bg-red-800 disabled:bg-red-300',
} as const;
export const buttonClass = (variant: keyof typeof VARIANTS = 'primary', small = false) => cn('inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-not-allowed', small ? 'h-9 px-3 text-[13px]' : 'h-10 px-4 text-sm', VARIANTS[variant]);

export const compact = (n: number) => (Math.abs(n) >= 10_000 ? new Intl.NumberFormat('en-GB', { notation: 'compact', maximumFractionDigits: 1 }).format(n) : new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 }).format(n));
export const percent = (part: number, whole: number, digits = 1) => (whole ? `${((part / whole) * 100).toFixed(digits)}%` : '–');
export const cash = (n: number, currency: string) => new Intl.NumberFormat(currency === 'USD' ? 'en-US' : 'en-GB', { style: 'currency', currency, maximumFractionDigits: n % 1 ? 2 : 0 }).format(n);
export const when = (iso: string | null | undefined, timeZone?: string) => (iso ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: timeZone || undefined }).format(new Date(iso)) : '–');
export const day = (iso: string | null | undefined, timeZone?: string) => (iso ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: timeZone || undefined }).format(new Date(iso)) : '–');
export const personName = (c: { first_name?: string | null; last_name?: string | null; email?: string | null; phone?: string | null }) => [c.first_name, c.last_name].filter(Boolean).join(' ') || c.email || c.phone || 'No name';
export const CHANNELS: Record<string, string> = { email: 'Email', sms: 'Text message', whatsapp: 'WhatsApp', push: 'Notification' };
