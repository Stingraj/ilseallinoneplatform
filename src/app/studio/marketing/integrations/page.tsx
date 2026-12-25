import { PageHeader } from '@/components/studio/page-header';
import { requireMarketing } from '@/lib/marketing/context';
import { siteUrl } from '@/lib/marketing/db';
import { INTEGRATIONS } from '@/lib/marketing/integrations';
import { IntegrationGrid, type Connected } from './integration-grid';

export default async function IntegrationsPage() {
  const { client, workspace: w, role } = await requireMarketing();
  const { data } = await client.from('mk_connections').select('provider, config, status, last_error, checked_at').eq('workspace_id', w.id);
  const connected = ((data ?? []) as { provider: string; config: Record<string, string>; status: string; last_error: string | null; checked_at: string | null }[]).map((c): Connected => ({ slot: c.provider, id: c.config.kind ?? c.provider, config: c.config, status: c.status, error: c.last_error, checkedAt: c.checked_at }));
  return (
    <div className="space-y-6">
      <PageHeader title="Integrations" description="The services this workspace sends and sells with. Keys are stored encrypted and are never shown again." />
      <IntegrationGrid integrations={INTEGRATIONS} connected={connected} mayEdit={role === 'owner' || role === 'admin'} hooks={`${siteUrl()}/api/marketing/hooks`} workspaceId={w.id} timezone={w.timezone} />
    </div>
  );
}
