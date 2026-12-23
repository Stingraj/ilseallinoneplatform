'use client';

import { useEffect, useState } from 'react';
import { Users } from 'lucide-react';
import { countAudience } from '@/app/actions/marketing';
import type { Audience } from '@/lib/marketing/types';
import { useResources } from './resources';
import { compact } from './style';
import { CheckField, Segmented, TagsField } from './ui';

const toggle = (list: string[] | undefined, id: string, on: boolean) => (on ? [...(list ?? []), id] : (list ?? []).filter((x) => x !== id));

function Checks({ title, items, value, onChange, empty }: { title: string; items: { id: string; name: string }[]; value: string[] | undefined; onChange: (ids: string[]) => void; empty: string }) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-[13px] font-semibold text-slate-700">{title}</legend>
      {items.length ? <div className="max-h-52 space-y-2 overflow-y-auto pr-1">{items.map((x) => <CheckField key={x.id} label={x.name} checked={Boolean(value?.includes(x.id))} onChange={(on) => onChange(toggle(value, x.id, on))} />)}</div> : <p className="text-sm text-slate-500">{empty}</p>}
    </fieldset>
  );
}

const WHO = { email: 'subscribed to emails', sms: 'agreed to text messages', whatsapp: 'agreed to WhatsApp messages', push: 'allowed notifications' } as Record<string, string>;
/** Who gets it: any of the chosen groups, minus the excluded ones. The database counts, so the number is the real one. */
export function AudiencePicker({ value, channel, onChange, onCount }: { value: Audience; channel: string; onChange: (value: Audience) => void; onCount?: (n: number | null) => void }) {
  const { lists, segments, tags } = useResources();
  const [count, setCount] = useState<number | null>(null);
  const [error, setError] = useState('');
  const key = JSON.stringify([value, channel]);
  useEffect(() => {
    let on = true;
    const timer = setTimeout(async () => {
      const [audience, how] = JSON.parse(key) as [Audience, string];
      const r = await countAudience(audience, how).catch(() => ({ ok: false as const, error: 'The count is not available right now.' }));
      if (!on) return;
      setCount(r.ok ? r.data : null);
      setError(r.ok ? '' : r.error);
      onCount?.(r.ok ? r.data : null);
    }, 350);
    return () => { on = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the count follows the choice, not the callback
  }, [key]);
  return (
    <div className="space-y-5">
      <Segmented label="Audience" value={value.all ? 'all' : 'some'} onChange={(v) => onChange({ ...value, all: v === 'all' })} options={[{ value: 'all', label: 'Everyone' }, { value: 'some', label: 'Chosen groups' }]} />
      {!value.all && (
        <div className="grid gap-6 rounded-xl border border-slate-200 p-4 sm:grid-cols-2">
          <Checks title="Lists" items={lists} value={value.list_ids} onChange={(list_ids) => onChange({ ...value, list_ids })} empty="No lists yet." />
          <Checks title="Segments" items={segments} value={value.segment_ids} onChange={(segment_ids) => onChange({ ...value, segment_ids })} empty="No segments yet." />
          <div className="sm:col-span-2"><TagsField label="Tags" value={value.tags ?? []} suggestions={tags} onChange={(t) => onChange({ ...value, tags: t })} hint="Someone in any of the lists, segments or tags gets it once." /></div>
        </div>
      )}
      <details className="rounded-xl border border-slate-200 p-4" open={Boolean(value.exclude_segment_ids?.length || value.exclude_tags?.length)}>
        <summary className="cursor-pointer text-sm font-semibold text-slate-800">Leave people out</summary>
        <div className="mt-4 grid gap-6 sm:grid-cols-2"><Checks title="Not in these segments" items={segments} value={value.exclude_segment_ids} onChange={(ids) => onChange({ ...value, exclude_segment_ids: ids })} empty="No segments yet." /><TagsField label="Not with these tags" value={value.exclude_tags ?? []} suggestions={tags} onChange={(t) => onChange({ ...value, exclude_tags: t })} /></div>
      </details>
      <p aria-live="polite" className="flex items-center gap-2 text-sm text-slate-700"><Users className="h-4 w-4 text-slate-500" aria-hidden />{error || (count === null ? 'Counting…' : <span><strong className="text-slate-900">{compact(count)}</strong> {count === 1 ? 'person' : 'people'} {WHO[channel]}</span>)}</p>
    </div>
  );
}
