import { createHmac, timingSafeEqual } from 'node:crypto';

/** What the API answered when it said no. `details` lists the fields that were not right. */
export class MarketingError extends Error {
  constructor(status, body) {
    super(body?.error ?? `The API answered ${status}`);
    this.name = 'MarketingError';
    this.status = status;
    this.details = body?.details ?? [];
  }
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Use this on a server only: whoever has the key can use your workspace. Needs Node.js 18 or newer. */
export class Marketing {
  constructor({ url, key, fetch: fetcher = globalThis.fetch, retries = 2, timeoutMs = 30_000 }) {
    if (!url || !key) throw new Error('Marketing needs the address of your site and an API key.');
    this.base = `${String(url).replace(/\/+$/, '')}/api/v1/`;
    Object.assign(this, { fetcher, retries, timeoutMs });
    // Not enumerable, so that logging the client does not print the key.
    Object.defineProperty(this, 'key', { value: key });

    const get = (path) => (query) => this.request('GET', path, { query });
    const one = (path) => (id) => this.request('GET', `${path}/${encodeURIComponent(id)}`);
    this.contacts = {
      list: get('contacts'), get: one('contacts'),
      save: (contact) => this.request('POST', 'contacts', { body: contact }),
      update: (id, changes) => this.request('PATCH', `contacts/${encodeURIComponent(id)}`, { body: changes }),
      erase: (id) => this.request('DELETE', `contacts/${encodeURIComponent(id)}`),
      /** Every contact, page by page: for await (const contact of client.contacts.all({ tag: 'collector' })) … */
      all: (query) => this.every('contacts', query),
    };
    this.lists = { list: get('lists') };
    this.segments = { list: get('segments') };
    this.campaigns = {
      list: get('campaigns'), get: one('campaigns'),
      create: (campaign) => this.request('POST', 'campaigns', { body: campaign }),
      send: (id, options = {}) => this.request('POST', `campaigns/${encodeURIComponent(id)}/send`, { body: options }),
    };
    this.products = { list: get('products'), save: (products) => this.request('POST', 'products', { body: products }) };
    this.orders = { list: get('orders'), save: (order) => this.request('POST', 'orders', { body: order }) };
    this.carts = { save: (cart) => this.request('POST', 'carts', { body: cart }) };
    this.events = { record: (event) => this.request('POST', 'events', { body: event }) };
    this.emails = { send: (email) => this.request('POST', 'emails', { body: email }), get: one('emails') };
    this.reports = { overview: get('reports/overview') };
  }

  me() { return this.request('GET', 'me'); }

  async request(method, path, { query, body } = {}) {
    const url = new URL(path, this.base);
    for (const [name, value] of Object.entries(query ?? {})) if (value !== undefined && value !== null) url.searchParams.set(name, String(value));
    for (let attempt = 0; ; attempt++) {
      const response = await this.fetcher(url, {
        method, signal: AbortSignal.timeout(this.timeoutMs),
        headers: { authorization: `Bearer ${this.key}`, accept: 'application/json', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch { data = { error: text.slice(0, 200) }; }
      if (response.ok) return data;
      // Asked to slow down: nothing was done, so any call can be repeated. After a server error only reading is safe to repeat.
      const again = response.status === 429 || (response.status >= 502 && method === 'GET');
      if (!again || attempt >= this.retries) throw new MarketingError(response.status, data);
      await wait(Math.min(Number(response.headers.get('retry-after')) || 2 ** attempt, 60) * 1000);
    }
  }

  async *every(path, query = {}) {
    for (let page = 1; ; page++) {
      const { data, has_more: more } = await this.request('GET', path, { query: { limit: 100, ...query, page } });
      yield* data;
      if (!more) return;
    }
  }
}

/** Checks that a webhook really came from your workspace. Pass the body exactly as it arrived, before parsing it. */
export function verifyWebhook(rawBody, header, secret, { toleranceSeconds = 300, now = Date.now() } = {}) {
  const parts = Object.fromEntries(String(header ?? '').split(',').map((part) => part.split('=', 2)));
  if (!/^\d+$/.test(parts.t ?? '') || !/^[0-9a-f]{64}$/.test(parts.v1 ?? '')) return false;
  if (Math.abs(now / 1000 - Number(parts.t)) > toleranceSeconds) return false;
  const expected = createHmac('sha256', secret).update(`${parts.t}.${rawBody}`).digest();
  return timingSafeEqual(expected, Buffer.from(parts.v1, 'hex'));
}
