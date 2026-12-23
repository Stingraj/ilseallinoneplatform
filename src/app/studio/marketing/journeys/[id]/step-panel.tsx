'use client';

import { useState } from 'react';
import { PencilRuler } from 'lucide-react';
import { previewEmail, sendTest } from '@/app/actions/marketing';
import { AiWrite, SubjectField } from '@/components/marketing/ai-write';
import { DesignEditor } from '@/components/marketing/editor/design-editor';
import { MergeMenu } from '@/components/marketing/editor/rich-text';
import { useResources } from '@/components/marketing/resources';
import { RuleBuilder } from '@/components/marketing/rule-builder';
import { AreaField, Btn, CheckField, SelectField, TextField, useAct } from '@/components/marketing/ui';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { emptyDesign, STARTERS } from '@/lib/marketing/design';
import { flatten, STEP_INFO, TRIGGER_INFO } from '@/lib/marketing/engine/automation';
import type { Automation, Design, RuleGroup, Step, Trigger } from '@/lib/marketing/types';

const UNITS = ['minutes', 'hours', 'days', 'weeks'];
const Title = ({ name, hint }: { name: string; hint: string }) => <div className="mb-5"><h2 className="font-studio text-base font-semibold text-slate-900">{name}</h2><p className="mt-0.5 text-sm text-slate-600">{hint}</p></div>;
const any = (label: string, items: { id: string; name: string }[]) => [{ value: '', label }, ...items.map((i) => ({ value: i.id, label: i.name }))];

export function TriggerPanel({ trigger: t, onChange, journeyId }: { trigger: Trigger; onChange: (trigger: Trigger) => void; journeyId: string }) {
  const { lists, forms, segments, campaigns, tags, fields } = useResources();
  const dates = fields.filter((f) => f.type === 'date');
  const set = (next: Partial<Trigger>) => onChange({ ...t, ...next });
  const text = (key: 'contains' | 'event' | 'product' | 'tag', label: string, hint?: string, placeholder?: string) => <TextField label={label} hint={hint} placeholder={placeholder} value={t[key] ?? ''} list={key === 'tag' ? `tags-${journeyId}` : undefined} onChange={(e) => set({ [key]: e.target.value })} />;
  return (
    <div className="space-y-4">
      <Title name="What starts it" hint={TRIGGER_INFO[t.type]?.hint ?? ''} />
      <SelectField label="Starts when" value={t.type} onChange={(e) => onChange({ type: e.target.value, ...(e.target.value === 'inactive' ? { days: 90 } : ['birthday', 'date_field'].includes(e.target.value) ? { days: 0 } : {}) })} options={Object.entries(TRIGGER_INFO).map(([value, i]) => ({ value, label: i.name }))} />
      {t.type === 'form' && <SelectField label="Which form" value={t.form_id ?? ''} onChange={(e) => set({ form_id: e.target.value || undefined })} options={any('Any form', forms)} />}
      {t.type === 'tag' && <>{text('tag', 'Which tag', 'Leave empty for any tag.')}<datalist id={`tags-${journeyId}`}>{tags.map((x) => <option key={x} value={x} />)}</datalist></>}
      {t.type === 'list' && <SelectField label="Which list" value={t.list_id ?? ''} onChange={(e) => set({ list_id: e.target.value || undefined })} options={any('Any list', lists)} />}
      {t.type === 'segment' && <SelectField label="Which segment" value={t.segment_id ?? ''} onChange={(e) => set({ segment_id: e.target.value || undefined })} options={any('Choose…', segments)} hint="People who match already enter as well, once the journey is on." />}
      {(t.type === 'open' || t.type === 'click') && <SelectField label="Which campaign" value={t.campaign_id ?? ''} onChange={(e) => set({ campaign_id: e.target.value || undefined })} options={any('Any campaign', campaigns)} />}
      {(t.type === 'click' || t.type === 'page_view') && text('contains', 'The address contains', 'Leave empty for any address.', '/shop/')}
      {t.type === 'order' && text('product', 'The order includes', 'Part of a product name. Leave empty for any order.')}
      {t.type === 'custom' && text('event', 'Name of the event', 'As sent to POST /api/v1/events. Leave empty for any.', 'studio_visit_booked')}
      {t.type === 'date_field' && <SelectField label="Date field" value={t.field ?? ''} onChange={(e) => set({ field: e.target.value })} options={[{ value: '', label: dates.length ? 'Choose…' : 'Add a date field under Settings first' }, ...dates.map((f) => ({ value: f.key, label: f.label }))]} />}
      {(t.type === 'birthday' || t.type === 'date_field') && <TextField label="Days before" type="number" min={0} max={60} value={t.days ?? 0} onChange={(e) => set({ days: Number(e.target.value) })} hint="0 is on the day itself." />}
      {t.type === 'inactive' && <TextField label="Days without opening anything" type="number" min={7} max={730} value={t.days ?? 90} onChange={(e) => set({ days: Number(e.target.value) })} />}
    </div>
  );
}

export function RulesPanel({ reentry, exit, onChange }: { reentry: Automation['reentry']; exit: RuleGroup | null; onChange: (next: { reentry?: Automation['reentry']; exit_rules?: RuleGroup | null }) => void }) {
  return (
    <div className="space-y-5">
      <Title name="Rules for the whole journey" hint="Who may come back, and when people leave early." />
      <SelectField label="Can someone go through it again?" value={reentry} onChange={(e) => onChange({ reentry: e.target.value as Automation['reentry'] })} options={[{ value: 'once', label: 'No, only once' }, { value: 'after_exit', label: 'Yes, once they have finished' }, { value: 'always', label: 'Yes, every time it starts' }]} />
      <CheckField label="Leave early when a goal is met" hint="For example: stop the reminders when they have bought." checked={exit !== null} onChange={(on) => onChange({ exit_rules: on ? { match: 'any', rules: [{ field: 'activity', op: 'did', event: 'order', days: 7 }] } : null })} />
      {exit && <RuleBuilder simple value={exit} onChange={(exit_rules) => onChange({ exit_rules })} />}
    </div>
  );
}

const EVENTS = [{ value: 'open', label: 'They open an email' }, { value: 'click', label: 'They click a link' }, { value: 'order', label: 'They buy' }, { value: 'form', label: 'They fill in a form' }, { value: 'page_view', label: 'They visit a page' }, { value: 'custom', label: 'Your own event' }];
const OWN_FIELDS = [['first_name', 'First name'], ['last_name', 'Last name'], ['city', 'City'], ['country', 'Country'], ['language', 'Language'], ['notes', 'Notes']];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function StepPanel({ step, steps, journeyId, onChange }: { step: Step; steps: Step[]; journeyId: string; onChange: (config: Record<string, unknown>) => void }) {
  const { lists, tags, fields, journeys, connected } = useResources();
  const c = step.config;
  const info = STEP_INFO[step.type];
  const s = (key: string) => String(c[key] ?? '');
  const field = (key: string, label: string, more: Partial<Parameters<typeof TextField>[0]> = {}) => <TextField label={label} {...more} value={s(key)} onChange={(e) => onChange({ [key]: more.type === 'number' ? Number(e.target.value) : e.target.value })} />;
  const span = (label: string) => <div className="grid grid-cols-2 gap-2">{field('amount', label, { type: 'number', min: 1, max: 366 })}<SelectField label="Unit" value={s('unit') || 'days'} onChange={(e) => onChange({ unit: e.target.value })} options={UNITS} /></div>;
  const emails = flatten(steps).filter((x) => x.type === 'email' && x.id !== step.id);
  const missing = ({ sms: 'sms', whatsapp: 'whatsapp', push: 'push' } as Record<string, string>)[step.type];
  return (
    <div className="space-y-4">
      <Title name={info.name} hint={info.hint} />
      {step.type === 'email' && <EmailStep step={step} onChange={onChange} ai={connected.includes('ai')} />}
      {(step.type === 'sms' || step.type === 'push') && <>{step.type === 'push' && field('subject', 'Title', { maxLength: 80 })}<AreaField label="Message" value={s('body')} maxLength={1000} onChange={(e) => onChange({ body: e.target.value })} className="min-h-[130px]" /><MergeMenu onPick={(tag) => onChange({ body: `${s('body')}${tag}` })} />{field('link_url', 'Link', { type: 'url', placeholder: 'https://' })}</>}
      {step.type === 'whatsapp' && <>{field('template', 'Name of the approved template')}{field('language', 'Language code', { placeholder: 'en_US' })}<AreaField label="Values, one per line" hint="The first line fills {{1}}, the second {{2}}." value={s('body')} onChange={(e) => onChange({ body: e.target.value })} /></>}
      {missing && !connected.includes(missing) && <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">Nothing is sent until this channel is connected under Integrations.</p>}
      {step.type === 'wait' && span('For')}
      {step.type === 'wait_time' && <><TextField label="Time" type="time" value={`${s('hour').padStart(2, '0')}:${(s('minute') || '0').padStart(2, '0')}`} onChange={(e) => { const [hour, minute] = e.target.value.split(':').map(Number); if (Number.isFinite(hour)) onChange({ hour, minute: minute || 0 }); }} />
        <fieldset><legend className="mb-2 text-sm font-medium text-slate-800">Only on these days</legend><div className="flex flex-wrap gap-1">{DAYS.map((d, i) => { const on = (c.weekdays as number[] | undefined) ?? []; return <button key={d} type="button" aria-pressed={on.includes(i)} onClick={() => { const next = on.includes(i) ? on.filter((x) => x !== i) : [...on, i].sort(); onChange({ weekdays: next.length ? next : undefined }); }} className={`h-9 rounded-lg border px-2.5 text-xs font-semibold ${on.includes(i) ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-700'}`}>{d}</button>; })}</div><p className="mt-1.5 text-xs text-slate-500">None chosen means any day.</p></fieldset></>}
      {step.type === 'wait_until' && <>
        <SelectField label="Until" value={s('event')} onChange={(e) => onChange({ event: e.target.value, message_step: undefined, contains: undefined })} options={EVENTS} />
        {['open', 'click'].includes(s('event')) && <SelectField label="Which email" value={s('message_step')} onChange={(e) => onChange({ message_step: e.target.value || undefined })} options={any('Any email', emails.map((x) => ({ id: x.id, name: String(x.config.subject || 'No subject') })))} />}
        {['click', 'page_view', 'custom', 'form'].includes(s('event')) && field('contains', s('event') === 'custom' ? 'Name of the event' : s('event') === 'form' ? 'Name of the form contains' : 'The address contains', { hint: 'Leave empty for any.' })}
        {span('For at most')}
      </>}
      {step.type === 'condition' && <RuleBuilder simple value={(c.rules as RuleGroup | undefined) ?? { match: 'all', rules: [] }} onChange={(rules) => onChange({ rules })} />}
      {step.type === 'split' && field('percent', 'Percent on path A', { type: 'number', min: 1, max: 99 })}
      {(step.type === 'tag' || step.type === 'list') && <SelectField label="What to do" value={s('action') || 'add'} onChange={(e) => onChange({ action: e.target.value })} options={[{ value: 'add', label: 'Add' }, { value: 'remove', label: 'Remove' }]} />}
      {step.type === 'tag' && <>{field('tag', 'Tag', { list: `step-tags-${journeyId}`, maxLength: 60 })}<datalist id={`step-tags-${journeyId}`}>{tags.map((x) => <option key={x} value={x} />)}</datalist></>}
      {step.type === 'list' && <SelectField label="List" value={s('list_id')} onChange={(e) => onChange({ list_id: e.target.value })} options={any('Choose…', lists)} />}
      {step.type === 'field' && <><SelectField label="Field" value={s('field')} onChange={(e) => onChange({ field: e.target.value })} options={[{ value: '', label: 'Choose…' }, ...OWN_FIELDS.map(([value, label]) => ({ value, label })), ...fields.map((f) => ({ value: `field:${f.key}`, label: f.label }))]} />{field('value', 'New value', { hint: 'You can use personal details such as {{city}}.' })}</>}
      {step.type === 'score' && field('points', 'Points', { type: 'number', min: -1000, max: 1000, hint: 'A minus takes points away.' })}
      {step.type === 'notify' && <>{field('to', 'Email address', { type: 'email' })}<AreaField label="Message" value={s('message')} placeholder="{{name}} ({{email}}) reached this step." onChange={(e) => onChange({ message: e.target.value })} /></>}
      {step.type === 'webhook' && field('url', 'Web address', { type: 'url', placeholder: 'https://', hint: 'The contact and what started the journey are sent as JSON.' })}
      {step.type === 'journey' && <SelectField label="Journey" value={s('automation_id')} onChange={(e) => onChange({ automation_id: e.target.value })} options={any('Choose…', journeys.filter((j) => j.id !== journeyId))} hint="It must be switched on." />}
      {step.type === 'exit' && <p className="text-sm text-slate-600">People who reach this step leave the journey.</p>}
    </div>
  );
}

function EmailStep({ step, onChange, ai }: { step: Step; onChange: (config: Record<string, unknown>) => void; ai: boolean }) {
  const { brand } = useResources();
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState('');
  const { busy, run } = useAct();
  const c = step.config;
  const own = c.design as Partial<Design> | undefined;
  const design: Design = { ...emptyDesign(brand), ...own, theme: { ...emptyDesign(brand).theme, ...own?.theme }, blocks: own?.blocks ?? [] };
  const input = (d: Design) => ({ step: { ...step, config: { ...c, design: d } } });
  const words = () => `${String(c.subject ?? '')}\n${JSON.stringify(design.blocks.map((b) => [b.props.text, b.props.html])).replace(/<[^>]+>|[[\]",]|null/g, ' ')}`;
  return (
    <>
      <SubjectField value={String(c.subject ?? '')} placeholder="What is it about?" onChange={(subject) => onChange({ subject })} text={words} ai={ai} />
      <TextField label="Preview text" value={String(c.preheader ?? '')} maxLength={300} onChange={(e) => onChange({ preheader: e.target.value })} />
      <Btn className="w-full" onClick={() => setOpen(true)}><PencilRuler className="h-4 w-4" aria-hidden /> {design.blocks.length ? 'Change the email' : 'Design the email'}</Btn>
      <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); run(() => sendTest(to, 'email', input(design)), { done: (at) => `Test sent to ${at}.` }); }}><div className="min-w-0 flex-1"><TextField label="Send a test to" type="email" required value={to} onChange={(e) => setTo(e.target.value)} /></div><Btn type="submit" variant="secondary" busy={busy}>Send test</Btn></form>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex h-[96vh] max-h-none w-[97vw] max-w-none flex-col gap-3 overflow-y-auto bg-slate-50 p-4">
          <div className="flex flex-wrap items-center gap-3 pr-10"><DialogTitle className="font-studio text-lg">{String(c.subject || 'Email')}</DialogTitle><DialogDescription className="sr-only">Design of this email</DialogDescription>
            {!design.blocks.length && <SelectField hideLabel label="Start from" value="" onChange={(e) => { const made = STARTERS.find((x) => x.key === e.target.value); if (made) onChange({ design: { ...made.build(), theme: design.theme } }); }} options={[{ value: '', label: 'Start from a template…' }, ...STARTERS.filter((x) => x.kind === 'email').map((x) => ({ value: x.key, label: x.name }))]} />}
            <Btn className="ml-auto" onClick={() => setOpen(false)}>Done</Btn></div>
          <DesignEditor kind="email" design={design} onChange={(next) => onChange({ design: next })} preview={(d) => previewEmail(input(d))} previewKey={step.id} previewBar={<AiWrite ai={ai} onDone={(r) => onChange({ subject: r.subject, preheader: r.preheader, design: r.design })} />} />
        </DialogContent>
      </Dialog>
    </>
  );
}
