import 'server-only';
import { revalidatePath } from 'next/cache';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { z } from 'zod';
import { getOwnerClient } from '@/lib/auth/require-owner';
import { engineReady, service } from '@/lib/marketing/db';
import { under } from '@/lib/marketing/public';
import { isMissingSchema } from '@/lib/studio/data';
import { sendFromStudio, studioMail } from './mail';
import { appPushKeys } from './push-keys';
import { STATUSES, type Answer, type Change, type Enquiry, type OverdueInvoice, type Reminder, type Show, type Snapshot, type Work } from './types';

const WORK = 'id, title, dimensions, medium, year, price, currency, status, location, series, image_url, slug, is_public, is_price_visible, created_at';
const BUCKET = 'artwork-images';
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => !Number.isNaN(Date.parse(d)), 'That date does not exist.');
const text = (max: number) => z.string().trim().max(max).nullable().transform((v) => v || null);
const amount = z.number().min(0, 'A price cannot be below zero.').max(9_999_999_999);

const fields = z.object({
  title: z.string().trim().min(1, 'Give the work a title.').max(300),
  dimensions: text(200), medium: text(200), location: text(200),
  year: z.number().int().min(1000, 'Check the year.').max(2200, 'Check the year.').nullable(),
  price: amount.nullable(),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'Use a currency code of three letters, such as USD.'),
  status: z.enum(STATUSES), is_public: z.boolean(), is_price_visible: z.boolean(),
}).strict();
const id = z.uuid();
const change = z.discriminatedUnion('type', [
  z.object({ type: z.literal('work'), id, fields: fields.partial() }),
  z.object({ type: z.literal('sold'), id, saleId: id, price: amount, buyer: text(200), date: day }),
  z.object({ type: z.literal('enquiry'), id, status: z.enum(['new', 'replied', 'follow_up', 'closed', 'spam']) }),
  z.object({ type: z.literal('reply'), id, replyId: id, text: z.string().trim().min(1, 'Write a reply first.').max(10_000, 'This reply is too long.'), send: z.boolean() }),
  z.object({ type: z.literal('reminder'), id, title: z.string().trim().min(1, 'Write what to remember.').max(300), due_date: day.nullable(), related_type: z.enum(['contact', 'artwork']).nullable(), related_id: id.nullable() }),
  z.object({ type: z.literal('reminder-done'), id, done: z.boolean() }),
  z.object({ type: z.literal('reminder-remove'), id }),
]);

const no = (error: string, retry = false): Answer => ({ ok: false, error, retry });
const NO_STORE = { 'cache-control': 'no-store' };
export const answer = (status: number, body: unknown) => Response.json(body, { status, headers: NO_STORE });

/** The signed-in owner, or the response that sends everybody else away. The database checks the same thing again. */
export async function owner(request: Request): Promise<{ client: SupabaseClient; user: User } | Response> {
  if (request.method !== 'GET') {
    // The session cookie comes along by itself, so a change must also come from a page of this website.
    const site = request.headers.get('sec-fetch-site');
    const origin = request.headers.get('origin');
    if (site ? site !== 'same-origin' : origin?.replace(/^https?:\/\//, '') !== request.headers.get('host')) return answer(403, no('This request did not come from the app.'));
  }
  const { client, user, error } = await getOwnerClient();
  if (client) {
    // What waits on the phone belongs to the person who wrote it, not to whoever signed in after them.
    const expected = request.headers.get('x-studio-user');
    if (expected && expected !== user.id) return answer(409, no('Somebody else signed in on this phone.'));
    return { client: client as unknown as SupabaseClient, user };
  }
  return /not allowed/.test(error) ? answer(403, no('This account does not manage the studio.')) : answer(401, no('Sign in again.'));
}

/* ── Reading ────────────────────────────────────────────────────────────────────────────────────────── */

type Rows = Record<string, unknown>[];
const one = <T,>(value: T | T[] | null): T | null => (Array.isArray(value) ? value[0] ?? null : value);

export async function readSnapshot(client: SupabaseClient, user: User): Promise<Snapshot> {
  let setup: string | null = null;
  /** A table that does not exist yet gives an empty list and the name of the file to run. Everything else is an error. */
  const list = async (query: PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>, file: string): Promise<Rows> => {
    const { data, error } = await query;
    if (!error) return data as Rows;
    if (!isMissingSchema(error)) throw new Error(error.message);
    setup ??= file;
    return [];
  };
  const today = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10); // a day of room for time zones; the phone knows its own date
  const STUDIO = '20261025000100_studio_additive_schema.sql';
  const PHONE = '20261224000000_phone_app.sql';
  const works: Rows = [];
  for (let from = 0; ; from += 1000) {
    const page = await list(client.from('artworks').select(WORK).order('created_at', { ascending: false }).order('id').range(from, from + 999), STUDIO);
    works.push(...page);
    if (page.length < 1000) break;
  }
  const [enquiries, reminders, invoices, shows, mail] = await Promise.all([
    list(client.from('enquiries').select('id, contact_id, artwork_id, name, email, message, status, created_at, contacts(phone)').neq('status', 'spam').order('created_at', { ascending: false }).limit(200), STUDIO),
    list(client.from('reminders').select('id, title, due_date, status, related_type, related_id').eq('status', 'pending').order('due_date', { nullsFirst: false }).limit(300), STUDIO),
    list(client.from('invoices').select('id, invoice_number, amount, currency, due_date, buyer, contacts(name)').in('status', ['unpaid', 'overdue']).lte('due_date', new Date().toISOString().slice(0, 10)).order('due_date').limit(50), STUDIO),
    list(client.from('exhibitions').select('id, title, venue, start_date, end_date').or(`end_date.gte.${today},and(end_date.is.null,start_date.gte.${today})`).order('start_date', { nullsFirst: false }).limit(5), STUDIO),
    studioMail(),
  ]);
  const replies = enquiries.length ? await list(client.from('contact_interactions').select('id, enquiry_id, summary, occurred_at').in('enquiry_id', enquiries.map((e) => e.id)).order('occurred_at').limit(1000), PHONE) : [];
  if (engineReady()) await list(service().from('app_devices').select('id').limit(1), PHONE);
  return {
    user: { id: user.id, email: user.email ?? '' }, at: new Date().toISOString(), setup,
    works: works as unknown as Work[],
    enquiries: enquiries.map((e) => { const { contacts, ...rest } = e; return { ...rest, phone: one(contacts as { phone: string | null } | null)?.phone ?? null, replies: replies.filter((r) => r.enquiry_id === e.id).map((r) => ({ id: r.id, text: r.summary, at: r.occurred_at })) } as unknown as Enquiry; }),
    reminders: reminders.map(({ status, ...r }) => ({ ...r, done: status === 'completed' }) as unknown as Reminder),
    invoices: invoices.map((i) => ({ id: i.id, number: i.invoice_number, who: (i.buyer as { name?: string } | null)?.name ?? one(i.contacts as { name: string } | null)?.name ?? null, amount: Number(i.amount), currency: i.currency, due_date: i.due_date }) as OverdueInvoice),
    shows: shows as unknown as Show[],
    mail: { ready: Boolean(mail), from: mail?.from ?? null },
    push: setup === PHONE || !engineReady() ? null : appPushKeys()?.publicKey ?? null,
  };
}

/* ── Writing ────────────────────────────────────────────────────────────────────────────────────────── */

/* The phone keeps every change until it has an answer, and sends it again when it is not sure. So each of these can
   arrive twice: ids are made on the phone, and the second time finds the work done. */

const DUPLICATE = '23505';
class Gone extends Error {}
const read = async <T,>(query: PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>): Promise<T> => {
  const { data, error } = await query;
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  return data as T;
};
const website = () => revalidatePath('/', 'layout');
const found = <T,>(row: T | null, what: string): T => { if (!row) throw new Gone(`This ${what} no longer exists.`); return row; };

export async function applyChange(client: SupabaseClient, input: unknown): Promise<Answer> {
  const parsed = change.safeParse(input);
  if (!parsed.success) return no(parsed.error.issues[0]?.message ?? 'That does not look right.');
  try { return await apply(client, parsed.data); } catch (error) { return failed(error); }
}
export function failed(error: unknown): Answer {
  if (error instanceof Gone) return no(error.message);
  const { message, code } = error as { message: string; code?: string };
  console.error('Phone app', code ?? '', message);
  if (isMissingSchema({ message, code })) return no('A database update is still missing. DEPLOYMENT.md has the steps.');
  // Refused by a rule of the database: the same again would be refused again.
  return /^(22|23|42)/.test(code ?? '') ? no('The studio could not save this.') : no('The studio did not answer. Try again in a moment.', true);
}

async function apply(client: SupabaseClient, c: Change): Promise<Answer> {
  const now = new Date().toISOString();
  if (c.type === 'work') {
    const work = found(await read<Work | null>(client.from('artworks').update({ ...c.fields, updated_at: now }).eq('id', c.id).select(WORK).maybeSingle()), 'work');
    website();
    return { ok: true, work };
  }
  if (c.type === 'sold') {
    const work = found(await read<{ currency: string | null } | null>(client.from('artworks').select('currency').eq('id', c.id).maybeSingle()), 'work');
    const { error } = await client.from('sales').insert({ id: c.saleId, artwork_id: c.id, buyer_name: c.buyer, sale_date: c.date, sale_price: c.price, status: 'paid' });
    if (error && error.code !== DUPLICATE) throw error;
    const sold = await read<Work>(client.from('artworks').update({ status: 'Sold', sale_price: c.price, currency: work.currency ?? 'USD', updated_at: now }).eq('id', c.id).select(WORK).single());
    website();
    revalidatePath('/studio/sales');
    return { ok: true, work: sold };
  }
  if (c.type === 'enquiry') {
    found(await read(client.from('enquiries').update({ status: c.status, updated_at: now }).eq('id', c.id).select('id').maybeSingle()), 'message');
    return { ok: true };
  }
  if (c.type === 'reply') return reply(client, c);
  if (c.type === 'reminder') {
    const { error } = await client.from('reminders').insert({ id: c.id, title: c.title, due_date: c.due_date, related_type: c.related_type, related_id: c.related_id });
    if (error && error.code !== DUPLICATE) throw error;
    return { ok: true };
  }
  if (c.type === 'reminder-done') found(await read(client.from('reminders').update({ status: c.done ? 'completed' : 'pending', updated_at: now }).eq('id', c.id).select('id').maybeSingle()), 'reminder');
  else await read(client.from('reminders').delete().eq('id', c.id));
  return { ok: true };
}

async function reply(client: SupabaseClient, c: Extract<Change, { type: 'reply' }>): Promise<Answer> {
  const enquiry = found(await read<{ contact_id: string | null; artwork_id: string | null; name: string; email: string; artworks: { title: string } | { title: string }[] | null } | null>(client.from('enquiries').select('contact_id, artwork_id, name, email, artworks(title)').eq('id', c.id).maybeSingle()), 'message');
  const note = { id: c.replyId, contact_id: enquiry.contact_id, enquiry_id: c.id, artwork_id: enquiry.artwork_id, kind: 'email', summary: c.text };
  // Looked for before anything is sent. It also shows that the place where the reply is kept exists.
  const known = await read<unknown[]>(client.from('contact_interactions').select('id, enquiry_id').eq('id', c.replyId));
  if (!known.length && c.send) {
    const mail = await studioMail();
    if (!mail) return no('No email service is connected, so nothing was sent. Use your own mail app instead.');
    const once = `app-reply:${c.replyId}`;
    if (!(await under(once, 1, 1440))) return no('This reply may have been sent already. Look in the history of this person before you send it again.');
    const about = one(enquiry.artworks)?.title;
    const problem = await sendFromStudio(mail, { to: enquiry.email, subject: about ? `Re: ${about}` : 'Re: your message', body: c.text });
    if (problem) {
      // It did not go out, so sending the same reply again is right.
      await service().from('mk_api_hits').delete().eq('bucket', once);
      return no(problem);
    }
  }
  // From here on the email is out, so nothing below may look like a failure to send.
  const now = new Date().toISOString();
  if (!known.length && enquiry.contact_id) {
    const { error } = await client.from('contact_interactions').insert(note);
    if (error && error.code !== DUPLICATE) { console.error('Phone app, reply not noted', error.message); if (!c.send) throw error; }
    await client.from('contacts').update({ last_contacted_at: now }).eq('id', enquiry.contact_id);
  }
  await client.from('enquiries').update({ status: 'replied', updated_at: now }).eq('id', c.id);
  return { ok: true };
}

/* ── Pictures ───────────────────────────────────────────────────────────────────────────────────────── */

const MAX_PICTURE = 4 * 1024 * 1024; // Vercel accepts requests up to 4.5 MB
const fileOf = (url: string | null) => /\/artwork-images\/([^?]+)/.exec(url ?? '')?.[1];

/** A new work with its photo, or a new photo for a work that exists. photoId names the picture, so a repeat does not store it twice. */
export async function saveWork(client: SupabaseClient, form: FormData): Promise<Answer> {
  let raw: unknown;
  try { raw = form.get('fields') ? JSON.parse(String(form.get('fields'))) : null; } catch { return no('That does not look right.'); }
  const parsed = z.object({ id, photoId: id.nullable(), fields: fields.nullable() }).safeParse({ id: form.get('id'), photoId: form.get('photoId'), fields: raw });
  if (!parsed.success) return no(parsed.error.issues[0]?.message ?? 'That does not look right.');
  const { photoId, fields: values } = parsed.data;
  const picture = form.get('picture');
  if (photoId && !(picture instanceof File)) return no('The photo is missing.');
  if (!values && !photoId) return no('There is nothing to save.');
  try {
    let image_url: string | undefined;
    if (photoId && picture instanceof File) {
      if (picture.size > MAX_PICTURE) return no('This photo is too large.');
      const bytes = new Uint8Array(await picture.arrayBuffer());
      if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return no('This file is not a photo.');
      const path = `artworks/${photoId}.jpg`;
      const { error } = await client.storage.from(BUCKET).upload(path, bytes, { contentType: 'image/jpeg', cacheControl: '31536000', upsert: false });
      if (error && !/exist|duplicate/i.test(error.message)) return no('The photo could not be stored. Try again in a moment.', true);
      image_url = client.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
    }
    if (values) {
      const { data, error } = await client.from('artworks').insert({ id: parsed.data.id, ...values, image_url }).select(WORK).single();
      if (error && error.code !== DUPLICATE) throw error;
      const work = data ?? found(await read<Work | null>(client.from('artworks').select(WORK).eq('id', parsed.data.id).maybeSingle()), 'work');
      website();
      return { ok: true, work: work as unknown as Work };
    }
    const before = found(await read<{ image_url: string | null } | null>(client.from('artworks').select('image_url').eq('id', parsed.data.id).maybeSingle()), 'work');
    const work = await read<Work>(client.from('artworks').update({ image_url, updated_at: new Date().toISOString() }).eq('id', parsed.data.id).select(WORK).single());
    // The old picture goes last. If something fails on the way, the work still has one.
    const old = fileOf(before.image_url);
    if (old && before.image_url !== image_url) await client.storage.from(BUCKET).remove([decodeURIComponent(old)]);
    website();
    return { ok: true, work };
  } catch (error) { return failed(error); }
}
