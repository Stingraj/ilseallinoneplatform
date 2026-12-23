// Two-step sign-in against the real auth server, the real database rules and the running app.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { before, test } from 'node:test';
import { createServerClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { add, APP, customer, db, ok, type Customer } from './stack.mts';

/** What an authenticator app does with the key from the QR code (RFC 6238). */
function appCode(secret: string): string {
  const bits = [...secret].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const time = Buffer.alloc(8);
  time.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hash = createHmac('sha1', Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)))).update(time).digest();
  return String((hash.readUInt32BE(hash[19] & 15) & 0x7fffffff) % 1e6).padStart(6, '0');
}
/** A browser: signs in the way the website does, and keeps the cookies. */
async function browser(who: Customer) {
  const jar = new Map<string, string>();
  const client = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: (all) => all.forEach((c) => (c.value ? jar.set(c.name, c.value) : jar.delete(c.name))) } }) as unknown as SupabaseClient;
  const { error } = await client.auth.signInWithPassword({ email: who.email, password: who.password });
  if (error) throw error;
  const open = (path: string, method = 'GET') => fetch(APP + path, { method, redirect: 'manual', headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...(method === 'POST' ? { 'content-type': 'application/json' } : {}) }, body: method === 'POST' ? '{}' : undefined });
  return { client, open };
}

let who: Customer;
let secret = '';
let factorId = '';
before(async () => {
  who = await customer('steps');
  await add('mk_contacts', { workspace_id: who.workspace, email: 'kept@example.net', status: 'subscribed' });
  const enrolled = await who.client.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Phone' });
  if (enrolled.error) throw enrolled.error;
  ({ id: factorId, totp: { secret } } = enrolled.data);
});
const contacts = async (client: SupabaseClient) => (await ok<unknown[]>(client.from('mk_contacts').select('id').eq('workspace_id', who.workspace))).length;

test('setting it up locks nobody out before the first code', async () => {
  const b = await browser(who);
  assert.equal((await b.open('/studio/marketing')).status, 200);
  assert.equal(await contacts(b.client), 1);
});

test('once it is on, a password opens no page, no route and no row until the code is entered', async () => {
  const { error } = await who.client.auth.mfa.challengeAndVerify({ factorId, code: appCode(secret) });
  assert.equal(error, null);
  const b = await browser(who);
  for (const path of ['/studio', '/studio/account', '/studio/marketing/audience', '/login', `/join/${'a'.repeat(32)}`]) {
    const answer = await b.open(path);
    assert.equal(answer.status, 307, path);
    assert.match(answer.headers.get('location') ?? '', /\/login\/code(\?next=|$)/, path);
  }
  assert.equal((await b.open('/login/code')).status, 200, 'the page that asks for the code is open');
  for (const path of ['/api/upload', '/api/generate-catalog']) assert.equal((await b.open(path, 'POST')).status, 401, path);

  // Straight to the database, the way someone with a stolen password would
  assert.equal(await contacts(b.client), 0);
  assert.equal((await ok<unknown[]>(b.client.from('mk_members').select('role'))).length, 0);
  assert.equal((await b.client.rpc('mk_can', { ws: who.workspace, needed: 'viewer' })).data, false);
  assert.equal((await b.client.from('mk_contacts').insert({ workspace_id: who.workspace, email: 'planted@example.net' })).error?.code, '42501');
  assert.equal((await b.client.from('recovery_codes').select('user_id')).error?.code, '42501');
  // …or to the account itself
  assert.equal((await b.client.auth.updateUser({ password: 'a-new-password-1' })).error?.code, 'insufficient_aal');
  assert.equal((await b.client.auth.mfa.unenroll({ factorId })).error?.code, 'insufficient_aal');

  assert.equal((await b.client.auth.mfa.challengeAndVerify({ factorId, code: '000000' })).error?.code, 'mfa_verification_failed');
  assert.equal(await contacts(b.client), 0, 'a wrong code opens nothing');
  assert.equal((await b.client.auth.mfa.challengeAndVerify({ factorId, code: appCode(secret) })).error, null);
  assert.equal((await b.open('/studio/marketing')).status, 200);
  assert.equal((await b.open('/api/upload', 'POST')).status, 403, 'signed in, but still not the owner of the studio');
  assert.equal(await contacts(b.client), 1);
});

test('another person is not affected', async () => {
  const other = await customer('nostep');
  const b = await browser(other);
  for (const path of ['/studio/marketing', '/studio/account']) assert.equal((await b.open(path)).status, 200, path);
  assert.match((await b.open('/studio')).headers.get('location') ?? '', /\/studio\/marketing$/, 'whoever is not the owner starts in marketing');
  assert.match((await b.open('/studio/archive')).headers.get('location') ?? '', /\/login\?error=not-owner$/, 'the rest of the studio stays closed');
  assert.equal((await db.from('recovery_codes').select('user_id')).error, null, 'the server reaches the recovery codes');
});
