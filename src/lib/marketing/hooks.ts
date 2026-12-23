import { createHmac, createPublicKey, createVerify, verify as verifyRsa, X509Certificate } from 'node:crypto';
import { sameText } from './tokens.ts';

/** Signature checks for the services that call us. All of them work on the raw body. */

export function checkSvix(secret: string, headers: Headers, body: string, now = Date.now()): boolean {
  const id = headers.get('svix-id');
  const time = headers.get('svix-timestamp');
  if (!id || !time || Math.abs(now / 1000 - Number(time)) > 300) return false;
  const expected = createHmac('sha256', Buffer.from(secret.replace(/^whsec_/, ''), 'base64')).update(`${id}.${time}.${body}`).digest('base64');
  return (headers.get('svix-signature') ?? '').split(' ').some((part) => part.startsWith('v1,') && sameText(part.slice(3), expected));
}

export const checkHmac = (secret: string, body: string, given: string | null, encoding: 'base64' | 'hex' = 'base64') => Boolean(given) && sameText(createHmac('sha256', secret).update(body).digest(encoding), given!);

/** Twilio signs the full address followed by every field in alphabetical order. */
export function checkTwilio(token: string, url: string, fields: Record<string, string>, given: string | null): boolean {
  const text = url + Object.keys(fields).sort().map((k) => k + fields[k]).join('');
  return Boolean(given) && sameText(createHmac('sha1', token).update(text).digest('base64'), given!);
}

export function checkPostal(publicKey: string, headers: Headers, body: string): boolean {
  const bare = publicKey.trim();
  // Postal shows its key as the bare base64 of a DKIM record; a PEM block works too.
  const pem = bare.includes('BEGIN') ? bare : `-----BEGIN PUBLIC KEY-----\n${bare.replace(/^.*p=/, '').replace(/[;\s]/g, '').replace(/(.{64})/g, '$1\n')}\n-----END PUBLIC KEY-----`;
  try {
    const key = createPublicKey(pem);
    const strong = headers.get('x-postal-signature-256');
    if (strong) return verifyRsa('RSA-SHA256', Buffer.from(body), key, Buffer.from(strong, 'base64'));
    const old = headers.get('x-postal-signature');
    return Boolean(old) && verifyRsa('RSA-SHA1', Buffer.from(body), key, Buffer.from(old!, 'base64'));
  } catch { return false; }
}

export interface SnsMessage { Type: string; MessageId: string; TopicArn: string; Message: string; Timestamp: string; Subject?: string; Token?: string; SubscribeURL?: string; Signature: string; SignatureVersion: string; SigningCertURL: string }
export const SNS_CERT = /^https:\/\/sns\.[a-z0-9-]+\.amazonaws\.com(\.cn)?\/SimpleNotificationService-[a-z0-9]+\.pem$/;
export const SNS_SUBSCRIBE = /^https:\/\/sns\.[a-z0-9-]+\.amazonaws\.com(\.cn)?\//;
export function checkSns(message: SnsMessage, certificate: string): boolean {
  const keys = message.Type === 'Notification' ? ['Message', 'MessageId', 'Subject', 'Timestamp', 'TopicArn', 'Type'] : ['Message', 'MessageId', 'SubscribeURL', 'Timestamp', 'Token', 'TopicArn', 'Type'];
  const text = keys.filter((k) => message[k as keyof SnsMessage] !== undefined && message[k as keyof SnsMessage] !== null).map((k) => `${k}\n${message[k as keyof SnsMessage]}\n`).join('');
  try {
    const cert = new X509Certificate(certificate);
    return createVerify(message.SignatureVersion === '2' ? 'RSA-SHA256' : 'RSA-SHA1').update(text).verify(cert.publicKey, message.Signature, 'base64');
  } catch { return false; }
}

export const wantsStop = (text: string) => /^\s*(stop|stopall|stop all|unsubscribe|cancel|end|quit|arret|baja|stopp)\s*[.!]?\s*$/i.test(text);
export const wantsStart = (text: string) => /^\s*(start|unstop|yes)\s*[.!]?\s*$/i.test(text);
