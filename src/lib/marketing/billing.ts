import { must, service } from './db.ts';
import { readSubscription } from './providers/stripe.ts';

/** Applies what Stripe reports. Events can arrive twice or out of order, so the subscription is always read afresh. */
export async function applyStripe(event: { id: string; type: string; data: { object: Record<string, unknown> } }): Promise<void> {
  const object = event.data.object;
  const meta = (object.metadata ?? {}) as Record<string, string>;
  if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
    if (object.mode === 'payment' && object.payment_status === 'paid' && meta.workspace_id && Number(meta.credits) > 0) {
      const { error } = await service().from('mk_credits').insert({ workspace_id: meta.workspace_id, amount: Number(meta.credits), reason: 'Bought credits', reference: `stripe:${object.id}` });
      if (error && error.code !== '23505') throw new Error(error.message); // 23505: this payment was already credited
      if (object.customer) await must(service().from('mk_subscriptions').upsert({ workspace_id: meta.workspace_id, stripe_customer_id: object.customer }, { onConflict: 'workspace_id' }).select('workspace_id'));
    }
    if (object.mode === 'subscription' && typeof object.subscription === 'string') await applySubscription(object.subscription);
  } else if (event.type.startsWith('customer.subscription.')) await applySubscription(String(object.id));
  else if (event.type === 'invoice.payment_failed' || event.type === 'invoice.paid') {
    const parent = object.parent as { subscription_details?: { subscription?: string } } | undefined;
    const id = typeof object.subscription === 'string' ? object.subscription : parent?.subscription_details?.subscription;
    if (id) await applySubscription(id);
  }
}

async function applySubscription(id: string): Promise<void> {
  const sub = (await readSubscription(id)) as { id: string; status: string; customer: string; cancel_at_period_end?: boolean; current_period_end?: number; metadata?: Record<string, string>; items?: { data: { price: { id: string }; current_period_end?: number }[] } };
  const item = sub.items?.data[0];
  const workspaceId = sub.metadata?.workspace_id;
  if (!workspaceId) return;
  const plans = await must<{ id: string; stripe_price_id: string | null }[]>(service().from('mk_plans').select('id, stripe_price_id'));
  const plan = plans.find((p) => p.stripe_price_id && p.stripe_price_id === item?.price.id)?.id;
  const live = ['active', 'trialing', 'past_due'].includes(sub.status);
  const current = await must<{ stripe_subscription_id: string | null } | null>(service().from('mk_subscriptions').select('stripe_subscription_id').eq('workspace_id', workspaceId).maybeSingle());
  // The end of an older, replaced subscription must not take away the newer one.
  if (!live && current?.stripe_subscription_id && current.stripe_subscription_id !== sub.id) return;
  const end = item?.current_period_end ?? sub.current_period_end;
  await must(service().from('mk_subscriptions').upsert({ workspace_id: workspaceId, status: sub.status, stripe_customer_id: sub.customer, stripe_subscription_id: sub.id, current_period_end: end ? new Date(end * 1000).toISOString() : null, cancel_at_period_end: Boolean(sub.cancel_at_period_end), updated_at: new Date().toISOString() }, { onConflict: 'workspace_id' }).select('workspace_id'));
  if (live && !plan) throw new Error(`No plan uses the Stripe price ${item?.price.id}.`);
  await must(service().from('mk_workspaces').update({ plan_id: live ? plan : 'free' }).eq('id', workspaceId).eq('is_studio', false).select('id'));
}
