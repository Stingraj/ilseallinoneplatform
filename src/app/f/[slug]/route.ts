import { rpc, siteUrl } from '@/lib/marketing/db';
import { contentFor, formHtml, liveForm, PAGE_HEADERS, pickVariant, readBody, submitForm } from '@/lib/marketing/public';
import { escapeHtml as esc } from '@/lib/marketing/merge';
import { FORM_CSS } from '@/lib/marketing/render';
import type { FormContent, MkForm } from '@/lib/marketing/types';
import { isScanner } from '@/lib/marketing/ua';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** A form as its own small page: opened directly, or shown inside a frame by /marketing/embed.js on any website. */
const colour = (value: string | undefined, fallback: string) => (/^#[0-9a-f]{3,8}$/i.test(value ?? '') ? value! : fallback);

function page(form: MkForm, content: FormContent, inner: string, status = 200, cookie?: string): Response {
  const surface = colour(content.surface, '#ffffff');
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(content.heading || form.name)}</title><style>*{box-sizing:border-box}body{margin:0;background:${colour(content.background, surface)};color:${colour(content.color, '#1f2328')};font:17px/1.55 ${/^[\w\s",'-]+$/.test(content.font ?? '') ? content.font : 'Georgia,"Times New Roman",serif'}}main{max-width:560px;margin:0 auto;background:${surface};padding:28px}${FORM_CSS}</style></head><body><main>${inner}</main><script src="${siteUrl()}/marketing/form.js" defer></script></body></html>`;
  const headers = new Headers(PAGE_HEADERS);
  headers.set('content-security-policy', `default-src 'none'; style-src 'unsafe-inline'; img-src https: http: data:; script-src ${siteUrl()}/marketing/; connect-src ${siteUrl()}; form-action ${siteUrl()}; base-uri 'none'; frame-ancestors *`);
  headers.set('referrer-policy', 'strict-origin');
  if (cookie) headers.append('set-cookie', cookie);
  return new Response(html, { status, headers });
}
const gone = () => new Response('<!DOCTYPE html><html lang="en"><meta charset="utf-8"><title>Form closed</title><p style="font:17px Georgia,serif;padding:24px">This form is closed.</p></html>', { status: 404, headers: PAGE_HEADERS });
const cors = { 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=60' };

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const found = await liveForm((await params).slug);
  if (new URL(request.url).searchParams.has('config')) return found ? Response.json({ kind: found.form.kind, popup: found.form.settings.popup ?? {}, title: found.form.content.heading || found.form.name }, { headers: cors }) : Response.json({ error: 'closed' }, { status: 404, headers: cors });
  if (!found) return gone();
  const { form, workspace } = found;
  const saved = new RegExp(`mkv_${form.slug}=([ab])`).exec(request.headers.get('cookie') ?? '')?.[1];
  const variant = form.variant ? pickVariant(form.variant.split, saved) : 'a';
  if (!isScanner(request.headers.get('user-agent'))) await rpc('mk_count', { ws: workspace.id, p_entity: form.id, p_variant: variant, p_views: 1, p_conversions: 0 });
  return page(form, contentFor(form, variant), formHtml(form, variant), 200, form.variant ? `mkv_${form.slug}=${variant}; Path=/; Max-Age=2592000; SameSite=Lax; Secure; HttpOnly` : undefined);
}

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const found = await liveForm((await params).slug);
  if (!found) return gone();
  const { form, workspace } = found;
  const wantsJson = request.headers.get('accept')?.includes('application/json');
  let raw: Record<string, string>;
  try { raw = await readBody(request); } catch { return new Response('Bad request', { status: 400 }); }
  const result = await submitForm(form, workspace, raw, request);
  if (wantsJson) return Response.json(result.ok ? result : { ok: false, errors: result.errors }, { status: result.ok ? 200 : result.status, headers: { 'access-control-allow-origin': '*', 'cache-control': 'no-store' } });
  const variant = raw._variant === 'b' && form.variant ? 'b' : 'a';
  const content = contentFor(form, variant);
  if (!result.ok) return page(form, content, (result.errors._ ? `<div class="mkf"><p class="err" role="alert">${esc(result.errors._)}</p></div>` : '') + formHtml(form, variant, { errors: result.errors, values: result.values }), result.status);
  if (result.redirect) return new Response(null, { status: 303, headers: { location: result.redirect } });
  return page(form, content, `<div class="mkf"><p class="done" role="status">${esc(result.message)}</p></div>`);
}
export const OPTIONS = () => new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'accept, content-type' } });
