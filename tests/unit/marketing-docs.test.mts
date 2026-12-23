import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ENDPOINTS } from '../../src/lib/marketing/api-docs.ts';
import { signWebhook } from '../../src/lib/marketing/tokens.ts';
import { Marketing, MarketingError, verifyWebhook } from '../../sdk/javascript/index.mjs';

const source = readFileSync(new URL('../../src/app/api/v1/[...path]/route.ts', import.meta.url), 'utf8');
const real = [...source.matchAll(/^route\('([A-Z]+ [^']+)', '(\w+)'/gm)].map((m) => `${m[1]} (${m[2]})`).sort();
const described = ENDPOINTS.flatMap((g) => g.items).map((e) => `${e.method} ${e.path} (${e.scope})`).sort();

test('the documentation lists exactly the addresses that exist, with the right permission', () => {
  assert.ok(real.length > 15);
  assert.deepEqual(described, real);
});

test('both libraries cover every address', async () => {
  const calls = new Set<string>();
  const client = new Marketing({ url: 'https://example.com/', key: 'k', fetch: (async (url: URL, init: RequestInit) => {
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer k');
    calls.add(`${init.method} ${url.pathname.replace('/api/v1/', '').replace(/a%2Fb/, ':id')}`);
    return Response.json({ data: [], has_more: false });
  }) as typeof fetch });
  await client.me(); await client.reports.overview({ from: '2027-01-01' });
  await client.contacts.list(); await client.contacts.get('a/b'); await client.contacts.save({}); await client.contacts.update('a/b', {}); await client.contacts.erase('a/b');
  await client.lists.list(); await client.segments.list(); await client.campaigns.list(); await client.campaigns.get('a/b'); await client.campaigns.create({}); await client.campaigns.send('a/b');
  await client.products.list(); await client.products.save([]); await client.orders.list(); await client.orders.save({ id: 1, email: '', total: 1, currency: 'USD' }); await client.carts.save({ id: 1, email: '', total: 1, currency: 'USD', url: '', items: [] });
  await client.events.record({ email: '', name: 'x' }); await client.emails.send({ to: '', subject: '', html: '' }); await client.emails.get('a/b');
  const wanted = ENDPOINTS.flatMap((g) => g.items).map((e) => `${e.method} ${e.path}`).sort();
  assert.deepEqual([...calls].sort(), wanted);
  const python = readFileSync(new URL('../../sdk/python/marketing.py', import.meta.url), 'utf8');
  const covered = [...python.matchAll(/self\.request\("([A-Z]+)", f?"([^"]+)"/g)].map((m) => `${m[1]} ${m[2].replace(/\{_part\([a-z_]+\)\}/, ':id')}`).sort();
  assert.deepEqual(covered, wanted);
});

test('the library waits when asked to, and never repeats a send after a server error', async () => {
  let tries = 0;
  const answers = (list: Response[]) => new Marketing({ url: 'https://example.com', key: 'k', fetch: (async () => list[tries++]) as typeof fetch });
  assert.deepEqual(await answers([Response.json({ error: 'Slow down' }, { status: 429, headers: { 'retry-after': '0.01' } }), Response.json({ id: '1' })]).emails.send({ to: '', subject: '', html: '' }), { id: '1' });
  tries = 0;
  await assert.rejects(answers([Response.json({ error: 'Down' }, { status: 503 }), Response.json({})]).emails.send({ to: '', subject: '', html: '' }), (e: MarketingError) => e.status === 503 && e.message === 'Down');
  assert.equal(tries, 1);
});

test('the library accepts what we sign and refuses anything else', () => {
  const header = signWebhook('secret', '{"a":1}');
  assert.equal(verifyWebhook('{"a":1}', header, 'secret'), true);
  assert.equal(verifyWebhook('{"a":2}', header, 'secret'), false);
  assert.equal(verifyWebhook('{"a":1}', header, 'other'), false);
  assert.equal(verifyWebhook('{"a":1}', header, 'secret', { now: Date.now() + 600_000 }), false);
  for (const bad of [null, '', 't=1', 'v1=ff', 't=x,v1=zz']) assert.equal(verifyWebhook('{"a":1}', bad, 'secret'), false);
});
