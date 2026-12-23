import { connectionFor } from './connections.ts';
import { must, rpc, service } from './db.ts';
import { walk } from './design.ts';
import type { Campaign, Workspace } from './types.ts';

export interface Allowance { plan: string; plan_name: string; features: Record<string, boolean>; contact_limit: number | null; contacts: number; monthly_emails: number | null; emails_used: number; member_limit: number | null; members: number; credits: number }
/** What the plan still includes this month, plus bought credits. Null means no limit. */
export const emailsLeft = (a: Allowance) => (a.monthly_emails === null ? null : Math.max(a.monthly_emails - a.emails_used, 0) + Math.max(a.credits, 0));

/** Everything that stops a campaign from being sent, in words. Used by the studio, the scheduler and the API alike. */
export async function checkCampaign(id: string): Promise<string[]> {
  const { mk_workspaces: workspace, ...campaign } = await must<Campaign & { mk_workspaces: Workspace & { mk_plans: { features: Record<string, boolean> } } }>(service().from('mk_campaigns').select('*, mk_workspaces(*, mk_plans(features))').eq('id', id).single());
  const problems: string[] = [];
  const add = (when: unknown, text: string) => { if (when) problems.push(text); };
  add(workspace.status !== 'active', `This workspace is ${workspace.status}. ${workspace.suspended_reason ?? ''}`.trim());
  const connection = await connectionFor(workspace.id, campaign.channel);
  add(!connection, { email: 'Connect an email service under Integrations, or switch on practice mode.', sms: 'Connect Twilio under Integrations.', whatsapp: 'Connect WhatsApp under Integrations.', push: 'Switch on browser notifications under Integrations.' }[campaign.channel]);

  if (campaign.channel === 'email') {
    const sender = campaign.from_email || workspace.from_email || '';
    add(!sender, 'Set a sender address under Settings.');
    add(!workspace.postal_address?.trim(), 'Add your postal address under Settings: every marketing email must show it.');
    const variants = campaign.kind === 'ab' ? campaign.ab?.variants ?? [] : [];
    add(campaign.kind === 'ab' && variants.length < 2, 'An A/B test needs at least two versions.');
    add(campaign.kind === 'ab' && !workspace.mk_plans.features.ab, 'A/B tests are not part of this plan.');
    add(variants.length ? variants.some((v) => !(v.subject || campaign.subject).trim()) : !campaign.subject.trim(), 'Write a subject line.');
    add(!(campaign.design?.blocks.length || campaign.html?.trim()) && !variants.every((v) => v.design?.blocks.length && variants.length), 'Add some content.');
    if (connection && connection.id !== 'test' && sender) {
      const domain = await must<{ id: string }[]>(service().from('mk_domains').select('id').eq('workspace_id', workspace.id).eq('kind', 'sending').eq('hostname', sender.split('@')[1]?.toLowerCase() ?? '').eq('status', 'verified'));
      add(!domain.length, `Prove that ${sender.split('@')[1]} is yours under Settings, Domains. Unproven domains end up in spam.`);
    }
    const empty: string[] = [];
    walk(campaign.design?.blocks ?? [], (block) => { if (block.type === 'button' && !String(block.props.href ?? '').trim()) empty.push(String(block.props.text ?? 'Button')); });
    add(empty.length, `Add a link to the button “${empty[0]}”.`);
  } else {
    add(!(campaign.body ?? '').trim(), 'Write the message.');
    add(campaign.channel === 'whatsapp' && !campaign.subject.trim(), 'Name the approved WhatsApp template.');
  }
  if (campaign.kind === 'rss') add(!campaign.rss?.url, 'Add the address of the feed.');
  const people = await rpc<number>('mk_audience_count', { ws: workspace.id, a: campaign.audience, p_channel: campaign.channel });
  add(!people && campaign.kind !== 'rss', 'Nobody in this audience can receive it.');
  const allowance = await rpc<Allowance>('mk_allowance', { ws: workspace.id });
  add(!workspace.is_studio && allowance.contact_limit !== null && allowance.contacts > allowance.contact_limit, `The plan includes ${allowance.contact_limit} contacts and this workspace has ${allowance.contacts}. Upgrade, or remove some contacts.`);
  const left = emailsLeft(allowance);
  add(campaign.channel === 'email' && left !== null && people > left, `This would reach ${people} people, but only ${left} emails are left this month. Upgrade or buy credits.`);
  return problems;
}
