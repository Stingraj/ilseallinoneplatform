import { must, rpc, service, siteUrl } from '../db.ts';
import { emptyDesign, walk } from '../design.ts';
import { contactValues, escapeHtml, mergeTags, safeUrl, type MergeValues } from '../merge.ts';
import { money, renderEmail, renderRawEmail, toPlainText, type EmailContext, type FeedItem } from '../render.ts';
import { cleanHtml } from '../sanitize.ts';
import { sign } from '../tokens.ts';
import type { Campaign, Contact, Design, Message, MessagePayload, Product, Step, Workspace } from '../types.ts';

/** What one message says, before it is personalised. */
export interface Content {
  subject: string; preheader: string; design: Design | null; html: string | null; body: string; url: string;
  from_name: string; from_email: string; reply_to: string;
  template?: string; language?: string;
  track_opens: boolean; track_clicks: boolean; utm: string | null; feed?: FeedItem[];
}

const pick = (...values: (string | null | undefined)[]) => values.find((v) => v && v.trim()) ?? '';
/** "fr-CA" also uses the "fr" translation. */
export function translationFor<T>(all: Record<string, T> | null | undefined, language: string | null | undefined): T | undefined {
  const wanted = language?.toLowerCase();
  return wanted && all ? all[wanted] ?? all[wanted.split(/[-_]/)[0]] : undefined;
}

export function campaignContent(campaign: Campaign, workspace: Workspace, variant: string | null, language: string | null): Content {
  const v = campaign.ab?.variants.find((x) => x.key === variant);
  const t = translationFor(campaign.translations, language);
  return {
    subject: pick(t?.subject, v?.subject, campaign.subject), preheader: pick(t?.preheader, v?.preheader, campaign.preheader),
    design: t?.design ?? v?.design ?? campaign.design, html: t?.design || v?.design ? null : campaign.html, body: pick(t?.body, v?.body, campaign.body), url: campaign.link_url ?? '',
    from_name: pick(v?.from_name, campaign.from_name, workspace.from_name, workspace.name), from_email: pick(campaign.from_email, workspace.from_email), reply_to: pick(campaign.reply_to, workspace.reply_to),
    template: campaign.channel === 'whatsapp' ? campaign.subject : undefined, language: campaign.channel === 'whatsapp' ? campaign.preheader : undefined,
    track_opens: campaign.track_opens, track_clicks: campaign.track_clicks, utm: campaign.utm ? campaign.name : null, feed: (campaign.rss as { items?: FeedItem[] } | null)?.items,
  };
}
export function stepContent(step: Step, workspace: Workspace, journey: string): Content {
  const c = step.config as MessagePayload & { template?: string; language?: string; link_url?: string };
  return { subject: c.subject ?? '', preheader: c.preheader ?? '', design: c.design ? { ...c.design, theme: { ...emptyDesign(workspace.brand).theme, ...c.design.theme } } : null, html: c.html ?? null, body: c.body ?? '', url: c.link_url ?? '', from_name: pick(c.from_name, workspace.from_name, workspace.name), from_email: pick(c.from_email, workspace.from_email), reply_to: pick(c.reply_to, workspace.reply_to), template: c.template, language: c.language, track_opens: true, track_clicks: true, utm: journey };
}
export function payloadContent(p: MessagePayload, workspace: Workspace): Content {
  return { subject: p.subject ?? '', preheader: p.preheader ?? '', design: p.design ?? null, html: p.html ?? null, body: p.body ?? p.text ?? '', url: p.url ?? '', from_name: pick(p.from_name, workspace.from_name, workspace.name), from_email: pick(p.from_email, workspace.from_email), reply_to: pick(p.reply_to, workspace.reply_to), track_opens: false, track_clicks: false, utm: null };
}

const slug = (text: string) => text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

export function withUtm(url: string, source: string, medium: string, campaign: string): string {
  if (!/^https?:\/\//i.test(url) || /[?&]utm_/i.test(url)) return url;
  const [address, hash] = url.split('#', 2);
  return `${address}${address.includes('?') ? '&' : '?'}utm_source=${encodeURIComponent(source)}&utm_medium=${medium}&utm_campaign=${encodeURIComponent(campaign)}${hash === undefined ? '' : `#${hash}`}`;
}

interface CartItem { title?: string; quantity?: number; price?: number; image_url?: string }
/** Tags that come from what started a journey: the cart, the order, or the fields of a custom event. */
export function contextValues(context: Record<string, unknown> | null | undefined): { values: MergeValues; html: MergeValues } {
  const data = (context?.event ?? {}) as Record<string, unknown>;
  const values: MergeValues = {};
  for (const [key, value] of Object.entries(data)) if (['string', 'number', 'boolean'].includes(typeof value)) values[`event.${key.toLowerCase()}`] = String(value);
  const items = Array.isArray(data.items) ? (data.items as CartItem[]) : [];
  const currency = typeof data.currency === 'string' ? data.currency : 'USD';
  values.cart_url = values.order_url = safeUrl(data.url);
  values.cart_total = values.order_total = data.total === undefined ? '' : money(data.total as number, currency);
  const rows = items.slice(0, 20).map((i) => `<tr><td style="padding:8px 0;border-bottom:1px solid #E5E5E0">${escapeHtml(i.title)}${Number(i.quantity) > 1 ? ` &times; ${Number(i.quantity)}` : ''}</td><td align="right" style="padding:8px 0;border-bottom:1px solid #E5E5E0">${escapeHtml(money(i.price, currency))}</td></tr>`).join('');
  const html = { cart_items: rows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:16px">${rows}</table>` : '' };
  return { values, html: { ...html, order_items: html.cart_items } };
}

export interface Composed { subject: string; html: string; text: string; body: string; url: string; unsubscribe: string; preferences: string }

/**
 * Builds the finished message for one person. "record" is the row in the queue: its id signs the tracking links. In a
 * preview there is no record, so links are plain and nothing is counted.
 */
export async function compose(input: { workspace: Workspace; content: Content; contact: Partial<Contact> | null; message?: Pick<Message, 'id' | 'kind' | 'channel'> | null; context?: Record<string, unknown> | null; data?: Record<string, string> | null; forWeb?: boolean }): Promise<Composed> {
  const { workspace, content, contact, message, forWeb } = input;
  const site = siteUrl();
  const marketing = message?.kind !== 'transactional';
  const link = (kind: string, parts: string[]) => `${site}/e/${kind}/${sign(kind, parts)}`;
  const real = Boolean(message && contact?.id);
  const unsubscribe = real ? link('u', [message!.id, contact!.id!, message!.channel]) : `${site}/e/u/preview`;
  const preferences = real ? link('p', [contact!.id!, message!.id]) : `${site}/e/p/preview`;
  const view = message ? link('v', [message.id]) : '';
  const extra = contextValues(input.context);
  const now = new Date();
  const values: MergeValues = {
    ...contactValues(contact), ...extra.values, ...Object.fromEntries(Object.entries(input.data ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)])),
    unsubscribe_url: unsubscribe, preferences_url: preferences, view_url: view, company: workspace.name, year: String(now.getFullYear()), date: new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(now),
  };
  const subject = mergeTags(content.subject, values, 'text').replace(/\s+/g, ' ').trim();
  const track = Boolean(message && message.kind === 'marketing' && content.track_clicks && !forWeb);
  const campaign = content.utm ? slug(content.utm) : '';
  const change = (url: string) => {
    if (!/^https?:\/\//i.test(url) || url.startsWith(`${site}/e/`)) return url;
    const target = campaign ? withUtm(url, workspace.slug, message?.channel ?? 'email', campaign) : url;
    return track ? `${site}/e/c/${sign('c', [message!.id, target])}` : target;
  };
  const body = mergeTags(content.body, values, 'text').trim();
  if (message && message.channel !== 'email') return { subject, html: '', text: body, body, url: content.url ? change(safeUrl(mergeTags(content.url, values, 'text'))) : '', unsubscribe, preferences };

  let recommendations: Product[] | undefined;
  let count = 0;
  walk(content.design?.blocks ?? [], (block) => { if (block.type === 'recommendations') count = Math.max(count, Number(block.props.count) || 3); });
  if (count) recommendations = contact?.id ? await rpc<Product[]>('mk_recommend', { ws: workspace.id, p_contact: contact.id, p_limit: count }) : await must<Product[]>(service().from('mk_products').select('*').eq('workspace_id', workspace.id).eq('in_stock', true).limit(count));

  const hidden = Boolean(workspace.white_label.hide_branding) || workspace.is_studio;
  const ctx: EmailContext = {
    sanitize: cleanHtml, site, values, htmlValues: extra.html, contact, recommendations, feed: content.feed, subject, preheader: mergeTags(content.preheader, values, 'text'), language: contact?.language ?? undefined, link: change,
    pixel: message && message.kind === 'marketing' && content.track_opens && !forWeb ? link('o', [message.id]) : undefined,
    footer: marketing
      ? { company: workspace.name, address: workspace.postal_address ?? '', unsubscribe, preferences, view: forWeb ? undefined : view, credit: hidden ? undefined : `Sent with ${productName()}` }
      : { company: workspace.name, address: workspace.postal_address ?? '' },
  };
  const html = content.design ? renderEmail(content.design, ctx) : content.html ? renderRawEmail(content.html, ctx) : renderEmail({ ...emptyDesign(workspace.brand), blocks: [{ id: 'body', type: 'text', props: { html: content.body.split(/\n{2,}/).map((x) => `<p>${escapeHtml(x).replace(/\n/g, '<br>')}</p>`).join('') } }] }, ctx);
  return { subject, html, text: toPlainText(html), body, url: '', unsubscribe, preferences };
}

export const productName = () => process.env.NEXT_PUBLIC_PLATFORM_NAME || 'Linnet';
