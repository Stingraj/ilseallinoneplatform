'use client';

import Link from 'next/link';
import { useCallback, useEffect, useId, useState } from 'react';
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ArrowLeft, ChevronDown, ExternalLink, GripVertical, Plus, Trash2 } from 'lucide-react';
import { previewForm, saveRow } from '@/app/actions/marketing';
import { SaveState, useAutosave } from '@/components/marketing/autosave';
import { BarList, LineChart, Stat } from '@/components/marketing/charts';
import { useResources } from '@/components/marketing/resources';
import { buttonClass, compact, percent, when } from '@/components/marketing/style';
import { AreaField, Btn, CheckField, ColorField, CopyText, IconBtn, Panel, Segmented, SelectField, Status, TagsField, TextField, useAct } from '@/components/marketing/ui';
import { significance, type Counter } from '@/lib/marketing/reports';
import type { FieldType, FormContent, FormField, MkForm } from '@/lib/marketing/types';
import { cn } from '@/lib/utils';
import { slugify } from '@/lib/slug';

export interface Submission { id: string; data: Record<string, string | string[]>; created_at: string; contact_id: string | null }
type Draft = Pick<MkForm, 'name' | 'kind' | 'fields' | 'content' | 'settings' | 'variant'>;
const TYPES: [FieldType, string][] = [['text', 'Short answer'], ['textarea', 'Long answer'], ['email', 'Email'], ['phone', 'Phone'], ['number', 'Number'], ['date', 'Date'], ['select', 'Drop-down'], ['radio', 'One choice'], ['checkboxes', 'Several choices'], ['rating', 'Stars, 1 to 5'], ['nps', 'Score, 0 to 10'], ['hidden', 'Hidden value']];
const SAVED_TO = ['email', 'phone', 'first_name', 'last_name', 'city', 'country', 'birthday', 'language'];
const keyOf = (label: string, taken: string[]) => { const base = slugify(label).replace(/-/g, '_').replace(/^[^a-z]+|_+$/g, '').slice(0, 40) || 'question'; let key = base; for (let n = 2; taken.includes(key); n++) key = `${base}_${n}`; return key; };

export function FormEditor({ form, site, counter, days, answers }: { form: MkForm; site: string; counter: Counter | null; days: string[]; answers: Submission[] }) {
  const { canEdit, lists, tags } = useResources();
  const [d, setDraft] = useState<Draft>({ name: form.name, kind: form.kind, fields: form.fields, content: form.content, settings: form.settings, variant: form.variant });
  const set = (next: Partial<Draft>) => setDraft((now) => ({ ...now, ...next }));
  const save = useCallback((v: Draft) => saveRow('forms', form.id, v as unknown as Record<string, unknown>), [form.id]);
  const auto = useAutosave(d, save, canEdit);
  const [tab, setTab] = useState<'questions' | 'look' | 'after' | 'share' | 'answers'>('questions');
  const [side, setSide] = useState<'a' | 'b'>('a');
  const { busy, run } = useAct();
  const live = form.status === 'live';
  const c: FormContent = side === 'b' && d.variant ? { ...d.content, ...d.variant.content } : d.content;
  const setC = (next: Partial<FormContent>) => (side === 'b' && d.variant ? set({ variant: { ...d.variant, content: { ...d.variant.content, ...next } } }) : set({ content: { ...d.content, ...next } }));
  const s = d.settings;
  const setS = (next: Partial<MkForm['settings']>) => set({ settings: { ...s, ...next } });
  const url = `${site}/f/${form.slug}`;
  const popup = s.popup ?? {};
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/studio/marketing/forms" aria-label="Back to forms" className="grid h-10 w-10 place-items-center rounded-xl border border-slate-300 bg-white hover:bg-slate-50"><ArrowLeft className="h-4 w-4" aria-hidden /></Link>
        <input aria-label="Form name" value={d.name} disabled={!canEdit} maxLength={200} onChange={(e) => set({ name: e.target.value })} className="min-w-0 flex-1 rounded-lg bg-transparent px-1 font-studio text-2xl font-bold tracking-tight text-slate-900 outline-offset-4" />
        <Status value={form.status} />{canEdit && <SaveState state={auto.state} error={auto.error} retry={auto.flush} />}
        {live && <a href={url} target="_blank" rel="noreferrer" className={buttonClass('secondary')}><ExternalLink className="h-4 w-4" aria-hidden /> Open</a>}
        {canEdit && <Btn variant={live ? 'secondary' : 'primary'} busy={busy} onClick={async () => { if (await auto.flush()) run(() => saveRow('forms', form.id, { status: live ? 'draft' : 'live' }), { done: live ? 'The form is offline.' : 'The form is live.', then: () => { if (!live) setTab('share'); } }); }}>{live ? 'Take offline' : 'Go live'}</Btn>}
      </div>
      <Segmented label="Part" value={tab} onChange={setTab} options={[{ value: 'questions', label: 'Questions' }, { value: 'look', label: 'Words & look' }, { value: 'after', label: 'After sending' }, { value: 'share', label: 'Share' }, { value: 'answers', label: `Answers (${compact(counter?.conversions ?? answers.length)})` }]} />
      {tab === 'answers' ? <Answers form={form} fields={d.fields} answers={answers} counter={counter} days={days} /> : tab === 'share' ? <Share live={live} url={url} site={site} slug={form.slug} kind={d.kind} /> : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(320px,440px)]">
          <fieldset disabled={!canEdit} className="min-w-0 space-y-5 border-0 p-0">
            {tab === 'questions' && <Questions fields={d.fields} onChange={(fields) => set({ fields })} />}
            {tab === 'look' && <>
              <div className="flex flex-wrap items-center gap-3">{d.variant && <Segmented label="Version" value={side} onChange={setSide} options={[{ value: 'a', label: 'Version A' }, { value: 'b', label: 'Version B' }]} />}
                <Btn small variant="secondary" onClick={() => { if (d.variant) { set({ variant: null }); setSide('a'); } else { set({ variant: { content: { heading: d.content.heading }, split: 50 } }); setSide('b'); } }}>{d.variant ? 'End the test' : 'Test a second version'}</Btn>
                {d.variant && <label className="flex items-center gap-2 text-sm text-slate-700">Share that sees B <input type="range" min={5} max={95} step={5} value={d.variant.split} onChange={(e) => set({ variant: { ...d.variant!, split: Number(e.target.value) } })} className="accent-slate-900" /> {d.variant.split}%</label>}</div>
              <Panel title="Words"><div className="grid gap-4 sm:grid-cols-2"><TextField label="Heading" value={c.heading ?? ''} onChange={(e) => setC({ heading: e.target.value })} /><TextField label="Button" value={c.button ?? ''} onChange={(e) => setC({ button: e.target.value })} /><div className="sm:col-span-2"><AreaField label="Text" value={c.text ?? ''} onChange={(e) => setC({ text: e.target.value })} /></div>
                <div className="sm:col-span-2"><AreaField label="Permission for marketing emails" value={c.consent ?? ''} onChange={(e) => setC({ consent: e.target.value })} hint="Shown as a box to tick. Leave it empty when the form is not for marketing: people are then stored as contacts who only get replies." /></div>{d.fields.some((f) => f.type === 'phone') && <div className="sm:col-span-2"><AreaField label="Permission for text messages" value={c.smsConsent ?? ''} onChange={(e) => setC({ smsConsent: e.target.value })} /></div>}</div></Panel>
              <Panel title="Look"><div className="grid grid-cols-2 gap-4 sm:grid-cols-3"><ColorField label="Background" value={c.surface ?? '#ffffff'} onChange={(surface) => setC({ surface })} /><ColorField label="Text" value={c.color ?? '#1f2328'} onChange={(color) => setC({ color })} /><ColorField label="Button" value={c.accent ?? '#1f2328'} onChange={(accent) => setC({ accent })} /><ColorField label="Button text" value={c.accentText ?? '#ffffff'} onChange={(accentText) => setC({ accentText })} /><TextField label="Round corners" type="number" min={0} max={40} value={c.radius ?? 8} onChange={(e) => setC({ radius: Number(e.target.value) })} /></div></Panel>
            </>}
            {tab === 'after' && <>
              <Panel title="What people see"><div className="space-y-4"><AreaField label="Thank-you message" value={d.content.success ?? ''} onChange={(e) => set({ content: { ...d.content, success: e.target.value } })} /><TextField label="Or send them to a page" type="url" placeholder="https://" value={s.redirect_url ?? ''} onChange={(e) => setS({ redirect_url: e.target.value })} /></div></Panel>
              <Panel title="What happens to the contact"><div className="space-y-4"><SelectField label="Add to a list" value={s.list_id ?? ''} onChange={(e) => setS({ list_id: e.target.value })} options={[{ value: '', label: 'No list' }, ...lists.map((l) => ({ value: l.id, label: l.name }))]} /><TagsField label="Give these tags" value={s.tags ?? []} suggestions={tags} onChange={(t) => setS({ tags: t })} /><CheckField label="Ask them to confirm by email" hint="They count as subscribed after clicking a link. Required or recommended in several countries." checked={s.double_opt_in ?? false} onChange={(double_opt_in) => setS({ double_opt_in })} /></div></Panel>
              {d.kind === 'popup' && <Panel title="When the pop-up appears"><div className="grid gap-4 sm:grid-cols-2"><TextField label="After this many seconds" type="number" min={0} max={600} value={popup.after ?? 0} onChange={(e) => setS({ popup: { ...popup, after: Number(e.target.value) } })} /><TextField label="After scrolling this percent" type="number" min={0} max={100} value={popup.scroll ?? 0} onChange={(e) => setS({ popup: { ...popup, scroll: Number(e.target.value) } })} hint="0 is off." /><TextField label="Days before it shows again" type="number" min={0} max={3650} value={popup.every_days ?? 30} onChange={(e) => setS({ popup: { ...popup, every_days: Number(e.target.value) } })} /><div className="self-end"><CheckField label="Also when they are about to leave" checked={popup.exit ?? false} onChange={(exit) => setS({ popup: { ...popup, exit } })} /></div></div></Panel>}
            </>}
          </fieldset>
          <Preview fields={d.fields} content={c} slug={form.slug} kind={d.kind} />
        </div>
      )}
    </div>
  );
}

function Preview({ fields, content, slug, kind }: { fields: FormField[]; content: FormContent; slug: string; kind: MkForm['kind'] }) {
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState('');
  const key = JSON.stringify({ fields, content, slug, kind });
  useEffect(() => { let on = true; const timer = setTimeout(() => previewForm(JSON.parse(key)).then((r) => { if (!on) return; if (r.ok) { setHtml(r.data); setError(''); } else setError(r.error); }, () => on && setError('The preview is not available right now.')), 350); return () => { on = false; clearTimeout(timer); }; }, [key]);
  return <aside aria-label="Preview" className="lg:sticky lg:top-20 lg:self-start"><div className="studio-card overflow-hidden"><p className="border-b border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-600">Preview</p>{error ? <p className="p-6 text-sm text-amber-900">{error}</p> : html === null ? <div className="h-[520px] animate-pulse bg-slate-100" /> : <iframe title="Form preview" sandbox="" srcDoc={html} className="h-[600px] w-full border-0" />}</div></aside>;
}

function Questions({ fields, onChange }: { fields: FormField[]; onChange: (fields: FormField[]) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const id = useId();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const add = (type: FieldType) => { const label = TYPES.find(([t]) => t === type)![1]; const key = type === 'email' && !fields.some((f) => f.key === 'email') ? 'email' : keyOf(type === 'phone' ? 'phone' : label, fields.map((f) => f.key)); onChange([...fields, { key, label: type === 'email' ? 'Email' : label, type, ...(['select', 'radio', 'checkboxes'].includes(type) ? { options: ['First choice', 'Second choice'] } : {}) }]); setOpen(key); };
  return (
    <Panel title="Questions">
      <DndContext id={id} sensors={sensors} collisionDetection={closestCenter} onDragEnd={({ active, over }) => { if (over && active.id !== over.id) onChange(arrayMove(fields, fields.findIndex((f) => f.key === active.id), fields.findIndex((f) => f.key === over.id))); }}>
        <SortableContext items={fields.map((f) => f.key)} strategy={verticalListSortingStrategy}>
          <ul className="space-y-2">{fields.map((f, i) => <Question key={f.key} field={f} before={fields.slice(0, i).filter((x) => x.type !== 'hidden')} open={open === f.key} onToggle={() => setOpen(open === f.key ? null : f.key)} onChange={(next) => { onChange(fields.map((x) => (x.key === f.key ? next : x)).map((x) => (next.key !== f.key && x.showIf?.key === f.key ? { ...x, showIf: { ...x.showIf, key: next.key } } : x))); if (next.key !== f.key) setOpen(next.key); }} onDelete={() => onChange(fields.filter((x) => x.key !== f.key).map((x) => (x.showIf?.key === f.key ? { ...x, showIf: null } : x)))} taken={fields.filter((x) => x.key !== f.key).map((x) => x.key)} />)}</ul>
        </SortableContext>
      </DndContext>
      {!fields.some((f) => f.type === 'email') && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Without an email question, answers cannot be linked to a contact.</p>}
      <div className="mt-4 flex flex-wrap items-center gap-2"><Plus className="h-4 w-4 text-slate-500" aria-hidden />{TYPES.map(([t, label]) => <Btn key={t} small variant="secondary" onClick={() => add(t)}>{label}</Btn>)}</div>
    </Panel>
  );
}

function Question({ field: f, before, open, taken, onToggle, onChange, onDelete }: { field: FormField; before: FormField[]; open: boolean; taken: string[]; onToggle: () => void; onChange: (field: FormField) => void; onDelete: () => void }) {
  const { fields: own } = useResources();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: f.key });
  const choices = ['select', 'radio', 'checkboxes'].includes(f.type);
  const source = before.find((x) => x.key === f.showIf?.key);
  const targets = [...SAVED_TO, ...own.map((x) => x.key)].filter((k) => !taken.includes(k) || k === f.key);
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cn('rounded-xl border border-slate-200 bg-white', isDragging && 'relative z-10 shadow-lg')}>
      <div className="flex items-center gap-1 p-1.5">
        <button type="button" {...attributes} {...listeners} aria-label={`Move ${f.label}`} className="grid h-9 w-8 cursor-grab touch-none place-items-center rounded-lg text-slate-400 hover:text-slate-900"><GripVertical className="h-4 w-4" aria-hidden /></button>
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-3 py-1.5 text-left"><span className="truncate text-sm font-semibold text-slate-900">{f.label || 'No label'}</span><span className="shrink-0 text-xs text-slate-500">{TYPES.find(([t]) => t === f.type)?.[1]}{f.required && ', required'}{f.showIf && ', sometimes'}</span><ChevronDown className={cn('ml-auto h-4 w-4 shrink-0 text-slate-500 transition-transform', open && 'rotate-180')} aria-hidden /></button>
        <IconBtn label={`Delete ${f.label}`} onClick={onDelete}><Trash2 className="h-4 w-4" aria-hidden /></IconBtn>
      </div>
      {open && (
        <div className="grid gap-4 border-t border-slate-100 p-4 sm:grid-cols-2">
          <TextField label="Question" value={f.label} maxLength={200} onChange={(e) => onChange({ ...f, label: e.target.value })} />
          <SelectField label="Kind of answer" value={f.type} onChange={(e) => { const type = e.target.value as FieldType; onChange({ ...f, type, options: ['select', 'radio', 'checkboxes'].includes(type) ? f.options ?? ['First choice', 'Second choice'] : undefined }); }} options={TYPES.map(([value, label]) => ({ value, label }))} />
          <SelectField label="Saved as" value={targets.includes(f.key) ? f.key : ''} onChange={(e) => onChange({ ...f, key: e.target.value || keyOf(f.label, [...taken, ...SAVED_TO]) })} options={[{ value: '', label: 'Only with this form’s answers' }, ...targets.map((k) => ({ value: k, label: `Contact: ${own.find((x) => x.key === k)?.label ?? k.replace('_', ' ')}` }))]} />
          {f.type === 'hidden' ? <TextField label="Value" value={f.value ?? ''} onChange={(e) => onChange({ ...f, value: e.target.value })} /> : ['text', 'textarea', 'email', 'phone', 'number'].includes(f.type) && <TextField label="Example inside the field" value={f.placeholder ?? ''} onChange={(e) => onChange({ ...f, placeholder: e.target.value })} />}
          {choices && <div className="sm:col-span-2"><AreaField label="Choices, one per line" value={(f.options ?? []).join('\n')} onChange={(e) => onChange({ ...f, options: e.target.value.split('\n').slice(0, 50) })} onBlur={() => onChange({ ...f, options: [...new Set((f.options ?? []).map((o) => o.trim()).filter(Boolean))] })} /></div>}
          {f.type !== 'hidden' && <div className="sm:col-span-2"><CheckField label="An answer is required" checked={f.required ?? false} onChange={(required) => onChange({ ...f, required })} /></div>}
          {before.length > 0 && <div className="space-y-3 sm:col-span-2"><CheckField label="Only ask after a certain answer" checked={Boolean(f.showIf)} onChange={(on) => onChange({ ...f, showIf: on ? { key: before[before.length - 1].key, op: 'eq', value: before[before.length - 1].options?.[0] ?? '' } : null })} />
            {f.showIf && <div className="grid gap-2 sm:grid-cols-3"><SelectField label="If" value={f.showIf.key} onChange={(e) => onChange({ ...f, showIf: { ...f.showIf!, key: e.target.value, value: before.find((x) => x.key === e.target.value)?.options?.[0] ?? '' } })} options={before.map((x) => ({ value: x.key, label: x.label }))} /><SelectField label="Condition" value={f.showIf.op} onChange={(e) => onChange({ ...f, showIf: { ...f.showIf!, op: e.target.value as 'eq' } })} options={[{ value: 'eq', label: 'is' }, { value: 'neq', label: 'is not' }, { value: 'contains', label: 'contains' }]} />{source?.options?.length ? <SelectField label="Answer" value={f.showIf.value} onChange={(e) => onChange({ ...f, showIf: { ...f.showIf!, value: e.target.value } })} options={source.options} /> : <TextField label="Answer" value={f.showIf.value} onChange={(e) => onChange({ ...f, showIf: { ...f.showIf!, value: e.target.value } })} />}</div>}</div>}
        </div>
      )}
    </li>
  );
}

function Share({ live, url, site, slug, kind }: { live: boolean; url: string; site: string; slug: string; kind: MkForm['kind'] }) {
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      {!live && <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 lg:col-span-2">The form is not live yet, so these show nothing to visitors.</p>}
      <Panel title="A link"><p className="mb-3 text-sm text-slate-600">For a bio, a QR code or a message.</p><CopyText value={url} block /></Panel>
      <Panel title={kind === 'popup' ? 'A pop-up on your website' : 'On your website'}><p className="mb-3 text-sm text-slate-600">{kind === 'popup' ? 'Paste this once, before the end of the page. It appears by the rules under “After sending”.' : 'Paste this where the form should be.'}</p><CopyText value={`<script async src="${site}/marketing/embed.js" data-form="${slug}"></script>`} block /></Panel>
      <Panel title="On a landing page"><p className="text-sm text-slate-600">Add the “Form” block to any of your <Link href="/studio/marketing/pages" className="font-semibold text-slate-900 underline">landing pages</Link> and choose this form.</p></Panel>
      <Panel title="In WordPress"><p className="mb-3 text-sm text-slate-600">With the plugin from Developers, use this shortcode.</p><CopyText value={`[linnet_form id="${slug}"]`} block /></Panel>
    </div>
  );
}

function Answers({ form, fields, answers, counter, days }: { form: MkForm; fields: FormField[]; answers: Submission[]; counter: Counter | null; days: string[] }) {
  const { timezone } = useResources();
  const n = counter ?? { views: 0, conversions: 0, variants: {}, days: {} };
  const shown = fields.filter((f) => f.type !== 'hidden');
  const countable = shown.filter((f) => ['select', 'radio', 'checkboxes', 'rating', 'nps'].includes(f.type));
  const valuesOf = (key: string) => answers.flatMap((a) => { const v = a.data[key]; return Array.isArray(v) ? v : v ? [String(v)] : []; });
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-3"><Stat label="Seen" value={compact(n.views)} hint="Times the form was shown" /><Stat label="Sent" value={compact(n.conversions)} /><Stat label="Rate" value={percent(n.conversions, n.views)} /></div>
      {form.variant && <Panel title="The two versions"><table className="w-full text-sm"><thead className="text-left text-xs text-slate-600"><tr>{['Version', 'Seen', 'Sent', 'Rate'].map((h) => <th key={h} scope="col" className="py-2 font-semibold">{h}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{['a', 'b'].map((v) => { const x = n.variants[v] ?? { views: 0, conversions: 0 }; return <tr key={v}><td className="py-2 font-semibold uppercase">{v}</td><td>{x.views}</td><td>{x.conversions}</td><td>{percent(x.conversions, x.views)}</td></tr>; })}</tbody></table><p className="mt-3 text-xs text-slate-500">{significance(n.variants.a, n.variants.b)}</p></Panel>}
      <div className="studio-card p-5"><LineChart title="Last 30 days" labels={days} series={[{ name: 'Seen', values: days.map((x) => n.days[x]?.views ?? 0) }, { name: 'Sent', values: days.map((x) => n.days[x]?.conversions ?? 0) }]} /></div>
      {countable.length > 0 && <div className="grid gap-5 lg:grid-cols-2">{countable.map((f) => { const all = valuesOf(f.key); const names = f.type === 'rating' ? ['5', '4', '3', '2', '1'] : f.type === 'nps' ? ['Promoters (9–10)', 'Neutral (7–8)', 'Critics (0–6)'] : f.options ?? []; const count = (name: string) => (f.type === 'nps' ? all.filter((v) => (name[0] === 'P' ? +v >= 9 : name[0] === 'N' ? +v >= 7 && +v < 9 : +v < 7)).length : all.filter((v) => v === name).length); const score = f.type === 'nps' && all.length ? Math.round(((count('P') - count('C')) / all.length) * 100) : null; return <div key={f.key} className="studio-card p-5"><BarList title={f.label} unit="answers" rows={names.map((name) => ({ name, value: count(name), note: all.length ? percent(count(name), all.length) : undefined }))} />{score !== null && <p className="mt-3 text-sm text-slate-700">Net promoter score: <strong>{score}</strong></p>}{f.type === 'rating' && all.length > 0 && <p className="mt-3 text-sm text-slate-700">Average: <strong>{(all.reduce((x, v) => x + Number(v), 0) / all.length).toFixed(1)}</strong></p>}</div>; })}</div>}
      <Panel title={answers.length === 500 ? 'The latest 500 answers' : 'All answers'} actions={answers.length > 0 && <a href={`/studio/marketing/export?what=answers&id=${form.id}`} className={buttonClass('secondary', true)}>Download CSV</a>}>
        {!answers.length ? <p className="text-sm text-slate-500">No answers yet.</p> : <div className="max-h-[520px] overflow-auto"><table className="w-full min-w-[640px] text-sm"><thead className="sticky top-0 bg-white text-left text-xs text-slate-600"><tr><th scope="col" className="py-2 pr-4 font-semibold">Date</th>{shown.map((f) => <th key={f.key} scope="col" className="py-2 pr-4 font-semibold">{f.label}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{answers.map((a) => <tr key={a.id} className="align-top"><td className="whitespace-nowrap py-2 pr-4 text-slate-600">{a.contact_id ? <Link href={`/studio/marketing/audience/${a.contact_id}`} className="font-medium text-slate-900 underline">{when(a.created_at, timezone)}</Link> : when(a.created_at, timezone)}</td>{shown.map((f) => <td key={f.key} className="max-w-[18rem] break-words py-2 pr-4 text-slate-800">{[a.data[f.key] ?? ''].flat().join(', ')}</td>)}</tr>)}</tbody></table></div>}
      </Panel>
    </div>
  );
}
