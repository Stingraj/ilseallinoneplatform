import { PageHeader } from '@/components/studio/page-header';
import { SetupNotice } from '@/components/studio/setup-notice';
import { Meter } from '@/components/marketing/charts';
import { compact, day } from '@/components/marketing/style';
import { Panel, Status } from '@/components/marketing/ui';
import { atLeast, requireMarketing } from '@/lib/marketing/context';
import { CREDIT_PACKS, stripeReady } from '@/lib/marketing/providers/stripe';
import { allowanceOf } from '@/lib/marketing/resources';
import { Plans, type Plan } from './plans';

const NAMES: Record<string, string> = { email: 'Emails', sms: 'Text messages', whatsapp: 'WhatsApp messages', push: 'Notifications', ai: 'AI requests' };

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ paid?: string }> }) {
  const m = await requireMarketing();
  const { client, workspace: w } = m;
  const month = new Date().toISOString().slice(0, 8) + '01';
  const [allowance, plans, sub, usage, credits, { paid }] = await Promise.all([
    allowanceOf(m), client.from('mk_plans').select('*').eq('is_public', true).order('sort_order'), client.from('mk_subscriptions').select('status, stripe_customer_id, current_period_end, cancel_at_period_end').eq('workspace_id', w.id).maybeSingle(),
    client.from('mk_usage').select('metric, amount').eq('workspace_id', w.id).eq('month', month), client.from('mk_credits').select('id, amount, reason, created_at').eq('workspace_id', w.id).order('id', { ascending: false }).limit(12), searchParams,
  ]);
  return (
    <div className="space-y-6">
      <PageHeader title="Plan & billing" description={w.is_studio ? 'The studio’s own workspace has no limits and no bill.' : 'What you use, what you pay, and what is left this month.'} />
      {paid && <p role="status" className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-950">Thank you. Your payment is being processed and shows here within a minute.</p>}
      {allowance ? (
        <div className="grid gap-5 lg:grid-cols-2">
          <Panel title={`${allowance.plan_name} plan`} actions={sub.data && sub.data.status !== 'none' ? <Status value={sub.data.status} /> : undefined}>
            <div className="space-y-4"><Meter label="Contacts" used={allowance.contacts} limit={allowance.contact_limit} /><Meter label="Emails this month" used={allowance.emails_used} limit={allowance.monthly_emails} /><Meter label="Team members" used={allowance.members} limit={allowance.member_limit} />{sub.data?.current_period_end && <p className="text-sm text-slate-600">{sub.data.cancel_at_period_end ? 'Ends' : 'Renews'} on {day(sub.data.current_period_end, w.timezone)}.</p>}</div>
          </Panel>
          <Panel title="This month"><dl className="space-y-2 text-sm">{(usage.data ?? []).length ? (usage.data ?? []).map((u) => <div key={u.metric} className="flex justify-between gap-4"><dt className="text-slate-600">{NAMES[u.metric] ?? u.metric}</dt><dd className="font-semibold tabular-nums">{compact(Number(u.amount))}</dd></div>) : <p className="text-slate-600">Nothing sent yet.</p>}<div className="flex justify-between gap-4 border-t border-slate-200 pt-2"><dt className="text-slate-600">Extra sending credits left</dt><dd className="font-semibold tabular-nums">{compact(allowance.credits)}</dd></div></dl></Panel>
        </div>
      ) : <SetupNotice title="Usage cannot be shown yet">Add <code>SUPABASE_SERVICE_ROLE_KEY</code> to the project’s environment variables.</SetupNotice>}
      {!w.is_studio && !stripeReady() && <SetupNotice title="Payments are not switched on">Plans and credits can be bought as soon as the platform’s owner adds a Stripe key. The steps are in DEPLOYMENT.md.</SetupNotice>}
      {!w.is_studio && <Plans plans={(plans.data ?? []) as Plan[]} current={w.plan_id} packs={[...CREDIT_PACKS]} paying={['active', 'trialing', 'past_due'].includes(sub.data?.status ?? '')} customer={Boolean(sub.data?.stripe_customer_id)} ready={stripeReady()} owner={atLeast(m.role, 'owner')} />}
      {(credits.data ?? []).length > 0 && <Panel title="Credits"><ul className="divide-y divide-slate-100 text-sm">{(credits.data ?? []).map((c) => <li key={c.id} className="flex justify-between gap-4 py-2"><span className="text-slate-600">{day(c.created_at, w.timezone)}, {c.reason}</span><span className="font-semibold tabular-nums">{c.amount > 0 ? '+' : ''}{compact(c.amount)}</span></li>)}</ul></Panel>}
    </div>
  );
}
