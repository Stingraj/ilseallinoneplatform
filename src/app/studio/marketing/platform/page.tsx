import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/studio/page-header';
import { SetupNotice } from '@/components/studio/setup-notice';
import { Stat } from '@/components/marketing/charts';
import { compact } from '@/components/marketing/style';
import { requireMarketing } from '@/lib/marketing/context';
import { engineReady, must, service } from '@/lib/marketing/db';
import { stripeReady } from '@/lib/marketing/providers/stripe';
import { daysAgo } from '@/lib/marketing/reports';
import type { Plan } from '../billing/plans';
import { Platform, type Tenant } from './platform';

/** For the person who runs the platform. Everything here is read with the service key, after the operator check. */
export default async function PlatformPage() {
  const { operator, workspace } = await requireMarketing();
  if (!operator) redirect('/studio/marketing?error=role');
  if (!engineReady()) return <div className="space-y-6"><PageHeader title="Platform" /><SetupNotice title="Not set up yet">Add <code>SUPABASE_SERVICE_ROLE_KEY</code> to the project’s environment variables.</SetupNotice></div>;
  const db = service();
  const month = new Date().toISOString().slice(0, 8) + '01';
  const number = async (query: PromiseLike<{ count: number | null }>) => (await query).count ?? 0;
  const [workspaces, plans, usage, beats, queued, failing, bounced, sent, log] = await Promise.all([
    must<Omit<Tenant, 'emails' | 'contacts'>[]>(db.from('mk_workspaces').select('id, name, slug, status, suspended_reason, plan_id, is_studio, created_at, mk_members(email, role)').order('created_at', { ascending: false }).limit(200)),
    must<Plan[]>(db.from('mk_plans').select('*').order('sort_order')), must<{ workspace_id: string; amount: number }[]>(db.from('mk_usage').select('workspace_id, amount').eq('month', month).eq('metric', 'email')),
    must<{ id: string; ran_at: string; detail: unknown }[]>(db.from('mk_heartbeat').select('*')),
    number(db.from('mk_messages').select('id', { count: 'exact', head: true }).eq('status', 'queued')), number(db.from('mk_webhook_deliveries').select('id', { count: 'exact', head: true }).eq('status', 'failed').gte('created_at', daysAgo(1))),
    number(db.from('mk_messages').select('id', { count: 'exact', head: true }).in('status', ['bounced', 'complained']).gte('sent_at', daysAgo(1))), number(db.from('mk_messages').select('id', { count: 'exact', head: true }).gte('sent_at', daysAgo(1))),
    must<{ id: number; actor_email: string | null; action: string; target: string | null; created_at: string; mk_workspaces: { name: string } | null }[]>(db.from('mk_audit_log').select('id, actor_email, action, target, created_at, mk_workspaces(name)').order('id', { ascending: false }).limit(30)),
  ]);
  const contacts = await Promise.all(workspaces.map((w) => number(db.from('mk_contacts').select('id', { count: 'exact', head: true }).eq('workspace_id', w.id))));
  const tenants = workspaces.map((w, i) => ({ ...w, contacts: contacts[i], emails: Number(usage.find((u) => u.workspace_id === w.id)?.amount ?? 0) }));
  const checks = [
    { name: 'Database key', ok: true, text: 'Set' }, { name: 'Own signing secret', ok: Boolean(process.env.MARKETING_SECRET), text: process.env.MARKETING_SECRET ? 'Set' : 'Not set. The database key is used instead, so links and saved keys break if you replace it. Set MARKETING_SECRET.' },
    { name: 'Schedule password', ok: Boolean(process.env.CRON_SECRET), text: process.env.CRON_SECRET ? 'Set' : 'Not set. The scheduler cannot start the worker. Set CRON_SECRET.' },
    { name: 'Payments', ok: stripeReady() && Boolean(process.env.STRIPE_WEBHOOK_SECRET), text: !stripeReady() ? 'Not set. Nobody can buy a plan yet.' : process.env.STRIPE_WEBHOOK_SECRET ? 'Set' : 'STRIPE_WEBHOOK_SECRET is missing, so payments are not noticed.' },
    { name: 'New accounts', ok: true, text: process.env.MARKETING_SIGNUPS === 'open' ? 'Open to everybody at /signup' : 'By invitation only' },
  ];
  return (
    <div className="space-y-6">
      <PageHeader title="Platform" description="Every workspace on this installation, their plans, and the health of the sending service." />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"><Stat label="Workspaces" value={compact(workspaces.length)} hint={`${workspaces.filter((w) => w.status === 'suspended').length} suspended`} /><Stat label="Sent in 24 hours" value={compact(sent)} hint={`${compact(bounced)} bounced or reported`} /><Stat label="Waiting to be sent" value={compact(queued)} /><Stat label="Failed webhooks in 24 hours" value={compact(failing)} /></div>
      <Platform tenants={tenants} plans={plans} beat={beats.find((b) => b.id === 'worker')?.ran_at ?? null} checks={checks} log={log.map((l) => ({ ...l, workspace: l.mk_workspaces?.name ?? '' }))} timezone={workspace.timezone} />
    </div>
  );
}
