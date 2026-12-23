import type { Block, Contact, Design, FormContent, FormField, MkForm, Product, Theme } from './types.ts';
import { COLUMN_LAYOUTS, DEFAULT_THEME } from './design.ts';
import { escapeHtml as esc, matchesRules, mergeTags, safeUrl, type MergeValues } from './merge.ts';

/**
 * Design JSON → HTML. Emails use nested tables and inline styles because that is what mail clients understand; pages use
 * plain sections. Pure code: the browser editor and the sending engine share it, each passing its own sanitiser.
 */
export type Sanitize = (html: string) => string;
export interface FeedItem { title: string; link: string; summary: string; image?: string; date?: string; guid: string }

export interface RenderContext {
  sanitize: Sanitize;
  /** Base address for relative pictures and links. */
  site: string;
  values?: MergeValues;
  /** Ready-made HTML for tags the platform fills itself, e.g. {{cart_items}}. */
  htmlValues?: MergeValues;
  contact?: Partial<Contact> | null;
  recommendations?: Pick<Product, 'title' | 'image_url' | 'url' | 'price' | 'currency'>[];
  feed?: FeedItem[];
  forms?: Record<string, string>;
}

export interface EmailContext extends RenderContext {
  subject?: string;
  preheader?: string;
  language?: string;
  /** Last step for every link: campaign tags and click tracking. */
  link?: (url: string) => string;
  pixel?: string;
  footer?: { company: string; address: string; unsubscribe?: string; preferences?: string; view?: string; credit?: string; note?: string } | null;
}

export function money(value: number | string | null | undefined, currency = 'USD'): string {
  if (value === null || value === undefined || value === '' || Number.isNaN(Number(value))) return '';
  const amount = Number(value);
  try {
    return new Intl.NumberFormat(currency === 'USD' ? 'en-US' : 'en-GB', { style: 'currency', currency, maximumFractionDigits: Number.isInteger(amount) ? 0 : 2 }).format(amount);
  } catch {
    return `${amount} ${currency}`;
  }
}

const colour = (value: unknown, fallback: string) => (/^#[0-9a-f]{3,8}$/i.test(String(value ?? '')) ? String(value) : fallback);
const number = (value: unknown, fallback: number, min = 0, max = 2000) => { const n = Number(value); return Number.isFinite(n) && value !== '' && value !== null ? Math.min(Math.max(n, min), max) : fallback; };
const align = (value: unknown) => (['left', 'center', 'right'].includes(String(value)) ? String(value) : 'left');
const str = (value: unknown) => (typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value));
const fontOf = (theme: Theme) => str(theme.font).replace(/[<>;{}]/g, '').replace(/"/g, "'") || "Georgia, serif";
export function themeOf(design: Design | null | undefined): Theme {
  const t = { ...DEFAULT_THEME, ...(design?.theme ?? {}) };
  return { ...t, background: colour(t.background, DEFAULT_THEME.background), surface: colour(t.surface, DEFAULT_THEME.surface), text: colour(t.text, DEFAULT_THEME.text), accent: colour(t.accent, DEFAULT_THEME.accent), accentText: colour(t.accentText, DEFAULT_THEME.accentText), radius: number(t.radius, 6, 0, 40), width: number(t.width, 600, 320, 1200) };
}

function absolute(url: unknown, site: string): string {
  const safe = safeUrl(url);
  return safe.startsWith('/') ? site.replace(/\/$/, '') + safe : safe;
}

const HEADING_SIZE = [34, 25, 19];

/* ── Email ──────────────────────────────────────────────────────────────────────────────────────────── */

function emailBlock(block: Block, theme: Theme, ctx: RenderContext, width: number): string {
  if (!matchesRules(ctx.contact ?? {}, ctx.contact ? block.show : null)) return '';
  const x = block.props;
  const side = align(x.align);
  const font = fontOf(theme);
  const cell = (inner: string, extra = '') => `<tr><td align="${side}" style="padding:10px 28px;font-family:${font};color:${theme.text};${extra}">${inner}</td></tr>`;
  const button = (text: string, href: string) =>
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="display:inline-table"><tr><td bgcolor="${theme.accent}" style="background:${theme.accent};border-radius:${theme.radius}px"><a href="${esc(href || '#')}" target="_blank" style="display:inline-block;padding:13px 26px;font-family:${font};font-size:16px;line-height:1.2;color:${theme.accentText};text-decoration:none;font-weight:bold">${esc(text)}</a></td></tr></table>`;
  const picture = (src: string, alt: string, px: number, href?: string) => {
    if (!src) return '';
    const img = `<img src="${esc(src)}" alt="${esc(alt)}" width="${Math.round(px)}" style="display:block;width:100%;max-width:${Math.round(px)}px;height:auto;border:0;margin:${side === 'center' ? '0 auto' : '0'}">`;
    return href ? `<a href="${esc(href)}" target="_blank" style="text-decoration:none">${img}</a>` : img;
  };
  const inner = width - 56;

  switch (block.type) {
    case 'heading': {
      const level = number(x.level, 1, 1, 3);
      return cell(`<h${level} style="margin:0;font-family:${font};font-size:${HEADING_SIZE[level - 1]}px;line-height:1.22;font-weight:bold;color:${theme.text}">${esc(str(x.text))}</h${level}>`);
    }
    case 'text':
      return cell(`<div class="mk-text" style="font-size:16px;line-height:1.6;color:${theme.text}">${styleText(ctx.sanitize(str(x.html)), theme)}</div>`);
    case 'image':
      return cell(picture(absolute(x.src, ctx.site), str(x.alt), (inner * number(x.width, 100, 10, 100)) / 100, absolute(x.href, ctx.site)));
    case 'logo': {
      const src = absolute(x.src, ctx.site);
      return cell(src ? picture(src, str(x.alt) || str(x.text), number(x.width, 140, 30, 400), absolute(x.href, ctx.site)) : `<div style="font-family:${font};font-size:18px;letter-spacing:.02em;font-weight:bold;color:${theme.text}">${esc(str(x.text))}</div>`);
    }
    case 'button':
      return cell(button(str(x.text), absolute(x.href, ctx.site)));
    case 'divider':
      return cell(`<div style="border-top:1px solid ${colour(x.color, '#DDDDD8')};font-size:0;line-height:0">&nbsp;</div>`);
    case 'spacer':
      return `<tr><td height="${number(x.height, 24, 4, 200)}" style="font-size:0;line-height:0">&nbsp;</td></tr>`;
    case 'quote':
      return cell(`<div style="border-left:3px solid ${theme.accent};padding:4px 0 4px 18px;font-size:20px;line-height:1.45;font-style:italic;text-align:left">${esc(str(x.text))}${x.by ? `<div style="font-size:14px;font-style:normal;padding-top:8px;opacity:.75">${esc(str(x.by))}</div>` : ''}</div>`);
    case 'video': {
      const href = absolute(x.href, ctx.site);
      const still = picture(absolute(x.thumbnail, ctx.site), str(x.alt), inner, href);
      return still ? cell(`${still}<div style="padding-top:10px"><a href="${esc(href)}" style="color:${theme.accent};font-size:15px">&#9654;&nbsp;${esc(str(x.alt) || 'Watch the video')}</a></div>`) : '';
    }
    case 'social': {
      const links = (Array.isArray(x.links) ? x.links : []) as { network?: string; href?: string }[];
      const items = links.filter((l) => safeUrl(l.href)).map((l) => `<a href="${esc(absolute(l.href, ctx.site))}" target="_blank" style="color:${theme.accent};font-size:15px;text-decoration:underline">${esc(str(l.network))}</a>`);
      return items.length ? cell(items.join('&nbsp;&nbsp;&middot;&nbsp;&nbsp;')) : '';
    }
    case 'product':
      return cell(card({ title: str(x.title), image: absolute(x.image, ctx.site), href: absolute(x.href, ctx.site), price: str(x.price), description: str(x.description), button: str(x.button) }, theme, inner, picture, button), 'text-align:left');
    case 'recommendations': {
      const items = (ctx.recommendations ?? []).slice(0, number(x.count, 3, 1, 4));
      if (!items.length) return '';
      const each = 100 / items.length;
      const cells = items.map((item) => `<td class="mk-col" valign="top" width="${each}%" style="width:${each}%;padding:0 8px">${card({ title: item.title, image: absolute(item.image_url, ctx.site), href: absolute(item.url, ctx.site), price: money(item.price, item.currency), description: '', button: '' }, theme, inner / items.length - 16, picture, button)}</td>`).join('');
      return `${x.heading ? cell(`<h2 style="margin:0;font-family:${font};font-size:20px">${esc(str(x.heading))}</h2>`) : ''}<tr><td style="padding:10px 20px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${cells}</tr></table></td></tr>`;
    }
    case 'feed': {
      const items = (ctx.feed ?? []).slice(0, number(x.count, 3, 1, 20));
      if (!items.length) return ctx.feed ? '' : cell('<div style="font-size:14px;opacity:.6">New posts from your feed appear here.</div>');
      return items.map((item) => cell(`${x.showImage !== false && item.image ? picture(absolute(item.image, ctx.site), '', inner, safeUrl(item.link)) : ''}<h2 style="margin:12px 0 6px;font-family:${font};font-size:21px;line-height:1.3"><a href="${esc(safeUrl(item.link))}" style="color:${theme.text};text-decoration:none">${esc(item.title)}</a></h2><p style="margin:0 0 8px;font-size:15px;line-height:1.55">${esc(item.summary)}</p><a href="${esc(safeUrl(item.link))}" style="color:${theme.accent};font-size:15px">Read on</a>`)).join('');
    }
    case 'html':
      return cell(ctx.sanitize(str(x.html)));
    case 'columns': {
      const widths = COLUMN_LAYOUTS[str(x.layout)] ?? COLUMN_LAYOUTS['1-1'];
      const cells = widths.map((pct, i) => `<td class="mk-col" valign="top" width="${pct}%" style="width:${pct}%"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${(block.columns?.[i] ?? []).map((child) => emailBlock(child, theme, ctx, (width * pct) / 100)).join('')}</table></td>`).join('');
      return `<tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${cells}</tr></table></td></tr>`;
    }
    default:
      return '';
  }
}

function card(item: { title: string; image: string; href: string; price: string; description: string; button: string }, theme: Theme, width: number, picture: (src: string, alt: string, px: number, href?: string) => string, button: (text: string, href: string) => string) {
  if (!item.title && !item.image) return '';
  return `${picture(item.image, item.title, width, item.href)}<div style="padding-top:12px;font-size:17px;line-height:1.35;font-weight:bold">${esc(item.title)}</div>${item.description ? `<div style="padding-top:4px;font-size:14px;line-height:1.5;opacity:.8">${esc(item.description)}</div>` : ''}${item.price ? `<div style="padding-top:4px;font-size:15px">${esc(item.price)}</div>` : ''}${item.button && item.href ? `<div style="padding-top:12px">${button(item.button, item.href)}</div>` : ''}`;
}

/** Mail clients ignore stylesheets, so paragraph and link styles are written onto each element. */
function styleText(html: string, theme: Theme) {
  return html
    .replace(/<p(?=[\s>])/g, '<p style="margin:0 0 14px"').replace(/<(ul|ol)(?=[\s>])/g, '<$1 style="margin:0 0 14px;padding-left:22px"')
    .replace(/<a(?=\s)(?![^>]*style=)/g, `<a style="color:${theme.accent}"`);
}

const attribute = (value: string) => value.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** Every link is checked again after personalisation, because a contact's own data may have ended up inside it. */
export function rewriteLinks(html: string, change: (url: string) => string = (url) => url): string {
  return html.replace(/(<a\b[^>]*?\shref=)(?:"([^"]*)"|'([^']*)')/gi, (_, before: string, double?: string, single?: string) => {
    const url = safeUrl(attribute(double ?? single ?? ''));
    return `${before}"${esc(url ? change(url) : '#')}"`;
  });
}

function personalise(html: string, ctx: RenderContext) {
  let out = html;
  for (const [key, value] of Object.entries(ctx.htmlValues ?? {})) out = out.split(`{{${key}}}`).join(value);
  return ctx.values ? mergeTags(out, ctx.values) : out;
}

export function renderEmail(design: Design, ctx: EmailContext): string {
  const theme = themeOf(design);
  const rows = design.blocks.map((block) => emailBlock(block, theme, ctx, theme.width)).join('');
  return frame(rows, theme, ctx);
}

function footerHtml(theme: Theme, ctx: EmailContext) {
  const f = ctx.footer;
  if (!f) return '';
  const link = (href: string | undefined, text: string) => (href ? `<a data-mk="keep" href="${esc(href)}" style="color:${theme.text};text-decoration:underline">${text}</a>` : '');
  const links = [link(f.unsubscribe, 'Unsubscribe'), link(f.preferences, 'Change what you get'), link(f.view, 'View in browser')].filter(Boolean).join(' &nbsp;&middot;&nbsp; ');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:${theme.width}px;margin:0 auto"><tr><td align="center" style="padding:22px 28px 34px;font-family:${fontOf(theme)};font-size:12.5px;line-height:1.7;color:${theme.text};opacity:.78">${f.note ? `${esc(f.note)}<br>` : ''}<strong>${esc(f.company)}</strong>${f.address ? `<br>${esc(f.address).replace(/\n/g, ', ')}` : ''}${links ? `<br>${links}` : ''}${f.credit ? `<br>${esc(f.credit)}` : ''}</td></tr></table>`;
}

function frame(rows: string, theme: Theme, ctx: EmailContext) {
  const body = `<!DOCTYPE html>
<html lang="${esc(ctx.language || 'en')}" xmlns:v="urn:schemas-microsoft-com:vml">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting"><meta name="color-scheme" content="light">
<title>${esc(ctx.subject ?? '')}</title>
<style>body{margin:0;padding:0;-webkit-text-size-adjust:100%}img{-ms-interpolation-mode:bicubic}.mk-text p:last-child{margin-bottom:0!important}@media (max-width:${theme.width}px){.mk-col{display:block!important;width:100%!important;box-sizing:border-box}h1{font-size:28px!important}}</style>
</head>
<body style="margin:0;padding:0;background:${theme.background}">
${ctx.preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(ctx.preheader)}${'&#8199;&#65279;&#847; '.repeat(40)}</div>` : ''}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${theme.background}"><tr><td align="center" style="padding:24px 10px 0">
<!--[if mso]><table role="presentation" width="${theme.width}" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:${theme.width}px;background:${theme.surface};border-radius:${theme.radius}px;text-align:left"><tr><td height="22" style="font-size:0;line-height:0">&nbsp;</td></tr>${rows}<tr><td height="26" style="font-size:0;line-height:0">&nbsp;</td></tr></table>
<!--[if mso]></td></tr></table><![endif]-->
${footerHtml(theme, ctx)}
</td></tr></table>
${ctx.pixel ? `<img src="${esc(ctx.pixel)}" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px">` : ''}
</body></html>`;
  return finish(body, ctx);
}

function finish(html: string, ctx: EmailContext) {
  const change = ctx.link;
  // Our own footer links are signed already and must work without tracking.
  return personalise(html, ctx).replace(/<a\b[^>]*>/gi, (tag) => (tag.includes('data-mk="keep"') ? tag.replace(' data-mk="keep"', '') : rewriteLinks(tag, change)));
}

/** An email written as raw HTML: cleaned, personalised, and given the legally required footer if it has none. */
export function renderRawEmail(html: string, ctx: EmailContext): string {
  const theme = DEFAULT_THEME;
  const own = /\{\{\s*unsubscribe_url/i.test(html);
  const cleaned = ctx.sanitize(html);
  const styles = (html.match(/<style[^>]*>([\s\S]*?)<\/style>/gi) ?? []).map((tag) => tag.replace(/<\/?style[^>]*>/gi, '').replace(/[<>]/g, '').replace(/@import[^;]*;?|expression\s*\(|url\s*\([^)]*\)|javascript:/gi, '')).join('\n');
  const body = `<!DOCTYPE html><html lang="${esc(ctx.language || 'en')}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(ctx.subject ?? '')}</title><style>${styles}</style></head><body style="margin:0">${ctx.preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(ctx.preheader)}</div>` : ''}${cleaned}${own ? '' : footerHtml(theme, ctx)}${ctx.pixel ? `<img src="${esc(ctx.pixel)}" width="1" height="1" alt="" style="display:block">` : ''}</body></html>`;
  return finish(body, ctx);
}

/** The plain-text part. Some people read only this one, and spam filters expect it. */
export function toPlainText(html: string): string {
  return html
    .replace(/<(style|script|title|head)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<div style="display:none[\s\S]*?<\/div>/i, '')
    .replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, text: string) => { const label = text.replace(/<[^>]+>/g, '').trim(); return label ? `${label} (${attribute(href)})` : ''; })
    .replace(/<li[^>]*>/gi, '\n- ').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|h[1-6]|tr|ul|ol|table)>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&middot;/g, '·').replace(/&#9654;/g, '').replace(/&#8199;|&#65279;|&#847;/g, '')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/* ── Landing pages ──────────────────────────────────────────────────────────────────────────────────── */

function pageBlock(block: Block, theme: Theme, ctx: RenderContext): string {
  const x = block.props;
  const side = align(x.align);
  const wrap = (inner: string, tag = 'div') => `<${tag} class="b b-${block.type}" style="text-align:${side}">${inner}</${tag}>`;
  const image = (src: unknown, alt: unknown, width?: string) => { const url = absolute(src, ctx.site); return url ? `<img src="${esc(url)}" alt="${esc(str(alt))}" loading="lazy"${width ? ` style="width:${width}"` : ''}>` : ''; };
  const linked = (inner: string, href: unknown) => (inner && absolute(href, ctx.site) ? `<a href="${esc(absolute(href, ctx.site))}">${inner}</a>` : inner);
  switch (block.type) {
    case 'heading': { const l = number(x.level, 1, 1, 3); return wrap(`<h${l}>${esc(str(x.text))}</h${l}>`); }
    case 'text': case 'html': return wrap(ctx.sanitize(str(x.html)));
    case 'image': return wrap(linked(image(x.src, x.alt, `${number(x.width, 100, 10, 100)}%`), x.href));
    case 'logo': return wrap(linked(image(x.src, x.alt || x.text, `${number(x.width, 140, 30, 400)}px`) || `<strong class="mark">${esc(str(x.text))}</strong>`, x.href));
    case 'button': return wrap(`<a class="btn" href="${esc(absolute(x.href, ctx.site) || '#')}">${esc(str(x.text))}</a>`);
    case 'divider': return `<hr style="border-color:${colour(x.color, '#DDDDD8')}">`;
    case 'spacer': return `<div style="height:${number(x.height, 24, 4, 200)}px"></div>`;
    case 'quote': return `<blockquote class="b">${esc(str(x.text))}${x.by ? `<footer>${esc(str(x.by))}</footer>` : ''}</blockquote>`;
    case 'video': return wrap(linked(image(x.thumbnail, x.alt), x.href) + (absolute(x.href, ctx.site) ? `<p><a href="${esc(absolute(x.href, ctx.site))}">${esc(str(x.alt) || 'Watch the video')}</a></p>` : ''));
    case 'social': return wrap(((Array.isArray(x.links) ? x.links : []) as { network?: string; href?: string }[]).filter((l) => safeUrl(l.href)).map((l) => `<a href="${esc(absolute(l.href, ctx.site))}">${esc(str(l.network))}</a>`).join(' &middot; '));
    case 'product': return x.title || x.image ? `<div class="b card">${linked(image(x.image, x.title), x.href)}<h3>${esc(str(x.title))}</h3>${x.description ? `<p>${esc(str(x.description))}</p>` : ''}${x.price ? `<p>${esc(str(x.price))}</p>` : ''}${x.button && absolute(x.href, ctx.site) ? `<a class="btn" href="${esc(absolute(x.href, ctx.site))}">${esc(str(x.button))}</a>` : ''}</div>` : '';
    case 'form': return ctx.forms?.[str(x.form_id)] ?? '';
    case 'columns': { const widths = COLUMN_LAYOUTS[str(x.layout)] ?? COLUMN_LAYOUTS['1-1']; return `<div class="cols" style="grid-template-columns:${widths.map((w) => `${w}fr`).join(' ')}">${widths.map((_, i) => `<div>${(block.columns?.[i] ?? []).map((child) => pageBlock(child, theme, ctx)).join('')}</div>`).join('')}</div>`; }
    default: return '';
  }
}

export interface PageContext extends RenderContext { title: string; description?: string; image?: string; noindex?: boolean; canonical?: string; script?: string; credit?: string }

export function renderPage(design: Design, ctx: PageContext): string {
  const t = themeOf(design);
  const forms = Object.fromEntries(Object.entries(ctx.forms ?? {}));
  const inner = design.blocks.map((block) => pageBlock(block, t, { ...ctx, forms })).join('\n');
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(ctx.title)}</title>
${ctx.description ? `<meta name="description" content="${esc(ctx.description)}"><meta property="og:description" content="${esc(ctx.description)}">` : ''}<meta property="og:title" content="${esc(ctx.title)}">${absolute(ctx.image, ctx.site) ? `<meta property="og:image" content="${esc(absolute(ctx.image, ctx.site))}"><meta name="twitter:card" content="summary_large_image">` : ''}${ctx.canonical ? `<link rel="canonical" href="${esc(ctx.canonical)}">` : ''}${ctx.noindex ? '<meta name="robots" content="noindex">' : ''}
<style>*{box-sizing:border-box}body{margin:0;background:${t.background};color:${t.text};font:17px/1.6 ${fontOf(t)}}main{max-width:${t.width}px;margin:0 auto;background:${t.surface};padding:clamp(24px,6vw,64px);min-height:100vh}h1{font-size:clamp(2rem,6vw,3.2rem);line-height:1.12;margin:.2em 0}h2{font-size:1.7rem;line-height:1.2;margin:.4em 0}h3{font-size:1.2rem;margin:.6em 0 .2em}img{max-width:100%;height:auto;display:inline-block;vertical-align:top}a{color:${t.accent}}.b{margin:0 0 22px}.b p{margin:0 0 .9em}.btn{display:inline-block;background:${t.accent};color:${t.accentText};padding:.8em 1.6em;border-radius:${t.radius}px;text-decoration:none;font-weight:700}.btn:focus-visible,a:focus-visible{outline:3px solid ${t.accent};outline-offset:3px}hr{border:0;border-top:1px solid;margin:28px 0}blockquote{margin-inline:0;padding-left:20px;border-left:3px solid ${t.accent};font-size:1.25rem;font-style:italic}blockquote footer{font-size:.9rem;font-style:normal;opacity:.75;margin-top:.5em}.cols{display:grid;gap:32px}.credit{font-size:13px;opacity:.7;text-align:center;margin-top:48px}@media(max-width:640px){.cols{grid-template-columns:1fr!important}}${FORM_CSS}</style></head>
<body><main>${inner}${ctx.credit ? `<p class="credit">${esc(ctx.credit)}</p>` : ''}</main>${ctx.script ?? ''}</body></html>`;
  return rewriteLinks(personalise(html, { ...ctx, values: ctx.values ?? {} }));
}

/* ── Forms ──────────────────────────────────────────────────────────────────────────────────────────── */

export const FORM_CSS = `.mkf{--a:#1f2328;--at:#fff;--r:6px;text-align:left}.mkf h2{margin:0 0 .3em;font-size:1.6rem;line-height:1.2}.mkf .intro{margin:0 0 1.2em}.mkf .f{margin:0 0 16px;border:0;padding:0;min-width:0}.mkf label,.mkf legend{display:block;font-weight:600;font-size:15px;margin:0 0 6px;padding:0}.mkf label.opt{font-weight:400;display:flex;gap:9px;align-items:flex-start;margin:0 0 8px}.mkf label.opt input{margin-top:.28em;flex:none}.mkf input:not([type=checkbox]):not([type=radio]),.mkf select,.mkf textarea{width:100%;font:inherit;font-size:16px;padding:11px 12px;border:1px solid #8a8f98;border-radius:var(--r);background:#fff;color:#1b1f24}.mkf textarea{min-height:110px}.mkf :is(input,select,textarea,button):focus-visible{outline:3px solid var(--a);outline-offset:2px}.mkf .scale{display:flex;gap:6px;flex-wrap:wrap}.mkf .scale label{margin:0;font-weight:500}.mkf .scale input{position:absolute;opacity:0}.mkf .scale span{display:grid;place-items:center;min-width:40px;height:40px;border:1px solid #8a8f98;border-radius:var(--r);cursor:pointer}.mkf .scale input:checked+span{background:var(--a);color:var(--at);border-color:var(--a)}.mkf .scale input:focus-visible+span{outline:3px solid var(--a);outline-offset:2px}.mkf button{font:inherit;font-weight:700;background:var(--a);color:var(--at);border:0;border-radius:var(--r);padding:12px 24px;cursor:pointer}.mkf button[disabled]{opacity:.6}.mkf .err{color:#b3261e;font-size:14px;margin:6px 0 0}.mkf .hp{position:absolute;left:-9999px}.mkf .done{font-size:1.1rem}.mkf img{max-width:100%;margin-bottom:16px}.mkf .small{font-size:13.5px;opacity:.85}`;

const isVisibleRule = (field: FormField) => (field.showIf?.key ? ` data-if="${esc(field.showIf.key)}" data-op="${esc(field.showIf.op)}" data-value="${esc(field.showIf.value)}"` : '');

export function renderForm(form: Pick<MkForm, 'slug' | 'fields' | 'kind'>, content: FormContent, options: { action: string; variant?: string; startedAt?: string; errors?: Record<string, string>; values?: Record<string, string>; site?: string }): string {
  const accent = colour(content.accent, '#1F2328');
  const accentText = colour(content.accentText, '#FFFFFF');
  const field = (f: FormField, index: number) => {
    const id = `${esc(form.slug)}-${index}`;
    const name = esc(f.key);
    const value = options.values?.[f.key] ?? f.value ?? '';
    const required = f.required ? ' required' : '';
    const error = options.errors?.[f.key] ? `<p class="err" id="${id}-e">${esc(options.errors[f.key])}</p>` : '';
    const label = `${esc(f.label)}${f.required ? '' : ' <span class="small">(optional)</span>'}`;
    const opts = (f.options ?? []).filter(Boolean);
    const group = (inner: string, cls = '') => `<fieldset class="f"${isVisibleRule(f)}><legend>${label}</legend><div class="${cls}">${inner}</div>${error}</fieldset>`;
    const control = (inner: string) => `<div class="f"${isVisibleRule(f)}><label for="${id}">${label}</label>${inner}${error}</div>`;
    const common = `id="${id}" name="${name}"${required}${f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : ''}${error ? ` aria-invalid="true" aria-describedby="${id}-e"` : ''}`;
    switch (f.type) {
      case 'hidden': return `<input type="hidden" name="${name}" value="${esc(value)}">`;
      case 'textarea': return control(`<textarea ${common} maxlength="4000">${esc(value)}</textarea>`);
      case 'select': return control(`<select ${common}><option value="">Choose…</option>${opts.map((o) => `<option${o === value ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`);
      case 'radio': return group(opts.map((o) => `<label class="opt"><input type="radio" name="${name}" value="${esc(o)}"${required}${o === value ? ' checked' : ''}> ${esc(o)}</label>`).join(''));
      case 'checkboxes': return group(opts.map((o) => `<label class="opt"><input type="checkbox" name="${name}" value="${esc(o)}"${value.split(', ').includes(o) ? ' checked' : ''}> ${esc(o)}</label>`).join(''));
      case 'rating': case 'nps': { const [from, to] = f.type === 'nps' ? [0, 10] : [1, 5]; return group(Array.from({ length: to - from + 1 }, (_, i) => String(from + i)).map((o) => `<label><input type="radio" name="${name}" value="${o}"${required}${o === value ? ' checked' : ''}><span>${o}</span></label>`).join(''), 'scale'); }
      default: {
        const type = ({ email: 'email', phone: 'tel', number: 'number', date: 'date' } as Record<string, string>)[f.type] ?? 'text';
        const auto = { email: 'email', first_name: 'given-name', last_name: 'family-name', phone: 'tel', birthday: 'bday' }[f.key];
        return control(`<input type="${type}" ${common} value="${esc(value)}"${auto ? ` autocomplete="${auto}"` : ''} maxlength="300">`);
      }
    }
  };
  const image = safeUrl(content.image);
  return `<form class="mkf" method="post" action="${esc(options.action)}" data-mk-form="${esc(form.slug)}" style="--a:${accent};--at:${accentText};--r:${number(content.radius, 6, 0, 40)}px${content.color ? `;color:${colour(content.color, '#1F2328')}` : ''}" novalidate>
${image ? `<img src="${esc(image)}" alt="">` : ''}${content.heading ? `<h2>${esc(content.heading)}</h2>` : ''}${content.text ? `<p class="intro">${esc(content.text)}</p>` : ''}
${form.fields.map(field).join('\n')}
<div class="hp" aria-hidden="true"><label>Leave this empty<input name="_website" tabindex="-1" autocomplete="off"></label></div>
<input type="hidden" name="_started" value="${esc(options.startedAt ?? '')}"><input type="hidden" name="_variant" value="${esc(options.variant ?? 'a')}">
${content.consent ? `<div class="f"><label class="opt"><input type="checkbox" name="_consent" value="yes"> <span>${esc(content.consent)}</span></label></div>` : ''}${content.smsConsent ? `<div class="f"><label class="opt"><input type="checkbox" name="_sms" value="yes"> <span>${esc(content.smsConsent)}</span></label></div>` : ''}
<p class="err" role="alert" data-mk-error${options.errors?._ ? '' : ' hidden'}>${esc(options.errors?._ ?? '')}</p>
<button type="submit">${esc(content.button || 'Sign up')}</button>
</form>`;
}
