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
import { NO_TIMES } from './painting';
import { STATUSES, type Answer, type Change, type Enquiry, type OverdueInvoice, type PaintingDesk, type Reminder, type Show, type Snapshot, type Work } from './types';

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
  z.object({ type: z.literal('painting'), id, title: z.string().trim().min(1, 'Give the painting a name.').max(300), started_on: day, days: z.number().int().min(1).max(365) }),
  z.object({ type: z.literal('painting-finish'), id, date: day.nullable() }),
  z.object({ type: z.literal('painting-remove'), id }),
  z.object({ type: z.literal('painting-photo-remove'), id, photoId: id }),
  z.object({ type: z.literal('painting-times'), id: z.literal('times'), on: z.boolean(), days: z.array(z.number().int().min(0).max(6)).max(7).transform((d) => [...new Set(d)].sort()), at: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Choose a time.') }),
  z.object({ type: z.literal('note'), id, text: z.string().trim().min(1, 'Write the note first.').max(300, 'Keep a note below 300 letters.') }),
  z.object({ type: z.literal('note-answer'), id, text: z.string().trim().min(1, 'Write an answer first.').max(2000, 'This answer is too long.') }),
  z.object({ type: z.literal('note-remove'), id }),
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

type Lister = (query: PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>, file: string) => Promise<Rows>;
export const PAINTING_FILE = '20261225000000_painting.sql';
const direct: Lister = async (query) => read<Rows>(query);
/** The diary, the times and the notes. Finished paintings stay to look back at. */
export async function readPainting(client: SupabaseClient, list: Lister = direct): Promise<PaintingDesk> {
  const [diary, times, notes] = await Promise.all([
    list(client.from('painting_diary').select('id, title, started_on, days, finished_on, painting_photos(id, taken_on, created_at)').order('created_at', { ascending: false }).limit(60), PAINTING_FILE),
    list(client.from('painting_times').select('is_on, days, at').limit(1), PAINTING_FILE),
    list(client.from('helper_notes').select('id, text, answer').order('created_at').order('id').limit(500), PAINTING_FILE),
  ]);
  return {
    paintings: diary.map(({ painting_photos, ...p }) => ({ ...p, photos: (painting_photos as { id: string; taken_on: string; created_at: string }[]).sort((a, b) => a.created_at.localeCompare(b.created_at)).map((x) => ({ id: x.id, taken_on: x.taken_on })) })) as unknown as PaintingDesk['paintings'],
    times: times[0] ? { on: Boolean(times[0].is_on), days: times[0].days as number[], at: String(times[0].at).slice(0, 5) } : NO_TIMES,
    notes: notes as unknown as PaintingDesk['notes'],
  };
}

export async function readSnapshot(client: SupabaseClient, user: User): Promise<Snapshot> {
  let setup: string | null = null;
  /** A table that does not exist yet gives an empty list and the name of the file to run. Everything else is an error. */
  const list = async (query: PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>, file: string): Promise<Rows> => {
    const { data, error } = await query;
    if (!error) return data as Rows;
    if (!isMissingSchema(error)) throw new Error(error.message);
    if (!setup || file < setup) setup = file; // the one that has to be run first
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
  const [enquiries, reminders, invoices, shows, mail, painting] = await Promise.all([
    list(client.from('enquiries').select('id, contact_id, artwork_id, name, email, message, status, created_at, contacts(phone)').neq('status', 'spam').order('created_at', { ascending: false }).limit(200), STUDIO),
    list(client.from('reminders').select('id, title, due_date, status, related_type, related_id').eq('status', 'pending').order('due_date', { nullsFirst: false }).limit(300), STUDIO),
    list(client.from('invoices').select('id, invoice_number, amount, currency, due_date, buyer, contacts(name)').in('status', ['unpaid', 'overdue']).lte('due_date', new Date().toISOString().slice(0, 10)).order('due_date').limit(50), STUDIO),
    list(client.from('exhibitions').select('id, title, venue, start_date, end_date').or(`end_date.gte.${today},and(end_date.is.null,start_date.gte.${today})`).order('start_date', { nullsFirst: false }).limit(5), STUDIO),
    studioMail(),
    readPainting(client, list),
  ]);
  const replies = enquiries.length ? await list(client.from('contact_interactions').select('id, enquiry_id, summary, occurred_at').in('enquiry_id', enquiries.map((e) => e.id)).order('occurred_at').limit(1000), PHONE) : [];
  if (engineReady()) await list(service().from('app_devices').select('id').limit(1), PHONE);
  return {
    user: { id: user.id, email: user.email ?? '' }, at: new Date().toISOString(), setup, ...painting,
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
  else if (c.type === 'reminder-remove') await read(client.from('reminders').delete().eq('id', c.id));
  else await paint(client, c, now);
  return { ok: true };
}

type PaintingChange = Extract<Change, { type: `painting${string}` | `note${string}` }>;
const fresh = (error: { code?: string; message: string } | null) => { if (error && error.code !== DUPLICATE) throw error; };
async function paint(client: SupabaseClient, c: PaintingChange, now: string): Promise<void> {
  switch (c.type) {
    case 'painting': return fresh((await client.from('painting_diary').insert({ id: c.id, title: c.title, started_on: c.started_on, days: c.days })).error);
    case 'painting-finish': found(await read(client.from('painting_diary').update({ finished_on: c.date }).eq('id', c.id).select('id').maybeSingle()), 'painting'); return;
    case 'painting-remove': {
      const photos = await read<{ id: string }[]>(client.from('painting_photos').select('id').eq('diary_id', c.id));
      await erase(client, photos.map((p) => dayPath(c.id, p.id)));
      await read(client.from('painting_diary').delete().eq('id', c.id));
      return;
    }
    case 'painting-photo-remove':
      await erase(client, [dayPath(c.id, c.photoId)]);
      await read(client.from('painting_photos').delete().eq('id', c.photoId).eq('diary_id', c.id));
      return;
    case 'painting-times': await read(client.from('painting_times').upsert({ id: 'times', is_on: c.on, days: c.days, at: c.at, updated_at: now })); return;
    case 'note': return fresh((await client.from('helper_notes').insert({ id: c.id, text: c.text })).error);
    case 'note-answer': found(await read(client.from('helper_notes').update({ answer: c.text, answered_at: now }).eq('id', c.id).select('id').maybeSingle()), 'question'); return;
    case 'note-remove': await read(client.from('helper_notes').delete().eq('id', c.id)); return;
  }
}

/** A reply is kept with a person. When that person was deleted from the collectors, or never was one, they are added (again). */
async function contactOf(client: SupabaseClient, enquiry: string, who: { name: string; email: string }): Promise<string> {
  const known = await read<{ id: string } | null>(client.from('contacts').select('id').ilike('email', who.email.replace(/[\\%_]/g, '\\$&')).limit(1).maybeSingle());
  const contact = (known ?? found(await read<{ id: string } | null>(client.from('contacts').insert({ name: who.name, email: who.email, type: 'lead', follow_up_status: 'new', source: 'website enquiry' }).select('id').single()), 'person')).id;
  await read(client.from('enquiries').update({ contact_id: contact }).eq('id', enquiry));
  return contact;
}

async function reply(client: SupabaseClient, c: Extract<Change, { type: 'reply' }>): Promise<Answer> {
  const enquiry = found(await read<{ contact_id: string | null; artwork_id: string | null; name: string; email: string; artworks: { title: string } | { title: string }[] | null } | null>(client.from('enquiries').select('contact_id, artwork_id, name, email, artworks(title)').eq('id', c.id).maybeSingle()), 'message');
  const contact = enquiry.contact_id ?? (await contactOf(client, c.id, enquiry));
  const note = { id: c.replyId, contact_id: contact, enquiry_id: c.id, artwork_id: enquiry.artwork_id, kind: 'email', summary: c.text };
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
  if (!known.length) {
    const { error } = await client.from('contact_interactions').insert(note);
    if (error && error.code !== DUPLICATE) { console.error('Phone app, reply not noted', error.message); if (!c.send) throw error; }
    await client.from('contacts').update({ last_contacted_at: now }).eq('id', contact);
  }
  await client.from('enquiries').update({ status: 'replied', updated_at: now }).eq('id', c.id);
  return { ok: true };
}

/* ── Pictures ───────────────────────────────────────────────────────────────────────────────────────── */

const MAX_PICTURE = 4 * 1024 * 1024; // Vercel accepts requests up to 4.5 MB
/** The diary's pictures are private: only the owner gets them, through /api/app/days. */
export const DIARY = 'painting-diary';
export const dayPath = (painting: string, photo: string) => `${painting}/${photo}.jpg`;
async function erase(client: SupabaseClient, paths: string[]) {
  for (let i = 0; i < paths.length; i += 100) { const { error } = await client.storage.from(DIARY).remove(paths.slice(i, i + 100)); if (error) throw error; }
}
/** Stores a JPEG once. A repeat finds it there. Returns what is wrong, or null. */
async function store(client: SupabaseClient, bucket: string, path: string, picture: File): Promise<Answer | null> {
  if (picture.size > MAX_PICTURE) return no('This photo is too large.');
  const bytes = new Uint8Array(await picture.arrayBuffer());
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return no('This file is not a photo.');
  const { error } = await client.storage.from(bucket).upload(path, bytes, { contentType: 'image/jpeg', cacheControl: '31536000', upsert: false });
  return error && !/exist|duplicate/i.test(error.message) ? no('The photo could not be stored. Try again in a moment.', true) : null;
}

/** A photo for one day of the diary. */
export async function saveDay(client: SupabaseClient, form: FormData): Promise<Answer> {
  const parsed = z.object({ id, photoId: id, taken_on: day }).safeParse({ id: form.get('id'), photoId: form.get('photoId'), taken_on: form.get('taken_on') });
  const picture = form.get('picture');
  if (!parsed.success || !(picture instanceof File)) return no('That does not look right.');
  const { id: painting, photoId, taken_on } = parsed.data;
  try {
    found(await read(client.from('painting_diary').select('id').eq('id', painting).maybeSingle()), 'painting');
    const problem = await store(client, DIARY, dayPath(painting, photoId), picture);
    if (problem) return problem;
    fresh((await client.from('painting_photos').insert({ id: photoId, diary_id: painting, taken_on })).error);
    return { ok: true };
  } catch (error) { return failed(error); }
}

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
      const path = `artworks/${photoId}.jpg`;
      const problem = await store(client, BUCKET, path, picture);
      if (problem) return problem;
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
