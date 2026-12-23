import { Resolver } from 'node:dns/promises';

export interface DnsCheck { name: string; host: string; type: 'TXT' | 'CNAME' | 'MX'; value: string; ok: boolean; found: string; help: string; required: boolean }
export type ReadTxt = (host: string) => Promise<string[]>;

const resolver = new Resolver({ timeout: 4000, tries: 2 });
const readTxt: ReadTxt = async (host) => {
  try { return (await resolver.resolveTxt(host)).map((chunks) => chunks.join('')); } catch (error) {
    if (['ENOTFOUND', 'ENODATA', 'NXDOMAIN'].includes((error as { code?: string }).code ?? '')) return [];
    throw new Error('The DNS lookup did not work. Try again in a minute.');
  }
};

const SPF_INCLUDE: Record<string, string> = { resend: 'include:amazonses.com', ses: 'include:amazonses.com' };

/** What must be published for mail from a domain to be trusted, and whether it is there now. */
export async function checkSendingDomain(domain: { hostname: string; verify_token: string; dkim_selector?: string | null; dkim_public?: string | null }, provider: string, read: ReadTxt = readTxt): Promise<{ verified: boolean; checks: DnsCheck[] }> {
  const host = domain.hostname;
  const ownDkim = Boolean(domain.dkim_selector && domain.dkim_public) && provider === 'smtp';
  const [proof, spf, dmarc, dkim] = await Promise.all([read(`_mk-verify.${host}`), read(host), read(`_dmarc.${host}`), ownDkim ? read(`${domain.dkim_selector}._domainkey.${host}`) : Promise.resolve([])]);
  const spfRecords = spf.filter((r) => /^v=spf1(\s|$)/i.test(r));
  const include = SPF_INCLUDE[provider];
  const spfOk = spfRecords.length === 1 && (!include || provider === 'resend' || spfRecords[0].includes(include));
  const checks: DnsCheck[] = [
    { name: 'Ownership', host: `_mk-verify.${host}`, type: 'TXT', value: domain.verify_token, ok: proof.includes(domain.verify_token), found: proof[0] ?? '', required: true, help: 'Proves that this domain is yours.' },
    { name: 'SPF', host, type: 'TXT', value: spfRecords[0] && include && !spfRecords[0].includes(include) ? spfRecords[0].replace(/\s*[~?+-]all\s*$/i, '') + ` ${include} ~all` : `v=spf1 ${include ?? 'mx a'} ~all`, ok: spfOk, found: spfRecords.join(' | '), required: false, help: spfRecords.length > 1 ? 'There are two SPF records. Combine them into one: two cancel each other out.' : 'Lists the servers that may send for this domain.' },
    { name: 'DMARC', host: `_dmarc.${host}`, type: 'TXT', value: `v=DMARC1; p=none; rua=mailto:postmaster@${host}`, ok: dmarc.some((r) => /^v=DMARC1/i.test(r)), found: dmarc[0] ?? '', required: true, help: 'Gmail and Yahoo require this from anyone who sends newsletters.' },
  ];
  if (ownDkim) checks.push({ name: 'DKIM', host: `${domain.dkim_selector}._domainkey.${host}`, type: 'TXT', value: `v=DKIM1; k=rsa; p=${domain.dkim_public}`, ok: dkim.some((r) => r.replace(/\s/g, '').includes(`p=${domain.dkim_public}`)), found: dkim[0]?.slice(0, 60) ?? '', required: true, help: 'Signs every email so it cannot be altered or faked.' });
  return { verified: checks.every((c) => c.ok || !c.required), checks };
}

/** Pointing here is not proof: a customer may have connected a name that nobody has claimed yet. The TXT record is. */
export async function checkWebDomain(domain: { hostname: string; verify_token: string }, target: string, read: ReadTxt = readTxt, points = pointsHere): Promise<{ verified: boolean; found: string; proven: boolean }> {
  const [proof, address] = await Promise.all([read(`_mk-verify.${domain.hostname}`), points(domain.hostname, target)]);
  const proven = proof.includes(domain.verify_token);
  return { verified: proven && address.verified, found: address.found, proven };
}
async function pointsHere(hostname: string, target: string): Promise<{ verified: boolean; found: string }> {
  try {
    const names = (await resolver.resolveCname(hostname)).map((n) => n.replace(/\.$/, '').toLowerCase());
    return { verified: names.some((n) => n === target || n.endsWith('.vercel-dns.com') || /\.vercel-dns-\d+\.com$/.test(n)), found: names.join(', ') };
  } catch {
    try {
      const ips = await resolver.resolve4(hostname);
      return { verified: ips.includes('76.76.21.21') || ips.some((ip) => ip.startsWith('216.198.79.') || ip.startsWith('64.29.17.')), found: ips.join(', ') };
    } catch { return { verified: false, found: '' }; }
  }
}
