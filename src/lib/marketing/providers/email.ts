import { createHash, createHmac } from 'node:crypto';
import nodemailer, { type Transporter } from 'nodemailer';
import { api, ProviderError } from '../http.ts';
import { checkUrl, resolvePublic, safeFetch } from '../url-guard.ts';

export interface OutgoingEmail { id: string; from: { name: string; email: string }; to: string; replyTo?: string; subject: string; html: string; text: string; headers: Record<string, string> }
export interface Dkim { domain: string; selector: string; privateKey: string }
export type Credentials = Record<string, string>;

/** Header values can never carry a line break, whatever a name or subject contains. */
const oneLine = (value: string) => value.replace(/[\r\n]+/g, ' ').trim();
const address = (from: OutgoingEmail['from']) => (from.name ? `"${oneLine(from.name).replace(/["\\]/g, '')}" <${oneLine(from.email)}>` : oneLine(from.email));

const transports = new Map<string, Transporter>();
async function smtp(c: Credentials, dkim?: Dkim | null): Promise<Transporter> {
  const id = createHash('sha256').update(JSON.stringify([c, dkim?.selector])).digest('hex');
  const known = transports.get(id);
  if (known) return known;
  const host = await resolvePublic(c.host);
  const transport = nodemailer.createTransport({
    host, port: Number(c.port) || 587, secure: c.security === 'tls', requireTLS: c.security === 'starttls', ignoreTLS: c.security === 'none',
    tls: { servername: c.host }, auth: c.username ? { user: c.username, pass: c.password } : undefined,
    pool: true, maxConnections: 4, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
    dkim: dkim ? { domainName: dkim.domain, keySelector: dkim.selector, privateKey: dkim.privateKey } : undefined,
  });
  if (transports.size > 50) { transports.forEach((t) => t.close()); transports.clear(); }
  transports.set(id, transport);
  return transport;
}

const mime = (mail: OutgoingEmail) => ({ from: address(mail.from), to: mail.to, replyTo: mail.replyTo, subject: oneLine(mail.subject), html: mail.html, text: mail.text, headers: mail.headers, messageId: `<${mail.id}@${mail.from.email.split('@')[1]}>`, disableFileAccess: true, disableUrlAccess: true });

/** AWS Signature Version 4 for one JSON request. */
export function signAws(options: { method: string; url: string; region: string; service: string; accessKey: string; secretKey: string; body: string; now?: Date }): Record<string, string> {
  const url = new URL(options.url);
  const stamp = (options.now ?? new Date()).toISOString().replace(/[:-]|\.\d{3}/g, '');
  const day = stamp.slice(0, 8);
  const hash = (value: string) => createHash('sha256').update(value).digest('hex');
  const mac = (key: string | Buffer, value: string) => createHmac('sha256', key).update(value).digest();
  const query = [...url.searchParams].map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).sort().join('&');
  const headers: Record<string, string> = { 'content-type': 'application/json', host: url.host, 'x-amz-date': stamp };
  const names = Object.keys(headers).sort();
  const canonical = [options.method, url.pathname, query, ...names.map((n) => `${n}:${headers[n]}`), '', names.join(';'), hash(options.body)].join('\n');
  const scope = `${day}/${options.region}/${options.service}/aws4_request`;
  const key = mac(mac(mac(mac(`AWS4${options.secretKey}`, day), options.region), options.service), 'aws4_request');
  const signature = createHmac('sha256', key).update(['AWS4-HMAC-SHA256', stamp, scope, hash(canonical)].join('\n')).digest('hex');
  return { 'content-type': headers['content-type'], 'x-amz-date': stamp, authorization: `AWS4-HMAC-SHA256 Credential=${options.accessKey}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}` };
}
async function ses<T>(c: Credentials, method: string, path: string, payload?: unknown) {
  if (!/^[a-z]{2}(-[a-z]+)+-\d$/.test(c.region ?? '')) throw new ProviderError('The Amazon region looks wrong. Use a value such as eu-west-1.', { permanent: true });
  const url = `https://email.${c.region}.amazonaws.com${path}`;
  const body = payload === undefined ? '' : JSON.stringify(payload);
  const headers = signAws({ method, url, region: c.region, service: 'ses', accessKey: c.access_key_id, secretKey: c.secret_access_key, body });
  return api<T>(url, { method, headers, body: body || undefined });
}

export async function sendEmail(kind: string, c: Credentials, mail: OutgoingEmail, dkim?: Dkim | null): Promise<{ id: string }> {
  switch (kind) {
    case 'test':
      return { id: `practice-${mail.id}` };
    case 'resend': {
      const { data } = await api<{ id: string }>('https://api.resend.com/emails', { headers: { authorization: `Bearer ${c.api_key}`, 'idempotency-key': mail.id }, json: { from: address(mail.from), to: [mail.to], reply_to: mail.replyTo, subject: oneLine(mail.subject), html: mail.html, text: mail.text, headers: mail.headers } });
      return { id: data.id };
    }
    case 'ses': {
      const raw = await nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'windows' }).sendMail(mime(mail));
      const { data } = await ses<{ MessageId: string }>(c, 'POST', '/v2/email/outbound-emails', { Content: { Raw: { Data: (raw.message as Buffer).toString('base64') } }, Destination: { ToAddresses: [mail.to] }, ConfigurationSetName: c.configuration_set || undefined });
      return { id: data.MessageId };
    }
    case 'postal': {
      const body = JSON.stringify({ to: [mail.to], from: address(mail.from), reply_to: mail.replyTo, subject: oneLine(mail.subject), html_body: mail.html, plain_body: mail.text, headers: mail.headers, tag: mail.id });
      const response = await safeFetch(`${checkUrl(c.url).origin}/api/v1/send/message`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-server-api-key': c.api_key }, body, timeoutMs: 20_000 });
      let answer: { status?: string; data?: { message_id?: string; code?: string; message?: string } } = {};
      try { answer = JSON.parse(response.body); } catch { /* handled below */ }
      if (answer.status !== 'success') throw new ProviderError(answer.data?.message ?? answer.data?.code ?? `Postal answered ${response.status}`, { permanent: response.status < 500 && Boolean(answer.status), status: response.status });
      return { id: String(answer.data?.message_id ?? mail.id) };
    }
    case 'smtp': {
      try {
        const info = await (await smtp(c, dkim)).sendMail(mime(mail));
        if (info.rejected?.length) throw new ProviderError(`The server refused ${mail.to}`, { permanent: true, gone: true });
        return { id: info.messageId.replace(/^<|>$/g, '') };
      } catch (error) {
        if (error instanceof ProviderError) throw error;
        const e = error as { responseCode?: number; code?: string; message: string };
        const recipient = e.code === 'EENVELOPE' || (e.responseCode === 550 && /recipient|mailbox|user|address/i.test(e.message));
        throw new ProviderError(e.message, { permanent: Boolean(e.responseCode && e.responseCode >= 500), gone: Boolean(recipient && e.responseCode && e.responseCode >= 500), status: e.responseCode });
      }
    }
    case 'n8n_email': {
      const response = await safeFetch(c.url, { method: 'POST', headers: { 'content-type': 'application/json', ...(c.secret ? { 'x-studio-secret': c.secret } : {}) }, body: JSON.stringify({ message_id: mail.id, from: address(mail.from), to: mail.to, reply_to: mail.replyTo, subject: mail.subject, html: mail.html, text: mail.text, headers: mail.headers }), timeoutMs: 20_000 });
      if (response.status < 200 || response.status >= 300) throw new ProviderError(`The workflow answered ${response.status}`, { permanent: response.status === 404 || response.status === 401, status: response.status });
      return { id: mail.id };
    }
    default:
      throw new ProviderError('No email service is connected. Connect one under Integrations.', { permanent: true });
  }
}

/** A harmless call that proves the credentials work. */
export async function testEmail(kind: string, c: Credentials): Promise<string> {
  switch (kind) {
    case 'resend': {
      try {
        const { data } = await api<{ data?: { name: string; status: string }[] }>('https://api.resend.com/domains', { headers: { authorization: `Bearer ${c.api_key}` } });
        const ready = (data.data ?? []).filter((d) => d.status === 'verified').map((d) => d.name);
        return ready.length ? `Connected. Verified domains: ${ready.join(', ')}.` : 'Connected, but no domain is verified in Resend yet.';
      } catch (error) {
        if (error instanceof ProviderError && /restricted|only send/i.test(error.message)) return 'Connected with a sending-only key.';
        throw error;
      }
    }
    case 'ses': {
      const { data } = await ses<{ ProductionAccessEnabled?: boolean; SendQuota?: { Max24HourSend: number } }>(c, 'GET', '/v2/email/account');
      return data.ProductionAccessEnabled ? `Connected. Daily limit: ${data.SendQuota?.Max24HourSend ?? 'unknown'}.` : 'Connected, but this account is still in the SES sandbox and can only email verified addresses.';
    }
    case 'smtp':
      try { await (await smtp(c)).verify(); return 'Connected. The server accepted the sign-in.'; } catch (error) { throw new ProviderError((error as Error).message); }
    case 'postal': {
      const response = await safeFetch(`${checkUrl(c.url).origin}/api/v1/messages/message`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-server-api-key': c.api_key }, body: '{"id":0}' });
      if (/InvalidServerAPIKey|AccessDenied|ServerSuspended/.test(response.body)) throw new ProviderError('Postal did not accept this API credential.');
      if (response.status !== 200 || !response.body.includes('"status"')) throw new ProviderError(`This does not look like a Postal server (it answered ${response.status}).`);
      return 'Connected. Postal accepted the credential.';
    }
    case 'n8n_email': checkUrl(c.url); return 'The address looks right. Send yourself a test email to check the workflow.';
    default: return 'Nothing to check.';
  }
}
