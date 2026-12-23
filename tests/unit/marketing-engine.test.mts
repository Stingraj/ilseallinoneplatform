import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, test } from 'node:test';

process.env.MARKETING_SECRET = 'unit-test-secret-that-is-long-enough-0123456789';
const { contactValues, escapeHtml, matchesRules, mergeTags, safeUrl, findTags } = await import('../../src/lib/marketing/merge.ts');
const { renderEmail, renderRawEmail, renderPage, renderForm, toPlainText, rewriteLinks, money } = await import('../../src/lib/marketing/render.ts');
const { cleanHtml } = await import('../../src/lib/marketing/sanitize.ts');
const { STARTERS, createBlock, copyBlock, emptyDesign } = await import('../../src/lib/marketing/design.ts');
const { sign, verify, seal, unseal, sameText } = await import('../../src/lib/marketing/tokens.ts');
const { parseCsv, toCsv, guessColumn } = await import('../../src/lib/marketing/csv.ts');
const { parseFeed, newItems, nextLocal, nextRssRun, zonedTime } = await import('../../src/lib/marketing/rss.ts');
const { branchStart, findStep, stepAfter, triggerMatches, wakes, waitMs, journeyProblems, JOURNEY_RECIPES, flatten } = await import('../../src/lib/marketing/engine/automation.ts');
const { withUtm, contextValues, translationFor } = await import('../../src/lib/marketing/engine/compose.ts');
const { signAws } = await import('../../src/lib/marketing/providers/email.ts');
const { smsParts } = await import('../../src/lib/marketing/providers/messaging.ts');
const { checkStripeSignature } = await import('../../src/lib/marketing/providers/stripe.ts');
const { collectTexts, replaceTexts, designFromAi } = await import('../../src/lib/marketing/providers/ai.ts');
const { shopifyOrder, wooOrder, wooProduct, feedProducts } = await import('../../src/lib/marketing/providers/commerce.ts');
const { checkUrl, isPrivateAddress, safeFetch } = await import('../../src/lib/marketing/url-guard.ts');
const { checkSendingDomain, checkWebDomain } = await import('../../src/lib/marketing/dns.ts');
const { deviceOf, isScanner } = await import('../../src/lib/marketing/ua.ts');

const contact = { first_name: 'Mia', last_name: 'O"Hara <b>', email: 'mia@example.com', tags: ['VIP'], fields: { city_club: 'Oslo' }, total_spent: 120, last_open_at: new Date().toISOString() };
const ctx = { sanitize: cleanHtml, site: 'https://site.test', values: contactValues(contact as never), contact: contact as never };

test('merge tags are filled, fall back, and cannot inject markup', () => {
  const v = contactValues(contact as never);
  assert.equal(mergeTags('Hi {{first_name|friend}}, {{ field.city_club }}', v), 'Hi Mia, Oslo');
  assert.equal(mergeTags('Hi {{nickname|friend}}{{unknown}}', v), 'Hi friend');
  assert.equal(mergeTags('{{last_name}}', v), 'O&quot;Hara &lt;b&gt;');
  assert.equal(mergeTags('{{last_name}}', v, 'text'), 'O"Hara <b>');
  assert.deepEqual(findTags('{{a}} {{ b|x }} {{a}}'), ['a', 'b']);
  assert.equal(escapeHtml(`<a href='x'>`), '&lt;a href=&#39;x&#39;&gt;');
});

test('only safe link types survive', () => {
  for (const bad of ['javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'data:text/html,x', 'vbscript:x', '//evil.test']) assert.equal(safeUrl(bad), '');
  assert.equal(safeUrl('example.com/a'), 'https://example.com/a');
  assert.equal(safeUrl('mailto:a@b.co'), 'mailto:a@b.co');
  assert.equal(rewriteLinks('<a href="javascript:x">a</a>'), '<a href="#">a</a>');
});

test('block visibility follows contact rules', () => {
  assert.ok(matchesRules(contact as never, { match: 'all', rules: [{ field: 'tag', op: 'has', value: 'VIP' }, { field: 'total_spent', op: 'gt', value: 100 }] }));
  assert.ok(!matchesRules(contact as never, { match: 'all', rules: [{ field: 'tag', op: 'has_not', value: 'VIP' }] }));
  assert.ok(matchesRules(contact as never, { match: 'any', rules: [{ field: 'first_name', op: 'eq', value: 'x' }, { field: 'last_open_at', op: 'in_last_days', value: 1 }] }));
  assert.ok(!matchesRules(contact as never, { rules: [{ field: 'activity', op: 'did', event: 'open' }] }));
});

test('an email has personal text, tracked links, footer and pixel, and no scripts', () => {
  const design = emptyDesign();
  design.blocks = [createBlock('heading', { text: 'Hello {{first_name}}' }), createBlock('text', { html: '<p onclick="x()">Body <a href="https://a.test/x?y=1&z=2">link</a><script>alert(1)</script></p>' }), { ...createBlock('button', { text: 'VIP only', href: 'https://vip.test' }), show: { rules: [{ field: 'tag', op: 'has', value: 'Nobody' }] } }, createBlock('recommendations', { count: 2 })];
  const html = renderEmail(design, { ...ctx, subject: 'S', preheader: 'Peek', link: (url: string) => `https://site.test/e/c/${encodeURIComponent(url)}`, pixel: 'https://site.test/e/o/abc', recommendations: [{ title: 'Oil <1>', image_url: null, url: '/artworks/oil', price: 1200, currency: 'USD' }], footer: { company: 'Studio', address: '1 Street\nTown', unsubscribe: 'https://site.test/e/u/tok', preferences: 'https://site.test/e/p/tok', view: 'https://site.test/e/v/tok' } } as never);
  assert.match(html, /Hello Mia/);
  assert.match(html, /e\/c\/https%3A%2F%2Fa\.test%2Fx%3Fy%3D1%26z%3D2/);
  assert.match(html, /href="https:\/\/site\.test\/e\/u\/tok"/, 'the unsubscribe link is not tracked');
  assert.match(html, /1 Street, Town/);
  assert.match(html, /Oil &lt;1&gt;/);
  assert.match(html, /e\/o\/abc/);
  assert.doesNotMatch(html, /<script|onclick|VIP only|alert\(1\)/);
  const text = toPlainText(html);
  assert.match(text, /Hello Mia/);
  assert.match(text, /Unsubscribe \(https:\/\/site\.test\/e\/u\/tok\)/);
  assert.doesNotMatch(text, /<\/|Peek/);
});

test('raw HTML emails are cleaned and always get an unsubscribe link', () => {
  const footer = { company: 'S', address: 'A', unsubscribe: 'https://site.test/e/u/tok' };
  const html = renderRawEmail('<style>@import url(x);p{color:red}</style><p>Hi</p><iframe src="x"></iframe><img src=x onerror=alert(1)>', { ...ctx, footer } as never);
  assert.match(html, /p\{color:red\}/);
  assert.doesNotMatch(html, /@import|iframe|onerror/);
  assert.match(html, /e\/u\/tok/);
  const own = renderRawEmail('<p><a href="{{unsubscribe_url}}">Bye</a></p>', { ...ctx, values: { unsubscribe_url: 'https://site.test/e/u/own' }, footer } as never);
  assert.match(own, /e\/u\/own/);
  assert.equal(own.match(/e\/u\//g)?.length, 1);
});

test('every starter template renders as email or page', () => {
  for (const s of STARTERS) {
    const html = s.kind === 'page' ? renderPage(s.build(), { ...ctx, title: s.name } as never) : renderEmail(s.build(), { ...ctx } as never);
    assert.ok(html.length > 800, s.name);
    assert.doesNotMatch(html, /undefined|\[object Object\]|NaN/, s.name);
  }
  const columns = createBlock('columns');
  const copy = copyBlock(columns);
  assert.notEqual(copy.id, columns.id);
  assert.notEqual(copy.columns![0][0].id, columns.columns![0][0].id);
});

test('forms escape what people type and mark errors', () => {
  const html = renderForm({ slug: 'abc', kind: 'embedded', fields: [{ key: 'email', label: 'Email', type: 'email', required: true }, { key: 'why', label: 'Why', type: 'select', options: ['A', 'B'], showIf: { key: 'email', op: 'contains', value: '@' } }] }, { heading: '<x>', button: 'Go', consent: 'Yes please' }, { action: '/f/abc', values: { email: '"><script>' }, errors: { email: 'Enter an email' } });
  assert.match(html, /&lt;x&gt;/);
  assert.match(html, /value="&quot;&gt;&lt;script&gt;"/);
  assert.match(html, /aria-invalid="true"/);
  assert.match(html, /data-if="email"/);
  assert.doesNotMatch(html, /name="_consent"[^>]*checked/, 'consent is never pre-ticked');
});

test('signed links only work for their own purpose', () => {
  const token = sign('o', ['message-1']);
  assert.deepEqual(verify('o', token), ['message-1']);
  assert.equal(verify('u', token), null);
  assert.equal(verify('o', token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A')), null);
  assert.equal(verify('o', 'x'), null);
  assert.equal(verify('o', `${Buffer.from('["message-2"]').toString('base64url')}.${token.split('.')[1]}`), null);
  const secret = seal({ api_key: 'k' });
  assert.deepEqual(unseal(secret), { api_key: 'k' });
  assert.notEqual(seal({ api_key: 'k' }), secret);
  assert.equal(unseal(secret.slice(0, -4) + 'AAAA'), null);
  assert.ok(sameText('a', 'a') && !sameText('a', 'b'));
});

test('CSV files from real spreadsheets are read, and exports cannot run formulas', () => {
  assert.deepEqual(parseCsv('\uFEFFname;email\r\n"O""Hara; Mia";mia@x.co\r\n\r\n"two\nlines";b@x.co'), [['name', 'email'], ['O"Hara; Mia', 'mia@x.co'], ['two\nlines', 'b@x.co']]);
  assert.deepEqual(parseCsv('a,b\n1,\n'), [['a', 'b'], ['1', '']]);
  const out = toCsv([['=HYPERLINK("x")', '-5', '+44 20 7946', '@cmd', 'a,b', null, ['x', 'y']]]);
  assert.equal(out, `\uFEFF"'=HYPERLINK(""x"")",-5,+44 20 7946,'@cmd,"a,b",,"x, y"\r\n`);
  assert.deepEqual(['E-mail Address', 'FNAME', 'Mobile Number', 'Shoe size'].map(guessColumn), ['email', 'first_name', 'phone', '']);
});

test('RSS and Atom feeds are read and only new posts are sent', () => {
  const rss = parseFeed(`<?xml version="1.0"?><rss xmlns:content="x"><channel><title>Notes</title><item><title>Old &amp; gold</title><link>https://b.test/1</link><guid isPermaLink="false">1</guid><pubDate>Mon, 01 Dec 2026 10:00:00 GMT</pubDate><description>&lt;p&gt;Hello &lt;b&gt;you&lt;/b&gt;&lt;/p&gt;</description></item><item><title>New</title><link>https://b.test/2</link><guid>2</guid><pubDate>Tue, 02 Dec 2026 10:00:00 GMT</pubDate><content:encoded><![CDATA[<img src="https://b.test/i.jpg"><p>Text</p>]]></content:encoded></item></channel></rss>`);
  assert.deepEqual(rss.items.map((i) => [i.title, i.summary, i.image]), [['New', 'Text', 'https://b.test/i.jpg'], ['Old & gold', 'Hello you', undefined]]);
  assert.deepEqual(newItems(rss.items, '1').map((i) => i.guid), ['2']);
  assert.deepEqual(newItems(rss.items, '2'), []);
  const atom = parseFeed('<feed xmlns="http://www.w3.org/2005/Atom"><title>A</title><entry><title>One</title><id>x</id><link rel="self" href="https://b.test/self"/><link href="https://b.test/one"/><updated>2026-12-01T00:00:00Z</updated><summary>S</summary></entry></feed>');
  assert.deepEqual([atom.items[0].link, atom.items[0].guid], ['https://b.test/one', 'x']);
  assert.throws(() => parseFeed('<!DOCTYPE x [<!ENTITY a "b">]><rss/>'), /not accepted/);
  assert.throws(() => parseFeed('<html></html>'), /RSS or Atom/);
});

test('times follow the reader’s clock, including summer time', () => {
  assert.equal(zonedTime(2026, 7, 1, 9, 0, 'Europe/Oslo').toISOString(), '2026-07-01T07:00:00.000Z');
  assert.equal(zonedTime(2026, 1, 1, 9, 0, 'Europe/Oslo').toISOString(), '2026-01-01T08:00:00.000Z');
  const now = new Date('2026-12-23T10:00:00Z'); // a Wednesday
  assert.equal(nextLocal(now, 'America/New_York', 9).toISOString(), '2026-12-23T14:00:00.000Z');
  assert.equal(nextLocal(now, 'UTC', 9).toISOString(), '2026-12-24T09:00:00.000Z');
  assert.equal(nextLocal(now, 'UTC', 9, 30, { weekdays: [1] }).toISOString(), '2026-12-28T09:30:00.000Z');
  assert.equal(nextLocal(now, 'Not/AZone', 9).toISOString(), '2026-12-24T09:00:00.000Z');
  assert.equal(nextRssRun({ every: 'month', monthday: 31, hour: 8 }, 'UTC', new Date('2027-02-02T00:00:00Z')).toISOString(), '2027-02-28T08:00:00.000Z');
});

test('a journey walks through branches and back out', () => {
  const s = (id: string, extra = {}) => ({ id, type: 'tag', config: {}, ...extra }) as never;
  const steps = [s('a'), s('b', { type: 'condition', yes: [s('y1'), s('y2', { yes: [s('deep')] })], no: [] }), s('c')] as never;
  assert.equal(stepAfter(steps, 'a'), 'b');
  assert.equal(branchStart(steps, findStep(steps, 'b')!, true), 'y1');
  assert.equal(branchStart(steps, findStep(steps, 'b')!, false), 'c');
  assert.equal(stepAfter(steps, 'y1'), 'y2');
  assert.equal(stepAfter(steps, 'deep'), 'c');
  assert.equal(stepAfter(steps, 'y2'), 'c');
  assert.equal(stepAfter(steps, 'c'), null);
  assert.equal(stepAfter(steps, 'missing'), undefined);
  assert.equal(findStep(steps, 'missing'), null);
  assert.equal(waitMs({ amount: 2, unit: 'hours' }), 7_200_000);
  assert.equal(waitMs({ amount: -2, unit: 'hours' }), 0);
});

test('journeys start and wake only for matching events', () => {
  assert.ok(triggerMatches({ type: 'tag', tag: 'A' }, { type: 'tag_added', data: { tag: 'A' } }));
  assert.ok(!triggerMatches({ type: 'tag', tag: 'A' }, { type: 'tag_added', data: { tag: 'B' } }));
  assert.ok(triggerMatches({ type: 'click', contains: 'shop' }, { type: 'click', data: { url: 'https://x/SHOP' } }));
  assert.ok(triggerMatches({ type: 'order', product: 'surface' }, { type: 'order', data: { items: [{ title: 'Surface II' }] } }));
  assert.ok(!triggerMatches({ type: 'birthday' }, { type: 'subscribed' }));
  assert.ok(wakes({ event: 'click', contains: 'x.test' }, { type: 'click', data: { url: 'https://x.test' } }));
  assert.ok(!wakes({ event: 'click', campaign: 'step-1' }, { type: 'click', data: {} }, { step: 'step-2' }));
  assert.ok(!wakes(null, { type: 'click' }));
});

test('ready-made journeys are complete apart from what only a person can fill in', () => {
  for (const recipe of JOURNEY_RECIPES) {
    const { trigger, steps } = recipe.build();
    const problems = journeyProblems(trigger, steps).map((p) => p.text);
    assert.deepEqual(problems, recipe.id === 'lead' ? ['Tell a teammate: enter the email address'] : [], recipe.name);
    const ids = flatten(steps).map((s) => s.id);
    assert.equal(new Set(ids).size, ids.length);
  }
  assert.ok(journeyProblems({ type: 'segment' }, []).length >= 2);
});

test('campaign tags, translations and cart details', () => {
  assert.equal(withUtm('https://a.test/x?y=1#top', 'studio', 'email', 'spring'), 'https://a.test/x?y=1&utm_source=studio&utm_medium=email&utm_campaign=spring#top');
  assert.equal(withUtm('https://a.test/?utm_source=own', 's', 'email', 'c'), 'https://a.test/?utm_source=own');
  assert.equal(withUtm('mailto:a@b.co', 's', 'email', 'c'), 'mailto:a@b.co');
  assert.equal(translationFor({ fr: 1 }, 'fr-CA'), 1);
  assert.equal(translationFor({ fr: 1 }, 'de'), undefined);
  const cart = contextValues({ event: { url: 'https://shop.test/cart', total: 50, currency: 'EUR', items: [{ title: '<b>Print</b>', quantity: 2, price: 25 }] } });
  assert.equal(cart.values.cart_url, 'https://shop.test/cart');
  assert.equal(cart.values.cart_total, money(50, 'EUR'));
  assert.match(cart.html.cart_items, /&lt;b&gt;Print&lt;\/b&gt; &times; 2/);
});

test('AWS requests are signed exactly as Amazon’s own library does it', () => {
  const h = signAws({ method: 'POST', url: 'https://email.eu-west-1.amazonaws.com/v2/email/outbound-emails', region: 'eu-west-1', service: 'ses', accessKey: 'AKIDEXAMPLE', secretKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY', body: '{"a":1}', now: new Date('2026-12-23T10:00:00Z') });
  assert.equal(h.authorization, 'AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20261223/eu-west-1/ses/aws4_request, SignedHeaders=content-type;host;x-amz-date, Signature=2c4498b53c96c0ff46a158ea18f8df22cf74da30f358f5104fa846116cc8fa04');
});

test('text message length and payment signatures', async () => {
  assert.deepEqual(smsParts('a'.repeat(160)).parts, 1);
  assert.deepEqual(smsParts('a'.repeat(161)).parts, 2);
  assert.deepEqual([smsParts('é€').characters, smsParts('😀'.repeat(36)).parts], [3, 2]);
  const { createHmac } = await import('node:crypto');
  const now = Date.now(); const t = Math.floor(now / 1000);
  const good = createHmac('sha256', 'whsec').update(`${t}.{}`).digest('hex');
  assert.ok(checkStripeSignature('{}', `t=${t},v1=${good}`, 'whsec', now));
  assert.ok(!checkStripeSignature('{"x":1}', `t=${t},v1=${good}`, 'whsec', now));
  assert.ok(!checkStripeSignature('{}', `t=${t},v1=${good}`, 'whsec', now + 600_000));
  assert.ok(!checkStripeSignature('{}', null, 'whsec', now));
});

test('translations go back into the same places', () => {
  const design = designFromAi({ subject: 's', preheader: 'p', blocks: [{ type: 'heading', text: 'One' }, { type: 'text', text: 'Two <3\n\nThree' }, { type: 'button', text: 'Four' }] }, {});
  assert.deepEqual(collectTexts(design), ['One', '<p>Two &lt;3</p><p>Three</p>', 'Four']);
  assert.deepEqual(collectTexts(replaceTexts(design, ['Un', '<p>Deux</p>', 'Quatre'])), ['Un', '<p>Deux</p>', 'Quatre']);
});

test('shop data is read into one shape', () => {
  const s = shopifyOrder({ id: 1, email: 'A@x.co', current_total_price: '20.00', currency: 'EUR', financial_status: 'paid', created_at: '2026-12-01T00:00:00Z', line_items: [{ product_id: 9, title: 'Print', quantity: 1, price: '20.00' }], customer: { first_name: 'A' } });
  assert.deepEqual([s.external_id, s.total, s.status, s.items[0].product_id], ['1', 20, 'paid', '9']);
  assert.equal(wooOrder({ id: 2, status: 'refunded', billing: { email: 'b@x.co' }, total: '5' }).status, 'refunded');
  assert.equal(wooProduct({ id: 3, name: 'X', price: '', status: 'publish', short_description: '<p>Hi</p>' }).description, 'Hi');
  const [p] = feedProducts([{ id: '1', title: 'T', price: '1.200,50 EUR', availability: 'out of stock' }], 'USD');
  assert.deepEqual([p.price, p.currency, p.in_stock], [1200.5, 'EUR', false]);
});

test('typed-in addresses cannot reach private networks', async () => {
  delete process.env.MARKETING_ALLOW_LOCAL; // set on development machines
  for (const ip of ['127.0.0.1', '10.1.2.3', '169.254.169.254', '192.168.1.1', '172.20.0.1', '100.64.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '0.0.0.0']) assert.ok(isPrivateAddress(ip), ip);
  for (const ip of ['8.8.8.8', '2606:4700::1111']) assert.ok(!isPrivateAddress(ip), ip);
  for (const url of ['http://example.com', 'https://localhost/x', 'https://127.0.0.1', 'https://[::1]/', 'https://db.internal', 'https://u:p@example.com', 'file:///etc/passwd', 'x']) assert.throws(() => checkUrl(url), /./, url);
  const server = createServer((_, res) => res.end('secret')).listen(0);
  after(() => server.close());
  await assert.rejects(safeFetch(`https://localtest.me:${(server.address() as { port: number }).port}/`));
});

test('sending domains are checked record by record', async () => {
  const records: Record<string, string[]> = { '_mk-verify.a.test': ['tok'], 'a.test': ['v=spf1 include:other.test ~all'], '_dmarc.a.test': ['v=DMARC1; p=none'] };
  const ok = await checkSendingDomain({ hostname: 'a.test', verify_token: 'tok' }, 'ses', async (h: string) => records[h] ?? []);
  assert.equal(ok.verified, true);
  assert.equal(ok.checks.find((c) => c.name === 'SPF')!.value, 'v=spf1 include:other.test include:amazonses.com ~all');
  const bad = await checkSendingDomain({ hostname: 'b.test', verify_token: 'tok', dkim_selector: 'mk', dkim_public: 'KEY' }, 'smtp', async () => []);
  assert.equal(bad.verified, false);
  assert.ok(bad.checks.some((c) => c.name === 'DKIM' && !c.ok));
});

test('scanners do not count as readers', () => {
  assert.ok(isScanner('Mozilla/5.0 (compatible; Barracuda Sentinel)') && isScanner(null) && isScanner('Mozilla/5.0', 'HEAD'));
  assert.ok(!isScanner('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15'));
  assert.equal(deviceOf('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0)'), 'Phone');
  assert.equal(deviceOf('Mozilla/5.0 (Windows NT 5.1) GoogleImageProxy'), 'Gmail');
});

test('pointing a web address here is not enough, its owner has to say so', async () => {
  const points = async () => ({ verified: true, found: 'app.test' });
  const domain = { hostname: 'news.a.test', verify_token: 'tok' };
  const stranger = await checkWebDomain(domain, 'app.test', async () => ['somebody else'], points);
  assert.deepEqual([stranger.verified, stranger.proven], [false, false]);
  const owner = await checkWebDomain(domain, 'app.test', async (h: string) => (h === '_mk-verify.news.a.test' ? ['tok'] : []), points);
  assert.deepEqual([owner.verified, owner.proven], [true, true]);
  const elsewhere = await checkWebDomain(domain, 'app.test', async () => ['tok'], async () => ({ verified: false, found: '1.2.3.4' }));
  assert.deepEqual([elsewhere.verified, elsewhere.proven], [false, true]);
});

test('a form cannot smuggle markup in through its address or a field type', () => {
  const html = renderForm({ slug: 'x"><script>', kind: 'embedded', fields: [{ key: 'a', label: 'A', type: 'text" onfocus="x' }, { key: 'b', label: 'B', type: 'phone' }] } as never, { button: 'Go' } as never, { action: '/f/x' } as never);
  assert.doesNotMatch(html, /<script>|type="text" onfocus/);
  assert.match(html, /type="tel"/);
});

test('a journey start with a number where text belongs does not stop the engine', () => {
  assert.equal(triggerMatches({ type: 'click', contains: 5 } as never, { type: 'click', data: { url: 'https://x/5' } }), true);
  assert.equal(triggerMatches({ type: 'click', contains: { a: 1 } } as never, { type: 'click', data: { url: 'https://x/5' } }), false);
});

test('only wrong data takes a campaign off the schedule, not a database that was out of reach', async () => {
  const { DbError, lasting } = await import('../../src/lib/marketing/db.ts');
  assert.equal(lasting(new DbError('fetch failed')), false);
  assert.equal(lasting(new DbError('statement timeout', '57014')), false);
  assert.equal(lasting(new DbError('column does not exist', '42703')), true);
  assert.equal(lasting(new Error('Add the address of the feed.')), true);
});
