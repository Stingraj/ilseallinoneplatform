'use client';

import { useId, useState, useTransition, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { Check, Copy, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { cn } from '@/lib/utils';
import { buttonClass, type VARIANTS } from './style';
import type { Result } from '@/lib/marketing/context';

export function Btn({ variant = 'primary', small, busy, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof VARIANTS; small?: boolean; busy?: boolean }) {
  return (
    <button type="button" {...rest} disabled={rest.disabled || busy} aria-busy={busy || undefined} className={cn(buttonClass(variant, small), className)}>
      {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}
export function IconBtn({ label, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button type="button" title={label} aria-label={label} {...rest} className={cn('inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-slate-900 disabled:opacity-40', className)} />;
}

const control = 'w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:border-slate-900 focus-visible:outline focus-visible:outline-1 focus-visible:outline-slate-900 disabled:bg-slate-50 disabled:text-slate-500';
type FieldProps = { label?: string; hint?: ReactNode; hideLabel?: boolean };
function Wrap({ id, label, hint, hideLabel, children }: FieldProps & { id: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      {label && <label htmlFor={id} className={hideLabel ? 'sr-only' : 'mb-1.5 block text-[13px] font-semibold text-slate-700'}>{label}</label>}
      {children}
      {hint && <p id={`${id}-hint`} className="mt-1 text-xs leading-relaxed text-slate-500">{hint}</p>}
    </div>
  );
}
export function TextField({ label, hint, hideLabel, className, ...rest }: FieldProps & InputHTMLAttributes<HTMLInputElement>) {
  const auto = useId();
  const id = rest.id ?? auto;
  return <Wrap id={id} label={label} hint={hint} hideLabel={hideLabel}><input {...rest} id={id} aria-describedby={hint ? `${id}-hint` : undefined} className={cn(control, 'h-10', className)} /></Wrap>;
}
export function AreaField({ label, hint, hideLabel, className, ...rest }: FieldProps & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const auto = useId();
  const id = rest.id ?? auto;
  return <Wrap id={id} label={label} hint={hint} hideLabel={hideLabel}><textarea {...rest} id={id} aria-describedby={hint ? `${id}-hint` : undefined} className={cn(control, 'min-h-[88px] py-2 leading-relaxed', className)} /></Wrap>;
}
export function SelectField({ label, hint, hideLabel, options, className, ...rest }: FieldProps & SelectHTMLAttributes<HTMLSelectElement> & { options: (string | { value: string; label: string; disabled?: boolean })[] }) {
  const auto = useId();
  const id = rest.id ?? auto;
  return (
    <Wrap id={id} label={label} hint={hint} hideLabel={hideLabel}>
      <select {...rest} id={id} aria-describedby={hint ? `${id}-hint` : undefined} className={cn(control, 'h-10 pr-8', className)}>
        {options.map((o) => (typeof o === 'string' ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>))}
      </select>
    </Wrap>
  );
}
export function CheckField({ label, hint, checked, onChange, disabled }: { label: ReactNode; hint?: ReactNode; checked: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="flex items-start gap-2.5">
      <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} aria-describedby={hint ? `${id}-hint` : undefined} className="mt-0.5 h-[18px] w-[18px] shrink-0 rounded border-slate-400 accent-slate-900" />
      <div>
        <label htmlFor={id} className="text-sm font-medium text-slate-800">{label}</label>
        {hint && <p id={`${id}-hint`} className="text-xs leading-relaxed text-slate-500">{hint}</p>}
      </div>
    </div>
  );
}
export function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const id = useId();
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) { setSeen(value); setText(value); }
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-semibold text-slate-700">{label}</label>
      <div className="flex gap-2">
        <input type="color" aria-label={`${label}, colour picker`} value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#ffffff'} onChange={(e) => onChange(e.target.value)} className="h-10 w-11 shrink-0 cursor-pointer rounded-xl border border-slate-300 bg-white p-1" />
        <input id={id} value={text} maxLength={7} onChange={(e) => { setText(e.target.value); if (/^#[0-9a-f]{6}$/i.test(e.target.value)) onChange(e.target.value); }} onBlur={() => setText(value)} className={cn(control, 'h-10 font-mono text-[13px]')} />
      </div>
    </div>
  );
}

const TONES = { green: 'bg-emerald-100 text-emerald-900', amber: 'bg-amber-100 text-amber-900', red: 'bg-red-100 text-red-900', blue: 'bg-sky-100 text-sky-900', gray: 'bg-slate-100 text-slate-700' } as const;
export type Tone = keyof typeof TONES;
export const Badge = ({ tone = 'gray', children }: { tone?: Tone; children: ReactNode }) => <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold', TONES[tone])}>{children}</span>;
const STATUS_TONE: Record<string, Tone> = { subscribed: 'green', active: 'green', sent: 'green', live: 'green', connected: 'green', verified: 'green', published: 'green', delivered: 'green', paid: 'green', completed: 'green', scheduled: 'blue', sending: 'blue', testing: 'blue', queued: 'blue', publishing: 'blue', pending: 'amber', paused: 'amber', untested: 'amber', partial: 'amber', abandoned: 'amber', open: 'blue', recovered: 'green', ordered: 'green', skipped: 'gray', held: 'gray', cleaned: 'red', failed: 'red', bounced: 'red', complained: 'red', error: 'red', suspended: 'red', cancelled: 'gray', unsubscribed: 'gray', transactional: 'gray', draft: 'gray', refunded: 'amber' };
const STATUS_NAME: Record<string, string> = { transactional: 'Receipts only', cleaned: 'Bounced', untested: 'Not finished', held: 'Waiting for test' };
export const Status = ({ value }: { value: string }) => <Badge tone={STATUS_TONE[value] ?? 'gray'}>{STATUS_NAME[value] ?? value.charAt(0).toUpperCase() + value.slice(1).replace(/_/g, ' ')}</Badge>;

/** Runs a server action, shows progress, and says how it ended. */
export function useAct() {
  const [busy, start] = useTransition();
  const run = <T,>(action: () => Promise<Result<T>>, options: { done?: string | ((data: T) => string | undefined); then?: (data: T) => void; failed?: (error: string) => void } = {}) =>
    start(async () => {
      try {
        const result = await action();
        if (!result.ok) { if (options.failed) options.failed(result.error); else toast.error(result.error); return; }
        const text = typeof options.done === 'function' ? options.done(result.data) : options.done;
        if (text) toast.success(text);
        options.then?.(result.data);
      } catch (error) {
        if ((error as { digest?: string }).digest?.startsWith('NEXT_')) throw error;
        toast.error('The studio could not be reached. Check your connection and try again.');
      }
    });
  return { busy, run };
}

/** A button that asks first. For anything that cannot be undone. */
export function ConfirmBtn({ title, text, confirm, onConfirm, variant = 'secondary', small, busy, children, className, ...rest }: { title: string; text: ReactNode; confirm: string; onConfirm: () => void; variant?: keyof typeof VARIANTS; small?: boolean; busy?: boolean; children: ReactNode; className?: string; disabled?: boolean; 'aria-label'?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Btn variant={variant} small={small} busy={busy} className={className} onClick={() => setOpen(true)} {...rest}>{children}</Btn>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent className="bg-white">
          <AlertDialogHeader><AlertDialogTitle>{title}</AlertDialogTitle><AlertDialogDescription asChild><div>{text}</div></AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel className="rounded-xl">Go back</AlertDialogCancel><AlertDialogAction className={buttonClass(variant === 'primary' ? 'primary' : 'danger')} onClick={onConfirm}>{confirm}</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export function CopyText({ value, label = 'Copy', block }: { value: string; label?: string; block?: boolean }) {
  const [done, setDone] = useState(false);
  return (
    <div className={cn('flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-3 pr-1.5', block && 'items-start')}>
      <code className={cn('min-w-0 flex-1 text-[12.5px] text-slate-800', block ? 'whitespace-pre-wrap break-all py-1.5' : 'truncate')}>{value}</code>
      <IconBtn label={done ? 'Copied' : label} onClick={() => navigator.clipboard.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }, () => toast.error('Copying is blocked. Select the text and copy it yourself.'))}>{done ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}</IconBtn>
    </div>
  );
}

export function TagsField({ label, value, onChange, suggestions = [], hint }: { label: string; value: string[]; onChange: (tags: string[]) => void; suggestions?: string[]; hint?: string }) {
  const id = useId();
  const [text, setText] = useState('');
  const add = (raw: string) => { const tags = raw.split(',').map((t) => t.trim()).filter(Boolean); if (tags.length) onChange([...new Set([...value, ...tags])]); setText(''); };
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-semibold text-slate-700">{label}</label>
      <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-2 py-1.5 focus-within:border-slate-900">
        {value.map((tag) => <span key={tag} className="inline-flex items-center gap-1 rounded-full bg-slate-100 py-0.5 pl-2.5 pr-1 text-[13px] text-slate-800">{tag}<button type="button" aria-label={`Remove ${tag}`} onClick={() => onChange(value.filter((t) => t !== tag))} className="grid h-5 w-5 place-items-center rounded-full text-slate-500 hover:bg-slate-200 hover:text-slate-900">×</button></span>)}
        <input id={id} list={`${id}-list`} value={text} onChange={(e) => { if (e.target.value.endsWith(',')) add(e.target.value); else setText(e.target.value); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(text); } if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1)); }} onBlur={() => add(text)} placeholder={value.length ? '' : 'Type and press Enter'} className="h-7 min-w-[8rem] flex-1 bg-transparent px-1 text-sm outline-none" />
        <datalist id={`${id}-list`}>{suggestions.filter((s) => !value.includes(s)).map((s) => <option key={s} value={s} />)}</datalist>
      </div>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

/** Buttons that behave like tabs or a filter; "pressed" is announced to screen readers. */
export function Segmented<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (value: T) => void; options: { value: T; label: ReactNode; title?: string }[] }) {
  return (
    <div role="group" aria-label={label} className="inline-flex flex-wrap rounded-xl bg-slate-100 p-1">
      {options.map((o) => <button key={o.value} type="button" title={o.title} aria-label={o.title} aria-pressed={value === o.value} onClick={() => onChange(o.value)} className={cn('inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-slate-900', value === o.value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900')}>{o.label}</button>)}
    </div>
  );
}
export const Panel = ({ title, children, actions, className }: { title?: string; children: ReactNode; actions?: ReactNode; className?: string }) => (
  <section className={cn('studio-card p-5 sm:p-6', className)}>
    {(title || actions) && <div className="mb-4 flex flex-wrap items-center justify-between gap-2">{title && <h2 className="font-studio text-lg font-semibold text-slate-900">{title}</h2>}{actions}</div>}
    {children}
  </section>
);
