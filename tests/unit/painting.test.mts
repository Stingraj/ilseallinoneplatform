import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyPainting } from '../../src/lib/app/jobs.ts';
import { began, byDay, calendarFile, calendarLinks, cells, dayBefore, dayNumber, isQuestion, isTime, nextTime, pickNote, progress } from '../../src/lib/app/painting.ts';
import type { HelperNote, Painting, PaintingDesk } from '../../src/lib/app/types.ts';

const painting = (values: Partial<Painting> = {}): Painting => ({ id: 'p', title: 'Harbour', started_on: '2026-12-24', days: 30, finished_on: null, photos: [], ...values });
const local = (text: string) => new Date(text); // without a zone: the clock of this computer

test('the days of a painting, also across the end of the year and past the plan', () => {
  assert.equal(dayNumber(painting(), '2026-12-24'), 1);
  assert.equal(dayNumber(painting(), '2027-01-22'), 30);
  assert.equal(dayNumber(painting({ started_on: '2027-03-27' }), '2027-03-29'), 3, 'the clocks change in between');
  assert.equal(progress(painting(), '2026-12-26'), 'Day 3 of 30');
  assert.equal(progress(painting(), '2027-01-23'), 'Day 31');
  assert.equal(progress(painting(), '2026-12-23'), 'Day 1 of 30', 'a phone that is a day behind');
  assert.equal(progress(painting({ finished_on: '2026-12-24' }), '2027-06-01'), 'Finished in a day');
  assert.equal(progress(painting({ finished_on: '2027-01-02' }), '2027-06-01'), 'Finished after 10 days');
});

test('one cap for every day, with the photos of that day', () => {
  const all = cells(painting({ photos: [{ id: 'a', taken_on: '2026-12-24' }, { id: 'b', taken_on: '2026-12-25' }, { id: 'c', taken_on: '2026-12-25' }] }), '2026-12-25');
  assert.equal(all.length, 30);
  assert.deepEqual(all.slice(0, 3).map((c) => [c.n, c.day, c.when, c.photos.length]), [[1, '2026-12-24', 'past', 1], [2, '2026-12-25', 'today', 2], [3, '2026-12-26', 'later', 0]]);
  assert.equal(all[29].day, '2027-01-22');
  assert.equal(cells(painting(), '2027-01-30').length, 38, 'it goes on when the painting takes longer');
  assert.equal(cells(painting({ finished_on: '2027-01-02' }), '2027-06-01').length, 30, 'but not after it is finished');
  assert.equal(cells(painting({ started_on: '2020-01-01' }), '2026-12-24').length, 365, 'and never without end');
  assert.deepEqual(byDay([{ id: 'late', taken_on: '2026-12-26' }, { id: 'first', taken_on: '2026-12-24' }, { id: 'second', taken_on: '2026-12-24' }]).map((p) => p.id), ['first', 'second', 'late']);
});

test('the next painting time, and whether it is now', () => {
  const times = { on: true, days: [1, 4], at: '10:00' }; // Monday and Thursday
  assert.equal(nextTime(times, local('2026-12-24T09:59:00'))?.getTime(), local('2026-12-24T10:00:00').getTime(), 'Thursday, one minute before');
  assert.equal(nextTime(times, local('2026-12-24T10:00:00'))?.getTime(), local('2026-12-28T10:00:00').getTime());
  assert.equal(nextTime({ ...times, days: [4] }, local('2026-12-24T18:00:00'))?.getTime(), local('2026-12-31T10:00:00').getTime(), 'only one day a week');
  assert.equal(nextTime({ ...times, on: false }), null);
  assert.equal(nextTime({ ...times, days: [] }), null);
  for (const [day, minute, expected] of [[4, 599, false], [4, 600, true], [4, 719, true], [4, 720, false], [5, 600, false]] as const) assert.equal(isTime(times, day, minute), expected, `${day} ${minute}`);
  assert.equal(isTime({ on: true, days: [4], at: '23:30' }, 4, 1439), true);
  const late = { on: true, days: [4], at: '23:50' };
  assert.deepEqual([began(late, 4, 1435), began(late, 5, 5), began(late, 5, 109), began(late, 5, 110), began(late, 4, 5), began({ ...late, on: false }, 5, 5)], [0, 1, 1, null, null, null], 'also after midnight, for the evening before');
  assert.deepEqual([began({ ...late, days: [6] }, 0, 5), dayBefore('2027-01-01')], [1, '2026-12-31'], 'from Saturday to Sunday, and over the year');
});

test('the calendar entry rings at the start, every week on the chosen days', () => {
  const file = calendarFile([0, 1, 4], '20261224T100000');
  assert.ok(file.split('\r\n').every((line) => line.length <= 75));
  assert.match(file, /\r\nDTSTART:20261224T100000\r\n/);
  assert.match(file, /\r\nRRULE:FREQ=WEEKLY;BYDAY=MO,TH,SU\r\n/);
  assert.match(file, /BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:Painting time\r\nTRIGGER:PT0M\r\nEND:VALARM/);
  assert.match(file, /^BEGIN:VCALENDAR\r\n[^]*END:VCALENDAR\r\n$/);
  const links = calendarLinks({ on: true, days: [4], at: '23:00' }, local('2026-12-24T12:00:00'))!;
  assert.equal(links.file, '/api/app/calendar?days=4&first=20261224T230000');
  const google = new URL(links.google);
  assert.equal(google.searchParams.get('dates'), '20261224T230000/20261225T010000');
  assert.equal(google.searchParams.get('recur'), 'RRULE:FREQ=WEEKLY;BYDAY=TH');
  assert.equal(calendarLinks({ on: true, days: [], at: '10:00' }), null);
});

test('every note is said once before one comes again, and an answered question does not come back', () => {
  const notes: HelperNote[] = [{ id: 'a', text: 'Well painted.', answer: null }, { id: 'b', text: 'How was your day?', answer: null }, { id: 'c', text: 'Did you sleep well?', answer: 'Yes' }];
  assert.equal(isQuestion(notes[1]), true);
  assert.equal(isQuestion(notes[0]), false);
  let heard: string[] = [];
  const said: string[] = [];
  for (let i = 0; i < 6; i++) { const next = pickNote(notes, heard, () => 0.99)!; said.push(next.note.id); heard = next.heard; }
  assert.deepEqual([...said.slice(0, 2)].sort(), ['a', 'b']);
  for (let i = 1; i < said.length; i++) assert.notEqual(said[i], said[i - 1]);
  assert.ok(!said.includes('c'));
  assert.ok(heard.length <= 2, 'what is remembered does not grow');
  assert.equal(pickNote([notes[0]], ['a'])?.note.id, 'a', 'the only one');
  assert.equal(pickNote([notes[2]], []), null);
  assert.equal(pickNote([], []), null);
});

test('what was just done shows at once, and only once', () => {
  let desk: PaintingDesk = { paintings: [], times: { on: false, days: [], at: '10:00' }, notes: [] };
  const start = { kind: 'change', change: { type: 'painting', id: 'p', title: 'Harbour', started_on: '2026-12-24', days: 30 } } as const;
  const photo = { kind: 'day', id: 'p', photoId: 'x', taken_on: '2026-12-24' } as const;
  for (const job of [start, start, photo, photo]) desk = applyPainting(desk, job);
  assert.equal(desk.paintings.length, 1);
  assert.equal(desk.paintings[0].photos.length, 1);
  desk = applyPainting(desk, { kind: 'change', change: { type: 'painting-finish', id: 'p', date: '2026-12-30' } });
  assert.equal(desk.paintings[0].finished_on, '2026-12-30');
  desk = applyPainting(desk, { kind: 'change', change: { type: 'painting-photo-remove', id: 'p', photoId: 'x' } });
  assert.equal(desk.paintings[0].photos.length, 0);
  desk = applyPainting(desk, { kind: 'change', change: { type: 'painting-times', id: 'times', on: true, days: [1], at: '09:30' } });
  assert.deepEqual(desk.times, { on: true, days: [1], at: '09:30' });
  desk = applyPainting(desk, { kind: 'change', change: { type: 'note', id: 'n', text: 'How was it?' } });
  desk = applyPainting(desk, { kind: 'change', change: { type: 'note-answer', id: 'n', text: 'Good' } });
  assert.deepEqual(desk.notes, [{ id: 'n', text: 'How was it?', answer: 'Good' }]);
  desk = applyPainting(applyPainting(desk, { kind: 'change', change: { type: 'note-remove', id: 'n' } }), { kind: 'change', change: { type: 'painting-remove', id: 'p' } });
  assert.deepEqual([desk.notes, desk.paintings], [[], []]);
});
