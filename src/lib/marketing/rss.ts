import { XMLParser } from 'fast-xml-parser';
import type { FeedItem } from './render.ts';
import type { RssSettings } from './types.ts';

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', processEntities: true, htmlEntities: true });
const list = <T,>(value: T | T[] | undefined): T[] => (value === undefined ? [] : Array.isArray(value) ? value : [value]);
const text = (value: unknown): string => (value && typeof value === 'object' ? text((value as Record<string, unknown>)['#text']) : value === undefined || value === null ? '' : String(value));
const plain = (html: string, max = 280) => {
  const words = html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
  return words.length > max ? `${words.slice(0, max).replace(/\s+\S*$/, '')}…` : words;
};

/** RSS 2.0 and Atom, newest first. */
export function parseFeed(xml: string): { title: string; items: FeedItem[] } {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('This feed uses a document type definition, which is not accepted.');
  const root = parser.parse(xml) as Record<string, Record<string, unknown>>;
  const channel = (root.rss?.channel ?? root['rdf:RDF']?.channel) as Record<string, unknown> | undefined;
  const feed = channel ?? root.feed;
  if (!feed) throw new Error('This address does not return an RSS or Atom feed.');
  const raw = list((channel?.item ?? root['rdf:RDF']?.item ?? root.feed?.entry) as Record<string, unknown>[] | undefined);
  const items = raw.map((entry): FeedItem => {
    const links = list(entry.link as unknown) as (string | Record<string, string>)[];
    const atom = links.find((l) => typeof l === 'object' && (!l['@rel'] || l['@rel'] === 'alternate')) as Record<string, string> | undefined;
    const link = atom?.['@href'] ?? text(links[0]);
    const html = text(entry['content:encoded']) || text(entry.content) || text(entry.description) || text(entry.summary);
    const media = ['media:content', 'media:thumbnail', 'enclosure'].flatMap((key) => list(entry[key] as Record<string, string> | Record<string, string>[] | undefined)).find((m) => m?.['@url'] && !/audio|video/.test(m['@type'] ?? m['@medium'] ?? ''));
    const when = Date.parse(text(entry.pubDate) || text(entry.published) || text(entry.updated) || text(entry['dc:date']));
    return { title: plain(text(entry.title), 200), link, summary: plain(text(entry.description) || text(entry.summary) || html), image: media?.['@url'] ?? /<img[^>]+src=["']([^"']+)/i.exec(html)?.[1], date: Number.isNaN(when) ? undefined : new Date(when).toISOString(), guid: text(entry.guid) || text(entry.id) || link };
  }).filter((item) => item.title && /^https?:\/\//.test(item.link));
  if (items.every((item) => item.date)) items.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  return { title: text((feed as Record<string, unknown>).title), items };
}

/** Everything newer than the last item that was sent. The very first run sends only the latest few. */
export function newItems(items: FeedItem[], lastGuid: string | undefined, max = 10): FeedItem[] {
  if (!lastGuid) return items.slice(0, Math.min(3, max));
  const at = items.findIndex((item) => item.guid === lastGuid);
  return (at === -1 ? items : items.slice(0, at)).slice(0, max);
}

const parts = (date: Date, timeZone: string) => {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short', hourCycle: 'h23' });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { year: +p.year, month: +p.month, day: +p.day, hour: +p.hour, minute: +p.minute, second: +p.second, weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
};
export function zoneOrUtc(timeZone: string | null | undefined): string {
  try { new Intl.DateTimeFormat('en', { timeZone: timeZone || 'UTC' }); return timeZone || 'UTC'; } catch { return 'UTC'; }
}
/** The instant when clocks in a time zone show the given date and time. */
export function zonedTime(year: number, month: number, day: number, hour: number, minute: number, timeZone: string): Date {
  const wanted = Date.UTC(year, month - 1, day, hour, minute);
  let guess = wanted;
  for (let i = 0; i < 3; i++) {
    const p = parts(new Date(guess), timeZone);
    const shown = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    if (shown === wanted) break;
    guess += wanted - shown;
  }
  return new Date(guess);
}
/** Next time the clock shows hour:minute, optionally only on some weekdays (0 = Sunday) or on a day of the month. */
export function nextLocal(now: Date, timeZone: string, hour: number, minute = 0, on: { weekdays?: number[]; monthday?: number } = {}): Date {
  const zone = zoneOrUtc(timeZone);
  const today = parts(now, zone);
  for (let add = 0; add <= 62; add++) {
    const day = new Date(Date.UTC(today.year, today.month - 1, today.day + add));
    const [y, m, d] = [day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate()];
    if (on.weekdays?.length && !on.weekdays.includes(day.getUTCDay())) continue;
    if (on.monthday && d !== Math.min(on.monthday, new Date(Date.UTC(y, m, 0)).getUTCDate())) continue;
    const at = zonedTime(y, m, d, hour, minute, zone);
    if (at > now) return at;
  }
  return new Date(now.getTime() + 86400000);
}
export const nextRssRun = (rss: Pick<RssSettings, 'every' | 'weekday' | 'monthday' | 'hour'>, timeZone: string, now = new Date()) =>
  nextLocal(now, timeZone, Number(rss.hour) || 0, 0, rss.every === 'week' ? { weekdays: [Number(rss.weekday ?? 1)] } : rss.every === 'month' ? { monthday: Number(rss.monthday ?? 1) } : {});
