import { connectionFor } from '../marketing/connections.ts';
import { engineReady, must, service } from '../marketing/db.ts';
import { deliverNow, queueMessage } from '../marketing/engine/send.ts';
import type { Workspace } from '../marketing/types.ts';

/** Single emails from the studio itself, through the email service that is connected under Marketing. */

/** Someone's own words, sent as they are: {{…}} in them must not be filled in like in a campaign. */
export const literal = (text: string) => text.replace(/\{(?=\{)/g, '{\u200B');

export interface StudioMail { workspace: Workspace; from: string }
/** The studio's own workspace, if it can really send: a service that is not in practice mode, and a sender from a proven domain. */
export async function studioMail(): Promise<StudioMail | null> {
  if (!engineReady()) return null;
  try {
    const workspace = await must<Workspace | null>(service().from('mk_workspaces').select('*').eq('is_studio', true).eq('status', 'active').limit(1).maybeSingle());
    const host = workspace?.from_email?.split('@')[1]?.toLowerCase();
    if (!workspace || !host) return null;
    const [connection, domain] = await Promise.all([
      connectionFor(workspace.id, 'email'),
      must<{ id: string } | null>(service().from('mk_domains').select('id').eq('workspace_id', workspace.id).eq('hostname', host).eq('kind', 'sending').eq('status', 'verified').maybeSingle()),
    ]);
    return connection && connection.id !== 'test' && domain ? { workspace, from: workspace.from_email! } : null;
  } catch (error) {
    console.error('Studio mail', error instanceof Error ? error.message : error); // also when the marketing tables do not exist yet
    return null;
  }
}

/** Sends one email now. Returns what went wrong, or null. */
export async function sendFromStudio(mail: StudioMail, message: { to: string; subject: string; body: string; replyTo?: string }): Promise<string | null> {
  const id = await queueMessage({ workspaceId: mail.workspace.id, to: message.to.trim().toLowerCase(), kind: 'transactional', payload: { subject: literal(message.subject), body: literal(message.body), reply_to: message.replyTo } });
  const result = await deliverNow(id);
  // "sending": the background worker was quicker and has it in hand. Calling that a failure would invite a second email.
  return ['sent', 'sending'].includes(result.status) ? null : result.error ?? 'The email could not be sent.';
}
