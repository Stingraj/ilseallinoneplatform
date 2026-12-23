import 'server-only';
import { after } from 'next/server';
import { must, rpc, service, siteUrl } from './db';
import { tick } from './engine/worker';
import { sendConfirmation } from './engine/send';
import { escapeHtml as esc } from './merge';
import { renderForm } from './render';
import { hashAddress } from './tokens';
import type { FormField, MkForm, Workspace } from './types';

/** Shared by the pages and scripts that the public sees. */

export const ipOf = (request: Request) => request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? null;
export const countryOf = (request: Request) => { const c = request.headers.get('x-vercel-ip-country'); return c && /^[A-Z]{2}$/.test(c) ? c : undefined; };
/** True while fewer than `limit` calls came in for this bucket, in a window of `minutes`. */
export const under = (bucket: string, limit: number, minutes = 1) => rpc<boolean>('mk_hit', { p_bucket: bucket, p_limit: limit, p_minutes: minutes });
/** The same for the artist's public website, which also has to work before the marketing tables exist. */
export async function underOnSite(bucket: string, limit: number, minutes = 1): Promise<boolean> {
  try { return await under(bucket, limit, minutes); } catch { return true; }
}

/** Lets the worker continue after the visitor already has their answer. */
export function kick() {
  after(async () => { try { await tick(20_000); } catch (error) { console.error('Marketing worker', error); } });
}

export const PAGE_HEADERS = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex' };
const CSP = `default-src 'none'; style-src 'unsafe-inline'; img-src https: http: data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`;

/** Small stand-alone pages: unsubscribe, preferences, confirmation, messages. */
export function publicPage(options: { title: string; body: string; workspace?: Pick<Workspace, 'name' | 'brand' | 'white_label'> | null; status?: number; embed?: boolean }): Response {
  const accent = /^#[0-9a-f]{6}$/i.test(options.workspace?.brand?.accent ?? '') ? options.workspace!.brand.accent! : '#1F2328';
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(options.title)}</title><style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f4f4f1;color:#1f2328;font:17px/1.6 Georgia,"Times New Roman",serif;padding:24px}main{width:100%;max-width:520px;background:#fff;padding:clamp(24px,7vw,48px);border-radius:10px}h1{font-size:1.7rem;line-height:1.2;margin:0 0 .5em}p{margin:0 0 1em}label{display:block;margin:0 0 6px;font-weight:bold;font-size:15px}label.opt{display:flex;gap:10px;align-items:flex-start;font-weight:normal;font-size:17px;margin:0 0 12px}label.opt input{width:20px;height:20px;margin:3px 0 0;accent-color:${accent}}input[type=text],select{width:100%;padding:11px 12px;font:inherit;border:1px solid #8a8f96;border-radius:6px;margin:0 0 16px;background:#fff}button{font:inherit;font-weight:bold;color:#fff;background:${accent};border:0;border-radius:6px;padding:13px 24px;cursor:pointer}button.quiet{background:none;color:#1f2328;text-decoration:underline;padding:13px 0;font-weight:normal}:focus-visible{outline:3px solid #2f6fed;outline-offset:2px}fieldset{border:0;padding:0;margin:0 0 18px}legend{font-weight:bold;padding:0;margin:0 0 10px}.by{font-size:14px;color:#5b6067;margin:28px 0 0}form+form{margin-top:6px}</style></head><body><main><h1>${esc(options.title)}</h1>${options.body}${options.workspace ? `<p class="by">${esc(options.workspace.name)}</p>` : ''}</main></body></html>`;
  return new Response(html, { status: options.status ?? 200, headers: { ...PAGE_HEADERS, 'content-security-policy': options.embed ? CSP.replace("frame-ancestors 'none'", 'frame-ancestors *') : CSP } });
}
export const missingPage = () => publicPage({ title: 'This link does not work', body: '<p>It may be incomplete, or it may have been replaced. Please use the newest email you received.</p>', status: 404 });

/* ── Forms ──────────────────────────────────────────────────────────────────────────────────────────── */

export async function liveForm(slug: string): Promise<{ form: MkForm; workspace: Workspace } | null> {
  const id = /^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(slug);
  if (!id && !/^[a-z0-9-]{4,60}$/i.test(slug)) return null;
  const row = await must<(MkForm & { mk_workspaces: Workspace }) | null>(service().from('mk_forms').select('*, mk_workspaces(*)').eq(id ? 'id' : 'slug', slug).eq('status', 'live').maybeSingle());
  if (!row || row.mk_workspaces.status !== 'active') return null;
  const { mk_workspaces: workspace, ...form } = row;
  return { form, workspace };
}
export const pickVariant = (split: number | undefined, saved: string | undefined) => (saved === 'a' || saved === 'b' ? saved : Math.random() * 100 < (split ?? 50) ? 'b' : 'a');
export const contentFor = (form: MkForm, variant: string) => (variant === 'b' && form.variant ? { ...form.content, ...form.variant.content } : form.content);
export const formHtml = (form: MkForm, variant: string, extra: { errors?: Record<string, string>; values?: Record<string, string> } = {}) => renderForm(form, contentFor(form, variant), { action: `${siteUrl()}/f/${form.slug}`, variant, startedAt: String(Date.now()), ...extra });

const visible = (field: FormField, values: Record<string, string>) => {
  if (!field.showIf?.key) return true;
  const actual = (values[field.showIf.key] ?? '').toLowerCase();
  const wanted = field.showIf.value.toLowerCase();
  return field.showIf.op === 'neq' ? actual !== wanted : field.showIf.op === 'contains' ? actual.includes(wanted) : actual === wanted;
};
export function checkForm(form: Pick<MkForm, 'fields'>, raw: Record<string, string>): { values: Record<string, string>; errors: Record<string, string> } {
  const values: Record<string, string> = {};
  const errors: Record<string, string> = {};
  for (const f of form.fields) {
    const value = String(raw[f.key] ?? '').trim().slice(0, f.type === 'textarea' ? 4000 : 300);
    if (!visible(f, raw)) continue;
    if (!value) { if (f.required) errors[f.key] = 'Please fill this in.'; continue; }
    if (f.type === 'email' && !/^[^@\s,;<>"]+@[^@\s,;<>"]+\.[^@\s,;<>"]{2,}$/.test(value)) errors[f.key] = 'Enter an email address such as name@example.com.';
    else if (f.type === 'phone' && !/^\+?[\d\s().-]{7,20}$/.test(value)) errors[f.key] = 'Enter a phone number, with the country code if you can.';
    else if (f.type === 'number' && !Number.isFinite(Number(value))) errors[f.key] = 'Enter a number.';
    else if (f.type === 'date' && Number.isNaN(Date.parse(value))) errors[f.key] = 'Enter a date.';
    else if (['select', 'radio'].includes(f.type) && f.options?.length && !f.options.includes(value)) errors[f.key] = 'Choose one of the options.';
    else if (f.type === 'checkboxes' && value.split(', ').some((v) => !f.options?.includes(v))) errors[f.key] = 'Choose from the options.';
    else if (f.type === 'rating' && !/^[1-5]$/.test(value)) errors[f.key] = 'Choose a number from 1 to 5.';
    else if (f.type === 'nps' && !/^(10|\d)$/.test(value)) errors[f.key] = 'Choose a number from 0 to 10.';
    else values[f.key] = value;
  }
  return { values, errors };
}

const OWN_COLUMNS = ['email', 'phone', 'first_name', 'last_name', 'birthday', 'city', 'country', 'language'];

export type SubmitResult = { ok: true; message: string; redirect?: string } | { ok: false; errors: Record<string, string>; values: Record<string, string>; status: number };

export async function submitForm(form: MkForm, workspace: Workspace, raw: Record<string, string>, request: Request): Promise<SubmitResult> {
  const variant = raw._variant === 'b' && form.variant ? 'b' : 'a';
  const content = contentFor(form, variant);
  const done: SubmitResult = { ok: true, message: content.success || 'Thank you.', redirect: /^https:\/\//.test(form.settings.redirect_url ?? '') ? form.settings.redirect_url : undefined };
  // Robots fill the hidden field, or answer within a second, faster than autofill and a click. They are told it worked and nothing is stored.
  const age = Date.now() - Number(raw._started);
  if (raw._website || (raw._started && age < 1000)) return done;

  const { values, errors } = checkForm(form, raw);
  if (Object.keys(errors).length) return { ok: false, errors, values: raw, status: 422 };
  const ip = hashAddress(ipOf(request));
  if (!(await under(`form:${form.id}:${ip ?? 'unknown'}`, 6)) || !(await under(`form:${form.id}`, 300))) return { ok: false, errors: { _: 'Too many attempts. Please wait a minute and try again.' }, values: raw, status: 429 };

  let contactId: string | null = null;
  let status = '';
  if (values.email || values.phone) {
    // Without a consent box, a sign-up form is itself the request to be written to; a survey is not.
    const consent = content.consent ? raw._consent === 'yes' : form.kind !== 'survey';
    const doubled = form.settings.double_opt_in ?? workspace.settings.double_opt_in ?? false;
    const custom = Object.fromEntries(form.fields.filter((f) => !OWN_COLUMNS.includes(f.key) && values[f.key] !== undefined).map((f) => [f.key, values[f.key]]));
    const result = await rpc<{ id: string; status: string }>('mk_subscribe', { ws: workspace.id, p: { ...Object.fromEntries(OWN_COLUMNS.map((k) => [k, values[k] ?? ''])), fields: custom, tags: form.settings.tags ?? [], list_id: form.settings.list_id ?? '', consent, double: doubled, sms: Boolean(content.smsConsent) && raw._sms === 'yes', wording: content.consent || content.button || 'Sign up', source: `Form: ${form.name}`, ip_hash: ip, country: countryOf(request) ?? '' } });
    contactId = result.id;
    status = result.status;
    if (status === 'pending' && values.email) await sendConfirmation(workspace, { id: result.id, email: values.email.toLowerCase() }, form.id);
  }
  await must(service().from('mk_submissions').insert({ workspace_id: workspace.id, form_id: form.id, contact_id: contactId, data: values, variant, ip_hash: ip }).select('id'));
  if (contactId) await must(service().from('mk_events').insert({ workspace_id: workspace.id, contact_id: contactId, type: 'form', data: { form_id: form.id, form: form.name, ...values } }).select('id'));
  await rpc('mk_count', { ws: workspace.id, p_entity: form.id, p_variant: variant, p_views: 0, p_conversions: 1 });
  const page = /^([0-9a-f-]{36}):([ab])$/.exec(raw._page ?? '');
  if (page && (await must<unknown[]>(service().from('mk_pages').select('id').eq('id', page[1]).eq('workspace_id', workspace.id))).length) await rpc('mk_count', { ws: workspace.id, p_entity: page[1], p_variant: page[2], p_views: 0, p_conversions: 1 });
  kick();
  return status === 'pending' ? { ...done, message: 'Almost there: please open the email we just sent and confirm your address.' } : done;
}

export async function readBody(request: Request): Promise<Record<string, string>> {
  if (Number(request.headers.get('content-length') ?? 0) > 100_000) throw new Error('Too large');
  if (request.headers.get('content-type')?.includes('application/json')) {
    const data = (await request.json()) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(data ?? {}).slice(0, 100).map(([k, v]) => [k, Array.isArray(v) ? v.join(', ') : String(v ?? '')]));
  }
  const data = await request.formData();
  const out: Record<string, string> = {};
  for (const key of new Set(data.keys())) out[key] = data.getAll(key).filter((v): v is string => typeof v === 'string').join(', ');
  return out;
}

/** The newsletter form of the artist's website: records the consent, and asks to confirm the address when the studio wants that. */
export async function joinStudioNewsletter(email: string, wording: string): Promise<string | null> {
  const workspace = await must<Workspace | null>(service().from('mk_workspaces').select('*').eq('is_studio', true).maybeSingle());
  if (!workspace) return null;
  const result = await rpc<{ id: string; status: string }>('mk_subscribe', { ws: workspace.id, p: { email, consent: true, double: Boolean(workspace.settings.double_opt_in), source: 'website newsletter', wording } });
  if (result.status === 'pending') await sendConfirmation(workspace, { id: result.id, email: email.toLowerCase() }, null);
  kick();
  return result.status;
}
