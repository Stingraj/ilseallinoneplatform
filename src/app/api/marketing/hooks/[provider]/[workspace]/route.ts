import { connectionFor } from '@/lib/marketing/connections';
import { must, rpc, service, siteUrl } from '@/lib/marketing/db';
import { checkHmac, checkPostal, checkSns, checkSvix, checkTwilio, SNS_CERT, SNS_SUBSCRIBE, wantsStart, wantsStop, type SnsMessage } from '@/lib/marketing/hooks';
import { kick } from '@/lib/marketing/public';
import { shopifyCheckout, shopifyOrder, shopifyProduct, wooOrder, wooProduct } from '@/lib/marketing/providers/commerce';
import { applyStripe } from '@/lib/marketing/billing';
import { checkStripeSignature } from '@/lib/marketing/providers/stripe';
import { saveCart, saveCustomers, saveOrder, saveProducts } from '@/lib/marketing/shop';
import { safeFetch } from '@/lib/marketing/url-guard';
import { sameText } from '@/lib/marketing/tokens';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type Json = Record<string, unknown>;
const ok = () => new Response(null, { status: 200 });
const refuse = (status: number, reason: string) => Response.json({ error: reason }, { status });

const messageBy = (workspaceId: string, column: 'provider_id' | 'id', value: unknown) => typeof value === 'string' && value && (column !== 'id' || /^[0-9a-f-]{36}$/.test(value))
  ? must<{ id: string; contact_id: string | null } | null>(service().from('mk_messages').select('id, contact_id').eq('workspace_id', workspaceId).eq(column, value).maybeSingle())
  : Promise.resolve(null);
const contactByPhone = (workspaceId: string, phone: string) => must<{ id: string } | null>(service().from('mk_contacts').select('id').eq('workspace_id', workspaceId).eq('phone', phone.startsWith('+') ? phone : `+${phone}`).limit(1).maybeSingle());

type Outcome = 'delivered' | 'bounce' | 'soft' | 'complaint' | 'failed';
async function outcome(message: { id: string; contact_id: string | null } | null, kind: Outcome, channel: string, note = ''): Promise<void> {
  if (!message) return;
  if (kind === 'delivered') await rpc('mk_track', { p_message: message.id, p_kind: 'delivered', p_data: {} });
  else if (kind === 'soft') await rpc('mk_soft_bounce', { p_message: message.id, p_note: note.slice(0, 300) });
  else if (kind === 'failed') await must(service().from('mk_messages').update({ status: 'failed', error: note.slice(0, 300) }).eq('id', message.id).in('status', ['sending', 'sent']).select('id'));
  else if (message.contact_id) await rpc('mk_opt_out', { p_contact: message.contact_id, p_channel: channel, p_reason: kind, p_message: message.id, p_note: note.slice(0, 300) });
}

export async function GET(request: Request, { params }: { params: Promise<{ provider: string; workspace: string }> }) {
  const { provider, workspace } = await params;
  const query = new URL(request.url).searchParams;
  if (provider !== 'whatsapp' || query.get('hub.mode') !== 'subscribe') return refuse(404, 'Nothing here.');
  const expected = (await connectionFor(workspace, 'whatsapp'))?.credentials.verify_token;
  return expected && sameText(query.get('hub.verify_token') ?? '', expected) ? new Response(query.get('hub.challenge'), { headers: { 'content-type': 'text/plain' } }) : refuse(403, 'Wrong verify token.');
}

export async function POST(request: Request, { params }: { params: Promise<{ provider: string; workspace: string }> }) {
  const { provider, workspace } = await params;
  const body = await request.text();
  if (body.length > 2_000_000) return refuse(413, 'Too large.');
  const h = request.headers;

  if (provider === 'stripe') {
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret || !checkStripeSignature(body, h.get('stripe-signature'), secret)) return refuse(401, 'Wrong signature.');
    await applyStripe(JSON.parse(body));
    return ok();
  }

  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(workspace)) return refuse(404, 'Unknown workspace.');
  const slot = ['resend', 'ses', 'postal'].includes(provider) ? 'email' : provider === 'twilio' ? 'sms' : provider;
  const connection = await connectionFor(workspace, slot);
  if (!connection || connection.id !== provider) return refuse(404, 'Not connected.');
  const c = connection.credentials;
  const noSecret = () => refuse(401, 'Add the signing secret under Integrations first.');

  switch (provider) {
    case 'resend': {
      if (!c.webhook_secret) return noSecret();
      if (!checkSvix(c.webhook_secret, h, body)) return refuse(401, 'Wrong signature.');
      const { type, data } = JSON.parse(body) as { type: string; data: { email_id?: string; bounce?: { type?: string; message?: string }; failed?: { reason?: string } } };
      const message = await messageBy(workspace, 'provider_id', data?.email_id);
      if (type === 'email.delivered') await outcome(message, 'delivered', 'email');
      if (type === 'email.bounced') await outcome(message, /transient|temporary/i.test(data.bounce?.type ?? '') ? 'soft' : 'bounce', 'email', data.bounce?.message);
      if (type === 'email.complained') await outcome(message, 'complaint', 'email');
      if (type === 'email.failed') await outcome(message, 'failed', 'email', data.failed?.reason);
      break;
    }
    case 'ses': {
      const sns = JSON.parse(body) as SnsMessage;
      if (!c.topic_arn) return refuse(401, 'Add the SNS topic ARN under Integrations first.');
      if (sns.TopicArn !== c.topic_arn || !SNS_CERT.test(sns.SigningCertURL ?? '')) return refuse(401, 'Unexpected topic or certificate.');
      const certificate = (await safeFetch(sns.SigningCertURL)).body;
      if (!checkSns(sns, certificate)) return refuse(401, 'Wrong signature.');
      if (sns.Type === 'SubscriptionConfirmation') { if (SNS_SUBSCRIBE.test(sns.SubscribeURL ?? '')) await safeFetch(sns.SubscribeURL!); break; }
      const event = JSON.parse(sns.Message) as { notificationType?: string; eventType?: string; mail?: { messageId?: string }; bounce?: { bounceType?: string; bouncedRecipients?: { diagnosticCode?: string }[] } };
      const message = await messageBy(workspace, 'provider_id', event.mail?.messageId);
      const kind = event.notificationType ?? event.eventType;
      if (kind === 'Delivery') await outcome(message, 'delivered', 'email');
      if (kind === 'Bounce') await outcome(message, event.bounce?.bounceType === 'Permanent' ? 'bounce' : 'soft', 'email', event.bounce?.bouncedRecipients?.[0]?.diagnosticCode);
      if (kind === 'Complaint') await outcome(message, 'complaint', 'email');
      break;
    }
    case 'postal': {
      if (!c.public_key) return refuse(401, 'Add the public key of your Postal server first.');
      if (!checkPostal(c.public_key, h, body)) return refuse(401, 'Wrong signature.');
      const { event, payload } = JSON.parse(body) as { event: string; payload: { message?: { tag?: string }; original_message?: { tag?: string }; details?: string; output?: string } };
      const message = await messageBy(workspace, 'id', (payload.original_message ?? payload.message)?.tag);
      if (event === 'MessageSent') await outcome(message, 'delivered', 'email');
      if (event === 'MessageDeliveryFailed' || event === 'MessageBounced') await outcome(message, 'bounce', 'email', payload.details ?? payload.output);
      if (event === 'MessageHeld') await outcome(message, 'failed', 'email', payload.details ?? 'Held by the mail server');
      break;
    }
    case 'twilio': {
      const fields = Object.fromEntries(new URLSearchParams(body));
      if (!checkTwilio(c.auth_token, `${siteUrl()}/api/marketing/hooks/twilio/${workspace}`, fields, h.get('x-twilio-signature'))) return refuse(401, 'Wrong signature.');
      if (fields.Body !== undefined && fields.From) {
        const contact = await contactByPhone(workspace, fields.From);
        if (contact && wantsStop(fields.Body)) await rpc('mk_opt_out', { p_contact: contact.id, p_channel: 'sms', p_reason: 'unsubscribe', p_note: 'Replied STOP' });
        else if (contact && wantsStart(fields.Body)) await rpc('mk_subscribe', { ws: workspace, p: { phone: fields.From, sms: true, consent: false, source: 'Replied START', wording: fields.Body } });
        return new Response('<?xml version="1.0" encoding="UTF-8"?><Response/>', { headers: { 'content-type': 'text/xml' } });
      }
      const message = await messageBy(workspace, 'provider_id', fields.MessageSid);
      if (fields.MessageStatus === 'delivered') await outcome(message, 'delivered', 'sms');
      if (['undelivered', 'failed'].includes(fields.MessageStatus)) await outcome(message, 'failed', 'sms', `Twilio error ${fields.ErrorCode ?? ''}`.trim());
      break;
    }
    case 'whatsapp': {
      if (!c.app_secret) return refuse(401, 'Add the app secret under Integrations first.');
      if (!checkHmac(c.app_secret, body, (h.get('x-hub-signature-256') ?? '').replace(/^sha256=/, ''), 'hex')) return refuse(401, 'Wrong signature.');
      const { entry = [] } = JSON.parse(body) as { entry?: { changes?: { value?: { statuses?: { id: string; status: string; errors?: { title?: string }[] }[]; messages?: { from: string; text?: { body?: string }; button?: { text?: string } }[] } }[] }[] };
      for (const value of entry.flatMap((e) => (e.changes ?? []).map((x) => x.value ?? {}))) {
        for (const status of value.statuses ?? []) {
          const message = await messageBy(workspace, 'provider_id', status.id);
          if (status.status === 'delivered' || status.status === 'read') await outcome(message, 'delivered', 'whatsapp');
          if (status.status === 'read' && message) await rpc('mk_track', { p_message: message.id, p_kind: 'open', p_data: {} });
          if (status.status === 'failed') await outcome(message, 'failed', 'whatsapp', status.errors?.[0]?.title);
        }
        for (const incoming of value.messages ?? []) {
          const contact = wantsStop(incoming.text?.body ?? incoming.button?.text ?? '') ? await contactByPhone(workspace, incoming.from) : null;
          if (contact) await rpc('mk_opt_out', { p_contact: contact.id, p_channel: 'whatsapp', p_reason: 'unsubscribe', p_note: 'Replied STOP' });
        }
      }
      break;
    }
    case 'shopify': {
      if (!c.webhook_secret) return noSecret();
      if (!checkHmac(c.webhook_secret, body, h.get('x-shopify-hmac-sha256'))) return refuse(401, 'Wrong signature.');
      const topic = h.get('x-shopify-topic') ?? '';
      const data = JSON.parse(body) as Json;
      if (topic.startsWith('orders/')) await saveOrder(workspace, shopifyOrder(data));
      else if (topic === 'checkouts/create' || topic === 'checkouts/update') { if (!data.completed_at) await saveCart(workspace, shopifyCheckout(data)); }
      else if (topic === 'products/delete') await service().from('mk_products').delete().match({ workspace_id: workspace, source: 'shopify', external_id: String(data.id) });
      else if (topic.startsWith('products/')) await saveProducts(workspace, 'shopify', [shopifyProduct(data, c.shop)]);
      else if (topic === 'customers/create' || topic === 'customers/update') await saveCustomers(workspace, 'shopify', [{ email: String(data.email ?? ''), first_name: String(data.first_name ?? ''), last_name: String(data.last_name ?? ''), phone: String(data.phone ?? ''), external_id: String(data.id), accepts: (data.email_marketing_consent as Json | null)?.state === 'subscribed' }]);
      break;
    }
    case 'woocommerce': {
      if (!c.webhook_secret) return noSecret();
      const topic = h.get('x-wc-webhook-topic');
      if (!topic && /^webhook_id=\d+$/.test(body)) return ok(); // the ping WooCommerce sends when a webhook is saved
      if (!checkHmac(c.webhook_secret, body, h.get('x-wc-webhook-signature'))) return refuse(401, 'Wrong signature.');
      const data = JSON.parse(body) as Json;
      if (topic === 'product.deleted') await service().from('mk_products').delete().match({ workspace_id: workspace, source: 'woocommerce', external_id: String(data.id) });
      else if (topic?.startsWith('order.') && topic !== 'order.deleted') await saveOrder(workspace, wooOrder(data));
      else if (topic?.startsWith('product.')) await saveProducts(workspace, 'woocommerce', [wooProduct(data)]);
      break;
    }
    default: return refuse(404, 'Unknown service.');
  }
  kick();
  return ok();
}
