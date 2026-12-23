/** Coarse device name for reports. Mail privacy proxies are named as such instead of being counted as a device. */
export function deviceOf(agent: string | null): string {
  const ua = agent ?? '';
  if (/GoogleImageProxy|ggpht/i.test(ua)) return 'Gmail';
  if (/YahooMailProxy/i.test(ua)) return 'Yahoo Mail';
  if (/^Mozilla\/5\.0$/.test(ua.trim())) return 'Apple Mail (private)';
  if (/iPad|Tablet|Nexus (7|10)|SM-T/i.test(ua)) return 'Tablet';
  if (/iPhone|Android|Mobile/i.test(ua)) return 'Phone';
  if (/Outlook|MSOffice/i.test(ua)) return 'Outlook';
  if (/Windows|Macintosh|X11|Linux/i.test(ua)) return 'Computer';
  return 'Unknown';
}
/** Security scanners open every link before the reader does; their visits must not count as clicks. */
export const isScanner = (agent: string | null, method = 'GET') =>
  method === 'HEAD' || !agent || /bot|crawl|spider|scanner|preview|barracuda|mimecast|proofpoint|urldefense|safelinks|fireeye|symantec|headless|python-requests|curl|wget|go-http|java\/|okhttp|axios|node-fetch|undici/i.test(agent);
