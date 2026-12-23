'use client';

import { Plus, Trash2 } from 'lucide-react';
import type { Rule, RuleGroup } from '@/lib/marketing/types';
import { useResources, type Resources } from './resources';
import { Btn, IconBtn, SelectField, TextField } from './ui';

type Kind = 'text' | 'number' | 'date' | 'tag' | 'list' | 'segment' | 'activity' | 'purchased' | 'choice';
interface FieldInfo { value: string; label: string; group: string; kind: Kind; choices?: { value: string; label: string }[] }
const c = (...values: string[]) => values.map((v) => ({ value: v, label: v.charAt(0).toUpperCase() + v.slice(1).replace(/_/g, ' ') }));
const FIELDS: FieldInfo[] = [
  { value: 'tag', label: 'Tag', group: 'Groups', kind: 'tag' }, { value: 'list', label: 'List', group: 'Groups', kind: 'list' }, { value: 'segment', label: 'Another segment', group: 'Groups', kind: 'segment' },
  { value: 'activity', label: 'Activity', group: 'Behaviour', kind: 'activity' }, { value: 'purchased', label: 'Bought', group: 'Behaviour', kind: 'purchased' }, { value: 'engagement', label: 'Engagement (1 to 5)', group: 'Behaviour', kind: 'number' }, { value: 'score', label: 'Lead score', group: 'Behaviour', kind: 'number' },
  { value: 'last_open_at', label: 'Last opened', group: 'Behaviour', kind: 'date' }, { value: 'last_click_at', label: 'Last clicked', group: 'Behaviour', kind: 'date' },
  { value: 'total_spent', label: 'Total spent', group: 'Value', kind: 'number' }, { value: 'orders_count', label: 'Number of orders', group: 'Value', kind: 'number' }, { value: 'last_order_at', label: 'Last order', group: 'Value', kind: 'date' },
  { value: 'lifecycle', label: 'Lifecycle stage', group: 'Predictions', kind: 'choice', choices: c('lead', 'engaged', 'customer', 'repeat', 'vip', 'at_risk', 'lost') }, { value: 'purchase_likelihood', label: 'Likely to buy', group: 'Predictions', kind: 'choice', choices: c('high', 'medium', 'low') },
  { value: 'churn_risk', label: 'Risk of losing them', group: 'Predictions', kind: 'choice', choices: c('high', 'medium', 'low') }, { value: 'predicted_value', label: 'Predicted value', group: 'Predictions', kind: 'number' },
  { value: 'email', label: 'Email', group: 'Profile', kind: 'text' }, { value: 'first_name', label: 'First name', group: 'Profile', kind: 'text' }, { value: 'last_name', label: 'Last name', group: 'Profile', kind: 'text' }, { value: 'phone', label: 'Phone', group: 'Profile', kind: 'text' },
  { value: 'language', label: 'Language', group: 'Profile', kind: 'text' }, { value: 'country', label: 'Country (two letters)', group: 'Profile', kind: 'text' }, { value: 'city', label: 'City', group: 'Profile', kind: 'text' }, { value: 'birthday', label: 'Birthday', group: 'Profile', kind: 'date' }, { value: 'source', label: 'Came from', group: 'Profile', kind: 'text' },
  { value: 'created_at', label: 'Added on', group: 'Profile', kind: 'date' }, { value: 'status', label: 'Email status', group: 'Profile', kind: 'choice', choices: [{ value: 'subscribed', label: 'Subscribed' }, { value: 'pending', label: 'Pending' }, { value: 'unsubscribed', label: 'Unsubscribed' }, { value: 'cleaned', label: 'Bounced' }, { value: 'transactional', label: 'Receipts only' }] },
  { value: 'sms_status', label: 'Text message status', group: 'Profile', kind: 'choice', choices: c('none', 'subscribed', 'unsubscribed') }, { value: 'whatsapp_status', label: 'WhatsApp status', group: 'Profile', kind: 'choice', choices: c('none', 'subscribed', 'unsubscribed') },
];
const OPS: Record<string, { value: string; label: string }[]> = {
  text: [['eq', 'is'], ['neq', 'is not'], ['contains', 'contains'], ['not_contains', 'does not contain'], ['starts_with', 'starts with'], ['ends_with', 'ends with'], ['is_set', 'is filled in'], ['is_not_set', 'is empty']].map(([value, label]) => ({ value, label })),
  choice: [['eq', 'is'], ['neq', 'is not']].map(([value, label]) => ({ value, label })),
  number: [['gte', 'is at least'], ['lte', 'is at most'], ['gt', 'is more than'], ['lt', 'is less than'], ['eq', 'is exactly'], ['is_set', 'is known'], ['is_not_set', 'is not known']].map(([value, label]) => ({ value, label })),
  date: [['in_last_days', 'in the last … days'], ['not_in_last_days', 'not in the last … days'], ['in_next_days', 'in the next … days'], ['before', 'before'], ['after', 'after'], ['anniversary', 'has its day today'], ['is_set', 'is known'], ['is_not_set', 'is not known']].map(([value, label]) => ({ value, label })),
  has: [['has', 'is in'], ['has_not', 'is not in']].map(([value, label]) => ({ value, label })),
};
export const ACTIVITIES = [{ value: 'open', label: 'opened an email' }, { value: 'click', label: 'clicked a link' }, { value: 'page_view', label: 'visited a page' }, { value: 'form', label: 'sent a form' }, { value: 'order', label: 'ordered' }, { value: 'cart_abandoned', label: 'left a basket' }];

const infoOf = (field: string, r: Resources): FieldInfo => FIELDS.find((f) => f.value === field) ?? (() => { const custom = r.fields.find((f) => `field:${f.key}` === field); return { value: field, label: custom?.label ?? field, group: 'Your fields', kind: custom?.type === 'number' ? 'number' : custom?.type === 'date' ? 'date' : 'text' }; })();
export function startRule(field: string, r: Resources): Rule {
  const { kind, choices } = infoOf(field, r);
  if (kind === 'tag') return { field, op: 'has', value: r.tags[0] ?? '' };
  if (kind === 'list' || kind === 'segment') return { field, op: 'has', value: (kind === 'list' ? r.lists : r.segments)[0]?.id ?? '' };
  if (kind === 'activity') return { field, op: 'did', event: 'open', days: 30 };
  if (kind === 'purchased') return { field, op: 'has', value: '' };
  if (kind === 'choice') return { field, op: 'eq', value: choices![0].value };
  if (kind === 'number') return { field, op: 'gte', value: 1 };
  if (kind === 'date') return { field, op: 'in_last_days', value: 30 };
  return { field, op: 'eq', value: '' };
}

/** Rules that need the whole database cannot be checked while one email is written, so blocks do not offer them. */
const DATABASE_ONLY = ['list', 'segment', 'activity', 'purchased'];

function RuleRow({ rule, simple, onChange, onRemove }: { rule: Rule; simple?: boolean; onChange: (rule: Rule) => void; onRemove: () => void }) {
  const r = useResources();
  const info = infoOf(rule.field, r);
  const options = [...FIELDS.filter((f) => !simple || !DATABASE_ONLY.includes(f.value)), ...r.fields.map((f) => infoOf(`field:${f.key}`, r))];
  const groups = [...new Set(options.map((o) => o.group))];
  const op = (key: string) => <div className="w-44"><SelectField hideLabel label="Comparison" value={rule.op} onChange={(e) => onChange({ ...rule, op: e.target.value })} options={OPS[key]} /></div>;
  const bare = ['is_set', 'is_not_set', 'anniversary'].includes(rule.op);
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-2.5">
      <select aria-label="What to look at" value={rule.field} onChange={(e) => onChange(startRule(e.target.value, r))} className="h-10 w-52 rounded-xl border border-slate-300 bg-white px-3 pr-8 text-sm font-medium">
        {groups.map((g) => <optgroup key={g} label={g}>{options.filter((o) => o.group === g).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</optgroup>)}
      </select>
      {(info.kind === 'tag' || info.kind === 'list' || info.kind === 'segment') && <>{op('has')}<div className="min-w-[10rem] flex-1">{(() => {
        const choices = info.kind === 'tag' ? r.tags.map((t) => ({ value: t, label: t })) : (info.kind === 'list' ? r.lists : r.segments).map((x) => ({ value: x.id, label: x.name }));
        return <SelectField hideLabel label="Which one" value={String(rule.value ?? '')} onChange={(e) => onChange({ ...rule, value: e.target.value })} options={choices.length ? (choices.some((x) => x.value === rule.value) ? choices : [{ value: String(rule.value ?? ''), label: 'Choose…' }, ...choices]) : [{ value: '', label: `No ${info.kind}s yet` }]} />;
      })()}</div></>}
      {info.kind === 'activity' && (
        <>
          <div className="w-28"><SelectField hideLabel label="Did or did not" value={rule.op} onChange={(e) => onChange({ ...rule, op: e.target.value })} options={[{ value: 'did', label: 'has' }, { value: 'did_not', label: 'has not' }]} /></div>
          <div className="w-48"><SelectField hideLabel label="Activity" value={rule.event ?? 'open'} onChange={(e) => onChange({ ...rule, event: e.target.value, campaign_id: undefined, contains: undefined })} options={ACTIVITIES} /></div>
          {['open', 'click'].includes(rule.event ?? '') && <div className="w-48"><SelectField hideLabel label="Campaign" value={rule.campaign_id ?? ''} onChange={(e) => onChange({ ...rule, campaign_id: e.target.value || undefined })} options={[{ value: '', label: 'in any campaign' }, ...r.campaigns.filter((x) => x.status !== 'draft').map((x) => ({ value: x.id, label: x.name }))]} /></div>}
          {['page_view', 'click'].includes(rule.event ?? '') && <div className="w-44"><TextField hideLabel label="Address contains" placeholder="address contains" value={rule.contains ?? ''} onChange={(e) => onChange({ ...rule, contains: e.target.value || undefined })} /></div>}
          <span className="flex items-center gap-2 text-sm text-slate-600">in the last <span className="w-20"><TextField hideLabel label="Days" type="number" min={1} max={3650} value={rule.days ?? ''} onChange={(e) => onChange({ ...rule, days: e.target.value ? Number(e.target.value) : undefined })} /></span> days</span>
          {rule.op === 'did' && <span className="flex items-center gap-2 text-sm text-slate-600">at least <span className="w-16"><TextField hideLabel label="Times" type="number" min={1} value={rule.times ?? 1} onChange={(e) => onChange({ ...rule, times: Number(e.target.value) || 1 })} /></span> times</span>}
        </>
      )}
      {info.kind === 'purchased' && <><div className="w-36"><SelectField hideLabel label="Bought or not" value={rule.op} onChange={(e) => onChange({ ...rule, op: e.target.value })} options={[{ value: 'has', label: 'something like' }, { value: 'has_not', label: 'nothing like' }]} /></div><div className="min-w-[10rem] flex-1"><TextField hideLabel label="Product or category" placeholder="Product name or category" value={String(rule.value ?? '')} onChange={(e) => onChange({ ...rule, value: e.target.value })} /></div></>}
      {(info.kind === 'text' || info.kind === 'number' || info.kind === 'date' || info.kind === 'choice') && (
        <>
          {op(info.kind)}
          {!bare && <div className="min-w-[8rem] flex-1">{info.kind === 'choice' ? <SelectField hideLabel label="Value" value={String(rule.value ?? '')} onChange={(e) => onChange({ ...rule, value: e.target.value })} options={info.choices!} /> : <TextField hideLabel label="Value" type={info.kind === 'number' || /_days$/.test(rule.op) ? 'number' : info.kind === 'date' ? 'date' : 'text'} value={String(rule.value ?? '')} onChange={(e) => onChange({ ...rule, value: e.target.type === 'number' && e.target.value !== '' ? Number(e.target.value) : e.target.value })} />}</div>}
        </>
      )}
      <IconBtn label="Remove this rule" className="ml-auto" onClick={onRemove}><Trash2 className="h-4 w-4" aria-hidden /></IconBtn>
    </div>
  );
}

export function RuleBuilder({ value, onChange, simple, depth = 0 }: { value: RuleGroup; onChange: (value: RuleGroup) => void; simple?: boolean; depth?: number }) {
  const r = useResources();
  const set = (i: number, next: Rule | RuleGroup | null) => onChange({ ...value, rules: next ? value.rules.map((x, j) => (j === i ? next : x)) : value.rules.filter((_, j) => j !== i) });
  return (
    <div className={depth ? 'rounded-xl border border-slate-300 bg-slate-50 p-3' : ''}>
      <div className="mb-3 flex items-center gap-2 text-sm text-slate-700">People who match
        <select aria-label="How rules combine" value={value.match ?? 'all'} onChange={(e) => onChange({ ...value, match: e.target.value as 'all' | 'any' })} className="h-9 rounded-lg border border-slate-300 bg-white px-2 pr-7 text-sm font-semibold"><option value="all">all</option><option value="any">any</option></select> of these:
      </div>
      <div className="space-y-2">
        {value.rules.map((x, i) => ('rules' in x ? <div key={i} className="relative"><RuleBuilder value={x} simple={simple} depth={depth + 1} onChange={(g) => set(i, g)} /><div className="absolute right-2 top-2"><IconBtn label="Remove this group" onClick={() => set(i, null)}><Trash2 className="h-4 w-4" aria-hidden /></IconBtn></div></div> : <RuleRow key={i} rule={x} simple={simple} onChange={(n) => set(i, n)} onRemove={() => set(i, null)} />))}
        {!value.rules.length && <p className="rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-500">No rules yet, so this matches everyone.</p>}
      </div>
      <div className="mt-3 flex gap-2">
        <Btn variant="secondary" small onClick={() => onChange({ ...value, rules: [...value.rules, startRule('tag', r)] })}><Plus className="h-4 w-4" aria-hidden /> Add rule</Btn>
        {depth < 2 && <Btn variant="ghost" small onClick={() => onChange({ ...value, rules: [...value.rules, { match: 'any', rules: [startRule('tag', r)] }] })}>Add group</Btn>}
      </div>
    </div>
  );
}
