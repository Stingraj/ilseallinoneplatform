import { api, ProviderError } from '../http.ts';
import { checkUrl, safeFetch } from '../url-guard.ts';
import type { Credentials } from './email.ts';

export interface ShopProduct { external_id: string; title: string; description: string | null; url: string | null; image_url: string | null; price: number | null; currency: string; category: string | null; in_stock: boolean }
export interface ShopContact { email: string; first_name: string; last_name: string; phone: string; accepts: boolean; external_id: string }
export interface ShopOrder { source: string; external_id: string; email: string; first_name?: string; last_name?: string; total: number; currency: string; status: 'paid' | 'pending' | 'refunded' | 'cancelled'; placed_at: string; items: { product_id: string; title: string; quantity: number; price: number }[]; cart_id?: string }
export interface ShopCart { source: string; external_id: string; email: string; total: number; currency: string; url: string; items: ShopOrder['items'] }
export interface ShopPage { products: ShopProduct[]; contacts: ShopContact[]; orders: ShopOrder[] }

type Json = Record<string, unknown>;
const s = (value: unknown) => (value === null || value === undefined ? '' : String(value));
const n = (value: unknown) => Number(value) || 0;
const plain = (html: unknown) => s(html).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim().slice(0, 300) || null;

/* ── Shopify ────────────────────────────────────────────────────────────────────────────────────────── */

const shopifyHost = (shop: string) => {
  const host = shop.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(host)) throw new ProviderError('Enter the shop address that ends in .myshopify.com.', { permanent: true });
  return host;
};
async function shopifyQuery<T>(c: Credentials, query: string, variables: Json = {}): Promise<T> {
  const version = /^\d{4}-\d{2}$/.test(process.env.SHOPIFY_API_VERSION ?? '') ? process.env.SHOPIFY_API_VERSION : '2026-10';
  const { data } = await api<{ data?: T; errors?: unknown }>(`https://${shopifyHost(c.shop)}/admin/api/${version}/graphql.json`, { headers: { 'x-shopify-access-token': c.access_token }, json: { query, variables } });
  if (!data.data) throw new ProviderError(`Shopify answered: ${JSON.stringify(data.errors ?? 'nothing').slice(0, 300)}`);
  return data.data;
}
const numericId = (gid: unknown) => s(gid).split('/').pop() ?? '';

async function* shopifySync(c: Credentials): AsyncGenerator<ShopPage> {
  type Page<T> = { pageInfo: { hasNextPage: boolean; endCursor: string }; nodes: T[] };
  for (const what of ['products', 'customers', 'orders'] as const) {
    const fields = {
      products: 'id title handle description onlineStoreUrl productType status totalInventory tracksInventory featuredMedia { preview { image { url } } } priceRangeV2 { minVariantPrice { amount currencyCode } }',
      customers: 'id firstName lastName phone defaultEmailAddress { emailAddress marketingState }',
      orders: 'id email createdAt displayFinancialStatus cancelledAt totalPriceSet { shopMoney { amount currencyCode } } customer { firstName lastName } lineItems(first: 50) { nodes { title quantity product { id } originalUnitPriceSet { shopMoney { amount } } } }',
    }[what];
    let after: string | null = null;
    for (let page = 0; page < 200; page++) {
      const data: Record<string, Page<Json>> = await shopifyQuery(c, `query($after: String) { ${what}(first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes { ${fields} } } }`, { after });
      const { nodes, pageInfo } = data[what];
      const out: ShopPage = { products: [], contacts: [], orders: [] };
      for (const x of nodes) {
        if (what === 'products') {
          const price = (x.priceRangeV2 as { minVariantPrice?: { amount: string; currencyCode: string } })?.minVariantPrice;
          out.products.push({ external_id: numericId(x.id), title: s(x.title), description: plain(x.description), url: s(x.onlineStoreUrl) || `https://${shopifyHost(c.shop)}/products/${s(x.handle)}`, image_url: (x.featuredMedia as { preview?: { image?: { url?: string } } })?.preview?.image?.url ?? null, price: price ? n(price.amount) : null, currency: price?.currencyCode ?? 'USD', category: s(x.productType) || null, in_stock: x.status === 'ACTIVE' && (!x.tracksInventory || n(x.totalInventory) > 0) });
        } else if (what === 'customers') {
          const email = x.defaultEmailAddress as { emailAddress?: string; marketingState?: string } | null;
          if (email?.emailAddress) out.contacts.push({ external_id: numericId(x.id), email: email.emailAddress, first_name: s(x.firstName), last_name: s(x.lastName), phone: s(x.phone), accepts: email.marketingState === 'SUBSCRIBED' });
        } else {
          const total = (x.totalPriceSet as { shopMoney: { amount: string; currencyCode: string } }).shopMoney;
          const state = s(x.displayFinancialStatus);
          const customer = x.customer as { firstName?: string; lastName?: string } | null;
          if (x.email) out.orders.push({ source: 'shopify', external_id: numericId(x.id), email: s(x.email), first_name: customer?.firstName, last_name: customer?.lastName, total: n(total.amount), currency: total.currencyCode, placed_at: s(x.createdAt), status: x.cancelledAt ? 'cancelled' : state === 'REFUNDED' ? 'refunded' : ['PAID', 'PARTIALLY_REFUNDED'].includes(state) ? 'paid' : 'pending', items: ((x.lineItems as { nodes: Json[] }).nodes ?? []).map((i) => ({ product_id: numericId((i.product as Json | null)?.id), title: s(i.title), quantity: n(i.quantity), price: n((i.originalUnitPriceSet as { shopMoney: { amount: string } })?.shopMoney.amount) })) });
        }
      }
      yield out;
      if (!pageInfo.hasNextPage) break;
      after = pageInfo.endCursor;
    }
  }
}

/** Shopify's webhook payloads still use the older REST field names. */
export const shopifyOrder = (x: Json): ShopOrder => ({
  source: 'shopify', external_id: s(x.id), email: s(x.email || x.contact_email), first_name: s((x.customer as Json)?.first_name), last_name: s((x.customer as Json)?.last_name), total: n(x.current_total_price ?? x.total_price), currency: s(x.currency) || 'USD', placed_at: s(x.created_at),
  status: x.cancelled_at ? 'cancelled' : x.financial_status === 'refunded' ? 'refunded' : ['paid', 'partially_refunded'].includes(s(x.financial_status)) ? 'paid' : 'pending', cart_id: s(x.checkout_token) || undefined,
  items: ((x.line_items as Json[]) ?? []).map((i) => ({ product_id: s(i.product_id), title: s(i.title), quantity: n(i.quantity), price: n(i.price) })),
});
export const shopifyCheckout = (x: Json): ShopCart => ({ source: 'shopify', external_id: s(x.token || x.id), email: s(x.email), total: n(x.total_price), currency: s(x.currency) || 'USD', url: s(x.abandoned_checkout_url), items: ((x.line_items as Json[]) ?? []).map((i) => ({ product_id: s(i.product_id), title: s(i.title), quantity: n(i.quantity), price: n(i.price) })) });
export const shopifyProduct = (x: Json, shop: string): ShopProduct => {
  const variants = (x.variants as Json[]) ?? [];
  return { external_id: s(x.id), title: s(x.title), description: plain(x.body_html), url: `https://${shopifyHost(shop)}/products/${s(x.handle)}`, image_url: s((x.image as Json)?.src) || null, price: variants[0] ? n(variants[0].price) : null, currency: '', category: s(x.product_type) || null, in_stock: x.status === 'active' && (!variants.length || variants.some((v) => !v.inventory_management || n(v.inventory_quantity) > 0)) };
};

/* ── WooCommerce ────────────────────────────────────────────────────────────────────────────────────── */

async function woo<T>(c: Credentials, path: string): Promise<{ data: T; pages: number }> {
  const response = await safeFetch(`${checkUrl(c.url).href.replace(/\/$/, '')}/wp-json/wc/v3/${path}`, { headers: { authorization: `Basic ${Buffer.from(`${c.consumer_key}:${c.consumer_secret}`).toString('base64')}`, accept: 'application/json' }, timeoutMs: 30_000, maxBytes: 20_000_000 });
  let data: unknown;
  try { data = JSON.parse(response.body); } catch { throw new ProviderError(`The shop gave an unreadable answer (${response.status}). Check the address.`); }
  if (response.status >= 400) throw new ProviderError(s((data as Json).message) || `The shop answered ${response.status}.`, { permanent: response.status < 429 });
  return { data: data as T, pages: Number(response.headers['x-wp-totalpages']) || 1 };
}
export const wooOrder = (x: Json): ShopOrder => ({
  source: 'woocommerce', external_id: s(x.id), email: s((x.billing as Json)?.email), first_name: s((x.billing as Json)?.first_name), last_name: s((x.billing as Json)?.last_name), total: n(x.total), currency: s(x.currency) || 'USD', placed_at: s(x.date_created_gmt) ? `${s(x.date_created_gmt)}Z` : s(x.date_created),
  status: ({ completed: 'paid', processing: 'paid', refunded: 'refunded', cancelled: 'cancelled', failed: 'cancelled' } as Record<string, ShopOrder['status']>)[s(x.status)] ?? 'pending', cart_id: s(x.cart_hash) || undefined,
  items: ((x.line_items as Json[]) ?? []).map((i) => ({ product_id: s(i.product_id), title: s(i.name), quantity: n(i.quantity), price: n(i.price) })),
});
export const wooProduct = (x: Json): ShopProduct => ({ external_id: s(x.id), title: s(x.name), description: plain(x.short_description || x.description), url: s(x.permalink) || null, image_url: s(((x.images as Json[]) ?? [])[0]?.src) || null, price: x.price === '' || x.price === undefined ? null : n(x.price), currency: '', category: s(((x.categories as Json[]) ?? [])[0]?.name) || null, in_stock: x.stock_status !== 'outofstock' && x.status === 'publish' });

async function* wooSync(c: Credentials): AsyncGenerator<ShopPage> {
  for (const what of ['products', 'customers', 'orders'] as const) {
    let pages = 1;
    for (let page = 1; page <= pages && page <= 200; page++) {
      const result: { data: Json[]; pages: number } = await woo<Json[]>(c, `${what}?per_page=100&page=${page}`);
      pages = result.pages;
      yield {
        products: what === 'products' ? result.data.map(wooProduct) : [],
        contacts: what === 'customers' ? result.data.filter((x) => x.email).map((x) => ({ external_id: s(x.id), email: s(x.email), first_name: s(x.first_name), last_name: s(x.last_name), phone: s((x.billing as Json)?.phone), accepts: false })) : [],
        orders: what === 'orders' ? result.data.map(wooOrder).filter((o) => o.email) : [],
      };
    }
  }
}

export const syncShop = (id: string, c: Credentials) => (id === 'shopify' ? shopifySync(c) : wooSync(c));
export async function testShop(id: string, c: Credentials): Promise<string> {
  if (id === 'shopify') { const data = await shopifyQuery<{ shop: { name: string } }>(c, '{ shop { name } }'); return `Connected to ${data.shop.name}.`; }
  const { data } = await woo<Json[]>(c, 'products?per_page=1');
  return `Connected. The shop ${data.length ? 'has products to import' : 'has no products yet'}.`;
}

/** "1,200.50", "1.200,50" and "1200" all mean what the shop meant. */
export function readPrice(text: string): number | null {
  const digits = text.replace(/[^\d.,]/g, '');
  const cents = /[.,](\d{1,2})$/.exec(digits)?.[1] ?? '';
  const whole = (cents ? digits.slice(0, -cents.length - 1) : digits).replace(/[.,]/g, '');
  return whole || cents ? Number(`${whole || '0'}.${cents || '0'}`) : null;
}

/** Product feeds: a CSV file, or the XML that Google Merchant Center uses. */
export function feedProducts(rows: Record<string, string>[], currency: string): ShopProduct[] {
  const pick = (row: Record<string, string>, ...keys: string[]) => keys.map((k) => row[k]).find((v) => v !== undefined && v !== '') ?? '';
  return rows.map((row) => {
    const price = pick(row, 'sale_price', 'price');
    return { external_id: pick(row, 'id', 'sku', 'external_id'), title: pick(row, 'title', 'name'), description: plain(pick(row, 'description')), url: pick(row, 'link', 'url') || null, image_url: pick(row, 'image_link', 'image', 'image_url') || null, price: price ? readPrice(price) : null, currency: /\b[A-Z]{3}\b/.exec(price)?.[0] ?? currency, category: pick(row, 'product_type', 'google_product_category', 'category') || null, in_stock: !/out/i.test(pick(row, 'availability', 'in_stock')) && pick(row, 'in_stock') !== 'false' };
  }).filter((p) => p.external_id && p.title);
}
