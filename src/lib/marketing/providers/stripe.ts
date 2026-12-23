import { api, ProviderError } from '../http.ts';
import { hmacHex, sameText } from '../tokens.ts';

/** Billing is run by whoever operates the platform, so its keys are environment variables rather than a connection. */
export const stripeReady = () => Boolean(process.env.STRIPE_SECRET_KEY);
async function call<T>(path: string, form?: Record<string, string>, idempotency?: string): Promise<T> {
  if (!process.env.STRIPE_SECRET_KEY) throw new ProviderError('Payments are not set up yet. Add STRIPE_SECRET_KEY to switch them on.', { permanent: true });
  const { data } = await api<T>(`https://api.stripe.com/v1/${path}`, { form, headers: { authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, ...(idempotency ? { 'idempotency-key': idempotency } : {}) } });
  return data;
}

export const CREDIT_PACKS = [
  { id: 'c5000', credits: 5000, cents: 900 },
  { id: 'c25000', credits: 25000, cents: 3500 },
  { id: 'c100000', credits: 100000, cents: 11000 },
] as const;

export async function planCheckout(options: { workspaceId: string; priceId: string; planId: string; customerId?: string | null; email: string; back: string }): Promise<string> {
  const data = await call<{ url: string }>('checkout/sessions', {
    mode: 'subscription', 'line_items[0][price]': options.priceId, 'line_items[0][quantity]': '1', success_url: `${options.back}?paid=1`, cancel_url: options.back, client_reference_id: options.workspaceId,
    'metadata[workspace_id]': options.workspaceId, 'subscription_data[metadata][workspace_id]': options.workspaceId, 'subscription_data[metadata][plan_id]': options.planId,
    ...(options.customerId ? { customer: options.customerId } : { customer_email: options.email }), allow_promotion_codes: 'true',
  });
  return data.url;
}
export async function creditCheckout(options: { workspaceId: string; pack: (typeof CREDIT_PACKS)[number]; customerId?: string | null; email: string; back: string }): Promise<string> {
  const data = await call<{ url: string }>('checkout/sessions', {
    mode: 'payment', 'line_items[0][price_data][currency]': 'usd', 'line_items[0][price_data][unit_amount]': String(options.pack.cents), 'line_items[0][price_data][product_data][name]': `${options.pack.credits.toLocaleString('en-GB')} sending credits`, 'line_items[0][quantity]': '1',
    success_url: `${options.back}?paid=1`, cancel_url: options.back, 'metadata[workspace_id]': options.workspaceId, 'metadata[credits]': String(options.pack.credits), ...(options.customerId ? { customer: options.customerId } : { customer_email: options.email }),
  });
  return data.url;
}
export const billingPortal = async (customerId: string, back: string) => (await call<{ url: string }>('billing_portal/sessions', { customer: customerId, return_url: back })).url;
export const readSubscription = (id: string) => call<Record<string, unknown>>(`subscriptions/${encodeURIComponent(id)}`);

/** Stripe signs "timestamp.body"; anything older than five minutes could be a replay. */
export function checkStripeSignature(body: string, header: string | null, secret: string, now = Date.now()): boolean {
  const pairs = (header ?? '').split(',').map((x) => x.trim().split('='));
  const time = pairs.find(([k]) => k === 't')?.[1];
  if (!time || Math.abs(now / 1000 - Number(time)) > 300) return false;
  const expected = hmacHex(secret, `${time}.${body}`);
  return pairs.some(([k, v]) => k === 'v1' && v && sameText(v, expected));
}
