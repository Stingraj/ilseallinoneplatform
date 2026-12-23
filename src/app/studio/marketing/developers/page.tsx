import Link from 'next/link';
import { PageHeader } from '@/components/studio/page-header';
import { buttonClass } from '@/components/marketing/style';
import { SCOPES } from '@/lib/marketing/api';
import { atLeast, requireMarketing } from '@/lib/marketing/context';
import { siteUrl } from '@/lib/marketing/db';
import { allowanceOf } from '@/lib/marketing/resources';
import { Developers, type ApiKey, type Delivery, type OauthApp, type Webhook } from './developers';

export default async function DevelopersPage() {
  const m = await requireMarketing();
  const { client, workspace: w } = m;
  const of = (table: string, columns: string) => client.from(table).select(columns).eq('workspace_id', w.id).order('created_at', { ascending: false });
  const [keys, hooks, deliveries, apps, allowance] = await Promise.all([
    of('mk_api_keys', 'id, name, prefix, scopes, oauth_app_id, last_used_at, expires_at, revoked_at, created_at').is('revoked_at', null).limit(100), of('mk_webhooks', 'id, url, events, is_active, created_at').limit(50),
    of('mk_webhook_deliveries', 'id, webhook_id, event, status, attempts, response_status, error, created_at').limit(40), of('mk_oauth_apps', 'id, name, client_id, redirect_uris, created_at').limit(50), allowanceOf(m),
  ]);
  return (
    <div className="space-y-6">
      <PageHeader title="Developers" description="Connect your website, shop or own programs." actions={<Link href="/developers" target="_blank" className={buttonClass('secondary')}>API documentation</Link>} />
      {allowance && !allowance.features.api && <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">API keys, webhooks and apps are part of the Standard and Premium plans. <Link href="/studio/marketing/billing" className="font-semibold underline">See plans</Link></p>}
      <Developers keys={(keys.data ?? []) as unknown as ApiKey[]} hooks={(hooks.data ?? []) as unknown as Webhook[]} deliveries={(deliveries.data ?? []) as unknown as Delivery[]} apps={(apps.data ?? []) as unknown as OauthApp[]} scopes={SCOPES} site={siteUrl()} trackingKey={w.tracking_key} timezone={w.timezone} admin={atLeast(m.role, 'admin') && allowance?.features.api !== false} />
    </div>
  );
}
