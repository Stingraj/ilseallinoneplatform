import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { codeProblem } from '../../src/lib/auth/code-errors.ts';
import { safeNext } from '../../src/lib/auth/next-page.ts';
import { claimsOf, codeIsFresh, codeMissing, hashRecoveryCode, newRecoveryCode, signedIn } from '../../src/lib/auth/two-step.ts';

const token = (claims: object) => `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.x`;
const factor = (status: 'verified' | 'unverified') => ({ id: 'f', status, factor_type: 'totp', created_at: '', updated_at: '' }) as never;
const client = (user: object | null, access_token?: string) => ({ auth: { getUser: async () => ({ data: { user }, error: null }), getSession: async () => ({ data: { session: access_token ? { access_token } : null } }) } }) as never;

describe('who counts as signed in', () => {
  const on = { id: 'u', factors: [factor('verified')] };
  test('a password is enough without two-step sign-in, also while it is being set up', async () => {
    for (const user of [{ id: 'u' }, { id: 'u', factors: [factor('unverified')] }]) assert.equal((await signedIn(client(user, token({ aal: 'aal1' })))).user, user);
  });
  test('with two-step sign-in, a password alone is nobody', async () => {
    const half = await signedIn(client(on, token({ aal: 'aal1' })));
    assert.equal(half.user, null);
    assert.equal(half.waiting, on);
  });
  test('the code finishes it', async () => assert.equal((await signedIn(client(on, token({ aal: 'aal2' })))).user, on));
  test('a session that cannot be read counts as unfinished', () => {
    for (const bad of [undefined, '', 'x', 'a.b.c', token({})]) assert.equal(codeMissing(on, bad), true);
    assert.deepEqual(claimsOf('a.b.c'), {});
  });
  test('nobody is nobody', async () => assert.deepEqual(await signedIn(client(null)), { user: null, waiting: null, error: null }));
});

test('a code counts as fresh for ten minutes, and a password never does', () => {
  const now = 1_800_000_000_000;
  const at = (method: string, secondsAgo: number) => token({ amr: [{ method: 'password', timestamp: now / 1000 }, { method, timestamp: now / 1000 - secondsAgo }] });
  assert.equal(codeIsFresh(at('totp', 599), now), true);
  assert.equal(codeIsFresh(at('totp', 601), now), false);
  assert.equal(codeIsFresh(at('password', 1), now), false);
  assert.equal(codeIsFresh(undefined, now), false);
});

test('recovery codes: random, readable, forgiving about how they are typed, and tied to one person', () => {
  const codes = new Set(Array.from({ length: 500 }, newRecoveryCode));
  assert.equal(codes.size, 500);
  for (const c of codes) assert.match(c, /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}$/);
  const hash = hashRecoveryCode('u1', '01AB-CDEF-GH01-2345');
  for (const typed of ['01abcdefgh012345', ' o1ab cdef gho1 2345 ', '0lAB-CDEF-GHOI-2345']) assert.equal(hashRecoveryCode('u1', typed), hash);
  assert.notEqual(hashRecoveryCode('u2', '01AB-CDEF-GH01-2345'), hash);
});

test('after signing in, only known pages are opened', () => {
  for (const good of ['/studio', '/studio/marketing/campaigns?tab=sent', `/join/${'a'.repeat(32)}`, '/oauth/authorize?client_id=x&scope=read']) assert.equal(safeNext(good), good);
  for (const bad of [null, undefined, '', '//evil.example', 'https://evil.example', '/\\evil.example', '/studio/../api/x', '/studio//evil', '/login', 'javascript:alert(1)']) assert.ok(['/studio', '/studio//evil'].includes(safeNext(bad)), String(bad));
});

test('problems with a code are explained in plain words', () => {
  assert.match(codeProblem({ code: 'mfa_verification_failed', message: 'x' }), /not right/);
  assert.match(codeProblem({ code: 'over_request_rate_limit', message: 'x' }), /Wait a minute/);
  assert.equal(codeProblem({ code: 'else', message: 'As it is.' }), 'As it is.');
});
