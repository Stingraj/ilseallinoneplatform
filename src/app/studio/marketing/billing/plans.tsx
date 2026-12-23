'use client';

import { Check, Minus } from 'lucide-react';
import { openBillingPortal, startCheckout } from '@/app/actions/marketing-admin';
import { cash, compact } from '@/components/marketing/style';
import { Badge, Btn, Panel, useAct } from '@/components/marketing/ui';

export interface Plan { id: string; name: string; description: string | null; price_cents: number; currency: string; contact_limit: number | null; monthly_emails: number | null; member_limit: number | null; features: Record<string, boolean>; stripe_price_id: string | null }
export const FEATURES: Record<string, string> = { automations: 'Journeys', ab: 'A/B tests', ai: 'AI assistant', api: 'API, webhooks and apps', white_label: 'Your own branding' };
const limit = (n: number | null, one: string, many: string) => (n === null ? `Unlimited ${many}` : `${compact(n)} ${n === 1 ? one : many}`);

export function Plans({ plans, current, packs, paying, customer, ready, owner }: { plans: Plan[]; current: string; packs: { id: string; credits: number; cents: number }[]; paying: boolean; customer: boolean; ready: boolean; owner: boolean }) {
  const { busy, run } = useAct();
  const leave = (url: string) => { window.location.href = url; };
  const may = ready && owner;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3"><h2 className="font-studio text-lg font-semibold text-slate-900">Plans</h2>{customer && may && <Btn small variant="secondary" busy={busy} onClick={() => run(openBillingPortal, { then: leave })}>Bills and payment details</Btn>}{!owner && <p className="text-sm text-slate-600">Only the owner of this workspace can change the plan.</p>}</div>
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{plans.map((p) => (
        <li key={p.id} className={`studio-card flex flex-col p-5 ${p.id === current ? 'ring-2 ring-slate-900' : ''}`}>
          <h3 className="flex items-center gap-2 font-studio text-lg font-semibold text-slate-900">{p.name}{p.id === current && <Badge tone="blue">Yours</Badge>}</h3><p className="mt-1 text-sm text-slate-600">{p.description}</p>
          <p className="mt-4 text-2xl font-semibold text-slate-900">{p.price_cents ? <>{cash(p.price_cents / 100, p.currency)}<span className="text-sm font-normal text-slate-600"> a month</span></> : 'Free'}</p>
          <ul className="mt-4 flex-1 space-y-1.5 text-sm text-slate-700"><li>{limit(p.contact_limit, 'contact', 'contacts')}</li><li>{limit(p.monthly_emails, 'email a month', 'emails a month')}</li><li>{limit(p.member_limit, 'person', 'people')}</li>{Object.entries(FEATURES).map(([key, name]) => <li key={key} className={`flex items-center gap-2 ${p.features[key] ? '' : 'text-slate-500'}`}>{p.features[key] ? <Check className="h-4 w-4 text-emerald-700" aria-label="Included:" /> : <Minus className="h-4 w-4" aria-label="Not included:" />}{name}</li>)}</ul>
          {p.id !== current && p.price_cents > 0 && may && (p.stripe_price_id || paying ? <Btn className="mt-5" busy={busy} onClick={() => run(() => startCheckout({ plan: p.id }), { then: leave })}>{paying ? 'Change plan' : 'Choose'}</Btn> : <p className="mt-5 text-sm text-slate-500">Not on sale yet</p>)}
        </li>
      ))}</ul>
      <Panel title="Extra emails"><p className="mb-4 text-sm text-slate-600">Credits are used after the emails of your plan, and stay until you need them.</p><ul className="flex flex-wrap gap-3">{packs.map((c) => <li key={c.id} className="flex items-center gap-4 rounded-xl border border-slate-200 p-4 text-sm"><span><strong className="block text-slate-900">{c.credits.toLocaleString('en-GB')} emails</strong><span className="text-slate-600">{cash(c.cents / 100, 'USD')}</span></span>{may && <Btn small variant="secondary" busy={busy} onClick={() => run(() => startCheckout({ credits: c.id }), { then: leave })}>Buy</Btn>}</li>)}</ul></Panel>
    </div>
  );
}
