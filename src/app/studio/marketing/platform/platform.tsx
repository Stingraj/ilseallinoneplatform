'use client';

import { useState } from 'react';
import { CheckCircle2, CircleAlert, Play } from 'lucide-react';
import { grantCredits, runWorkerNow, savePlan, setPlan, setWorkspaceStatus } from '@/app/actions/marketing-admin';
import { compact, day, when } from '@/components/marketing/style';
import { Badge, Btn, ConfirmBtn, Panel, Segmented, SelectField, Status, TextField, useAct } from '@/components/marketing/ui';
import type { Plan } from '../billing/plans';

export interface Tenant { id: string; name: string; slug: string; status: string; suspended_reason: string | null; plan_id: string; is_studio: boolean; created_at: string; mk_members: { email: string | null; role: string }[]; contacts: number; emails: number }

export function Platform({ tenants, plans, beat, checks, log, timezone }: { tenants: Tenant[]; plans: Plan[]; beat: string | null; checks: { name: string; ok: boolean; text: string }[]; log: { id: number; actor_email: string | null; action: string; target: string | null; created_at: string; workspace: string }[]; timezone: string }) {
  const [tab, setTab] = useState<'workspaces' | 'plans' | 'health' | 'log'>('workspaces');
  const [q, setQ] = useState('');
  const [credits, setCredits] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const { busy, run } = useAct();
  const shown = tenants.filter((t) => `${t.name} ${t.mk_members.map((m) => m.email).join(' ')}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="space-y-5">
      <Segmented label="Part" value={tab} onChange={setTab} options={[{ value: 'workspaces', label: 'Workspaces' }, { value: 'plans', label: 'Plans' }, { value: 'health', label: 'Health' }, { value: 'log', label: 'Log' }]} />
      {tab === 'workspaces' && <>
        <div className="max-w-xs"><TextField hideLabel label="Search workspaces" placeholder="Name or email" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <ul className="studio-card divide-y divide-slate-100">{shown.map((t) => (
          <li key={t.id} className="flex flex-wrap items-end gap-4 p-4 text-sm">
            <div className="min-w-0 flex-1 basis-64"><p className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">{t.name}{t.is_studio && <Badge tone="blue">Studio</Badge>}{t.status !== 'active' && <Status value={t.status} />}</p><p className="truncate text-slate-600">{t.mk_members.find((m) => m.role === 'owner')?.email ?? 'No owner'}</p><p className="text-xs text-slate-500">{compact(t.contacts)} contacts, {compact(t.emails)} emails this month, since {day(t.created_at, timezone)}</p>{t.suspended_reason && t.status === 'suspended' && <p className="text-xs text-red-800">{t.suspended_reason}</p>}</div>
            {!t.is_studio && <>
              <div className="w-40"><SelectField label="Plan" value={t.plan_id} disabled={busy} onChange={(e) => run(() => setPlan(t.id, e.target.value), { done: 'Plan changed.' })} options={plans.filter((p) => p.id !== 'studio').map((p) => ({ value: p.id, label: p.name }))} /></div>
              <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); run(() => grantCredits(t.id, Number(credits[t.id])), { done: 'Credits added.', then: () => setCredits({ ...credits, [t.id]: '' }) }); }}><div className="w-28"><TextField label="Add credits" type="number" required value={credits[t.id] ?? ''} onChange={(e) => setCredits({ ...credits, [t.id]: e.target.value })} /></div><Btn type="submit" variant="secondary" busy={busy}>Add</Btn></form>
              {t.status === 'suspended' ? <Btn variant="secondary" busy={busy} onClick={() => run(() => setWorkspaceStatus(t.id, 'active'), { done: 'Open again.' })}>Reopen</Btn> : <ConfirmBtn variant="ghost" busy={busy} title={`Suspend “${t.name}”?`} text={<span className="block space-y-3"><span className="block">Sending stops at once. They can still look at everything and export their contacts.</span><TextField label="Reason they will see" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /></span>} confirm="Suspend" onConfirm={() => run(() => setWorkspaceStatus(t.id, 'suspended', reason), { done: 'Suspended.', then: () => setReason('') })}>Suspend</ConfirmBtn>}
            </>}
          </li>
        ))}{!shown.length && <li className="p-8 text-center text-sm text-slate-600">Nothing matches.</li>}</ul>
      </>}
      {tab === 'plans' && <div className="grid gap-4 lg:grid-cols-2">{plans.filter((p) => p.id !== 'studio').map((p) => <PlanForm key={p.id} plan={p} />)}</div>}
      {tab === 'health' && <Panel title="Health"><ul className="space-y-3 text-sm">
        <li className="flex flex-wrap items-center gap-3">{beat ? <CheckCircle2 className="h-5 w-5 text-emerald-700" aria-hidden /> : <CircleAlert className="h-5 w-5 text-amber-700" aria-hidden />}<span className="flex-1"><strong className="text-slate-900">Worker</strong> <span className="text-slate-600">{beat ? `last ran ${when(beat, timezone)}` : 'has never run'}</span></span><Btn small variant="secondary" busy={busy} onClick={() => run(runWorkerNow, { done: (text) => text })}><Play className="h-4 w-4" aria-hidden /> Run now</Btn></li>
        {checks.map((c) => <li key={c.name} className="flex items-start gap-3">{c.ok ? <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700" aria-label="Fine" /> : <CircleAlert className="h-5 w-5 shrink-0 text-amber-700" aria-label="Needs attention" />}<span><strong className="text-slate-900">{c.name}</strong> <span className="text-slate-600">{c.text}</span></span></li>)}
      </ul></Panel>}
      {tab === 'log' && <Panel title="Latest changes in all workspaces"><ul className="divide-y divide-slate-100 text-sm">{log.map((l) => <li key={l.id} className="flex flex-wrap justify-between gap-x-4 py-2"><span className="text-slate-900">{l.action}{l.target ? `: ${l.target}` : ''}</span><span className="text-slate-500">{l.workspace}, {l.actor_email ?? 'automatic'}, {when(l.created_at, timezone)}</span></li>)}</ul></Panel>}
    </div>
  );
}

function PlanForm({ plan }: { plan: Plan }) {
  const [v, setV] = useState({ price: String(plan.price_cents / 100), stripe: plan.stripe_price_id ?? '', contacts: plan.contact_limit?.toString() ?? '', emails: plan.monthly_emails?.toString() ?? '', members: plan.member_limit?.toString() ?? '' });
  const { busy, run } = useAct();
  const field = (key: keyof typeof v, label: string, hint?: string, type = 'number') => <TextField label={label} type={type} min={0} step={key === 'price' ? '0.01' : undefined} value={v[key]} onChange={(e) => setV({ ...v, [key]: e.target.value })} hint={hint} />;
  const n = (x: string) => (x === '' ? null : Number(x));
  return (
    <Panel title={plan.name}><form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); run(() => savePlan(plan.id, { price_cents: Math.round(Number(v.price) * 100), stripe_price_id: v.stripe.trim(), contact_limit: n(v.contacts), monthly_emails: n(v.emails), member_limit: n(v.members) }), { done: 'Plan saved.' }); }}>
      {field('price', `Price a month (${plan.currency})`, 'Shown here only. Stripe charges what its own price says, so keep both the same.')}{field('stripe', 'Stripe price ID', 'From your Stripe dashboard, starts with price_.', 'text')}{field('contacts', 'Contacts', 'Empty means unlimited.')}{field('emails', 'Emails a month', 'Empty means unlimited.')}{field('members', 'People in the team', 'Empty means unlimited.')}
      <div className="flex items-end"><Btn type="submit" busy={busy}>Save plan</Btn></div>
    </form></Panel>
  );
}
