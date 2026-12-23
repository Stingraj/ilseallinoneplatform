import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { before, describe, test } from 'node:test';
import { add, APP, connect, customer, db, get, heading, hook, mailTo, ok, RUN, work, type Customer } from './stack.mts';

let one: Customer; // does everything right
let two: Customer; // broken, careless or hostile
before(async () => { [one, two] = await Promise.all([customer('one'), customer('two')]); });

const person = (c: Customer, name: string, more: Record<string, unknown> = {}) => add<{ id: string; email: string }>('mk_contacts', { workspace_id: c.workspace, email: `${name}-${RUN}@example.net`, status: 'subscribed', ...more });
const journey = (c: Customer, trigger: object, steps: object[]) => add('mk_automations', { workspace_id: c.workspace, name: 'J', status: 'active', trigger, steps, reentry: 'once' });
const tagged = (id: string) => [{ id: 't', type: 'tag', config: { tag: id } }];

describe('a campaign, from the queue to the unsubscribe link', () => {
  test('is delivered, counted and can be left with one click', async () => {
    const reader = await person(one, 'reader', { first_name: 'Rea', tags: [`c-${RUN}`] });
    const campaign = await add('mk_campaigns', { workspace_id: one.workspace, name: 'C', subject: 'Hello {{first_name}}', status: 'scheduled', schedule_at: new Date(Date.now() - 1000).toISOString(), audience: { tags: [`c-${RUN}`] }, design: heading('News') });
    await work(2);
    const [mail] = await mailTo(reader.email);
    assert.match(mail, /^Subject: Hello Rea/m);
    assert.match(mail, /^List-Unsubscribe-Post: List-Unsubscribe=One-Click/m);
    const [, click] = /href="(http:\/\/localhost:3000\/e\/c\/[^"]+)"/.exec(mail)!;
    const followed = await fetch(click.replace(/&amp;/g, '&'), { redirect: 'manual' });
    assert.match(followed.headers.get('location') ?? '', /^https:\/\/example\.com\/look/);
    const [, leave] = /^List-Unsubscribe: <(.+?)>/m.exec(mail)!;
    assert.ok((await fetch(leave, { method: 'POST', body: 'List-Unsubscribe=One-Click', headers: { 'content-type': 'application/x-www-form-urlencoded' } })).ok);
    assert.equal((await get<{ status: string }>('mk_contacts', reader.id)).status, 'unsubscribed');
    const message = await ok<{ clicked_at: string | null }>(db.from('mk_messages').select('clicked_at').eq('campaign_id', campaign.id).single());
    assert.ok(message.clicked_at);
  });
});

describe('journeys', () => {
  test('one event starts the matching journeys and every step is carried out in order', async () => {
    const who = await person(one, 'traveller', { first_name: 'Tove' });
    const list = await add('mk_lists', { workspace_id: one.workspace, name: 'L' });
    const second = await journey(one, { type: 'manual' }, tagged('second'));
    const first = await journey(one, { type: 'custom', event: `go-${RUN}` }, [
      { id: 'a', type: 'list', config: { list_id: list.id } }, { id: 'b', type: 'field', config: { field: 'field:shoe', value: '{{first_name}}-40' } }, { id: 'c', type: 'score', config: { points: 7 } },
      { id: 'd', type: 'split', config: { percent: 100 }, yes: tagged('yes'), no: tagged('no') }, { id: 'e', type: 'journey', config: { automation_id: second.id } }, { id: 'f', type: 'unsubscribe', config: {} },
    ]);
    await add('mk_events', { workspace_id: one.workspace, contact_id: who.id, type: 'custom', data: { name: `go-${RUN}` } });
    await work(4);
    const after = await get<{ status: string; tags: string[]; fields: Record<string, string> }>('mk_contacts', who.id);
    assert.equal(after.status, 'unsubscribed');
    assert.deepEqual([...after.tags].sort(), ['second', 'yes']);
    assert.equal(after.fields.shoe, 'Tove-40');
    const runs = await ok<{ status: string }[]>(db.from('mk_runs').select('status').eq('automation_id', first.id));
    assert.deepEqual(runs.map((r) => r.status), ['completed'], 'the event let the person in once, although the worker ran four times');
  });
  for (const [type, trigger, data] of [['tag_added', { type: 'tag', tag: 'vip' }, { tag: 'vip' }], ['order', { type: 'order', product: 'vase' }, { items: [{ title: 'Blue vase' }] }], ['page_view', { type: 'page_view', contains: '/studio' }, { url: 'https://x.example/studio' }], ['click', { type: 'click', contains: 'print' }, { url: 'https://x.example/print' }]] as const)
    test(`${type} starts a journey, and only the one it fits`, async () => {
      const who = await person(one, `start-${type}`);
      const fits = await journey(one, trigger, tagged('in'));
      const other = await journey(one, { ...trigger, tag: 'nope', product: 'nope', contains: 'nope' }, tagged('out'));
      await add('mk_events', { workspace_id: one.workspace, contact_id: who.id, type, data });
      await work(2);
      const count = async (id: string) => (await ok<unknown[]>(db.from('mk_runs').select('id').eq('automation_id', id).eq('contact_id', who.id))).length;
      assert.deepEqual([await count(fits.id), await count(other.id)], [1, 0]);
    });
});

describe('callbacks of providers', () => {
  const sent = async (c: Customer, contact: string, channel = 'email') => { const id = randomUUID(); await add('mk_messages', { id, workspace_id: c.workspace, contact_id: contact, channel, kind: 'marketing', address: 'x', status: 'sent', provider_id: `p-${id}`, sent_at: new Date().toISOString() }); return id; };
  const postal = () => { const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 }); return { pem: publicKey.export({ type: 'spki', format: 'pem' }) as string, headers: (body: string) => ({ 'x-postal-signature-256': sign('RSA-SHA256', Buffer.from(body), privateKey).toString('base64') }) }; };
  test('Resend: a bounce cleans the contact, a complaint unsubscribes, a forged call is refused', async () => {
    await connect(two.workspace, 'email', 'resend', { api_key: 'k', webhook_secret: `whsec_${Buffer.from('right').toString('base64')}` });
    const call = (type: string, id: string, data: object, key = 'right') => { const body = JSON.stringify({ type, data: { email_id: `p-${id}`, ...data } }); const time = String(Math.floor(Date.now() / 1000)); return hook('resend', two.workspace, body, { 'svix-id': 'a', 'svix-timestamp': time, 'svix-signature': `v1,${createHmac('sha256', key).update(`a.${time}.${body}`).digest('base64')}` }); };
    const [a, b] = await Promise.all([person(two, 'bounces'), person(two, 'complains')]);
    const [ma, mb] = await Promise.all([sent(two, a.id), sent(two, b.id)]);
    assert.equal(await call('email.bounced', ma, {}, 'wrong'), 401);
    assert.equal((await get<{ status: string }>('mk_contacts', a.id)).status, 'subscribed');
    await call('email.bounced', ma, { bounce: { type: 'Permanent', message: 'No such user' } });
    await call('email.complained', mb, {});
    assert.equal((await get<{ status: string }>('mk_contacts', a.id)).status, 'cleaned');
    assert.equal((await get<{ status: string }>('mk_contacts', b.id)).status, 'unsubscribed');
  });
  test('Postal: a real signature of one customer cannot touch a message of another', async () => {
    const signer = postal();
    await connect(two.workspace, 'email', 'postal', { api_key: 'k', public_key: signer.pem }, { url: 'https://postal.example.com' });
    const mine = await sent(two, (await person(two, 'mine')).id), theirs = await sent(one, (await person(one, 'theirs')).id);
    for (const id of [mine, theirs]) { const body = JSON.stringify({ event: 'MessageBounced', payload: { original_message: { tag: id } } }); await hook('postal', two.workspace, body, signer.headers(body)); }
    assert.equal((await get<{ status: string }>('mk_messages', mine)).status, 'bounced');
    assert.equal((await get<{ status: string }>('mk_messages', theirs)).status, 'sent');
  });
  test('WhatsApp: STOP ends WhatsApp and leaves email alone', async () => {
    await connect(two.workspace, 'whatsapp', 'whatsapp', { access_token: 't', app_secret: 's', verify_token: 'v' }, { phone_number_id: '1' });
    const phone = `+1555${String(Date.now()).slice(-7)}`;
    const who = await person(two, 'wa', { phone, whatsapp_status: 'subscribed' });
    const body = JSON.stringify({ entry: [{ changes: [{ value: { messages: [{ from: phone.slice(1), text: { body: 'Stop' } }] } }] }] });
    assert.equal(await hook('whatsapp', two.workspace, body, { 'x-hub-signature-256': 'sha256=bad' }), 401);
    await hook('whatsapp', two.workspace, body, { 'x-hub-signature-256': `sha256=${createHmac('sha256', 's').update(body).digest('hex')}` });
    const after = await get<{ status: string; whatsapp_status: string }>('mk_contacts', who.id);
    assert.deepEqual([after.whatsapp_status, after.status], ['unsubscribed', 'subscribed']);
  });
  test('Shopify: the same order counts once, and buying is not signing up', async () => {
    await connect(two.workspace, 'shopify', 'shopify', { access_token: 't', webhook_secret: 's' }, { shop: 'a.myshopify.com' });
    const email = `buyer-${RUN}@example.net`;
    const body = JSON.stringify({ id: 501, email, current_total_price: '80.00', total_price: '80.00', currency: 'USD', financial_status: 'paid', created_at: new Date().toISOString(), line_items: [{ product_id: 1, title: 'Print', quantity: 1, price: '80.00' }] });
    const headers = (key: string) => ({ 'x-shopify-topic': 'orders/create', 'x-shopify-hmac-sha256': createHmac('sha256', key).update(body).digest('base64') });
    assert.equal(await hook('shopify', two.workspace, body, headers('bad')), 401);
    await hook('shopify', two.workspace, body, headers('s'));
    await hook('shopify', two.workspace, body, headers('s'));
    const buyer = await ok<{ status: string; total_spent: number }>(db.from('mk_contacts').select('status, total_spent').eq('workspace_id', two.workspace).eq('email', email).single());
    assert.equal(buyer.status, 'transactional');
    assert.equal(Number(buyer.total_spent), 80);
  });
});

describe('what the security review found', () => {
  const direct = (c: Customer, from: string) => add('mk_messages', { workspace_id: c.workspace, channel: 'email', kind: 'transactional', address: `x-${randomUUID()}@example.net`, payload: { subject: 'S', body: 'B', from_email: from }, priority: 1 });
  test('nothing leaves from a domain that the workspace has not proven', async () => {
    const [spoof, fine] = await Promise.all([direct(one, 'ceo@bank.example'), direct(one, `hello@${one.slug}.example.com`)]);
    await work(2);
    const bad = await get<{ status: string; error: string }>('mk_messages', spoof.id);
    assert.equal(bad.status, 'failed');
    assert.match(bad.error, /Prove that bank\.example is yours/);
    assert.equal((await get<{ status: string }>('mk_messages', fine.id)).status, 'sent');
  });
  test('a broken campaign and a broken feed go back to their author and hold nobody else up', async () => {
    await person(two, 'someone');
    const past = new Date(Date.now() - 7_200_000).toISOString();
    const segment = await add('mk_segments', { workspace_id: two.workspace, name: 'Broken', rules: { match: 'all', rules: [{ field: 'no_such_field', op: 'is', value: '1' }] } });
    const campaign = await add('mk_campaigns', { workspace_id: two.workspace, name: 'B', subject: 'S', status: 'scheduled', schedule_at: past, audience: { segment_ids: [segment.id] } });
    const feed = await add('mk_campaigns', { workspace_id: two.workspace, name: 'F', subject: 'S', kind: 'rss', status: 'scheduled', schedule_at: past, rss: null });
    await person(one, 'waiting', { tags: [`w-${RUN}`] });
    const good = await add('mk_campaigns', { workspace_id: one.workspace, name: 'G', subject: 'S', status: 'scheduled', schedule_at: new Date().toISOString(), audience: { tags: [`w-${RUN}`] }, design: heading('Hi') });
    await work(2);
    const state = (id: string) => get<{ status: string; error: string | null }>('mk_campaigns', id);
    assert.equal((await state(campaign.id)).status, 'draft');
    assert.match((await state(campaign.id)).error ?? '', /no_such_field/);
    assert.match((await state(feed.id)).error ?? '', /address of the feed/);
    assert.equal((await state(good.id)).status, 'sent');
  });
  test('a stranger gets at most two confirmation emails an hour, however often someone types their address', async () => {
    const slug = `d-${RUN}`;
    await add('mk_forms', { workspace_id: one.workspace, name: 'D', slug, status: 'live', fields: [{ key: 'email', label: 'Email', type: 'email', required: true }], content: { button: 'Go' }, settings: { double_opt_in: true } });
    const email = `flooded-${RUN}@example.net`;
    for (let i = 0; i < 6; i++) await fetch(`${APP}/f/${slug}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', 'x-real-ip': `10.0.0.${i}` }, body: JSON.stringify({ email }) });
    await work(2);
    assert.equal((await mailTo(email)).length, 2);
  });
  test('a signed-in customer sees no row of anyone else, in any table', async () => {
    const spec = (await (await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/`, { headers: { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY!, authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}` } })).json()) as { definitions: Record<string, { properties: Record<string, unknown> }> };
    const tables = Object.keys(spec.definitions).filter((name) => name.startsWith('mk_'));
    assert.ok(tables.length >= 40, `${tables.length} tables`);
    for (const table of tables.filter((name) => name !== 'mk_plans')) { // prices are public
      const own = 'workspace_id' in spec.definitions[table].properties ? 'workspace_id' : table === 'mk_workspaces' ? 'id' : null;
      const { data, error } = own ? await two.client.from(table).select(own).neq(own, two.workspace).limit(1) : await two.client.from(table).select('*').limit(1);
      assert.ok(error || !data?.length, `${table} shows rows of another customer`);
    }
    assert.ok((await two.client.from('artist_profile').select('email')).data?.length !== 1, 'nor the private details of the artist');
  });
  test('the table API does not get around opt-outs, suppressions or the state of a campaign', async () => {
    const out = await person(two, 'opted-out', { status: 'unsubscribed' });
    const live = await add('mk_campaigns', { workspace_id: two.workspace, name: 'L', subject: 'S', status: 'sent' });
    const tries = await Promise.all([
      two.client.from('mk_contacts').update({ status: 'subscribed' }).eq('id', out.id), two.client.from('mk_suppressions').delete().eq('workspace_id', two.workspace),
      two.client.from('mk_campaigns').update({ status: 'draft' }).eq('id', live.id), two.client.from('mk_forms').insert({ workspace_id: two.workspace, slug: '(a+)+$' }), two.client.from('mk_workspaces').update({ plan_id: 'enterprise' }).eq('id', two.workspace),
    ]);
    tries.forEach((t, i) => assert.ok(t.error, `try ${i} was allowed`));
  });
});
