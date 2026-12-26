import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certificateDetails, createVerifyCode, isVerifyCode, publicDetails } from '../../src/lib/certificates/codes.ts';
import { dueStage, reminderDays, reminderMail } from '../../src/lib/invoices/reminders.ts';
import { money, nextNumber } from '../../src/lib/invoices/totals.ts';
import { ownPicture } from '../../src/lib/pdf/images.ts';
import { isSharePath, pictureDownload, pictureName, sharePath } from '../../src/lib/shares/files.ts';
import { addDays, dayIn, daysBetween, endOfDay, hourIn, isDay, isTimeZone, longDay } from '../../src/lib/studio/dates.ts';
import { parseRange, reportName, soldRows, sums } from '../../src/lib/studio/reports.ts';
import { searchPattern } from '../../src/lib/studio/search.ts';
import { checkLink, moveId } from '../../src/lib/website/links.ts';

const SHARE = '0b7d3c1e-5a4f-4c2b-9f1e-2d3c4b5a6f70';
const STORAGE = 'https://project.example.co';

test('a day belongs to the studio, not to the server', () => {
  const late = new Date('2026-12-31T23:30:00Z');
  assert.equal(dayIn('Europe/Copenhagen', late), '2027-01-01');
  assert.equal(dayIn('America/New_York', late), '2026-12-31');
  assert.equal(hourIn('Europe/Copenhagen', late), 0);
  assert.equal(dayIn('Not/AZone', late), '2026-12-31'); // falls back to UTC instead of failing
  assert.equal(isTimeZone('Not/AZone'), false);
  assert.equal(isDay('2026-02-30'), false);
  assert.equal(isDay('2028-02-29'), true);
  assert.equal(addDays('2026-12-25', 14), '2027-01-08');
  assert.equal(daysBetween('2026-03-01', '2026-02-26'), -3);
  assert.equal(longDay('2026-12-24', 'en-GB'), '24 December 2026');
  assert.equal(longDay('2026-12-24', 'en-US'), 'December 24, 2026');
});

test('the end of a day is right on both sides of a change of the clocks', () => {
  assert.equal(endOfDay('2026-07-01', 'Europe/Copenhagen').toISOString(), '2026-07-01T21:59:59.999Z');
  assert.equal(endOfDay('2026-03-28', 'Europe/Copenhagen').toISOString(), '2026-03-28T22:59:59.999Z');
  assert.equal(endOfDay('2026-03-29', 'Europe/Copenhagen').toISOString(), '2026-03-29T21:59:59.999Z'); // the clocks went forward that night
  assert.equal(endOfDay('2026-10-25', 'Europe/Copenhagen').toISOString(), '2026-10-25T22:59:59.999Z');
  assert.equal(endOfDay('2026-07-01', 'America/New_York').toISOString(), '2026-07-02T03:59:59.999Z');
  assert.equal(endOfDay('2026-07-01', 'UTC').toISOString(), '2026-07-01T23:59:59.999Z');
});

test('numbers are counted for each kind and year', () => {
  const used = ['INV-2026-004', 'Q-2026-011', 'COA-2026-002', 'INV-2025-090'];
  assert.equal(nextNumber(used, 2026), 'INV-2026-005');
  assert.equal(nextNumber(used, 2026, 'Q'), 'Q-2026-012');
  assert.equal(nextNumber(used, 2026, 'COA'), 'COA-2026-003');
  assert.equal(nextNumber(used, 2027, 'Q'), 'Q-2027-001');
  assert.equal(money(1234.5, 'USD'), '$1,234.50'); // a bill is never rounded
  assert.equal(money(5, 'not a currency'), 'not a currency 5.00');
});

test('reminders: one stage at a time, the latest when some were missed, never one again', () => {
  const days = [3, 10, 21];
  const due = '2026-06-01';
  assert.equal(dueStage(due, '2026-06-01', days, []), null);
  assert.equal(dueStage(due, '2026-06-03', days, []), null);
  assert.equal(dueStage(due, '2026-06-04', days, []), 3);
  assert.equal(dueStage(due, '2026-06-05', days, [3]), null);
  assert.equal(dueStage(due, '2026-06-30', days, []), 21);
  assert.equal(dueStage(due, '2026-06-30', days, [21]), null);
  assert.equal(dueStage(due, '2026-06-12', days, [0]), 10); // 0: the owner sent one by hand, which is not a stage
  // Other days, chosen after some reminders went out: a later one still comes, and none comes again
  assert.equal(dueStage(due, '2026-07-11', [30], [3, 10, 21]), 30);
  assert.equal(dueStage(due, '2026-06-13', days, [10]), null);
  assert.equal(dueStage(null, '2026-06-30', days, []), null);
  assert.deepEqual(reminderDays(['10', 3, '3', 'x', 0, 400, 2.5]), [3, 10]);
  assert.equal(reminderDays(Array.from({ length: 30 }, (_, i) => i + 1)).length, 10);
});

test('the reminder says what is owed and how to pay, and leaves out what is not known', () => {
  const full = reminderMail({ number: 'INV-2026-001', amount: '$900.00', due: '1 June 2026', late: 3, buyer: 'Ada', notes: 'Bank 123', artist: 'Ilse' });
  assert.match(full.subject, /INV-2026-001/);
  assert.match(full.body, /Dear Ada,[\s\S]*\$900\.00\. It was due on 1 June 2026\.[\s\S]*How to pay:\nBank 123[\s\S]*Ilse$/);
  const bare = reminderMail({ number: 'INV-1', amount: '$1.00', due: null, late: 0, buyer: ' ', notes: null, artist: 'Ilse' });
  assert.match(bare.body, /Dear collector,/);
  assert.doesNotMatch(bare.body, /due on|How to pay|null|undefined/);
  assert.match(reminderMail({ number: 'INV-1', amount: '$1.00', due: '1 June 2026', late: -2, buyer: null, notes: null, artist: 'Ilse' }).body, /It is due on/);
});

test('certificates: codes cannot be guessed, and the public page never shows the owner', () => {
  const codes = new Set(Array.from({ length: 500 }, createVerifyCode));
  assert.equal(codes.size, 500);
  for (const code of codes) assert.ok(isVerifyCode(code));
  assert.equal(isVerifyCode("' or 1=1 --aaaa"), false);
  assert.equal(isVerifyCode(['a']), false);
  const details = certificateDetails({ title: ' Pines ', year: 2025, medium: '', edition_number: 2, edition_size: 10, inventory_number: 'A-1', cost: 5, private_notes: 'secret', image_url: null }, 'Ilse');
  assert.deepEqual(details, { artist: 'Ilse', title: 'Pines', year: '2025', medium: null, dimensions: null, signature: null, edition: '2 / 10', inventoryNumber: 'A-1', imageUrl: null });
  assert.equal(certificateDetails({ title: '', edition_size: 5 }, 'Ilse').edition, 'Edition of 5');
  const shown = publicDetails({ ...details, issued_to: 'Ada', price: 900 } as never);
  assert.deepEqual(Object.keys(shown).sort(), ['artist', 'dimensions', 'edition', 'imageUrl', 'medium', 'title', 'year']);
});

test('shared files stay in the folder of their share', () => {
  const path = sharePath(SHARE, 3, '../../Pressebild Größe (1).JPG');
  assert.ok(path.startsWith(`shares/${SHARE}/3-`));
  assert.ok(isSharePath(SHARE, path));
  for (const bad of [`shares/${SHARE}/../x/1-a.pdf`, `shares/${SHARE}/a/b.pdf`, `shares/${SHARE}/`, `shares/${SHARE}/..`, 'invoices/1.pdf', `/shares/${SHARE}/1-a.pdf`]) assert.equal(isSharePath(SHARE, bad), false, bad);
  assert.equal(isSharePath('../x', 'shares/../x/a.pdf'), false);
  assert.throws(() => sharePath('../../x', 0, 'a.pdf'));
});

test('only pictures from the own storage are fetched, shared or printed', () => {
  const own = `${STORAGE}/storage/v1/object/public/artwork-images/a.png?token=1`;
  assert.ok(ownPicture(own, STORAGE));
  for (const bad of ['http://169.254.169.254/latest', 'https://project.example.co.evil.test/storage/v1/object/public/a.png', `${STORAGE}/storage/v1/object/sign/documents/a.pdf`, `${STORAGE}/rest/v1/artworks`, 'file:///etc/passwd', 'nonsense', null]) assert.equal(ownPicture(bad, STORAGE), null, String(bad));
  assert.equal(pictureDownload(own, 'Pines & sea.png', STORAGE), `${STORAGE}/storage/v1/object/public/artwork-images/a.png?download=Pines+%26+sea.png`);
  assert.equal(pictureName('Pines / "sea"\r\n', own), 'Pines sea.png');
});

test('a link in bio is a web or email address, nothing that runs', () => {
  assert.deepEqual(checkLink(' Shop ', 'shop.example.com/prints'), { ok: true, value: { label: 'Shop', url: 'https://shop.example.com/prints' } });
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'ftp://example.com', '']) assert.equal(checkLink('x', bad).ok, false, bad);
  assert.equal(checkLink('', 'example.com').ok, false);
  assert.deepEqual(moveId(['a', 'b', 'c'], 'c', 'up'), ['a', 'c', 'b']);
  assert.deepEqual(moveId(['a', 'b'], 'a', 'up'), ['a', 'b']);
});

test('what somebody searches for cannot change the search itself', () => {
  assert.equal(searchPattern('pines'), '"%pines%"');
  assert.equal(searchPattern('100%_sure'), '"%100\\\\%\\\\_sure%"');
  assert.equal(searchPattern('a"),id.not.is.null,(title.ilike."x'), '"%a\\"),id.not.is.null,(title.ilike.\\"x%"');
  assert.equal(searchPattern('a*b'), '"%a b%"');
});

test('reports: sensible days, and never a sum across currencies', () => {
  assert.deepEqual(parseRange(undefined, undefined, '2026-12-25'), { from: '2026-01-01', to: '2026-12-25' });
  assert.deepEqual(parseRange('2026-05-01', '2026-02-01', '2026-12-25'), { from: '2026-02-01', to: '2026-05-01' });
  assert.deepEqual(parseRange('x', ['y'], '2026-12-25'), { from: '2026-01-01', to: '2026-12-25' });
  assert.equal(reportName('toString'), 'sales');
  assert.deepEqual(sums([{ amount: 0.1, currency: 'EUR' }, { amount: '0.2', currency: 'EUR' }, { amount: 5, currency: null }, { amount: null, currency: 'DKK' }]), [{ currency: 'USD', total: 5 }, { currency: 'EUR', total: 0.3 }]);
});

test('the sales report counts what was sold, at the price that was agreed', () => {
  const sale = (more: object) => ({ sale_date: '2026-05-01', sale_price: 1000, discount: null, commission_percentage: null, status: 'paid', buyer_name: null, artworks: { title: 'Pond', currency: 'EUR' }, ...more });
  const rows = soldRows([sale({ status: 'lead' }), sale({ status: 'reserved' }), sale({ discount: 20, commission_percentage: 50 }), sale({ status: null, artworks: null }), sale({ sale_price: null })]);
  assert.deepEqual(rows.map((r) => [r.price, r.kept, r.currency]), [[800, 400, 'EUR'], [1000, 1000, 'USD'], [null, null, 'EUR']]);
});
