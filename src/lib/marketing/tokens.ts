import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Signed links and encrypted provider keys. Everything derives from one secret: MARKETING_SECRET, or, when that is not
 * set, the Supabase service-role key (both are server-only). Changing it invalidates links in sent emails and means
 * provider keys must be entered again.
 */
export function masterSecret(): string | null {
  const secret = process.env.MARKETING_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  return secret && secret.length >= 32 ? secret : null;
}
function key(purpose: string): Buffer {
  const secret = masterSecret();
  if (!secret) throw new Error('Set SUPABASE_SERVICE_ROLE_KEY (and ideally MARKETING_SECRET, 32+ characters) to use the marketing platform.');
  return Buffer.from(hkdfSync('sha256', secret, 'marketing', purpose, 32));
}

/** A key for one purpose elsewhere in this project. */
export const derive = (purpose: string) => key(purpose);

const mac = (purpose: string, body: string) => createHmac('sha256', key(purpose)).update(body).digest().subarray(0, 18).toString('base64url');

/** purpose keeps a token for one job from working for another: an open pixel can never unsubscribe anyone. */
export function sign(purpose: string, parts: (string | number)[]): string {
  const body = Buffer.from(JSON.stringify(parts)).toString('base64url');
  return `${body}.${mac(purpose, body)}`;
}
export function verify(purpose: string, token: string): string[] | null {
  const [body, signature, extra] = token.split('.');
  if (!body || !signature || extra !== undefined) return null;
  const expected = Buffer.from(mac(purpose, body));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const parts = JSON.parse(Buffer.from(body, 'base64url').toString()) as unknown;
    return Array.isArray(parts) ? parts.map(String) : null;
  } catch {
    return null;
  }
}

export function seal(value: unknown): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key('secrets'), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return `v1.${Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64url')}`;
}
export function unseal<T = Record<string, string>>(sealed: string | null | undefined): T | null {
  if (!sealed?.startsWith('v1.')) return null;
  try {
    const raw = Buffer.from(sealed.slice(3), 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', key('secrets'), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8')) as T;
  } catch {
    return null;
  }
}

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
export const randomToken = (bytes = 24) => randomBytes(bytes).toString('base64url');
export const hmacHex = (secret: string | Buffer, body: string | Buffer) => createHmac('sha256', secret).update(body).digest('hex');
export function sameText(a: string, b: string): boolean {
  const x = Buffer.from(sha256(a));
  const y = Buffer.from(sha256(b));
  return timingSafeEqual(x, y);
}
/** Visitors' addresses are only ever stored as a keyed hash. */
export const hashAddress = (ip: string | null) => (ip ? createHmac('sha256', key('ip')).update(ip).digest('hex').slice(0, 32) : null);

/** The x-marketing-signature header of a webhook. */
export const signWebhook = (secret: string, body: string, time = Math.floor(Date.now() / 1000)) => `t=${time},v1=${hmacHex(secret, `${time}.${body}`)}`;
