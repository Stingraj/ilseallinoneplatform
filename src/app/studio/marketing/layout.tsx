import Link from 'next/link';
import { headers } from 'next/headers';
import { FlaskConical } from 'lucide-react';
import { marketingSession } from '@/lib/marketing/context';
import { WorkspaceSwitcher } from '@/components/marketing/workspace-switcher';
import { SetupNotice } from '@/components/studio/setup-notice';
import { engineReady } from '@/lib/marketing/db';
import { minutesSince } from '@/lib/marketing/reports';

export const dynamic = 'force-dynamic';

export default async function MarketingLayout({ children }: { children: React.ReactNode }) {
  await headers();
  const session = await marketingSession();
  if (session.state !== 'ready') return children;
  const { workspace, workspaces, client, operator } = session.marketing;
  const [{ data: email }, { data: beat }] = await Promise.all([client.from('mk_connections').select('config').eq('workspace_id', workspace.id).eq('provider', 'email').maybeSingle(), operator && engineReady() ? import('@/lib/marketing/db').then(({ service }) => service().from('mk_heartbeat').select('ran_at').eq('id', 'worker').maybeSingle()) : Promise.resolve({ data: null })]);
  const practice = (email?.config as { kind?: string } | undefined)?.kind === 'test';
  const late = operator && engineReady() && (!beat || minutesSince((beat as { ran_at: string }).ran_at) > 40);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <WorkspaceSwitcher current={workspace.id} workspaces={workspaces} mayCreate={operator || process.env.MARKETING_SIGNUPS === 'open'} />
        {practice && <Link href="/studio/marketing/integrations" className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-200"><FlaskConical className="h-3.5 w-3.5" aria-hidden /> Practice mode: nothing is really sent</Link>}
      </div>
      {workspace.status === 'suspended' && <SetupNotice title="This workspace is suspended">{workspace.suspended_reason ?? 'Sending is stopped.'} You can still look at everything and export your contacts.</SetupNotice>}
      {!engineReady() && <SetupNotice title="Sending is not set up yet">Add <code>SUPABASE_SERVICE_ROLE_KEY</code> to the project’s environment variables. Until then you can design and plan, but nothing can be sent or recorded.</SetupNotice>}
      {late && <SetupNotice title="The scheduler is not running">Scheduled campaigns and journeys only move on when someone opens a page or presses a button. Set CRON_SECRET in Vercel and the schedule described in DEPLOYMENT.md, or press Run now under Platform.</SetupNotice>}
      {children}
    </div>
  );
}
