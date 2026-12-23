import { PageHeader } from '@/components/studio/page-header';
import { requireMarketing } from '@/lib/marketing/context';
import { siteUrl } from '@/lib/marketing/db';
import { loadResources, allowanceOf } from '@/lib/marketing/resources';
import { ResourcesProvider } from '@/components/marketing/resources';
import { SettingsTabs, type Domain, type Invite, type LogRow, type Member } from './settings-tabs';

export default async function SettingsPage() {
  const m = await requireMarketing();
  const { client, workspace: w, role, user } = m;
  const admin = role === 'owner' || role === 'admin';
  const [resources, allowance, members, invites, domains, log, email] = await Promise.all([
    loadResources(m), allowanceOf(m), client.from('mk_members').select('user_id, email, role, created_at').eq('workspace_id', w.id).order('created_at'),
    admin ? client.from('mk_invites').select('id, email, role, expires_at').eq('workspace_id', w.id).is('accepted_at', null).order('created_at') : { data: [] },
    client.from('mk_domains').select('id, hostname, kind, status, verify_token, dkim_selector, dkim_public, checks, checked_at').eq('workspace_id', w.id).order('created_at'),
    admin ? client.from('mk_audit_log').select('id, actor_email, action, target, created_at').eq('workspace_id', w.id).order('created_at', { ascending: false }).limit(60) : { data: [] },
    client.from('mk_connections').select('config').eq('workspace_id', w.id).eq('provider', 'email').maybeSingle(),
  ]);
  const { tracking_key, ...workspace } = w;
  return (
    <div className="space-y-6">
      <PageHeader title="Settings" description={`${w.name} on the ${allowance?.plan_name ?? w.plan_id} plan.`} />
      <ResourcesProvider value={resources}>
        <SettingsTabs workspace={workspace} trackingKey={tracking_key} role={role} me={user.id} site={siteUrl()} emailService={(email.data?.config as { kind?: string } | undefined)?.kind ?? null} whiteLabel={Boolean(allowance?.features.white_label)}
          members={(members.data ?? []) as Member[]} invites={(invites.data ?? []) as Invite[]} domains={(domains.data ?? []) as Domain[]} log={(log.data ?? []) as LogRow[]} timezones={Intl.supportedValuesOf('timeZone')} />
      </ResourcesProvider>
    </div>
  );
}
