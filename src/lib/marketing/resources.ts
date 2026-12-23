import 'server-only';
import type { Allowance } from './campaigns';
import { engineReady, rpc } from './db';
import type { Marketing } from './context';
import type { Resources } from '@/components/marketing/resources';

/** Everything the editors and pickers offer: lists, segments, tags, products, pictures, forms and saved blocks. */
export async function loadResources(m: Marketing): Promise<Resources> {
  const { client, workspace: w } = m;
  const from = (table: string, columns: string) => client.from(table).select(columns).eq('workspace_id', w.id) as unknown as { order: (c: string, o?: { ascending: boolean }) => { limit: (n: number) => PromiseLike<{ data: unknown }> } };
  const rows = async <T,>(query: PromiseLike<{ data: unknown }>) => ((await query).data ?? []) as T[];
  const [lists, segments, tags, fields, products, assets, blocks, forms, voices, campaigns, connections, journeys] = await Promise.all([
    rows<Resources['lists'][number]>(from('mk_lists', 'id, name').order('name').limit(200)), rows<Resources['segments'][number]>(from('mk_segments', 'id, name').order('name').limit(200)),
    client.rpc('mk_tag_counts', { ws: w.id }).then((r) => ((r.data ?? []) as { tag: string }[]).map((t) => t.tag)), rows<Resources['fields'][number]>(from('mk_fields', 'key, label, type, options').order('label').limit(200)),
    rows<Resources['products'][number]>(from('mk_products', 'id, title, description, url, image_url, price, currency, category, in_stock, source, external_id').order('updated_at', { ascending: false }).limit(300)),
    rows<Resources['assets'][number]>(from('mk_assets', 'id, name, url, alt, mime, width, height, folder').order('created_at', { ascending: false }).limit(300)), rows<Resources['savedBlocks'][number]>(from('mk_saved_blocks', 'id, name, block').order('name').limit(100)),
    rows<Resources['forms'][number]>(from('mk_forms', 'id, name, kind, status, slug').order('name').limit(200)), rows<Resources['voices'][number]>(from('mk_brand_voices', 'id, name, is_default').order('name').limit(50)),
    rows<Resources['campaigns'][number]>(from('mk_campaigns', 'id, name, status').order('updated_at', { ascending: false }).limit(100)), rows<{ provider: string; status: string; config: Record<string, string> }>(from('mk_connections', 'provider, status, config').order('provider').limit(50)),
    rows<Resources['journeys'][number]>(from('mk_automations', 'id, name, status').order('name').limit(100)),
  ]);
  const live = connections.filter((c) => c.status === 'connected');
  return {
    lists, segments, tags, fields, products, assets, savedBlocks: blocks, forms, voices, campaigns, journeys, brand: w.brand, currency: w.currency, company: w.name, timezone: w.timezone, workspaceSlug: w.slug,
    connected: live.map((c) => c.provider), aiImages: live.some((c) => c.provider === 'ai' && Boolean(c.config.image_model)), canEdit: m.role !== 'viewer',
  };
}

/** Plan limits and what is left. Read by the server, because members may not call it for other workspaces. */
export const allowanceOf = async (m: Marketing): Promise<Allowance | null> => (engineReady() ? rpc<Allowance>('mk_allowance', { ws: m.workspace.id }) : null);
