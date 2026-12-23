import type { SupabaseClient } from '@supabase/supabase-js';
import type { Campaign } from './types';

export interface Overview {
  sent: number; delivered: number; opened: number; clicked: number; bounced: number; complained: number; unsubscribed: number; orders: number; revenue: number; attributed: number; subscribers: number; contacts: number; joined: number; left: number;
  series: { day: string; sent: number; opened: number; clicked: number; joined: number; left: number; revenue: number }[] | null;
  devices: Named[]; countries: Named[]; lifecycle: (Named & { spent: number })[]; sources: Named[];
}
export interface Named { name: string; people: number }
export interface CampaignStats { campaign_id: string; variant: string | null; recipients: number; sent: number; delivered: number; opened: number; clicked: number; bounced: number; complained: number; unsubscribed: number; failed: number; waiting: number; opens_total: number; clicks_total: number; revenue: number }

export const RANGES = [{ value: '7', label: 'Last 7 days' }, { value: '30', label: 'Last 30 days' }, { value: '90', label: 'Last 90 days' }, { value: '365', label: 'Last 12 months' }];
export function rangeOf(days: string | undefined) {
  const n = RANGES.some((r) => r.value === days) ? Number(days) : 30;
  const to = new Date();
  const from = new Date(to.getTime() - n * 86400_000);
  return { days: n, from: from.toISOString(), to: to.toISOString(), before: new Date(from.getTime() - n * 86400_000).toISOString() };
}
export const daysAgo = (days: number) => new Date(Date.now() - days * 86400_000).toISOString();
export const minutesSince = (iso: string) => (Date.now() - new Date(iso).getTime()) / 60_000;
export const dayLabel = (iso: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(iso));

/** Long ranges are shown per week, so a year is 52 readable points instead of 365. */
export function condense(series: NonNullable<Overview['series']>) {
  if (series.length <= 92) return series;
  const weeks: typeof series = [];
  series.forEach((d, i) => { if (i % 7 === 0) weeks.push({ ...d }); else { const w = weeks[weeks.length - 1]; for (const k of ['sent', 'opened', 'clicked', 'joined', 'left', 'revenue'] as const) w[k] += d[k]; } });
  return weeks;
}

export interface Advice { text: string; href?: string; action?: string }
/** Suggestions that come straight from this workspace's own numbers. Each says which number it is based on. */
export function adviceFrom(now: Overview, campaigns: (Pick<Campaign, 'id' | 'name' | 'subject' | 'started_at'> & { stats?: CampaignStats })[], extra: { journeys: string[]; forms: number; quiet: number }): Advice[] {
  const out: Advice[] = [];
  const sent = campaigns.filter((c) => c.stats && c.stats.delivered >= 20);
  const rate = (c: (typeof sent)[number]) => c.stats!.opened / c.stats!.delivered;
  if (sent.length >= 4) {
    const short = sent.filter((c) => c.subject.length <= 40);
    const long = sent.filter((c) => c.subject.length > 40);
    const mean = (list: typeof sent) => list.reduce((sum, c) => sum + rate(c), 0) / list.length;
    if (short.length >= 2 && long.length >= 2 && Math.abs(mean(short) - mean(long)) > 0.03) out.push({ text: `Your ${mean(short) > mean(long) ? 'short' : 'long'} subject lines are opened more: ${(Math.max(mean(short), mean(long)) * 100).toFixed(0)}% against ${(Math.min(mean(short), mean(long)) * 100).toFixed(0)}%, over ${sent.length} campaigns.` });
    const best = [...sent].sort((a, b) => rate(b) - rate(a))[0];
    out.push({ text: `“${best.subject || best.name}” was opened by ${(rate(best) * 100).toFixed(0)}% of its readers, the best of your recent campaigns. Send it again to people who missed it, or build on the subject.`, href: `/studio/marketing/campaigns/${best.id}`, action: 'Open its report' });
  }
  if (now.sent >= 100 && now.bounced / now.sent > 0.02) out.push({ text: `${((now.bounced / now.sent) * 100).toFixed(1)}% of your emails bounced. Above 2%, mailbox providers start to distrust a sender. Check where the newest addresses came from.`, href: '/studio/marketing/audience?status=cleaned', action: 'See bounced contacts' });
  if (now.delivered >= 100 && now.unsubscribed / now.delivered > 0.01) out.push({ text: `${now.unsubscribed} people unsubscribed, which is more than 1% of what you sent. Writing less often, or only to people with a matching interest, usually helps.`, href: '/studio/marketing/settings', action: 'Set a limit per contact' });
  if (extra.quiet >= 20) out.push({ text: `${extra.quiet} subscribers have not opened anything for 120 days. A win-back journey asks whether they want to stay.`, href: '/studio/marketing/journeys', action: 'Start a win-back journey' });
  if (!extra.journeys.includes('subscribed') && now.contacts > 0) out.push({ text: 'New subscribers get no welcome yet. A welcome email is usually the most opened one you send.', href: '/studio/marketing/journeys', action: 'Set up a welcome series' });
  if (now.orders > 0 && !extra.journeys.includes('order')) out.push({ text: `You had ${now.orders} ${now.orders === 1 ? 'order' : 'orders'} in this period and nothing follows a purchase yet.`, href: '/studio/marketing/journeys', action: 'Thank buyers automatically' });
  if (!extra.forms) out.push({ text: 'You have no live sign-up form, so your audience can only grow by hand.', href: '/studio/marketing/forms', action: 'Make a form' });
  return out.slice(0, 4);
}

const regions = new Intl.DisplayNames(['en'], { type: 'region' });
export const countryName = (code: string) => { try { return /^[A-Z]{2}$/.test(code) ? regions.of(code) ?? code : code; } catch { return code; } };

export interface Counter { views: number; conversions: number; variants: Record<string, { views: number; conversions: number }>; days: Record<string, { views: number; conversions: number }> }
/** Views and conversions of forms and landing pages, added up per item, per variant and per day. */
export async function countersOf(client: SupabaseClient, ids: string[]): Promise<Record<string, Counter>> {
  if (!ids.length) return {};
  const { data } = await client.from('mk_counters').select('entity_id, variant, day, views, conversions').in('entity_id', ids).order('day', { ascending: false }).limit(10_000);
  const all: Record<string, Counter> = {};
  for (const r of data ?? []) {
    const c = (all[r.entity_id] ??= { views: 0, conversions: 0, variants: {}, days: {} });
    for (const sum of [c, (c.variants[r.variant] ??= { views: 0, conversions: 0 }), (c.days[r.day] ??= { views: 0, conversions: 0 })]) { sum.views += r.views; sum.conversions += r.conversions; }
  }
  return all;
}
export const lastDays = (n: number): string[] => Array.from({ length: n }, (_, i) => new Date(Date.now() - (n - 1 - i) * 86_400_000).toISOString().slice(0, 10));

/** Two-proportion z-test, in words. */
export function significance(a?: { views: number; conversions: number }, b?: { views: number; conversions: number }): string {
  if (!a?.views || !b?.views || a.views < 50 || b.views < 50) return 'Wait until each version was seen at least 50 times before you compare them.';
  const pooled = (a.conversions + b.conversions) / (a.views + b.views);
  const error = Math.sqrt(pooled * (1 - pooled) * (1 / a.views + 1 / b.views));
  const z = error ? (b.conversions / b.views - a.conversions / a.views) / error : 0;
  if (Math.abs(z) < 1.96) return 'The difference could still be chance. Let the test run longer.';
  return `Version ${z > 0 ? 'B' : 'A'} does better, and the difference is unlikely to be chance (95% confidence).`;
}
