import { connectionFor } from './connections.ts';
import { inParallel, must, rpc, service } from './db.ts';
import { syncShop, type ShopCart, type ShopContact, type ShopOrder, type ShopProduct } from './providers/commerce.ts';

/** Puts what a shop sends, by webhook, sync, feed or API, into the workspace. */

export async function saveProducts(workspaceId: string, source: string, products: ShopProduct[]): Promise<number> {
  const currency = products.some((p) => !p.currency) ? (await must<{ currency: string }>(service().from('mk_workspaces').select('currency').eq('id', workspaceId).single())).currency : 'USD';
  const rows = products.filter((p) => p.external_id && p.title).map((p) => ({ ...p, currency: p.currency || currency, workspace_id: workspaceId, source, updated_at: new Date().toISOString() }));
  for (let i = 0; i < rows.length; i += 200) await must(service().from('mk_products').upsert(rows.slice(i, i + 200), { onConflict: 'workspace_id,source,external_id' }).select('id'));
  return rows.length;
}
export async function saveCustomers(workspaceId: string, source: string, people: ShopContact[]): Promise<number> {
  const list = people.filter((p) => p.email);
  const row = (p: ShopContact) => ({ email: p.email, first_name: p.first_name, last_name: p.last_name, phone: p.phone, external_id: p.external_id, source });
  // Customers who did not accept marketing are kept for receipts and segments, and never get campaigns.
  for (const [status, group] of [['subscribed', list.filter((p) => p.accepts)], ['transactional', list.filter((p) => !p.accepts)]] as const) if (group.length) await rpc('mk_import_contacts', { ws: workspaceId, p_rows: group.map(row), p_status: status, p_tags: [], p_list: null, p_overwrite: false });
  return list.length;
}
export const saveOrder = (workspaceId: string, order: ShopOrder & { cart_id?: string }) => rpc<string>('mk_record_order', { ws: workspaceId, o: order });

export async function saveCart(workspaceId: string, cart: Omit<ShopCart, 'email'> & { email?: string; contact_id?: string }): Promise<boolean> {
  let contactId = cart.contact_id ?? null;
  if (!contactId && cart.email) contactId = (await must<{ id: string } | null>(service().from('mk_contacts').select('id').eq('workspace_id', workspaceId).eq('email', cart.email.toLowerCase()).maybeSingle()))?.id ?? null;
  // A cart only matters when we know the person and may write to them, so unknown addresses are not stored.
  if (!contactId || !cart.external_id) return false;
  const key = { workspace_id: workspaceId, source: cart.source, external_id: cart.external_id };
  if (!cart.items.length) { await service().from('mk_carts').delete().match(key).eq('status', 'open'); return true; }
  const existing = await must<{ status: string } | null>(service().from('mk_carts').select('status').match(key).maybeSingle());
  if (existing && ['ordered', 'recovered'].includes(existing.status)) return true;
  await must(service().from('mk_carts').upsert({ ...key, contact_id: contactId, total: cart.total, currency: cart.currency, items: cart.items.slice(0, 50), url: cart.url, status: 'open', updated_at: new Date().toISOString() }, { onConflict: 'workspace_id,source,external_id' }).select('id'));
  return true;
}

export async function syncShopNow(workspaceId: string, id: string): Promise<{ products: number; contacts: number; orders: number }> {
  const connection = await connectionFor(workspaceId, id);
  if (!connection) throw new Error('Connect the shop first.');
  const counts = { products: 0, contacts: 0, orders: 0 };
  for await (const page of syncShop(id, connection.credentials)) {
    counts.products += await saveProducts(workspaceId, id, page.products);
    counts.contacts += await saveCustomers(workspaceId, id, page.contacts);
    await inParallel(page.orders, 5, async (order) => { await saveOrder(workspaceId, order); counts.orders++; });
  }
  return counts;
}
