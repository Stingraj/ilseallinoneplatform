import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { catalogueHref, filterOptions, readSearch, selectArtworks } from '../../src/lib/website/catalogue.ts';
import { toPublicArtwork } from '../../src/lib/website/mappers.ts';
import { preparedPhotograph } from '../../src/lib/website/prepared-photographs.ts';

const works = [
  toPublicArtwork({ id: '1', title: 'Spy', medium: 'Oil on wood', year: 2024, status: 'Available', series: 'Shovels' }),
  toPublicArtwork({ id: '2', title: 'Sip', medium: 'oil on wood', year: 2022, status: 'Sold' }),
  toPublicArtwork({ id: '3', title: 'Air', medium: 'Oil on linen', status: 'On Loan' }),
  toPublicArtwork({ id: '4', title: 'Bay', medium: null, status: 'Available' }),
];
const titles = (search: Parameters<typeof selectArtworks>[1]) => selectArtworks(works, search).map((w) => w.title);

test('filters combine, and ignore capitals in the medium', () => {
  assert.deepEqual(titles({ medium: 'oil-on-wood' }), ['Spy', 'Sip']);
  assert.deepEqual(titles({ medium: 'oil-on-wood', availability: 'sold' }), ['Sip']);
  assert.deepEqual(titles({ collection: 'shovels' }), ['Spy']);
  assert.deepEqual(titles({ q: 'LINEN' }), ['Air']);
  assert.deepEqual(filterOptions(works, 'medium').map((o) => o.label), ['Oil on linen', 'Oil on wood']);
});

test('sorting keeps undated works last and leaves the source order alone', () => {
  assert.deepEqual(titles({ sort: 'newest' }), ['Spy', 'Sip', 'Air', 'Bay']);
  assert.deepEqual(titles({ sort: 'oldest' }), ['Sip', 'Spy', 'Air', 'Bay']);
  assert.deepEqual(titles({ sort: 'title' }), ['Air', 'Bay', 'Sip', 'Spy']);
  assert.deepEqual(titles({ sort: 'nonsense' }), ['Spy', 'Sip', 'Air', 'Bay']);
  assert.deepEqual(works.map((w) => w.title), ['Spy', 'Sip', 'Air', 'Bay']);
});

test('addresses keep other choices and tolerate repeated parameters', () => {
  const search = readSearch({ medium: ['oil-on-wood', 'x'], sort: 'newest', junk: '1', q: ' ' });
  assert.deepEqual(search, { medium: 'oil-on-wood', sort: 'newest' });
  assert.equal(catalogueHref(search, { availability: 'sold' }), '/artworks?availability=sold&medium=oil-on-wood&sort=newest');
  assert.equal(catalogueHref(search, { medium: undefined, sort: undefined }), '/artworks');
});

test('a prepared photograph is used only for the exact archive file, and exists on disk', () => {
  const base = 'https://x.supabase.co/storage/v1/object/public/artworks';
  const found = preparedPhotograph(`${base}/artworks/3ff5d85a-6a33-484b-8459-61ce1241e8b1.jpg?v=2`);
  assert.equal(found, '/site/works/spy.webp');
  assert.ok(existsSync(`public${found}`));
  assert.equal(preparedPhotograph(`${base}/new-photo.jpg`), null);
  assert.equal(preparedPhotograph(`${base}/constructor`), null);
  assert.equal(preparedPhotograph(null), null);
});
