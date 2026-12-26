// The phone app, and the studio's certificates, shares and payment reminders, against the running website, the local database and the local catcher for emails and notifications.
import assert from 'node:assert/strict';
import { createECDH, randomBytes, randomUUID } from 'node:crypto';
import { before, test } from 'node:test';
import { createServerClient } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createVerifyCode } from '../../src/lib/certificates/codes.ts';
import { keepBooks, remindBuyer, type OpenInvoice } from '../../src/lib/invoices/remind.ts';
import { studioSettings } from '../../src/lib/studio/settings.ts';
import { createRoomToken } from '../../src/lib/viewing-rooms/tokens.ts';
import { callPainters, remindOwners, tellAboutEnquiry } from '../../src/lib/app/notify.ts';
import type { Answer, Change, Snapshot } from '../../src/lib/app/types.ts';
import { add, APP, connect, customer, db, get, mailTo, ok, RUN } from './stack.mts';

const OWNER = 'owner@example.com'; // STUDIO_OWNER_EMAILS of the local stack
const GATE = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).origin;
process.env.MARKETING_API_SINK ??= `${GATE}/sink`; // calls to push services end here
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(400)]);

/** A phone: signed in by a link, with the cookies of its own browser. */
async function phone(email: string) {
  const jar = new Map<string, string>();
  const client = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: (all) => all.forEach((c) => (c.value ? jar.set(c.name, c.value) : jar.delete(c.name))) } }) as unknown as SupabaseClient;
  const link = await db.auth.admin.generateLink({ type: 'magiclink', email });
  if (link.error) throw link.error;
  const { data, error } = await client.auth.verifyOtp({ type: 'email', token_hash: link.data.properties.hashed_token });
  if (error) throw error;
  const headers = () => ({ cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), 'sec-fetch-site': 'same-origin' });
  const call = async (path: string, method: string, body?: BodyInit, more: Record<string, string> = {}) => { const r = await fetch(`${APP}/api/app/${path}`, { method, body, headers: { ...headers(), ...more }, redirect: 'manual' }); return { status: r.status, body: (await r.json()) as Answer }; };
  return {
    id: data.user!.id, call,
    picture: (path: string, more: Record<string, string> = {}) => fetch(`${APP}/api/app/days/${path}`, { headers: { ...headers(), ...more }, redirect: 'manual' }),
    day: (id: string, photoId: string, taken_on: string, picture: Buffer = JPEG) => { const form = new FormData(); form.set('id', id); form.set('photoId', photoId); form.set('taken_on', taken_on); form.set('picture', new File([new Uint8Array(picture)], 'p.jpg')); return call('days', 'POST', form); },
    data: async () => (await call('data', 'GET')).body as unknown as Snapshot,
    change: (change: Change, more?: Record<string, string>) => call('change', 'POST', JSON.stringify(change), more),
    save: (id: string, photoId: string | null, fields: object | null, picture: Buffer = JPEG) => { const form = new FormData(); form.set('id', id); if (photoId) { form.set('photoId', photoId); form.set('picture', new File([new Uint8Array(picture)], 'p.jpg')); } if (fields) form.set('fields', JSON.stringify(fields)); return call('works', 'POST', form); },
  };
}
const fields = { title: `Shore ${RUN}`, dimensions: '20 x 30 cm', medium: null, location: 'Studio', year: 2026, price: 800, currency: 'usd', status: 'Available', is_public: true, is_price_visible: false };
const enquiry = async (name: string) => {
  const contact = await add('contacts', { name, email: `${name}-${RUN}@example.net` });
  return add<{ id: string; email: string; contact_id: string }>('enquiries', { name, email: `${name}-${RUN}@example.net`, contact_id: contact.id, message: `Is {{it}} free, ${name}?`, status: 'new' });
};

let ilse: Awaited<ReturnType<typeof phone>>;
let studio: string;
before(async () => {
  const made = await db.auth.admin.createUser({ email: OWNER, email_confirm: true });
  if (made.error && made.error.code !== 'email_exists') throw made.error;
  ilse = await phone(OWNER);
  await ok(db.from('studio_owners').upsert({ user_id: ilse.id }).select());
  const has = await ok<{ id: string } | null>(db.from('mk_workspaces').select('id').eq('is_studio', true).maybeSingle());
  studio = has?.id ?? (await ok<string>(db.rpc('mk_create_workspace', { p_name: 'Studio', p_slug: `studio-${RUN}`, p_user: ilse.id, p_email: OWNER, p_plan: 'studio', p_studio: true })));
});
/** The tests next to this one start the real worker. It must not send today's notes to a phone whose notes are counted here for 2030, so the marks are there before the phone signs up. */
const notToday = (device: { endpoint: string; keys: object; timezone: string }) => ok(db.from('app_devices').insert({ ...device, user_id: ilse.id, reminded_on: '2030-04-30', painting_on: '2030-04-30' }).select());
/** Lets the studio send for the length of one test. */
async function withMail(run: () => Promise<void>) {
  const host = `studio-${RUN}.example.com`;
  const known = await ok<unknown[]>(db.from('mk_domains').select('id').eq('workspace_id', studio).eq('hostname', host));
  if (!known.length) await add('mk_domains', { workspace_id: studio, hostname: host, kind: 'sending', status: 'verified' });
  await ok(db.from('mk_workspaces').update({ from_name: 'Ilse', from_email: `hello@${host}`, postal_address: '1 Harbour Street' }).eq('id', studio).select());
  await connect(studio, 'email', 'smtp', { password: 'local' }, { host: '127.0.0.1', port: '2525', security: 'none', username: 'local' });
  try { await run(); } finally {
    await ok(db.from('mk_connections').delete().eq('workspace_id', studio).eq('provider', 'email').select());
    await ok(db.from('mk_workspaces').update({ from_email: null }).eq('id', studio).select());
  }
}

test('only the owner of the studio gets in, and only from the website itself', async () => {
  for (const [path, method] of [['data', 'GET'], ['change', 'POST'], ['works', 'POST'], ['days', 'POST'], [`days/${randomUUID()}/${randomUUID()}`, 'GET'], ['device', 'POST'], ['device', 'DELETE']] as const) {
    assert.equal((await fetch(`${APP}/api/app/${path}`, { method, headers: { 'sec-fetch-site': 'same-origin' }, body: method === 'GET' ? undefined : '{}' })).status, 401, `${method} ${path} without signing in`);
  }
  const other = await phone((await customer('visitor')).email);
  assert.equal((await other.call('data', 'GET')).status, 403);
  assert.equal((await other.change({ type: 'reminder', id: randomUUID(), title: 'x', due_date: null, related_type: null, related_id: null })).status, 403);
  assert.equal((await ilse.change({ type: 'reminder', id: randomUUID(), title: 'x', due_date: null, related_type: null, related_id: null }, { 'sec-fetch-site': 'cross-site' })).status, 403, 'a page of somebody else');
  assert.equal((await ilse.change({ type: 'reminder', id: randomUUID(), title: 'x', due_date: null, related_type: null, related_id: null }, { 'x-studio-user': other.id })).status, 409, 'what somebody else left on this phone');
});

test('a work with its photo arrives once, however often the phone sends it', async () => {
  const [id, photo] = [randomUUID(), randomUUID()];
  for (let i = 0; i < 2; i++) assert.equal((await ilse.save(id, photo, fields)).status, 200);
  const rows = await ok<{ currency: string; image_url: string; price: number; slug: string }[]>(db.from('artworks').select('*').eq('title', fields.title));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].currency, 'USD');
  assert.ok(rows[0].image_url.endsWith(`/artworks/${photo}.jpg`));
  assert.deepEqual(Buffer.from(await (await fetch(rows[0].image_url)).arrayBuffer()), JPEG);
  const page = await fetch(`${APP}/artworks/${rows[0].slug}`);
  assert.equal(page.status, 200);
  assert.doesNotMatch(await page.text(), /\$800|"price":\s*800/, 'the price is not on the website');
  assert.equal((await ilse.save(randomUUID(), randomUUID(), fields, Buffer.from('<svg onload=alert(1)>'))).status, 422, 'not a photo');
  assert.equal((await ilse.save(randomUUID(), null, { ...fields, title: ' ' })).status, 422, 'no title');
  assert.equal((await ilse.save(randomUUID(), null, { ...fields, slug: 'mine' })).status, 422, 'a field the app does not have');

  const next = randomUUID();
  assert.equal((await ilse.save(id, next, null)).status, 200, 'a new photo');
  assert.ok((await get<{ image_url: string }>('artworks', id)).image_url.endsWith(`${next}.jpg`));
  assert.equal((await ilse.change({ type: 'work', id, fields: { price: 900 } })).status, 200);
  const after = await get<{ price: number; title: string }>('artworks', id);
  assert.deepEqual([after.price, after.title], [900, fields.title], 'only the changed field changes');
  assert.equal((await ilse.change({ type: 'work', id: randomUUID(), fields: { price: 1 } })).status, 422, 'a work that is gone');
});

test('a sale is booked once', async () => {
  const id = randomUUID();
  await ilse.save(id, null, { ...fields, title: `Sold ${RUN}` });
  const sale: Change = { type: 'sold', id, saleId: randomUUID(), price: 750, buyer: 'Greta', date: '2026-12-24' };
  for (let i = 0; i < 2; i++) assert.equal((await ilse.change(sale)).status, 200);
  assert.equal((await ok<unknown[]>(db.from('sales').select('id').eq('artwork_id', id))).length, 1);
  assert.equal((await get('artworks', id)).status, 'Sold');
});

test('the to-do list', async () => {
  const id = randomUUID();
  const add_: Change = { type: 'reminder', id, title: `Varnish ${RUN}`, due_date: '2026-12-24', related_type: null, related_id: null };
  for (let i = 0; i < 2; i++) assert.equal((await ilse.change(add_)).status, 200);
  assert.equal((await ilse.data()).reminders.filter((r) => r.id === id).length, 1);
  assert.equal((await ilse.change({ ...add_, id: randomUUID(), due_date: '2026-13-45' })).status, 422);
  await ilse.change({ type: 'reminder-done', id, done: true });
  assert.equal((await ilse.data()).reminders.filter((r) => r.id === id).length, 0);
  for (let i = 0; i < 2; i++) assert.equal((await ilse.change({ type: 'reminder-remove', id })).status, 200);
});

test('a reply goes out once, exactly as written, and is kept with the message', () => withMail(async () => {
  const ann = await enquiry('ann');
  const before = await ilse.data();
  assert.deepEqual([before.mail.ready, before.enquiries.find((e) => e.id === ann.id)?.status], [true, 'new']);
  const reply: Change = { type: 'reply', id: ann.id, replyId: randomUUID(), text: 'Yes, {{first_name}} is only text here. Come <b>Saturday</b>.', send: true };
  for (let i = 0; i < 2; i++) assert.equal((await ilse.change(reply)).status, 200);
  const mail = await mailTo(ann.email);
  assert.equal(mail.length, 1);
  assert.match(mail[0], /&lt;b&gt;Saturday/, 'no markup of its own');
  const now = (await ilse.data()).enquiries.find((e) => e.id === ann.id)!;
  assert.deepEqual([now.status, now.replies.map((r) => r.text)], ['replied', [reply.text]]);
}));

test('a reply that did not go out is refused, says so, and can be sent again', async () => {
  const bob = await enquiry('bob');
  const reply: Change = { type: 'reply', id: bob.id, replyId: randomUUID(), text: 'Hello Bob', send: true };
  const refused = await ilse.change(reply);
  assert.equal(refused.status, 422);
  assert.match(refused.body.error ?? '', /nothing was sent/);
  await withMail(async () => {
    await ok(db.from('mk_suppressions').insert({ workspace_id: studio, channel: 'email', address: bob.email, reason: 'bounce' }).select());
    assert.equal((await ilse.change(reply)).status, 422, 'an address that does not work');
    assert.equal((await get('enquiries', bob.id)).status, 'new', 'not answered');
    await ok(db.from('mk_suppressions').delete().eq('workspace_id', studio).eq('address', bob.email).select());
    assert.equal((await ilse.change(reply)).status, 200);
  });
  assert.equal((await mailTo(bob.email)).length, 1);
  // Somebody who is not among the collectors any more: the reply is kept all the same, and the person with it.
  for (const name of ['fay_', 'fay%']) {
    const gone = await enquiry(name);
    await add('contacts', { name: 'somebody else', email: `fayX-${RUN}@example.net` }); // "_" and "%" are only letters in an address
    await ok(db.from('contacts').delete().eq('id', gone.contact_id).select());
    assert.equal((await get('enquiries', gone.id)).contact_id, null);
    const kept: Change = { type: 'reply', id: gone.id, replyId: randomUUID(), text: 'Good to hear from you', send: false };
    for (let i = 0; i < 2; i++) assert.equal((await ilse.change(kept)).status, 200);
    const after = (await ilse.data()).enquiries.find((e) => e.id === gone.id)!;
    assert.deepEqual([after.status, after.replies.map((r) => r.text)], ['replied', ['Good to hear from you']]);
    assert.equal((await get('contacts', String((await get('enquiries', gone.id)).contact_id))).email, gone.email);
  }
  const own: Change = { ...reply, replyId: randomUUID(), text: 'Sent from my own mail app', send: false };
  assert.equal((await ilse.change(own)).status, 200);
  assert.equal((await mailTo(bob.email)).length, 1, 'only noted');
});

test('a new message reaches the owner’s phone and mailbox, and the morning note comes once a day', async () => {
  const key = createECDH('prime256v1');
  const device = { endpoint: `https://fcm.googleapis.com/fcm/send/${RUN}`, keys: { p256dh: key.generateKeys().toString('base64url'), auth: randomBytes(16).toString('base64url') }, timezone: 'America/New_York' };
  const sign = (d: object, method = 'POST') => ilse.call('device', method, JSON.stringify(d));
  assert.equal((await sign({ ...device, endpoint: 'https://127.0.0.1/x' })).status, 422, 'the server calls no other address');
  assert.equal((await sign({ ...device, keys: { p256dh: 'AA', auth: 'AA' } })).status, 422);
  await notToday(device);
  for (let i = 0; i < 2; i++) assert.equal((await sign(device)).status, 200);
  assert.equal((await ok<unknown[]>(db.from('app_devices').select('id').eq('endpoint', device.endpoint))).length, 1);
  const pushes = async () => ((await (await fetch(`${GATE}/__sink`)).json()) as { path: string }[]).filter((c) => c.path === `/sink/fcm.googleapis.com/fcm/send/${RUN}`);

  const eve = await enquiry('eve');
  await withMail(async () => {
    const seen = (await mailTo(OWNER)).length;
    await tellAboutEnquiry({ id: eve.id, name: 'eve', email: eve.email, message: 'Is it free?', artwork: 'Surface' });
    const mail = (await mailTo(OWNER)).slice(seen);
    assert.equal(mail.length, 1);
    assert.match(mail[0], /^Subject: Message from eve about Surface/m);
    assert.ok(mail[0].match(/^Reply-To: .*$/m)?.[0].includes(eve.email), 'answering the email answers the person');
  });
  assert.equal((await pushes()).length, 1);

  await ok(db.from('reminders').insert({ title: `Frame ${RUN}`, due_date: '2026-12-01', status: 'pending' }).select());
  const at = (time: string) => remindOwners(new Date(time));
  await at('2030-05-01T07:00:00Z');
  assert.equal((await pushes()).length, 1, 'three at night in New York');
  await Promise.all([at('2030-05-01T13:00:00Z'), at('2030-05-01T13:00:00Z')]);
  await at('2030-05-01T18:00:00Z');
  assert.equal((await pushes()).length, 2, 'one note, although three runs looked');
  await at('2030-05-02T13:00:00Z');
  assert.equal((await pushes()).length, 3, 'and one the next day');

  const answer = (status: number) => fetch(`${GATE}/__answer/sink/fcm.googleapis.com/fcm/send/${RUN}`, { method: 'PUT', body: JSON.stringify({ status, body: {} }) });
  await answer(503);
  await at('2030-05-03T13:00:00Z');
  await answer(201);
  const tried = (await pushes()).length;
  await at('2030-05-03T13:15:00Z');
  await at('2030-05-03T13:30:00Z');
  assert.equal((await pushes()).length, tried + 1, 'when the push service is down, the next run tries again, and then it is done');
  await answer(410);
  await at('2030-05-04T13:00:00Z');
  assert.equal((await ok<unknown[]>(db.from('app_devices').select('id').eq('endpoint', device.endpoint))).length, 0, 'a phone without the app is forgotten');
  await sign(device);
  assert.equal((await sign({ endpoint: device.endpoint }, 'DELETE')).status, 200);
  assert.equal((await ok<unknown[]>(db.from('app_devices').select('id').eq('endpoint', device.endpoint))).length, 0);
});

test('a painting diary: private photos, each day once, and everything goes when it is deleted', async () => {
  const [id, first, second] = [randomUUID(), randomUUID(), randomUUID()];
  const start = { type: 'painting', id, title: `Harbour ${RUN}`, started_on: '2026-12-24', days: 30 } as const;
  assert.equal((await ilse.day(id, first, '2026-12-24')).status, 422, 'a photo of a painting that does not exist');
  for (let i = 0; i < 2; i++) assert.equal((await ilse.change(start)).status, 200);
  for (let i = 0; i < 2; i++) assert.equal((await ilse.day(id, first, '2026-12-24')).status, 200);
  assert.equal((await ilse.day(id, second, '2026-12-25')).status, 200);
  assert.equal((await ilse.day(id, randomUUID(), '2026-12-25', Buffer.from('<svg onload=alert(1)>'))).status, 422, 'not a photo');
  assert.equal((await ilse.day(id, randomUUID(), '2026-13-45')).status, 422, 'not a day');
  const mine = async () => (await ilse.data()).paintings.find((p) => p.id === id);
  assert.deepEqual(await mine(), { id, title: start.title, started_on: '2026-12-24', days: 30, finished_on: null, photos: [{ id: first, taken_on: '2026-12-24' }, { id: second, taken_on: '2026-12-25' }] });

  const seen = await ilse.picture(`${id}/${first}`);
  assert.equal(seen.status, 200);
  assert.equal(seen.headers.get('content-type'), 'image/jpeg');
  assert.match(seen.headers.get('cache-control')!, /private/);
  assert.deepEqual(Buffer.from(await seen.arrayBuffer()), JPEG);
  assert.equal((await ilse.picture(`${id}/${first}`, { 'if-none-match': seen.headers.get('etag')! })).status, 304);
  assert.equal((await ilse.picture(`${id}/${randomUUID()}`)).status, 404);
  assert.equal((await ilse.picture(`${id}/..%2f..%2fartwork-images`)).status, 404);
  const other = await phone((await customer('painter')).email);
  assert.equal((await other.picture(`${id}/${first}`)).status, 403);
  assert.equal((await other.day(id, randomUUID(), '2026-12-25')).status, 403);
  assert.notEqual((await fetch(`${GATE}/storage/v1/object/public/painting-diary/${id}/${first}.jpg`)).status, 200, 'not a public address');

  assert.equal((await ilse.change({ type: 'painting-photo-remove', id, photoId: second })).status, 200);
  assert.equal((await ilse.picture(`${id}/${second}`)).status, 404);
  assert.equal((await ilse.change({ type: 'painting-finish', id, date: '2026-12-26' })).status, 200);
  assert.equal((await mine())!.finished_on, '2026-12-26');
  for (let i = 0; i < 2; i++) assert.equal((await ilse.change({ type: 'painting-remove', id })).status, 200);
  assert.equal(await mine(), undefined);
  assert.equal((await ilse.picture(`${id}/${first}`)).status, 404, 'the picture is gone too');
  assert.equal((await ilse.change({ type: 'painting-finish', id, date: null })).status, 422, 'a painting that is not there any more');
});

test('notes for the helper are written, answered and removed, by the owner only', async () => {
  const id = randomUUID();
  for (let i = 0; i < 2; i++) assert.equal((await ilse.change({ type: 'note', id, text: ` How was it, ${RUN}? ` })).status, 200);
  const mine = async () => (await ilse.data()).notes.filter((n) => n.text.includes(RUN));
  assert.deepEqual(await mine(), [{ id, text: `How was it, ${RUN}?`, answer: null }]);
  assert.equal((await ilse.change({ type: 'note', id: randomUUID(), text: 'x'.repeat(301) })).status, 422);
  assert.equal((await ilse.change({ type: 'note-answer', id, text: ' ' })).status, 422);
  assert.equal((await ilse.change({ type: 'note-answer', id, text: 'Good' })).status, 200);
  assert.equal((await mine())[0].answer, 'Good');
  const other = await phone((await customer('reader')).email);
  assert.equal((await other.change({ type: 'note-remove', id })).status, 403);
  assert.equal((await ilse.change({ type: 'note-remove', id })).status, 200);
  assert.deepEqual(await mine(), []);
});

test('the painting reminder comes at the time on the phone’s own clock, once', async () => {
  const before = (await ilse.data()).times;
  const key = createECDH('prime256v1');
  const device = { endpoint: `https://fcm.googleapis.com/fcm/send/paint-${RUN}`, keys: { p256dh: key.generateKeys().toString('base64url'), auth: randomBytes(16).toString('base64url') }, timezone: 'America/New_York' };
  const pushes = async () => ((await (await fetch(`${GATE}/__sink`)).json()) as { path: string }[]).filter((c) => c.path === `/sink/fcm.googleapis.com/fcm/send/paint-${RUN}`).length;
  await notToday(device);
  assert.equal((await ilse.call('device', 'POST', JSON.stringify(device))).status, 200);
  try {
    assert.equal((await ilse.change({ type: 'painting-times', id: 'times', on: true, days: [3, 9], at: '10:00' })).status, 422, 'a ninth day');
    assert.equal((await ilse.change({ type: 'painting-times', id: 'times', on: true, days: [3], at: '25:00' })).status, 422);
    assert.equal((await ilse.change({ type: 'painting-times', id: 'times', on: true, days: [4, 3, 3], at: '10:00' })).status, 200);
    assert.deepEqual((await ilse.data()).times, { on: true, days: [3, 4], at: '10:00' });
    const at = (time: string) => callPainters(new Date(time)); // 1 May 2030 is a Wednesday; ten in New York is 14:00 UTC
    await at('2030-05-01T13:59:00Z');
    assert.equal(await pushes(), 0, 'a minute too early');
    await Promise.all([at('2030-05-01T14:10:00Z'), at('2030-05-01T14:10:00Z')]);
    await at('2030-05-01T14:25:00Z');
    assert.equal(await pushes(), 1, 'once, although three runs looked');
    await at('2030-05-02T17:00:00Z');
    assert.equal(await pushes(), 1, 'three hours later nobody wants to hear it');
    await at('2030-05-02T14:05:00Z');
    assert.equal(await pushes(), 2, 'Thursday');
    await at('2030-05-03T14:05:00Z');
    assert.equal(await pushes(), 2, 'Friday is free');
    assert.equal((await ilse.change({ type: 'painting-times', id: 'times', on: true, days: [3, 4], at: '23:55' })).status, 200);
    await at('2030-05-16T04:05:00Z');
    await at('2030-05-16T04:20:00Z');
    assert.equal(await pushes(), 3, 'five to twelve on Wednesday, looked at five past');
    await at('2030-05-17T04:05:00Z');
    assert.equal(await pushes(), 4, 'and Thursday’s own');
    await at('2030-05-18T04:05:00Z');
    assert.equal(await pushes(), 4, 'Friday has none');
    assert.equal((await ilse.change({ type: 'painting-times', id: 'times', on: false, days: [3, 4], at: '10:00' })).status, 200);
    await at('2030-05-22T14:05:00Z');
    assert.equal(await pushes(), 4, 'switched off');
  } finally {
    await ilse.call('device', 'DELETE', JSON.stringify({ endpoint: device.endpoint }));
    await ilse.change({ type: 'painting-times', id: 'times', ...before });
  }
});

test('the calendar file opens on any phone and takes nothing but days and a time', async () => {
  const file = await fetch(`${APP}/api/app/calendar?days=14&first=20261228T100000`);
  assert.equal(file.status, 200);
  assert.match(file.headers.get('content-type')!, /^text\/calendar/);
  assert.match(await file.text(), /RRULE:FREQ=WEEKLY;BYDAY=MO,TH\r\n/);
  for (const bad of ['', '?days=8&first=20261228T100000', '?days=1&first=20261228T100000%0D%0AATTENDEE:x', '?days=1']) assert.equal((await fetch(`${APP}/api/app/calendar${bad}`)).status, 400, bad);
});

test('late invoices, quotes that ran out, and each reminder once, in the office hours of the studio', async () => {
  const before = await studioSettings(db);
  // Invoices that were here already are taken as fully reminded, so that only the ones below count.
  const others = await ok<{ id: string }[]>(db.from('invoices').select('id').in('status', ['unpaid', 'overdue']));
  for (const { id } of others) await db.from('invoice_reminders').insert({ invoice_id: id, stage: 365, state: 'failed' }); // refused when it is there
  const buyer = `buyer-${RUN}@example.net`;
  const make = (number: string, more: object) => add<OpenInvoice & { status: string }>('invoices', { invoice_number: `${number}-${RUN}`, issue_date: '2090-05-01', amount: 900.5, currency: 'EUR', status: 'unpaid', due_date: '2090-06-01', buyer: { name: 'Ada', email: buyer }, seller: { full_name: 'Ilse' }, ...more });
  const late = await make('INV', { notes: 'Bank {{first_name}} 123' });
  const nobody = await make('INV-X', { buyer: { name: 'No address' } });
  const quote = await make('Q', { kind: 'quote', status: 'open', valid_until: '2090-06-01', due_date: null });
  const status = async (id: string) => (await ok<{ status: string }>(db.from('invoices').select('status').eq('id', id).single())).status;
  const mails = async () => (await mailTo(buyer)).length;
  const settings = (values: object) => ok(db.from('studio_settings').update(values).eq('id', true).select());
  try {
    await withMail(async () => {
      await settings({ timezone: 'Europe/Copenhagen', payment_reminders_enabled: false, payment_reminder_days: [3, 10] });
      await keepBooks(new Date('2090-06-01T21:59:00Z')); // still the first of June in Copenhagen
      assert.deepEqual([await status(late.id), await status(quote.id)], ['unpaid', 'open']);
      await keepBooks(new Date('2090-06-01T22:01:00Z'));
      assert.deepEqual([await status(late.id), await status(quote.id)], ['overdue', 'expired']);
      await keepBooks(new Date('2090-06-04T10:00:00Z'));
      assert.equal(await mails(), 0, 'nothing goes out by itself before the owner switches it on');

      await settings({ payment_reminders_enabled: true });
      await keepBooks(new Date('2090-06-04T06:30:00Z'));
      assert.equal(await mails(), 0, 'not at half past eight in the morning');
      await Promise.all([1, 2, 3].map(() => keepBooks(new Date('2090-06-04T10:00:00Z'))));
      await keepBooks(new Date('2090-06-05T10:00:00Z'));
      assert.equal(await mails(), 1, 'once, also when several runs meet');
      const [mail] = await mailTo(buyer);
      assert.match(mail, /900\.50/);
      assert.match(mail, /first_name/, 'the words of the invoice are sent as they are');

      await ok(db.from('invoice_reminders').update({ created_at: '2090-06-10T10:00:00Z' }).eq('invoice_id', late.id).select());
      await keepBooks(new Date('2090-06-11T10:00:00Z'));
      assert.equal(await mails(), 1, 'not the day after another one');
      await keepBooks(new Date('2090-06-13T10:00:00Z'));
      assert.equal(await mails(), 2);
      assert.deepEqual(await ok(db.from('invoice_reminders').select('id').eq('invoice_id', nobody.id)), [], 'nothing is noted for a buyer without an address');

      const now = await studioSettings(db);
      assert.equal(await remindBuyer(db, late, null, now), null);
      assert.match((await remindBuyer(db, late, null, now)) ?? '', /last hour/);
      assert.equal(await mails(), 3);
    });
    assert.match((await remindBuyer(db, late, null, before)) ?? '', /No email service/);
  } finally {
    await settings({ timezone: before.timezone, payment_reminders_enabled: before.reminders, payment_reminder_days: before.reminderDays });
    await ok(db.from('invoices').delete().in('id', [late.id, nobody.id, quote.id]).select());
  }
});

test('visitors and other accounts can read the public views, and change nothing through them', async () => {
  const work = await add('artworks', { title: `Seen ${RUN}`, status: 'Available', is_public: true, slug: `seen-${RUN}` });
  const link = await add('website_links', { label: `Shop ${RUN}`, url: 'https://shop.example.com/' });
  const other = await db.auth.admin.createUser({ email: `other-${RUN}@example.net`, password: `pass-${RUN}-long`, email_confirm: true });
  assert.equal(other.error, null);
  for (const signedIn of [false, true]) {
    const visitor = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
    if (signedIn) assert.equal((await visitor.auth.signInWithPassword({ email: `other-${RUN}@example.net`, password: `pass-${RUN}-long` })).error, null);
    assert.equal((await visitor.from('website_artworks').select('title').eq('id', work.id).single()).data?.title, `Seen ${RUN}`);
    assert.equal((await visitor.from('website_artworks').update({ title: 'Changed' }).eq('id', work.id)).error?.code, '42501');
    assert.equal((await visitor.from('website_artworks').delete().eq('id', work.id)).error?.code, '42501');
    assert.equal((await visitor.from('website_links_public').update({ url: 'https://bad.example.com/' }).eq('label', `Shop ${RUN}`)).error?.code, '42501');
    assert.equal((await visitor.from('website_links_public').insert({ label: 'Mine', url: 'https://bad.example.com/' })).error?.code, '42501');
  }
  await ok(db.from('website_links').delete().eq('id', link.id).select());
  await ok(db.from('artworks').delete().eq('id', work.id).select());
  await db.auth.admin.deleteUser(other.data.user!.id);
});

test('a certificate can be checked by everybody who has its code, without learning who owns the work', async () => {
  const work = await add('artworks', { title: `Certified ${RUN}`, status: 'Private' });
  const code = createVerifyCode();
  const certificate = await add('artwork_certificates', { artwork_id: work.id, certificate_number: `COA-${RUN}`, verify_code: code, issued_to: 'Secret Buyer', issued_on: '2026-05-01', details: { artist: 'Ilse', title: `Certified ${RUN}`, inventoryNumber: 'INTERNAL-7' } });
  const page = async (path: string) => { const r = await fetch(`${APP}/verify/${path}`); return { text: await r.text(), robots: r.headers.get('x-robots-tag') }; };
  const genuine = await page(code);
  assert.match(genuine.text, /This certificate is genuine/);
  assert.match(genuine.text, new RegExp(`Certified ${RUN}`));
  assert.doesNotMatch(genuine.text, /Secret Buyer|INTERNAL-7/);
  assert.match(genuine.robots ?? '', /noindex/);
  assert.match((await page(createVerifyCode())).text, /No certificate has this code/);
  await ok(db.from('artwork_certificates').update({ revoked_at: new Date().toISOString(), revoke_reason: 'A private reason' }).eq('id', certificate.id).select());
  const withdrawn = await page(code);
  assert.match(withdrawn.text, /This certificate was withdrawn/);
  assert.doesNotMatch(withdrawn.text, /genuine|A private reason/);
  assert.equal((await fetch(`${APP}/api/studio/certificates/${certificate.id}/pdf`)).status, 401);
});

test('shared files open with their link only, for as long as it is valid', async () => {
  const { token, tokenHash } = createRoomToken();
  const share = await add('file_shares', { title: `Kit ${RUN}`, token_hash: tokenHash, passcode: 'birch-22' });
  const path = `shares/${share.id}/0-a.txt`;
  const stored = await db.storage.from('documents').upload(path, Buffer.from('for the press'), { contentType: 'text/plain' });
  assert.equal(stored.error, null);
  const item = await add('file_share_items', { share_id: share.id, storage_path: path, file_name: 'a.txt', size_bytes: 13 });
  const elsewhere = createRoomToken();
  await add('file_shares', { title: 'Other', token_hash: elsewhere.tokenHash });
  const change = (values: object) => ok(db.from('file_shares').update(values).eq('id', share.id).select());
  const page = async () => (await fetch(`${APP}/share/${token}`)).text();
  const file = (link = token) => fetch(`${APP}/share/${link}/${item.id}`, { redirect: 'manual' });

  const locked = await page();
  assert.match(locked, /enter the passcode/);
  assert.doesNotMatch(locked, /a\.txt/);
  assert.equal((await file()).status, 303, 'no file without the passcode');
  await change({ passcode: null });
  assert.match(await page(), /a\.txt/);
  const answer = await file();
  assert.equal(answer.status, 302);
  assert.equal(await (await fetch(answer.headers.get('location')!)).text(), 'for the press');
  assert.equal((await file(elsewhere.token)).status, 303, 'another link does not open this file');
  assert.equal((await ok<unknown[]>(db.from('file_share_downloads').select('id').eq('share_id', share.id))).length, 1);
  assert.notEqual((await fetch(`${GATE}/storage/v1/object/public/documents/${path}`)).status, 200, 'the folder itself is private');
  await change({ expires_at: new Date(Date.now() - 1000).toISOString() });
  assert.match(await page(), /has expired/);
  assert.equal((await file()).status, 303);
  await change({ expires_at: null, revoked_at: new Date().toISOString() });
  assert.match(await page(), /was withdrawn/);
  assert.equal((await file()).status, 303);
});
