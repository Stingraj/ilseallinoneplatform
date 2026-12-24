'use client';

import { useId } from 'react';
import { parsePrice } from '@/lib/app/format';
import { HIDDEN_STATUSES, STATUSES, type Status, type Work, type WorkFields } from '@/lib/app/types';
import { Cap, Field, STATUS, Toggle } from './ui';

/** What the form holds while somebody types: numbers are still text. */
export interface Draft { title: string; dimensions: string; medium: string; year: string; price: string; currency: string; status: Status; location: string; is_public: boolean; is_price_visible: boolean }

export const emptyDraft = (): Draft => ({ title: '', dimensions: '', medium: '', year: String(new Date().getFullYear()), price: '', currency: 'USD', status: 'Available', location: '', is_public: false, is_price_visible: false });
export const draftOf = (w: Work): Draft => ({ title: w.title, dimensions: w.dimensions ?? '', medium: w.medium ?? '', year: w.year ? String(w.year) : '', price: w.price === null ? '' : String(w.price), currency: w.currency || 'USD', status: w.status, location: w.location ?? '', is_public: w.is_public, is_price_visible: w.is_price_visible });

/** The fields as the studio stores them, or what is wrong with them. */
export function readDraft(d: Draft): { fields: WorkFields } | { problems: Partial<Record<keyof Draft, string>> } {
  const problems: Partial<Record<keyof Draft, string>> = {};
  const price = parsePrice(d.price);
  if (Number.isNaN(price)) problems.price = 'Write the price as a number, such as 1900.';
  const year = d.year.trim() ? Number(d.year) : null;
  if (year !== null && !(Number.isInteger(year) && year >= 1000 && year <= 2200)) problems.year = 'Write the year with four figures.';
  if (!/^[a-z]{3}$/i.test(d.currency.trim())) problems.currency = 'Three letters, such as USD.';
  if (Object.keys(problems).length) return { problems };
  const text = (value: string) => value.trim() || null;
  return { fields: { title: d.title.trim() || 'Untitled', dimensions: text(d.dimensions), medium: text(d.medium), location: text(d.location), year, price, currency: d.currency.trim().toUpperCase(), status: d.status, is_public: d.is_public, is_price_visible: d.is_price_visible } };
}

/** Only what somebody changed in the form, so that what was changed elsewhere meanwhile stays. */
export const changedFields = (began: Draft, now: Draft, fields: WorkFields) => Object.fromEntries(Object.entries(fields).filter(([key]) => began[key as keyof Draft] !== now[key as keyof Draft])) as Partial<WorkFields>;

export function StatusPicker({ value, onChange }: { value: Status; onChange: (status: Status) => void }) {
  const name = useId();
  return (
    <fieldset>
      <legend className="mb-1.5 text-[15px] font-medium">Status</legend>
      <div className="grid grid-cols-3 gap-2">
        {STATUSES.map((s) => (
          <label key={s} className="flex min-h-12 cursor-pointer items-center gap-2 rounded-lg border border-[#B9B4AC] px-2.5 text-[15px] has-[:checked]:border-2 has-[:checked]:border-ink has-[:checked]:font-medium has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink">
            <input type="radio" name={name} value={s} checked={value === s} onChange={() => onChange(s)} className="sr-only" />
            <Cap color={STATUS[s].color} className="h-4 w-4 shrink-0" />{STATUS[s].label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function WorkForm({ draft, set, problems, works, status = true }: { draft: Draft; set: (values: Partial<Draft>) => void; problems: Partial<Record<keyof Draft, string>>; works: Work[]; status?: boolean }) {
  const list = useId();
  /** What was written before, most used first, so that nobody has to type "Oil on linen" twice. */
  const used = (key: 'medium' | 'location') => {
    const counts = new Map<string, number>();
    for (const w of works) if (w[key]) counts.set(w[key]!, (counts.get(w[key]!) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([value]) => <option key={value} value={value} />);
  };
  const hidden = HIDDEN_STATUSES.includes(draft.status);
  return (
    <div className="space-y-5">
      <Field label="Title" value={draft.title} onChange={(e) => set({ title: e.target.value })} placeholder="Untitled" maxLength={300} autoCapitalize="sentences" />
      <div className="grid grid-cols-[1fr_6.5rem] gap-3">
        <Field label="Size" value={draft.dimensions} onChange={(e) => set({ dimensions: e.target.value })} placeholder="8 x 10 in" maxLength={200} />
        <Field label="Year" value={draft.year} onChange={(e) => set({ year: e.target.value })} inputMode="numeric" maxLength={4} error={problems.year} />
      </div>
      <Field label="Medium" value={draft.medium} onChange={(e) => set({ medium: e.target.value })} list={`${list}-medium`} placeholder="Oil on panel" maxLength={200} />
      <datalist id={`${list}-medium`}>{used('medium')}</datalist>
      <div className="grid grid-cols-[1fr_6.5rem] gap-3">
        <Field label="Price" value={draft.price} onChange={(e) => set({ price: e.target.value })} inputMode="decimal" maxLength={20} error={problems.price} />
        <Field label="Currency" value={draft.currency} onChange={(e) => set({ currency: e.target.value.toUpperCase() })} maxLength={3} autoCapitalize="characters" autoComplete="off" error={problems.currency} />
      </div>
      <Field label="Where is it?" value={draft.location} onChange={(e) => set({ location: e.target.value })} list={`${list}-location`} placeholder="Studio" maxLength={200} />
      <datalist id={`${list}-location`}>{used('location')}</datalist>
      {status && <StatusPicker value={draft.status} onChange={(s) => set({ status: s })} />}
      <div className="space-y-2">
        <Toggle label="Show on the website" hint={hidden ? `Not while its status is ${STATUS[draft.status].label.toLowerCase()}.` : undefined} checked={draft.is_public} onChange={(is_public) => set({ is_public })} />
        <Toggle label="Show the price there" hint={draft.is_price_visible ? undefined : 'Now only you see the price.'} checked={draft.is_price_visible} onChange={(is_price_visible) => set({ is_price_visible })} />
      </div>
    </div>
  );
}
