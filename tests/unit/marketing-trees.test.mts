import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyStep, createStep, gapOf, insertStep, moveStep, removeStep } from '../../src/lib/marketing/steps.ts';
import { ROOT, findBlock, fits, insertBlock, moveBlock, placeOf, removeBlock, replaceBlock } from '../../src/lib/marketing/blocks.ts';
import { fromLocal, toLocal } from '../../src/lib/marketing/zones.ts';
import { likeOf } from '../../src/lib/marketing/export.ts';
import type { Block, Step } from '../../src/lib/marketing/types.ts';

const s = (id: string, extra: Partial<Step> = {}): Step => ({ id, type: 'wait', config: {}, ...extra });
const ids = (steps: Step[]): string => steps.map((x) => x.id + (x.yes ? `(${ids(x.yes)}|${ids(x.no ?? [])})` : '')).join(' ');
const tree = () => [s('a'), s('if', { type: 'condition', yes: [s('y1'), s('y2')], no: [] }), s('z')];

test('steps: insert into every kind of gap', () => {
  assert.equal(ids(insertStep(tree(), { parent: null, branch: 'yes', index: 0 }, s('n'))), 'n a if(y1 y2|) z');
  assert.equal(ids(insertStep(tree(), { parent: 'if', branch: 'no', index: 0 }, s('n'))), 'a if(y1 y2|n) z');
  assert.equal(ids(insertStep(tree(), { parent: 'if', branch: 'yes', index: 2 }, s('n'))), 'a if(y1 y2 n|) z');
  assert.equal(ids(insertStep([], { parent: null, branch: 'yes', index: 0 }, s('n'))), 'n');
});
test('steps: move forwards, backwards, into and out of a branch', () => {
  assert.equal(ids(moveStep(tree(), 'a', { parent: null, branch: 'yes', index: 3 })), 'if(y1 y2|) z a');
  assert.equal(ids(moveStep(tree(), 'z', { parent: null, branch: 'yes', index: 0 })), 'z a if(y1 y2|)');
  assert.equal(ids(moveStep(tree(), 'y1', { parent: 'if', branch: 'no', index: 0 })), 'a if(y2|y1) z');
  assert.equal(ids(moveStep(tree(), 'y2', { parent: null, branch: 'yes', index: 1 })), 'a y2 if(y1|) z');
  assert.equal(ids(moveStep(tree(), 'y1', { parent: 'if', branch: 'yes', index: 2 })), 'a if(y2 y1|) z');
});
test('steps: a move to the same place or into itself changes nothing', () => {
  assert.equal(ids(moveStep(tree(), 'a', { parent: null, branch: 'yes', index: 1 })), ids(tree()));
  assert.equal(ids(moveStep(tree(), 'if', { parent: 'if', branch: 'no', index: 0 })), ids(tree()));
  assert.equal(ids(moveStep(tree(), 'gone', { parent: null, branch: 'yes', index: 0 })), ids(tree()));
});
test('steps: remove, find and copy', () => {
  assert.equal(ids(removeStep(tree(), 'y1')), 'a if(y2|) z');
  assert.deepEqual(gapOf(tree(), 'y2'), { parent: 'if', branch: 'yes', index: 1 });
  const twin = copyStep(s('w', { type: 'wait_until', yes: [s('m', { type: 'email' }), s('x', { type: 'wait_until', config: { message_step: 'm' }, yes: [], no: [] })], no: [] }));
  assert.notEqual(twin.id, 'w');
  assert.equal(twin.yes![1].config.message_step, twin.yes![0].id);
  assert.equal(new Set([twin.id, ...twin.yes!.map((x) => x.id)]).size, 3);
  assert.deepEqual([createStep('split').yes, createStep('email').yes], [[], undefined]);
});

const b = (id: string, extra: Partial<Block> = {}): Block => ({ id, type: 'text', props: {}, ...extra });
const page = () => [b('a'), b('c', { type: 'columns', columns: [[b('l')], []] }), b('z')];
const flat = (blocks: Block[]): string => blocks.map((x) => x.id + (x.columns ? `(${x.columns.map(flat).join('|')})` : '')).join(' ');

test('blocks: insert, move between columns and the canvas, remove', () => {
  assert.equal(flat(insertBlock(page(), { container: 'c:1', index: 0 }, b('n'))), 'a c(l|n) z');
  assert.equal(flat(moveBlock(page(), 'l', { container: ROOT, index: 0 })), 'l a c(|) z');
  assert.equal(flat(moveBlock(page(), 'a', { container: 'c:0', index: 1 })), 'c(l a|) z');
  assert.equal(flat(moveBlock(page(), 'a', { container: ROOT, index: 3 })), 'c(l|) z a');
  assert.equal(flat(removeBlock(page(), 'l')), 'a c(|) z');
});
test('blocks: columns never go inside columns', () => {
  assert.equal(fits(page()[1], 'c:0'), false);
  assert.equal(flat(moveBlock(page(), 'c', { container: 'c:0', index: 0 })), flat(page()));
});
test('blocks: find and change one inside a column', () => {
  const next = replaceBlock(page(), 'l', (x) => ({ ...x, props: { html: 'hi' } }));
  assert.equal(findBlock(next, 'l')?.props.html, 'hi');
  assert.deepEqual(placeOf(next, 'l'), { container: 'c:0', index: 0 });
});
test('search text cannot break out of a filter', () => {
  for (const nasty of ['a,b', 'x")', '50%', 'under_score', 'back\\slash', 'or(id.eq.1)']) assert.match(likeOf(nasty), /^"%[\s\S]*%"$/);
  assert.equal(likeOf('50%'), '"%50\\\\%%"');
});

test('times are read in the time zone of the workspace, also around the clock change', () => {
  assert.equal(fromLocal('2027-05-12T18:00', 'Europe/Oslo'), '2027-05-12T16:00:00.000Z');
  assert.equal(fromLocal('2027-01-12T18:00', 'America/New_York'), '2027-01-12T23:00:00.000Z');
  assert.equal(toLocal('2027-01-12T23:00:00Z', 'America/New_York'), '2027-01-12T18:00');
  assert.equal(fromLocal('2027-03-28T02:30', 'Europe/Oslo'), '2027-03-28T01:30:00.000Z'); // skipped: 03:30 summer time
  assert.equal(fromLocal('2027-10-31T02:30', 'Europe/Oslo'), '2027-10-31T00:30:00.000Z'); // happens twice: the first one
  assert.equal(fromLocal('2027-06-01T00:15', 'Pacific/Auckland'), '2027-05-31T12:15:00.000Z');
  assert.equal(toLocal('2027-06-01T00:00:00Z', 'UTC'), '2027-06-01T00:00');
});
