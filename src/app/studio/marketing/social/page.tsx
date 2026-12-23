import Link from 'next/link';
import { PageHeader } from '@/components/studio/page-header';
import { ResourcesProvider } from '@/components/marketing/resources';
import { buttonClass } from '@/components/marketing/style';
import { requireMarketing } from '@/lib/marketing/context';
import { loadResources } from '@/lib/marketing/resources';
import { Social, type Post } from './social';

const monthOf = (value: string | undefined) => (/^\d{4}-(0[1-9]|1[0-2])$/.test(value ?? '') ? value! : new Date().toISOString().slice(0, 7));

export default async function SocialPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const m = await requireMarketing();
  const month = monthOf((await searchParams).month);
  const [resources, { data }] = await Promise.all([loadResources(m), m.client.from('mk_social_posts').select('*').eq('workspace_id', m.workspace.id).order('schedule_at', { ascending: false, nullsFirst: true }).limit(400)]);
  const ready = ['facebook', 'instagram', 'linkedin'].filter((n) => resources.connected.includes(n));
  return (
    <ResourcesProvider value={resources}>
      <div className="space-y-6">
        <PageHeader title="Social" description="Write once, publish to Facebook, Instagram and LinkedIn, now or later." actions={<Link href="/studio/marketing/integrations" className={buttonClass('secondary')}>Accounts</Link>} />
        {!ready.length && <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">No account is connected yet. You can write and plan posts, and they go out once you connect one under <Link className="font-semibold underline" href="/studio/marketing/integrations">Integrations</Link>.</p>}
        <Social posts={(data ?? []) as Post[]} ready={ready} month={month} />
      </div>
    </ResourcesProvider>
  );
}
