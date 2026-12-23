import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync, sign as signRsa } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';

/** Every request goes to a server in this process, which records it and gives the answer that the service documents. */
interface Seen { method: string; url: string; headers: Record<string, string | string[] | undefined>; body: string }
let seen: Seen[] = [];
let answer: { status: number; body: unknown } = { status: 200, body: {} };
const server = createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => { seen.push({ method: req.method!, url: req.url!, headers: req.headers, body: Buffer.concat(chunks).toString() }); res.writeHead(answer.status, { 'content-type': 'application/json' }); res.end(JSON.stringify(answer.body)); });
});
let home = '';
const kept = { sink: process.env.MARKETING_API_SINK, local: process.env.MARKETING_ALLOW_LOCAL };
before(async () => { await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve)); home = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; process.env.MARKETING_API_SINK = home; process.env.MARKETING_ALLOW_LOCAL = '1'; });
after(() => { server.close(); if (kept.sink === undefined) delete process.env.MARKETING_API_SINK; else process.env.MARKETING_API_SINK = kept.sink; if (kept.local === undefined) delete process.env.MARKETING_ALLOW_LOCAL; else process.env.MARKETING_ALLOW_LOCAL = kept.local; });

const { sendEmail } = await import('../../src/lib/marketing/providers/email.ts');
const { syncMetaAudience, publishPost } = await import('../../src/lib/marketing/providers/social.ts');
const { ProviderError } = await import('../../src/lib/marketing/http.ts');
const { checkHmac, checkPostal, checkSns, checkSvix, checkTwilio, SNS_CERT, wantsStop } = await import('../../src/lib/marketing/hooks.ts');
const mail = { id: '11111111-2222-3333-4444-555555555555', from: { name: 'Studio "A"\r\nBcc: x@evil.test', email: 'studio@example.com' }, to: 'anna@example.net', replyTo: 'reply@example.com', subject: 'Hello\r\nBcc: y@evil.test', html: '<p>Hi</p>', text: 'Hi', headers: { 'List-Unsubscribe': '<https://example.com/u>' } };
const reply = (body: unknown, status = 200) => { seen = []; answer = { status, body }; };

test('Resend gets the whole email once, and names cannot add headers', async () => {
  reply({ id: 're-1' });
  assert.deepEqual(await sendEmail('resend', { api_key: 'key' }, mail), { id: 're-1' });
  const body = JSON.parse(seen[0].body);
  assert.equal(seen[0].url, '/api.resend.com/emails');
  assert.equal(seen[0].headers['idempotency-key'], mail.id);
  assert.equal(seen[0].headers.authorization, 'Bearer key');
  assert.deepEqual([body.to, body.reply_to, body.headers['List-Unsubscribe']], [['anna@example.net'], 'reply@example.com', '<https://example.com/u>']);
  assert.ok(![body.from, body.subject].some((x: string) => /[\r\n]/.test(x)));
});

test('Amazon SES gets a signed request with a complete message', async () => {
  reply({ MessageId: 'ses-1' });
  assert.deepEqual(await sendEmail('ses', { region: 'eu-west-1', access_key_id: 'AKID', secret_access_key: 'secret', configuration_set: 'mk' }, mail), { id: 'ses-1' });
  const body = JSON.parse(seen[0].body);
  const raw = Buffer.from(body.Content.Raw.Data, 'base64').toString();
  assert.equal(seen[0].url, '/email.eu-west-1.amazonaws.com/v2/email/outbound-emails');
  assert.match(String(seen[0].headers.authorization), /^AWS4-HMAC-SHA256 Credential=AKID\/\d{8}\/eu-west-1\/ses\/aws4_request/);
  assert.match(raw, /List-Unsubscribe: <https:\/\/example\.com\/u>/);
  assert.ok(!/^Bcc:/im.test(raw), 'a subject or name cannot add a recipient');
  assert.equal(body.ConfigurationSetName, 'mk');
  await assert.rejects(sendEmail('ses', { region: 'evil.example/', access_key_id: 'a', secret_access_key: 'b' }, mail), /region/);
});

test('Postal gets the message on your own server, and its refusals are understood', async () => {
  reply({ status: 'success', data: { message_id: 'p-1' } });
  assert.deepEqual(await sendEmail('postal', { url: home, api_key: 'key' }, mail), { id: 'p-1' });
  assert.equal(seen[0].url, '/api/v1/send/message');
  assert.equal(seen[0].headers['x-server-api-key'], 'key');
  assert.equal(JSON.parse(seen[0].body).tag, mail.id);
  reply({ status: 'error', data: { code: 'UnauthenticatedFromAddress', message: 'The From address is not authorised' } });
  await assert.rejects(sendEmail('postal', { url: home, api_key: 'key' }, mail), (e: InstanceType<typeof ProviderError>) => e.permanent && /not authorised/.test(e.message));
});

test('an n8n workflow gets the email with the shared secret', async () => {
  reply({});
  await sendEmail('n8n_email', { url: `${home}/webhook/x`, secret: 's3' }, mail);
  assert.equal(seen[0].headers['x-studio-secret'], 's3');
  assert.equal(JSON.parse(seen[0].body).to, 'anna@example.net');
});

test('"later" is tried again, a refusal is not', async () => {
  for (const [status, permanent] of [[429, false], [503, false], [422, true], [401, true]] as const) {
    reply({ message: 'No' }, status);
    await assert.rejects(sendEmail('resend', { api_key: 'key' }, mail), (e: InstanceType<typeof ProviderError>) => e.permanent === permanent && e.status === status);
  }
});

test('ad audiences and posts are sent the way Meta expects', async () => {
  reply({ id: '9', num_received: 1 });
  await syncMetaAudience({ ad_account_id: '5', access_token: 't' }, { name: 'Buyers' }, ['a'.repeat(64)]);
  assert.ok(seen.some((x) => /act_5\/customaudiences$/.test(x.url)) && seen.some((x) => x.body.includes('EMAIL_SHA256')));
  reply({ id: '1', post_id: 'page_1' });
  assert.equal(await publishPost('facebook', { page_id: '7', access_token: 't' }, { body: 'Hello', media_url: 'https://example.com/a.jpg' }), 'page_1');
  await assert.rejects(publishPost('instagram', { user_id: '7', access_token: 't' }, { body: 'No picture' }), /need a picture/);
});

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const spki = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');

test('only real callbacks are believed', () => {
  const body = '{"a":1}';
  const now = Math.floor(Date.now() / 1000);
  const secret = `whsec_${Buffer.from('resend-secret').toString('base64')}`;
  const svix = (time: number, text = body) => new Headers({ 'svix-id': 'm1', 'svix-timestamp': String(time), 'svix-signature': `v1,${createHmac('sha256', 'resend-secret').update(`m1.${time}.${text}`).digest('base64')}` });
  assert.equal(checkSvix(secret, svix(now), body), true);
  assert.equal(checkSvix(secret, svix(now), '{"a":2}'), false);
  assert.equal(checkSvix(secret, svix(now - 900), body), false);
  assert.equal(checkSvix(secret, new Headers(), body), false);

  const postal = new Headers({ 'x-postal-signature-256': signRsa('RSA-SHA256', Buffer.from(body), privateKey).toString('base64') });
  assert.equal(checkPostal(`v=DKIM1; t=s; h=sha256; p=${spki};`, postal, body), true);
  assert.equal(checkPostal(spki, new Headers({ 'x-postal-signature': signRsa('RSA-SHA1', Buffer.from(body), privateKey).toString('base64') }), body), true);
  assert.equal(checkPostal(spki, postal, '{"a":2}'), false);
  assert.equal(checkPostal(spki, new Headers(), body), false);
  assert.equal(checkPostal('nonsense', postal, body), false);

  const hmac = createHmac('sha256', 'shop').update(body).digest('base64');
  assert.deepEqual([checkHmac('shop', body, hmac), checkHmac('shop', body, null), checkHmac('other', body, hmac), checkHmac('shop', 'x', hmac)], [true, false, false, false]);

  const fields = { From: '+1555', Body: 'STOP' };
  const twilio = createHmac('sha1', 'token').update('https://example.com/hookBodySTOPFrom+1555').digest('base64');
  assert.equal(checkTwilio('token', 'https://example.com/hook', fields, twilio), true);
  assert.equal(checkTwilio('token', 'https://example.com/hook', { ...fields, Body: 'START' }, twilio), false);
});

test('Amazon notifications are only read with Amazon’s own certificate', () => {
  for (const good of ['https://sns.eu-west-1.amazonaws.com/SimpleNotificationService-0123abcd.pem']) assert.match(good, SNS_CERT);
  for (const bad of ['https://sns.eu-west-1.amazonaws.com.evil.test/SimpleNotificationService-01.pem', 'https://evil.test/sns.eu-west-1.amazonaws.com/SimpleNotificationService-01.pem', 'http://sns.eu-west-1.amazonaws.com/SimpleNotificationService-01.pem', 'https://sns.eu-west-1.amazonaws.com@evil.test/SimpleNotificationService-01.pem', 'https://mybucket.s3.amazonaws.com/SimpleNotificationService-01.pem']) assert.doesNotMatch(bad, SNS_CERT);
  assert.equal(checkSns({ Type: 'Notification', MessageId: '1', TopicArn: 'a', Message: '{}', Timestamp: 'now', Signature: 'eA==', SignatureVersion: '1', SigningCertURL: '' }, 'not a certificate'), false);
});

test('STOP is understood, ordinary replies are not mistaken for it', () => {
  for (const yes of ['STOP', ' stop. ', 'Unsubscribe', 'quit!']) assert.equal(wantsStop(yes), true, yes);
  for (const no of ['please stop by on Saturday', 'nonstop', '', 'I can stop at 5']) assert.equal(wantsStop(no), false, no);
});
