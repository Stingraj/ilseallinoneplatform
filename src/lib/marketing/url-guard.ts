import { lookup as dnsLookup } from 'node:dns';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';

/**
 * Requests to addresses that people type in (webhooks, RSS feeds, mail servers). The address is checked at the moment
 * of connecting, so neither a redirect nor a changed DNS record can reach this server's private network.
 */
const blocked = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]] as const) blocked.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [['::', 128], ['::1', 128], ['64:ff9b::', 96], ['100::', 64], ['2001:db8::', 32], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) blocked.addSubnet(net, bits, 'ipv6');

/** Local testing only: lets the end-to-end stack talk to its own fake services. Never honoured in production builds on Vercel. */
const localAllowed = () => process.env.MARKETING_ALLOW_LOCAL === '1' && !process.env.VERCEL;

export function isPrivateAddress(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  const ip = mapped ?? address;
  const kind = isIP(ip);
  if (kind === 4) return blocked.check(ip, 'ipv4');
  if (kind === 6) return /^::ffff:/i.test(ip) || blocked.check(ip, 'ipv6');
  return true;
}

export class BlockedAddress extends Error {}

export const guardedLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, '', 4);
    const list = Array.isArray(addresses) ? addresses : [];
    if (!list.length || (!localAllowed() && list.some((a) => isPrivateAddress(a.address)))) return callback(new BlockedAddress('This address points to a private network.'), '', 4);
    if ((options as { all?: boolean }).all) return (callback as unknown as (e: null, a: typeof list) => void)(null, list);
    callback(null, list[0].address, list[0].family);
  });
};

/** The address to connect to for a host someone entered, or an error when it is private. */
export function resolvePublic(host: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (isIP(host)) return isPrivateAddress(host) && !localAllowed() ? reject(new BlockedAddress('This address points to a private network.')) : resolve(host);
    guardedLookup(host, { family: 0 }, (error, address) => (error ? reject(error) : resolve(String(address))));
  });
}

export function checkUrl(input: string): URL {
  let url: URL;
  try { url = new URL(input); } catch { throw new BlockedAddress('Enter a full web address, starting with https://'); }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && localAllowed())) throw new BlockedAddress('The address must start with https://');
  if (url.username || url.password) throw new BlockedAddress('Remove the username and password from the address.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!localAllowed() && (isIP(host) ? isPrivateAddress(host) : !host.includes('.') || /\.(local|internal|localhost)$/i.test(host))) throw new BlockedAddress('This address points to a private network.');
  return url;
}

export interface SafeResponse { status: number; headers: IncomingMessage['headers']; body: string; /** The same answer unread, for pictures. */ bytes: Buffer; url: string }

export async function safeFetch(input: string, options: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number; maxBytes?: number; redirects?: number } = {}): Promise<SafeResponse> {
  const url = checkUrl(input);
  const { method = 'GET', headers = {}, body, timeoutMs = 10_000, maxBytes = 2_000_000, redirects = 3 } = options;
  const response = await new Promise<SafeResponse>((resolve, reject) => {
    const send = url.protocol === 'https:' ? httpsRequest : httpRequest;
    const req = send(url, { method, headers: { 'user-agent': 'MarketingPlatform/1.0', ...headers, ...(body === undefined ? {} : { 'content-length': String(Buffer.byteLength(body)) }) }, lookup: guardedLookup, signal: AbortSignal.timeout(timeoutMs) }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxBytes) { res.destroy(new Error('The response is too large.')); return; }
        chunks.push(chunk);
      });
      res.on('end', () => { const bytes = Buffer.concat(chunks); resolve({ status: res.statusCode ?? 0, headers: res.headers, body: bytes.toString('utf8'), bytes, url: url.href }); });
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(body);
  });
  if (response.status >= 300 && response.status < 400 && response.headers.location) {
    if (method !== 'GET') return response; // a signed webhook is never forwarded somewhere else
    if (redirects <= 0) throw new Error('Too many redirects.');
    return safeFetch(new URL(response.headers.location, url).href, { ...options, redirects: redirects - 1 });
  }
  return response;
}
