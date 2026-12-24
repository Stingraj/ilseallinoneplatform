import assert from 'node:assert/strict';
import { createECDH } from 'node:crypto';
import { test } from 'node:test';
import { dayName, localDay, moment, money, parsePrice, plusDays } from '../../src/lib/app/format.ts';
import { nextJob, WAITING, withJobs, type Job } from '../../src/lib/app/jobs.ts';
import { publicLink } from '../../src/lib/app/link.ts';
import { localTime, morningNote } from '../../src/lib/app/notify.ts';
import { appPushKeys, isPushAddress } from '../../src/lib/app/push-keys.ts';
import type { Snapshot, WorkFields } from '../../src/lib/app/types.ts';
import { safeNext } from '../../src/lib/auth/next-page.ts';
import { isFrame, perspective, straighten, type Corners } from '../../src/lib/picture.ts';

test('prices are read the way people write them', () => {
  for (const [text, value] of [['1900', 1900], ['1,900', 1900], ['1.900', 1900], ['1.900,50', 1900.5], ['1,900.50', 1900.5], ['$ 1 900', 1900], ['1’900 CHF', 1900], ['12,5', 12.5], ['1,250,000', 1250000], ['0', 0]] as const) assert.equal(parsePrice(text), value, text);
  assert.equal(parsePrice('  '), null);
  for (const text of ['ask me', '-5', '12-15', '1900?']) assert.ok(Number.isNaN(parsePrice(text)), text);
  assert.equal(money(1900, 'USD'), '$1,900');
  assert.equal(money(12.5, 'EUR'), '€12.50');
  assert.equal(money(5, 'not a currency'), '5 not a currency');
});

test('days are the phone’s own days', () => {
  assert.equal(localDay(new Date(2026, 0, 1, 0, 5)), '2026-01-01');
  assert.equal(plusDays(1, new Date(2026, 11, 31, 23, 50)), '2027-01-01');
  assert.equal(dayName('2026-12-24', '2026-12-24'), 'Today');
  assert.equal(dayName('2026-12-25', '2026-12-24'), 'Tomorrow');
  assert.equal(dayName('2026-12-23', '2026-12-24'), 'Yesterday');
  assert.equal(dayName('2026-12-28', '2026-12-24'), 'Monday');
  assert.equal(dayName('2027-02-03', '2026-12-24'), '3 February 2027');
  assert.equal(moment(new Date(2026, 11, 24, 9, 5).toISOString(), new Date(2026, 11, 24, 12)), '09:05');
});

const fields: WorkFields = { title: 'New', dimensions: null, medium: null, location: null, year: 2026, price: 10, currency: 'USD', status: 'Available', is_public: true, is_price_visible: false };
const studio: Snapshot = {
  user: { id: 'u', email: 'o@example.com' }, at: '2026-12-24T08:00:00Z', setup: null,
  works: [{ ...fields, id: 'w', title: 'Old', slug: 'old', series: null, image_url: 'https://x/a.jpg', created_at: '2026-01-01T00:00:00Z' }],
  enquiries: [{ id: 'e', contact_id: 'c', artwork_id: 'w', name: 'Ann', email: 'a@example.com', phone: null, message: 'Hello', status: 'new', created_at: '2026-12-24T07:00:00Z', replies: [] }],
  reminders: [], invoices: [], shows: [], mail: { ready: true, from: 'x@example.com' }, push: null,
  paintings: [], times: { on: false, days: [], at: '10:00' }, notes: [],
};
const job = (key: string, rest: object, error?: string) => ({ key, at: '2026-12-24T09:00:00Z', error, ...rest }) as Job;

test('changes that wait on the phone are shown at once, and twice changes nothing', () => {
  const reply = job('2', { kind: 'change', change: { type: 'reply', id: 'e', replyId: 'r', text: 'Yes', send: true } });
  const now = withJobs(studio, [
    job('1', { kind: 'work', id: 'n', fields, photoId: 'p', photo: null }), reply, reply,
    job('3', { kind: 'change', change: { type: 'sold', id: 'w', saleId: 's', price: 5, buyer: null, date: '2026-12-24' } }),
  ]);
  assert.deepEqual(now.works.map((w) => [w.title, w.status, w.image_url]), [['New', 'Available', `${WAITING}p`], ['Old', 'Sold', 'https://x/a.jpg']]);
  assert.equal(now.enquiries[0].status, 'replied');
  assert.equal(now.enquiries[0].replies.length, 1);
  assert.equal(studio.works.length, 1, 'what the studio said stays as it is');
});

test('a refused change is not shown as true, but a refused new work never disappears', () => {
  const now = withJobs(studio, [job('1', { kind: 'change', change: { type: 'work', id: 'w', fields: { title: 'No' } } }, 'refused'), job('2', { kind: 'work', id: 'n', fields, photoId: null, photo: null }, 'refused')]);
  assert.deepEqual(now.works.map((w) => w.title), ['New', 'Old']);
});

test('a refused change holds back only what came after it for the same thing', () => {
  const change = (key: string, id: string, error?: string) => job(key, { kind: 'change', change: { type: 'work', id, fields: {} } }, error);
  assert.equal(nextJob([change('1', 'a', 'refused'), change('2', 'a'), change('3', 'b')])?.key, '3');
  assert.equal(nextJob([change('1', 'a', 'refused'), change('2', 'a')]), undefined);
});

test('a link is given only for a work that a visitor can open', () => {
  const work = { is_public: true, slug: 'surface', status: 'Available' } as const;
  assert.equal(publicLink(work, 'https://example.com'), 'https://example.com/artworks/surface');
  for (const hidden of [{ ...work, is_public: false }, { ...work, slug: null }, { ...work, status: 'Private' as const }]) assert.equal(publicLink(hidden, 'https://example.com'), null);
});

test('the morning note says what matters, and nothing when there is nothing', () => {
  assert.equal(morningNote([], 0), null);
  assert.deepEqual(morningNote([], 1), { title: 'Good morning', body: '1 message is waiting for an answer.', url: '/app#messages', tag: 'morning' });
  assert.equal(morningNote(['Varnish'], 0)?.title, 'One thing to do today');
  assert.equal(morningNote(['a', 'b', 'c', 'd', 'e'], 2)?.body, 'a, b, c and 2 more. 2 messages are waiting for an answer.');
  assert.deepEqual(localTime('America/New_York', new Date('2026-12-24T03:30:00Z')), { day: '2026-12-23', hour: 22, minute: 22 * 60 + 30, weekday: 3 });
  assert.deepEqual(localTime('Asia/Kolkata', new Date('2026-12-24T18:45:00Z')), { day: '2026-12-25', hour: 0, minute: 15, weekday: 5 });
  assert.equal(localTime('Nowhere/Land', new Date('2026-12-24T18:45:00Z')).hour, 18, 'an unknown zone falls back to UTC');
});

test('the notification keys come from the secret, stay the same and fit together', () => {
  const [before, service] = [process.env.MARKETING_SECRET, process.env.SUPABASE_SERVICE_ROLE_KEY];
  try {
    delete process.env.MARKETING_SECRET;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY; // stands in for the secret when there is none
    assert.equal(appPushKeys(), null);
    process.env.MARKETING_SECRET = 'a-secret-only-for-this-test-0123456789';
    const keys = appPushKeys()!;
    assert.deepEqual(appPushKeys(), keys);
    const pair = createECDH('prime256v1');
    pair.setPrivateKey(Buffer.from(keys.privateKey, 'base64url'));
    assert.equal(pair.getPublicKey().toString('base64url'), keys.publicKey);
    process.env.MARKETING_SECRET = 'another-secret-only-for-this-test-01234';
    assert.notEqual(appPushKeys()!.publicKey, keys.publicKey);
  } finally { if (before === undefined) delete process.env.MARKETING_SECRET; else process.env.MARKETING_SECRET = before; if (service !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = service; }
});

test('the server calls only the push services of the browser makers', () => {
  for (const good of ['https://fcm.googleapis.com/fcm/send/abc', 'https://web.push.apple.com/abc', 'https://updates.push.services.mozilla.com/wpush/v2/abc', 'https://db5p.notify.windows.com/w/?token=1']) assert.ok(isPushAddress(good), good);
  for (const bad of ['http://fcm.googleapis.com/x', 'https://169.254.169.254/latest', 'https://evil-push.apple.com.example.com/x', 'https://evilpush.apple.com', 'https://fcm.googleapis.com:8443/x', 'https://a@fcm.googleapis.com/x', 'javascript:alert(1)', '', null, { a: 1 }, `https://fcm.googleapis.com/${'x'.repeat(1000)}`]) assert.ok(!isPushAddress(bad), String(bad));
});

test('signing in leads back to the app, and never to another website', () => {
  assert.equal(safeNext('/app'), '/app');
  assert.equal(safeNext('/app#message/1'), '/app#message/1');
  for (const bad of ['/application', '/app//evil.example', '//evil.example/app', '/app/../../x', 'https://evil.example/app', '/app\\evil']) assert.equal(safeNext(bad), '/studio', bad);
});

test('four corners make a flat picture', () => {
  const corners: Corners = [{ x: 0.2, y: 0.2 }, { x: 0.77, y: 0.12 }, { x: 0.83, y: 0.87 }, { x: 0.15, y: 0.75 }];
  assert.ok(isFrame(corners));
  assert.ok(!isFrame([corners[1], corners[0], corners[2], corners[3]]), 'crossed');
  assert.ok(!isFrame([corners[0], corners[0], corners[2], corners[3]]), 'two on the same spot');
  assert.ok(!isFrame([{ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.2 }, { x: 0.3, y: 0.3 }, { x: 0.2, y: 0.8 }]), 'bent inwards');
  const [a, b, c, d, e, f, g, h] = perspective(corners);
  [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([u, v], i) => {
    const w = g * u + h * v + 1;
    assert.ok(Math.abs((a * u + b * v + c) / w - corners[i].x) < 1e-9 && Math.abs((d * u + e * v + f) / w - corners[i].y) < 1e-9, `corner ${i}`);
  });
  // A photo: red inside the four corners' left half, blue in the right half, grey around it.
  class Pixels { width: number; height: number; data: Uint8ClampedArray; constructor(x: number | Uint8ClampedArray, y: number, z?: number) { if (typeof x === 'number') { this.width = x; this.height = y; this.data = new Uint8ClampedArray(x * y * 4); } else { this.data = x; this.width = y; this.height = z!; } } }
  Object.assign(globalThis, { ImageData: Pixels });
  const photo = new Pixels(200, 100);
  for (let i = 0; i < 200 * 100; i++) photo.data.set(i % 200 < 40 || i % 200 >= 160 || i < 200 * 20 || i >= 200 * 80 ? [128, 128, 128, 255] : i % 200 < 100 ? [255, 0, 0, 255] : [0, 0, 255, 255], i * 4);
  const flat = straighten(photo as unknown as ImageData, [{ x: 0.2, y: 0.2 }, { x: 0.795, y: 0.2 }, { x: 0.795, y: 0.79 }, { x: 0.2, y: 0.79 }]);
  const at = (u: number, v: number) => [...flat.data.slice((Math.floor(v * (flat.height - 1)) * flat.width + Math.floor(u * (flat.width - 1))) * 4).slice(0, 3)];
  assert.deepEqual([at(0.02, 0.02), at(0.98, 0.98), at(0.98, 0.02)], [[255, 0, 0], [0, 0, 255], [0, 0, 255]]);
  assert.ok(Math.abs(flat.width / flat.height - 2) < 0.1, `shape ${flat.width} x ${flat.height}`);
});
