import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CHARACTERS, modelOf, portraitOf, WHO } from '../../src/lib/app/characters.ts';
import { greeting, lines, praise, QUESTIONS } from '../../src/lib/app/helper.ts';
import { withJobs, type Job } from '../../src/lib/app/jobs.ts';
import type { Enquiry, Painting, Snapshot, Work } from '../../src/lib/app/types.ts';

const noon = new Date(2026, 11, 24, 12);
const at = (days: number) => new Date(2026, 11, 24 + days, 9).toISOString();
const work = (id: string, values: Partial<Work> = {}): Work => ({ id, slug: id, series: null, image_url: `https://x.example/${id}.jpg`, created_at: at(-3), title: id, dimensions: '10 x 12 in', medium: 'Oil', year: 2026, price: 100, currency: 'USD', status: 'Available', location: null, is_public: true, is_price_visible: false, ...values });
const enquiry = (id: string, name: string, days: number, values: Partial<Enquiry> = {}): Enquiry => ({ id, contact_id: null, artwork_id: null, name, email: 'x@example.com', phone: null, message: 'Hello', status: 'new', created_at: at(days), replies: [], ...values });
const studio = (values: Partial<Snapshot> = {}): Snapshot => ({ user: { id: 'u', email: 'x@example.com' }, at: at(0), works: [work('Surface')], enquiries: [], reminders: [], invoices: [], shows: [], mail: { ready: false, from: null }, push: null, setup: null, paintings: [], times: { on: false, days: [], at: '10:00' }, notes: [], ...values });
const said = (s: Snapshot, now = noon, w?: { offline: boolean; unsent: number }) => lines(s, now, w).map((l) => l.text);

test('the helper speaks only of what is there, the most pressing first', () => {
  const s = studio({
    works: [work('Surface'), work('Spy', { image_url: null })],
    enquiries: [enquiry('e1', 'Tom Okafor', 0, { artwork_id: 'Surface' }), enquiry('e2', 'Priya Raman', -5), enquiry('e3', 'Old Friend', -9, { status: 'replied' })],
    reminders: [{ id: 'r1', title: 'Call the framer.', due_date: '2026-12-24', done: false, related_type: null, related_id: null }, { id: 'r2', title: 'Later', due_date: '2026-12-29', done: false, related_type: null, related_id: null }, { id: 'r3', title: 'Done', due_date: '2026-12-20', done: true, related_type: null, related_id: null }],
    invoices: [{ id: 'i1', number: 'INV-1', who: 'Greta', amount: 5, currency: 'USD', due_date: '2026-12-10' }],
    shows: [{ id: 's1', title: 'Waterline', venue: 'City Island', start_date: '2027-01-13', end_date: null }, { id: 's2', title: 'Far away', venue: null, start_date: '2027-06-01', end_date: null }],
  });
  assert.deepEqual(said(s), [
    'Priya wrote to you and has waited since 19 December. Shall we answer?',
    'Tom wrote to you about Surface. Shall we answer?',
    'Today you wanted to remember this: Call the framer.',
    'Greta has not paid yet. It was due on 10 December. A friendly note often helps.',
    'Waterline opens on 13 January 2027 at City Island. Is everything ready?',
    'Spy has no photo yet. Is the light good today?',
  ]);
  assert.equal(lines(s, noon)[0].go?.href, '#message/e2');
});

test('it also has something to say when nothing is waiting', () => {
  assert.deepEqual(said(studio()), ['Nothing is waiting for you. A good day to paint.']);
  assert.deepEqual(said(studio({ works: [] })), ['Your archive is still empty. Shall we photograph the first painting?']);
  assert.match(said(studio({ works: [work('Surface', { created_at: at(-60) })] }))[0], /^The last painting came in on 25 October\. Is something new drying\?$/);
  assert.match(said(studio(), new Date(2026, 11, 24, 23))[0], /^It is late\./);
  assert.match(said(studio(), noon, { offline: true, unsent: 2 })[0], /looking after 2 changes/);
  assert.equal(greeting(new Date(2026, 1, 1, 8)), 'Good morning.');
  assert.equal(greeting(new Date(2026, 1, 1, 23)), '');
});

test('painting comes before paperwork', () => {
  const easel = (values: Partial<Painting> = {}): Painting => ({ id: 'p', title: 'Harbour', started_on: '2026-12-22', days: 30, finished_on: null, photos: [], ...values });
  const letter = [enquiry('e1', 'Tom Okafor', 0)];
  const times = { on: true, days: [4], at: '10:30' }; // 24 December 2026 is a Thursday
  assert.deepEqual(said(studio({ paintings: [easel()], times, enquiries: letter })), ['It is your painting time. Harbour is waiting for you.', 'Tom wrote to you. Shall we answer?']);
  assert.equal(lines(studio({ paintings: [easel()], times }), noon)[0].go?.href, '#painting/p');
  assert.match(said(studio({ times }))[0], /What shall it be today\?$/);
  const evening = new Date(2026, 11, 24, 16);
  assert.deepEqual(said(studio({ paintings: [easel()] }), evening), ['Harbour has no photo from today yet. Shall we take one?']);
  assert.ok(!said(studio({ paintings: [easel()] })).some((l) => l.includes('no photo from today')), 'not at noon already');
  assert.ok(!said(studio({ paintings: [easel({ photos: [{ id: 'x', taken_on: '2026-12-24' }] })] }), evening).some((l) => l.includes('no photo')));
  assert.ok(said(studio({ paintings: [easel({ started_on: '2026-11-25', photos: [{ id: 'x', taken_on: '2026-11-25' }, { id: 'y', taken_on: '2026-12-24' }] })] })).includes('30 days of Harbour! Shall we watch how it grew?'));
  assert.ok(!said(studio({ paintings: [easel({ finished_on: '2026-12-23' })] }), evening).some((l) => l.includes('Harbour')), 'a finished painting is left in peace');
});

test('what is missing is named, never what is private or sold on purpose', () => {
  const found = said(studio({ works: [work('Swift', { dimensions: null, year: null }), work('Shovel', { is_public: false, status: 'Sold' }), work('Solo', { image_url: null, status: 'Private' })] }));
  assert.deepEqual(found, ['Swift is on your website without its size and year. Do you know them?']);
  const many = studio({ works: ['a', 'b', 'c', 'd', 'e'].map((id) => work(id, { image_url: null })) });
  assert.equal(said(many).length, 2, 'two a day are enough');
  assert.notDeepEqual(said(many), said(many, new Date(2026, 11, 25, 12)), 'and others tomorrow');
});

test('it is glad about real things, and quiet about the rest', () => {
  const s = studio({ enquiries: [enquiry('e1', 'Tom Okafor', 0)], reminders: [{ id: 'r1', title: 'Varnish', due_date: '2026-12-24', done: false, related_type: null, related_id: null }] });
  const after = (change: Extract<Job, { kind: 'change' }>['change']) => { const job = { key: '1', at: at(0), kind: 'change', change } as Job; return praise(job, withJobs(s, [job]), noon); };
  assert.deepEqual(after({ type: 'sold', id: 'Surface', saleId: 'x', price: 1, buyer: null, date: '2026-12-24' }), { text: 'Sold! Surface has a new home.', big: true });
  assert.deepEqual(after({ type: 'reply', id: 'e1', replyId: 'x', text: 'Hi', send: true }), { text: 'Tom will be glad to hear from you. That was the last one.', big: true });
  assert.deepEqual(after({ type: 'reminder-done', id: 'r1', done: true }), { text: 'Done, and nothing else for today. Well done!', big: true });
  assert.equal(after({ type: 'reminder-done', id: 'r1', done: false }), null);
  assert.equal(after({ type: 'enquiry', id: 'e1', status: 'spam' }), null);
  assert.equal(after({ type: 'work', id: 'Surface', fields: { price: 5 } }), null);
  s.paintings = [{ id: 'p', title: 'Harbour', started_on: '2026-12-24', days: 30, finished_on: null, photos: [] }];
  const day = (taken_on: string) => praise({ key: '1', at: at(0), kind: 'day', id: 'p', photoId: 'x', taken_on, photo: new ArrayBuffer(1) }, s, noon);
  assert.deepEqual([day('2026-12-24'), day('2026-12-28'), day('2027-01-22')], [{ text: 'The first day of Harbour. How exciting!', big: true }, { text: 'Day 5 of Harbour. It is growing.', big: false }, { text: 'Day 30 of Harbour. You really did it!', big: true }]);
  assert.match(after({ type: 'painting-finish', id: 'p', date: '2026-12-24' })!.text, /^Harbour is finished!/);
  assert.equal(after({ type: 'painting-finish', id: 'p', date: null }), null);
});

test('every character can do what the stage asks of it', () => {
  for (const who of WHO) {
    const file = readFileSync(new URL(`../../public${modelOf(who).split('?')[0]}`, import.meta.url));
    assert.equal(file.toString('latin1', 0, 4), 'glTF');
    assert.ok(file.length < 1_000_000, `${who} is light enough for a phone`);
    const model = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12))) as { nodes: { name: string }[]; meshes: { name: string; primitives: { targets?: unknown[] }[] }[] };
    const names = new Set(model.nodes.map((n) => n.name));
    for (const part of ['root', 'head', 'armL', 'armR', ...['L', 'R'].flatMap((s) => [`eye${s}`, `ball${s}`, `lid${s}`, `glint${s}`, `spark${s}`])]) assert.ok(names.has(part), `${who} has ${part}`);
    assert.ok(names.has('jaw') || model.meshes.some((m) => m.name === 'mouth' && m.primitives[0].targets?.length === 1), `${who} can speak`);
    assert.ok(readFileSync(new URL(`../../public${portraitOf(who).split('?')[0]}`, import.meta.url)).length < 60_000);
    assert.ok(CHARACTERS[who].name.length <= 20);
  }
  assert.equal(new Set(QUESTIONS.map((q) => q.id)).size, QUESTIONS.length);
});
