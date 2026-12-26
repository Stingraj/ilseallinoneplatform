'use client';

import { Field, Select } from '@/components/studio/field';
import { useAct } from '@/components/studio/use-act';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { LOCALES, dayIn, longDay } from '@/lib/studio/dates';
import { submitted } from '@/lib/studio/submit';
import { saveDatesAction, saveRemindersAction } from './actions';

export function DatesForm({ timezone, locale, zones, disabled }: { timezone: string; locale: string; zones: string[]; disabled: boolean }) {
  const { act, busy } = useAct();
  return (
    <form method="post" onSubmit={submitted((data) => act(() => saveDatesAction(data), 'Saved'))} className="grid gap-4 sm:grid-cols-2">
      <Field id="zone" label="Time zone"><Select id="zone" name="timezone" defaultValue={timezone}>{zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}</Select></Field>
      <Field id="locale" label="Dates look like"><Select id="locale" name="locale" defaultValue={locale}>{LOCALES.map((l) => <option key={l.value} value={l.value}>{longDay(dayIn(timezone), l.value)} ({l.name})</option>)}</Select></Field>
      <Button type="submit" disabled={busy || disabled} className="w-fit bg-slate-900 text-white">{busy ? 'Saving…' : 'Save'}</Button>
    </form>
  );
}

export function RemindersForm({ enabled, days, disabled }: { enabled: boolean; days: number[]; disabled: boolean }) {
  const { act, busy } = useAct();
  return (
    <form method="post" onSubmit={submitted((data) => act(() => saveRemindersAction(data), 'Saved'))} className="space-y-4">
      <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="enabled" defaultChecked={enabled} className="h-4 w-4" />Send reminders by themselves</label>
      <Field id="days" label="Days after the due date"><Input id="days" name="days" defaultValue={days.join(', ')} inputMode="text" className="max-w-xs" required /></Field>
      <Button type="submit" disabled={busy || disabled} className="bg-slate-900 text-white">{busy ? 'Saving…' : 'Save'}</Button>
    </form>
  );
}
