import type { User } from '@supabase/supabase-js';
import { isStudioOwner } from '../auth/owner.ts';
import { must, service, siteUrl } from '../marketing/db.ts';
import { ProviderError } from '../marketing/http.ts';
import { sendPush } from '../marketing/providers/messaging.ts';
import { sendFromStudio, studioMail } from './mail.ts';
import { began, dayBefore, dayNumber } from './painting.ts';
import { appPushKeys } from './push-keys.ts';

/** Notifications to the owner's own phone. Customers' notifications are a different thing: they belong to a workspace. */

interface Device { id: string; user_id: string; endpoint: string; keys: { p256dh: string; auth: string }; timezone: string; reminded_on: string | null }
interface Note { title: string; body: string; url: string; tag: string }

const missing = (error: unknown) => /app_devices|painting_|schema cache|does not exist/i.test(error instanceof Error ? error.message : '');
const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/** Phones of people who own the studio today. Somebody who used to own it gets nothing any more. */
async function ownerDevices(): Promise<Device[]> {
  const devices = await must<Device[]>(service().from('app_devices').select('id, user_id, endpoint, keys, timezone, reminded_on').limit(50));
  const owners = new Set<string>();
  for (const id of new Set(devices.map((d) => d.user_id))) {
    const { data } = await service().auth.admin.getUserById(id);
    if (isStudioOwner(data.user as User | null)) owners.add(id);
  }
  return devices.filter((d) => owners.has(d.user_id));
}

/** failed: phones whose push service did not answer or was busy. Trying again later makes sense. */
async function push(devices: Device[], note: Note): Promise<{ sent: number; failed: number }> {
  const keys = appPushKeys();
  if (!keys) return { sent: 0, failed: 0 };
  const contact = siteUrl().startsWith('https://') ? siteUrl() : 'studio@example.com';
  const results = await Promise.all(devices.map(async (device) => {
    try { await sendPush({ ...keys, contact }, device, note); return 'sent'; } catch (error) {
      if (error instanceof ProviderError && error.gone) { await service().from('app_devices').delete().eq('id', device.id); return 'gone'; }
      console.error('Phone notification', error instanceof Error ? error.message : error);
      return error instanceof ProviderError && error.permanent ? 'refused' : 'failed';
    }
  }));
  return { sent: results.filter((r) => r === 'sent').length, failed: results.filter((r) => r === 'failed').length };
}

/** Tells the owner about a new message from the website, on their phone and by email. Never stops the message itself from being stored. */
export async function tellAboutEnquiry(enquiry: { id: string; name: string; email: string; message: string; artwork: string | null }): Promise<void> {
  await Promise.all([
    ownerDevices()
      .then((devices) => push(devices, { title: `Message from ${cut(enquiry.name, 60)}`, body: cut(`${enquiry.artwork ? `About ${enquiry.artwork}: ` : ''}${enquiry.message.replace(/\s+/g, ' ')}`, 160), url: `/app#message/${enquiry.id}`, tag: `enquiry-${enquiry.id}` }))
      .catch((error) => { if (!missing(error)) console.error('Phone notification', error instanceof Error ? error.message : error); }),
    studioMail()
      .then(async (mail) => {
        if (!mail) return;
        const owner = await must<{ email: string } | null>(service().from('mk_members').select('email').eq('workspace_id', mail.workspace.id).eq('role', 'owner').limit(1).maybeSingle());
        if (!owner) return;
        const problem = await sendFromStudio(mail, { to: owner.email, replyTo: enquiry.email, subject: `Message from ${enquiry.name}${enquiry.artwork ? ` about ${enquiry.artwork}` : ''}`, body: `${enquiry.message}\n\n${enquiry.name}, ${enquiry.email}\n\nAnswer this email to write back to them. Or open the message in the studio: ${siteUrl()}/app#message/${enquiry.id}` });
        if (problem) console.error('Enquiry email', problem);
      })
      .catch((error) => console.error('Enquiry email', error instanceof Error ? error.message : error)),
  ]);
}

/** Date and hour where the phone is. */
export function localTime(timezone: string, now = new Date()): { day: string; hour: number; minute: number; weekday: number } {
  const options = { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const;
  let parts: Intl.DateTimeFormatPart[];
  try { parts = new Intl.DateTimeFormat('en-GB', { ...options, timeZone: timezone }).formatToParts(now); } catch { parts = new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).formatToParts(now); }
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  const day = `${get('year')}-${get('month')}-${get('day')}`;
  return { day, hour: Number(get('hour')), minute: Number(get('hour')) * 60 + Number(get('minute')), weekday: new Date(`${day}T00:00:00Z`).getUTCDay() };
}

/**
 * Sends a note of the day to one phone, once. Whoever writes the day first sends it, also when two runs overlap. When the
 * push service is busy or cannot be reached, the earlier day is put back, so that the next run tries again.
 */
async function onceADay(device: Device, mark: 'reminded_on' | 'painting_on', before: string | null, day: string, write: () => Promise<Note | null>): Promise<number> {
  const mine = await must<unknown[]>(service().from('app_devices').update({ [mark]: day }).eq('id', device.id).or(`${mark}.is.null,${mark}.lt.${day}`).select('id'));
  if (!mine.length) return 0;
  const again = async () => { await service().from('app_devices').update({ [mark]: before }).eq('id', device.id).eq(mark, day); };
  try {
    const note = await write();
    if (!note) return 0;
    const { sent, failed } = await push([device], note);
    if (failed) await again();
    return sent;
  } catch (error) { await again(); throw error; }
}

export function morningNote(titles: string[], waiting: number): Note | null {
  const messages = waiting ? `${waiting} ${waiting === 1 ? 'message is' : 'messages are'} waiting for an answer.` : '';
  if (!titles.length) return messages ? { title: 'Good morning', body: messages, url: '/app#messages', tag: 'morning' } : null;
  const shown = titles.slice(0, 3).map((t) => cut(t, 70)).join(', ');
  return { title: titles.length === 1 ? 'One thing to do today' : `${titles.length} things to do today`, body: `${shown}${titles.length > 3 ? ` and ${titles.length - 3} more` : ''}.${messages ? ` ${messages}` : ''}`, url: '/app', tag: 'morning' };
}

/** Once a day, in the morning where the phone is. Called by the background worker, which runs every 15 minutes. */
export async function remindOwners(now = new Date()): Promise<number> {
  let devices: Device[];
  try {
    // Cheap to ask, and the usual answer is that nobody has the app or everybody was reminded already.
    const all = await must<{ timezone: string; reminded_on: string | null }[]>(service().from('app_devices').select('timezone, reminded_on').limit(50));
    if (!all.some((d) => due(d, now))) return 0;
    devices = (await ownerDevices()).filter((d) => due(d, now));
  } catch (error) { if (missing(error)) return 0; throw error; }
  let sent = 0;
  for (const device of devices) {
    const { day } = localTime(device.timezone, now);
    sent += await onceADay(device, 'reminded_on', device.reminded_on, day, async () => {
      const tasks = await must<{ title: string }[]>(service().from('reminders').select('title').eq('status', 'pending').lte('due_date', day).order('due_date').limit(100));
      const { count, error } = await service().from('enquiries').select('id', { count: 'exact', head: true }).eq('status', 'new');
      if (error) throw new Error(error.message);
      return morningNote(tasks.map((t) => t.title), count ?? 0);
    });
  }
  return sent;
}
const due = (device: { timezone: string; reminded_on: string | null }, now: Date) => {
  const { day, hour } = localTime(device.timezone, now);
  return hour >= 8 && hour < 20 && (!device.reminded_on || device.reminded_on < day);
};

export function paintingNote(painting: { title: string; day: number; days: number } | null): Note {
  return { title: 'Time to paint', body: painting ? `${cut(painting.title, 80)}, day ${painting.day}${painting.day <= painting.days ? ` of ${painting.days}` : ''}. Take a photo when you stop.` : 'Your painting time begins now.', url: '/app#painting', tag: 'painting' };
}

/** At the painting time, on the clock of each phone. The worker runs every 15 minutes, so it can come a little late. */
export async function callPainters(now = new Date()): Promise<number> {
  let devices: (Device & { painting_on: string | null; day: string })[];
  try {
    const [times] = await must<{ is_on: boolean; days: number[]; at: string }[]>(service().from('painting_times').select('is_on, days, at').eq('is_on', true).limit(1));
    if (!times) return 0;
    const plan = { on: times.is_on, days: times.days, at: times.at.slice(0, 5) };
    const called = (await must<{ id: string; painting_on: string | null; timezone: string }[]>(service().from('app_devices').select('id, painting_on, timezone').limit(50))).flatMap(({ id, painting_on, timezone }) => {
      const t = localTime(timezone, now);
      const ago = began(plan, t.weekday, t.minute);
      // The day it began counts, so a time just before midnight is not taken for the next day's.
      const day = ago ? dayBefore(t.day) : t.day;
      return ago === null || (painting_on && painting_on >= day) ? [] : [{ id, painting_on, day }];
    });
    if (!called.length) return 0;
    devices = (await ownerDevices()).flatMap((d) => { const call = called.find((c) => c.id === d.id); return call ? [{ ...d, ...call }] : []; });
  } catch (error) { if (missing(error)) return 0; throw error; }
  let sent = 0;
  for (const device of devices) {
    sent += await onceADay(device, 'painting_on', device.painting_on, device.day, async () => {
      const [painting] = await must<{ title: string; started_on: string; days: number }[]>(service().from('painting_diary').select('title, started_on, days').is('finished_on', null).order('created_at', { ascending: false }).limit(1));
      return paintingNote(painting ? { title: painting.title, day: Math.max(1, dayNumber(painting, device.day)), days: painting.days } : null);
    });
  }
  return sent;
}
