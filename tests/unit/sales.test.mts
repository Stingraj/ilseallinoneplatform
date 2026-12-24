// What an artwork says after one of its sales changed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { artworkAfterSale } from '../../src/lib/studio/sales.ts';

const sale = (status: string | null, sale_price: number | null = 900) => ({ status, sale_price });
const freed = { status: 'Available', sale_price: null };
const held = { status: 'Reserved', sale_price: null };

test('a sold work stays sold, whatever happens to its other sales', () => {
  assert.deepEqual(artworkAfterSale([sale('lead'), sale('paid', 1200)], 'lead', 'Sold'), { status: 'Sold', sale_price: 1200 });
  assert.deepEqual(artworkAfterSale([sale('reserved'), sale(null, 1200)], 'reserved', 'Sold'), { status: 'Sold', sale_price: 1200 }, 'an old sale without a status');
  assert.deepEqual(artworkAfterSale([sale('paid', 1500), sale('paid', 1200)], 'paid', 'Sold'), { status: 'Sold', sale_price: 1500 }, 'the newest counts');
});
test('a sale takes off only the mark it has made itself', () => {
  assert.deepEqual(artworkAfterSale([], 'paid', 'Sold'), freed);
  assert.deepEqual(artworkAfterSale([], 'reserved', 'Reserved'), freed);
  assert.deepEqual(artworkAfterSale([sale('lead')], 'paid', 'Sold'), freed, 'somebody who only asked does not hold it');
  assert.deepEqual(artworkAfterSale([sale('reserved')], 'paid', 'Sold'), held, 'the next buyer in line');
  assert.equal(artworkAfterSale([], 'lead', 'Reserved'), null, 'reserved by hand');
  assert.equal(artworkAfterSale([], 'paid', 'Archived'), null);
  assert.equal(artworkAfterSale([sale('reserved')], 'lead', 'On Loan'), null);
});
test('a reservation holds a work that was free', () => assert.deepEqual(artworkAfterSale([sale('reserved')], 'lead', 'Available'), held));
