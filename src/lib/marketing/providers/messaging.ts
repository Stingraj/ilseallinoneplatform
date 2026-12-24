import { generateRequestDetails, generateVAPIDKeys } from 'web-push';
import { api, providerUrl, ProviderError } from '../http.ts';
import type { Credentials } from './email.ts';

export const GRAPH = () => `https://graph.facebook.com/${/^v\d+\.\d$/.test(process.env.META_GRAPH_VERSION ?? '') ? process.env.META_GRAPH_VERSION : 'v27.0'}`;

export async function sendSms(c: Credentials, message: { to: string; body: string; statusUrl?: string }): Promise<{ id: string }> {
  const sender: Record<string, string> = c.from?.startsWith('MG') ? { MessagingServiceSid: c.from } : { From: c.from };
  try {
    const { data } = await api<{ sid: string }>(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(c.account_sid)}/Messages.json`, { headers: { authorization: `Basic ${Buffer.from(`${c.account_sid}:${c.auth_token}`).toString('base64')}` }, form: { To: message.to, Body: message.body, ...sender, ...(message.statusUrl ? { StatusCallback: message.statusUrl } : {}) } });
    return { id: data.sid };
  } catch (error) {
    // 21610: this person replied STOP. 21211, 21614, 21612: not a mobile number that can be reached.
    const code = Number((error as { data?: { code?: number } }).data?.code);
    if ([21610, 21211, 21614, 21612].includes(code)) throw new ProviderError((error as Error).message, { permanent: true, gone: true });
    throw error;
  }
}

/**
 * Businesses may only start a WhatsApp conversation with a template that Meta has approved. Each line of the message
 * fills the next variable of that template.
 */
export async function sendWhatsApp(c: Credentials, message: { to: string; template: string; language: string; body: string }): Promise<{ id: string }> {
  if (!message.template) throw new ProviderError('Choose the approved WhatsApp template to use.', { permanent: true });
  const parameters = message.body.split('\n').map((line) => line.trim()).filter(Boolean).map((text) => ({ type: 'text', text: text.replace(/\s+/g, ' ').slice(0, 1000) }));
  const { data } = await api<{ messages?: { id: string }[] }>(`${GRAPH()}/${encodeURIComponent(c.phone_number_id)}/messages`, {
    headers: { authorization: `Bearer ${c.access_token}` },
    json: { messaging_product: 'whatsapp', to: message.to.replace(/^\+/, ''), type: 'template', template: { name: message.template, language: { code: message.language || 'en' }, components: parameters.length ? [{ type: 'body', parameters }] : [] } },
  });
  const id = data.messages?.[0]?.id;
  if (!id) throw new ProviderError('WhatsApp did not confirm the message.');
  return { id };
}

export const createPushKeys = () => generateVAPIDKeys();
/** contact: an email address or this website's address, for the push service to turn to when something goes wrong. */
export async function sendPush(keys: { publicKey: string; privateKey: string; contact: string }, subscription: { endpoint: string; keys: { p256dh: string; auth: string } }, payload: { title: string; body: string; url: string; tag?: string }): Promise<void> {
  const subject = keys.contact.startsWith('https://') ? keys.contact : `mailto:${keys.contact}`;
  let status = 0;
  try {
    const request = generateRequestDetails(subscription, JSON.stringify(payload), { vapidDetails: { subject, publicKey: keys.publicKey, privateKey: keys.privateKey }, TTL: 86400 });
    const headers = Object.fromEntries(Object.entries(request.headers).filter(([name]) => name.toLowerCase() !== 'content-length').map(([name, value]) => [name, String(value)]));
    status = (await fetch(providerUrl(request.endpoint), { method: 'POST', headers, body: new Uint8Array(request.body), signal: AbortSignal.timeout(10_000), redirect: 'error', cache: 'no-store' })).status;
  } catch { /* no answer: worth another try */ }
  if (status < 200 || status >= 300) throw new ProviderError(`The browser's push service answered ${status || 'nothing'}`, { permanent: status >= 400 && status < 500 && status !== 429, gone: status === 404 || status === 410, status });
}

export async function testMessaging(id: string, c: Credentials): Promise<string> {
  if (id === 'twilio') {
    const { data } = await api<{ friendly_name: string; status: string }>(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(c.account_sid)}.json`, { headers: { authorization: `Basic ${Buffer.from(`${c.account_sid}:${c.auth_token}`).toString('base64')}` } });
    return `Connected to ${data.friendly_name} (${data.status}).`;
  }
  const { data } = await api<{ display_phone_number?: string; verified_name?: string }>(`${GRAPH()}/${encodeURIComponent(c.phone_number_id)}?fields=display_phone_number,verified_name`, { headers: { authorization: `Bearer ${c.access_token}` } });
  return `Connected to ${data.verified_name ?? 'your number'} (${data.display_phone_number ?? c.phone_number_id}).`;
}

/** How many text messages a text needs: 160 plain characters, or 70 once it contains an emoji or special letter. */
export function smsParts(text: string): { parts: number; characters: number; unicode: boolean } {
  const gsm = /^[@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&'()*+,\-./0-9:;<=>?¡A-ZÄÖÑÜ§¿a-zäöñüà^{}\\[~\]|€]*$/;
  const unicode = !gsm.test(text);
  const characters = unicode ? text.length : [...text].reduce((n, c) => n + ('^{}\\[~]|€'.includes(c) ? 2 : 1), 0);
  const [single, multi] = unicode ? [70, 67] : [160, 153];
  return { characters, unicode, parts: characters === 0 ? 0 : characters <= single ? 1 : Math.ceil(characters / multi) };
}
