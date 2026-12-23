import { redirect } from 'next/navigation';
import { marketingSession } from '@/lib/marketing/context';
import { PageHeader } from '@/components/studio/page-header';
import { SetupNotice } from '@/components/studio/setup-notice';
import { StartForm } from './start-form';

export default async function StartPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const session = await marketingSession();
  if (session.state === 'signed-out') redirect('/login?next=/studio/marketing');
  if (session.state === 'no-schema') return (
    <div className="space-y-6">
      <PageHeader title="Marketing" description="Email, journeys, forms, pages, social posts and reports in one place." />
      <SetupNotice title="One database update is needed">The database files for marketing have not been run yet. Step 1 of <code>DEPLOYMENT.md</code> lists them in order, with the backup before and how to undo them.</SetupNotice>
    </div>
  );
  if (session.state === 'ready' && !(await searchParams).new) redirect('/studio/marketing');
  const operator = session.state === 'ready' ? session.marketing.operator : session.operator;
  const allowed = operator || process.env.MARKETING_SIGNUPS === 'open';
  return (
    <div className="mx-auto max-w-xl space-y-6 pt-6">
      <PageHeader title={session.state === 'ready' ? 'New workspace' : 'Welcome'} description={allowed ? 'A workspace keeps its own contacts, campaigns, team and settings, apart from every other workspace.' : 'Your account is not part of a workspace yet.'} />
      {allowed ? <StartForm studio={operator && session.state !== 'ready'} /> : <SetupNotice title="Ask for an invitation">Workspaces are by invitation here. The owner of a workspace can invite you under Settings, Team.</SetupNotice>}
    </div>
  );
}
