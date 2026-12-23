import { connectionFor, type Connection } from '../connections.ts';
import { inParallel, must, rpc, service, siteUrl } from '../db.ts';
import { ProviderError } from '../http.ts';
import { sendEmail, type Dkim } from '../providers/email.ts';
import { sendPush, sendSms, sendWhatsApp } from '../providers/messaging.ts';
import { sha256, sign, unseal } from '../tokens.ts';
import type { Automation, Campaign, Contact, Message, Workspace } from '../types.ts';
import { findStep } from './automation.ts';
import { campaignContent, compose, payloadContent, stepContent, type Content } from './compose.ts';

const RETRY_MINUTES = [1, 5, 20, 60, 240];

/** Things that are the same for every message of a batch are read once. */
export class Batch {
  private cache = new Map<string, Promise<unknown>>();
  once<T>(key: string, load: () => Promise<T>): Promise<T> {
    if (!this.cache.has(key)) this.cache.set(key, load());
    return this.cache.get(key) as Promise<T>;
  }
  workspace = (id: string) => this.once(`w:${id}`, () => must<Workspace>(service().from('mk_workspaces').select('*').eq('id', id).single()));
  campaign = (id: string) => this.once(`c:${id}`, () => must<Campaign>(service().from('mk_campaigns').select('*').eq('id', id).single()));
  automation = (id: string) => this.once(`a:${id}`, () => must<Automation>(service().from('mk_automations').select('*').eq('id', id).single()));
  connection = (workspace: string, slot: string): Promise<Connection | null> => this.once(`k:${workspace}:${slot}`, () => connectionFor(workspace, slot));
  /** The proven sending domain, with its signing key when it has one. Null when this workspace never proved that the domain is theirs. */
  domain = (workspace: string, host: string): Promise<{ dkim: Dkim | null } | null> => this.once(`d:${workspace}:${host}`, async () => {
    const row = await must<{ dkim_selector: string | null; dkim_private_enc: string | null } | null>(service().from('mk_domains').select('dkim_selector, dkim_private_enc').eq('workspace_id', workspace).eq('hostname', host).eq('kind', 'sending').eq('status', 'verified').maybeSingle());
    if (!row) return null;
    const privateKey = unseal<string>(row.dkim_private_enc);
    return { dkim: row.dkim_selector && privateKey ? { domain: host, selector: row.dkim_selector, privateKey } : null };
  });
}

export async function contentOf(message: Message, workspace: Workspace, contact: Partial<Contact> | null, batch: Batch): Promise<Content> {
  if (message.payload) {
    const content = payloadContent(message.payload, workspace);
    if (message.campaign_id && message.kind === 'test') return { ...content, from_email: content.from_email || (await batch.campaign(message.campaign_id)).from_email || '' };
    return content;
  }
  if (message.campaign_id) return campaignContent(await batch.campaign(message.campaign_id), workspace, message.variant, contact?.language ?? null);
  if (message.automation_id) {
    const automation = await batch.automation(message.automation_id);
    const step = findStep(automation.steps, message.step_id);
    if (step) return stepContent(step, workspace, automation.name);
  }
  throw new ProviderError('The content of this message no longer exists.', { permanent: true });
}

/** Things may have changed between queueing and sending: people unsubscribe, get cleaned, or are erased. */
async function refusal(message: Message, contact: Contact | null): Promise<string | null> {
  if (message.kind === 'marketing') {
    if (!contact) return 'The contact no longer exists';
    if (message.channel === 'email' && contact.status !== 'subscribed') return 'No longer subscribed';
    if (message.channel === 'sms' && contact.sms_status !== 'subscribed') return 'No permission for text messages';
    if (message.channel === 'whatsapp' && contact.whatsapp_status !== 'subscribed') return 'No permission for WhatsApp';
  }
  if (message.channel === 'push') return null;
  // Someone who unsubscribed still gets receipts; a dead or complaining address gets nothing, not even a test.
  let query = service().from('mk_suppressions').select('id').eq('workspace_id', message.workspace_id).eq('channel', message.channel).eq('address', message.address);
  if (message.kind !== 'marketing') query = query.in('reason', ['bounce', 'complaint']);
  return (await must<unknown[]>(query.limit(1))).length ? 'On the do-not-contact list' : null;
}

async function transmit(message: Message, contact: Contact | null, workspace: Workspace, batch: Batch): Promise<{ provider: string; id: string }> {
  if (workspace.status !== 'active') throw new ProviderError(`This workspace is ${workspace.status}.`, { permanent: true });
  const content = await contentOf(message, workspace, contact, batch);
  const run = message.run_id ? await must<{ context: Record<string, unknown> } | null>(service().from('mk_runs').select('context').eq('id', message.run_id).maybeSingle()) : null;
  const ready = await compose({ workspace, content, contact, message, context: run?.context, data: message.payload?.data });

  if (message.channel === 'push') {
    const connection = await batch.connection(workspace.id, 'push');
    if (!connection) throw new ProviderError('Browser notifications are not switched on.', { permanent: true });
    const { public_key: publicKey, private_key: privateKey, contact: owner } = connection.credentials;
    const targets = await must<{ id: string; endpoint: string; keys: { p256dh: string; auth: string } }[]>(service().from('mk_push_subscriptions').select('id, endpoint, keys').eq('workspace_id', workspace.id).eq('contact_id', contact?.id ?? ''));
    let sent = 0;
    let last: Error | null = null;
    for (const target of targets) {
      try { await sendPush({ publicKey, privateKey, contact: owner }, target, { title: ready.subject || workspace.name, body: ready.body, url: ready.url || siteUrl() }); sent++; } catch (error) {
        last = error as Error;
        if (error instanceof ProviderError && error.gone) await service().from('mk_push_subscriptions').delete().eq('id', target.id);
      }
    }
    if (!sent) throw last ?? new ProviderError('No browser of this contact accepts notifications.', { permanent: true });
    return { provider: 'push', id: message.id };
  }

  const connection = await batch.connection(workspace.id, message.channel);
  if (!connection) throw new ProviderError({ email: 'No email service is connected.', sms: 'No text message service is connected.', whatsapp: 'WhatsApp is not connected.' }[message.channel as 'email'], { permanent: true });
  // Practice mode for email also keeps texts inside, so nobody is texted by accident while trying things out.
  if (message.channel !== 'email' && (await batch.connection(workspace.id, 'email'))?.id === 'test') return { provider: 'test', id: `practice-${message.id}` };
  if (message.channel === 'sms') {
    const stop = message.kind === 'marketing' && !/\bstop\b/i.test(ready.body) ? '\nReply STOP to opt out' : '';
    return { provider: connection.id, id: (await sendSms(connection.credentials, { to: message.address, body: `${ready.body}${ready.url ? ` ${ready.url}` : ''}${stop}`, statusUrl: `${siteUrl()}/api/marketing/hooks/twilio/${workspace.id}` })).id };
  }
  if (message.channel === 'whatsapp') return { provider: connection.id, id: (await sendWhatsApp(connection.credentials, { to: message.address, template: content.template ?? '', language: content.language ?? 'en', body: ready.body })).id };

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(content.from_email)) throw new ProviderError('Set a sender address under Settings before sending.', { permanent: true });
  if (message.kind === 'marketing' && !workspace.postal_address?.trim()) throw new ProviderError('Add your postal address under Settings: marketing emails must show it.', { permanent: true });
  const marketing = message.kind !== 'transactional';
  const headers: Record<string, string> = { 'X-Entity-Ref-ID': message.id, 'Feedback-ID': `${(message.campaign_id ?? message.automation_id ?? 'direct').slice(0, 8)}:${workspace.slug}:${message.kind}:mk` };
  if (marketing) Object.assign(headers, { 'List-Unsubscribe': `<${ready.unsubscribe}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click', 'List-ID': `<${workspace.slug}.${content.from_email.split('@')[1]}>` });
  // Checked here and not only when a campaign starts: tests, journeys, receipts and the API send too, some of them through the operator's shared email service.
  const host = content.from_email.split('@')[1].toLowerCase();
  const domain = connection.id === 'test' ? null : await batch.domain(workspace.id, host);
  if (connection.id !== 'test' && !domain) throw new ProviderError(`Prove that ${host} is yours under Settings, Domains, before sending from it.`, { permanent: true });
  const sent = await sendEmail(connection.id, connection.credentials, { id: message.id, from: { name: content.from_name, email: content.from_email }, to: message.address, replyTo: content.reply_to || undefined, subject: (message.kind === 'test' ? '[Test] ' : '') + (ready.subject || workspace.name), html: ready.html, text: ready.text, headers }, connection.id === 'smtp' ? domain?.dkim : null);
  return { provider: connection.id, id: sent.id };
}

/** Sends a claimed batch. Each message ends as sent, skipped, failed, or back in the queue for another try. */
export async function deliverAll(messages: Message[], batch = new Batch()): Promise<{ sent: number; failed: number }> {
  const ids = [...new Set(messages.map((m) => m.contact_id).filter((id): id is string => Boolean(id)))];
  const contacts = new Map((ids.length ? await must<Contact[]>(service().from('mk_contacts').select('*').in('id', ids)) : []).map((c) => [c.id, c]));
  const reached: string[] = [];
  const counts = new Map<string, number>();
  let failed = 0;

  await inParallel(messages, 8, async (message) => {
    const contact = message.contact_id ? contacts.get(message.contact_id) ?? null : null;
    const update = (values: Record<string, unknown>) => must(service().from('mk_messages').update({ locked_until: null, ...values }).eq('id', message.id).eq('status', 'sending').select('id'));
    try {
      const no = await refusal(message, contact);
      if (no) { await update({ status: 'skipped', error: no }); return; }
      const workspace = await batch.workspace(message.workspace_id);
      const result = await transmit(message, contact, workspace, batch);
      await update({ status: 'sent', sent_at: new Date().toISOString(), provider: result.provider, provider_id: result.id, error: null });
      if (message.kind !== 'test') counts.set(`${message.workspace_id} ${message.channel}`, (counts.get(`${message.workspace_id} ${message.channel}`) ?? 0) + 1);
      if (contact && message.kind === 'marketing') reached.push(contact.id);
    } catch (error) {
      const e = error instanceof Error ? error : new Error(String(error));
      const permanent = e instanceof ProviderError && e.permanent;
      if (e instanceof ProviderError && e.gone && contact && message.channel !== 'push') {
        await rpc('mk_opt_out', { p_contact: contact.id, p_channel: message.channel, p_reason: 'bounce', p_message: message.id, p_note: e.message });
        await must(service().from('mk_messages').update({ locked_until: null }).eq('id', message.id).select('id'));
      } else if (permanent || message.attempts > RETRY_MINUTES.length) {
        failed++;
        await update({ status: 'failed', error: e.message.slice(0, 500) });
      } else {
        await update({ status: 'queued', error: e.message.slice(0, 500), send_after: new Date(Date.now() + RETRY_MINUTES[Math.max(message.attempts - 1, 0)] * 60_000).toISOString() });
      }
    }
  });

  if (reached.length) await service().from('mk_contacts').update({ last_sent_at: new Date().toISOString() }).in('id', reached);
  let sent = 0;
  for (const [key, amount] of counts) {
    const [ws, metric] = key.split(' ');
    sent += amount;
    await rpc('mk_charge', { ws, p_metric: metric, n: amount });
  }
  return { sent, failed };
}

/** Queues one message outside a campaign or journey: tests, confirmations, invitations, receipts. */
export async function queueMessage(input: { workspaceId: string; contactId?: string | null; campaignId?: string | null; to: string; kind: 'transactional' | 'test'; channel?: Message['channel']; payload: Message['payload'] }): Promise<string> {
  const row = await must<{ id: string }>(service().from('mk_messages').insert({ workspace_id: input.workspaceId, contact_id: input.contactId ?? null, campaign_id: input.campaignId ?? null, channel: input.channel ?? 'email', kind: input.kind, address: input.to, payload: input.payload, priority: 1 }).select('id').single());
  return row.id;
}

/** Sends one queued message right away and reports what happened, for test sends. */
export async function deliverNow(id: string): Promise<{ status: string; error: string | null; provider: string | null }> {
  const claimed = await must<Message[]>(service().from('mk_messages').update({ status: 'sending', attempts: 9, locked_until: new Date(Date.now() + 120_000).toISOString() }).eq('id', id).eq('status', 'queued').select('*'));
  await deliverAll(claimed);
  return must(service().from('mk_messages').select('status, error, provider').eq('id', id).single());
}

export const confirmLink = (contactId: string, formId: string | null) => `${siteUrl()}/e/d/${sign('d', [contactId, formId ?? ''])}`;
/** The double opt-in email. It is transactional: the person asked for it a moment ago. */
export async function sendConfirmation(workspace: Workspace, contact: { id: string; email: string }, formId: string | null): Promise<void> {
  // Anyone can type somebody else's address into a form, again and again. That person gets two of these an hour at most.
  if (!(await rpc<boolean>('mk_hit', { p_bucket: `confirm:${sha256(`${workspace.id} ${contact.email}`).slice(0, 32)}`, p_limit: 2, p_minutes: 60 }))) return;
  const url = confirmLink(contact.id, formId);
  await queueMessage({ workspaceId: workspace.id, contactId: contact.id, to: contact.email, kind: 'transactional', payload: { subject: `Please confirm your subscription to ${workspace.name}`, design: { theme: workspace.brand as never, blocks: [
    { id: 'h', type: 'heading', props: { text: 'One more step', level: 1 } },
    { id: 't', type: 'text', props: { html: '<p>Press the button to confirm that you would like to receive emails. If you did not ask for this, ignore this message and nothing will be sent.</p>' } },
    { id: 'b', type: 'button', props: { text: 'Yes, subscribe me', href: url } },
  ] } } });
}
