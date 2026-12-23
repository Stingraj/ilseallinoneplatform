import type { Metadata } from 'next';
import Link from 'next/link';
import { Door } from '@/components/marketing/door';
import { cash, compact } from '@/components/marketing/style';
import { engineReady, must, service } from '@/lib/marketing/db';
import { SignupForm } from './signup-form';

export const metadata: Metadata = { title: 'Create an account' };
export const dynamic = 'force-dynamic';

export default async function SignupPage() {
  if (process.env.MARKETING_SIGNUPS !== 'open' || !engineReady()) return <Door title="By invitation only"><p className="text-sm text-slate-600">New accounts are not open to everybody right now. If you were invited, use the link in that email. If you have an account, <Link href="/login?next=/studio/marketing" className="font-semibold text-slate-900 underline">sign in</Link>.</p></Door>;
  const plans = await must<{ id: string; name: string; price_cents: number; currency: string; contact_limit: number | null; monthly_emails: number | null }[]>(service().from('mk_plans').select('id, name, price_cents, currency, contact_limit, monthly_emails').eq('is_public', true).order('sort_order'));
  return (
    <Door title="Create an account" wide>
      <SignupForm />
      <div className="border-t border-slate-200 pt-5"><p className="mb-3 text-sm text-slate-600">You start on the free plan and can change it later.</p><ul className="space-y-1.5 text-sm">{plans.map((p) => <li key={p.id} className="flex justify-between gap-4"><span className="font-semibold">{p.name}</span><span className="text-right text-slate-600">{p.contact_limit === null ? 'Any number of' : compact(p.contact_limit)} contacts, {p.monthly_emails === null ? 'unlimited' : compact(p.monthly_emails)} emails, {p.price_cents ? `${cash(p.price_cents / 100, p.currency)} a month` : 'free'}</span></li>)}</ul></div>
    </Door>
  );
}
