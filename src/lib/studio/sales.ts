import type { SupabaseClient } from '@supabase/supabase-js';
import { isSale } from '../catalog.ts';

interface Row { status: string | null; sale_price: number | string | null }

/**
 * What an artwork should say, going by all of its sales, the newest first. null: leave it as it is.
 * was: what the sale that changed or went away said before. Only the mark that this sale had put on the artwork is taken off
 * again, so that a work somebody reserved, lent or archived by hand stays that way.
 */
export function artworkAfterSale(sales: Row[], was: string | null, artwork: string | null): { status: string; sale_price: number | string | null } | null {
  const sold = sales.find(isSale);
  if (sold) return { status: 'Sold', sale_price: sold.sale_price };
  const own = isSale({ status: was }) ? 'Sold' : was === 'reserved' ? 'Reserved' : null;
  if (sales.some((s) => s.status === 'reserved')) return artwork === 'Available' || artwork === own ? { status: 'Reserved', sale_price: null } : null;
  return own && artwork === own ? { status: 'Available', sale_price: null } : null;
}

/** Brings an artwork in line with its sales after one of them changed. Returns what went wrong, or null. */
export async function settleArtwork(client: SupabaseClient, artworkId: string, was: string | null): Promise<string | null> {
  const [sales, artwork] = await Promise.all([
    client.from('sales').select('status, sale_price').eq('artwork_id', artworkId).order('sale_date', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false }),
    client.from('artworks').select('status').eq('id', artworkId).maybeSingle(),
  ]);
  if (sales.error || artwork.error) return (sales.error ?? artwork.error)!.message;
  const after = artworkAfterSale(sales.data, was, artwork.data?.status ?? null);
  if (!after) return null;
  return (await client.from('artworks').update(after).eq('id', artworkId)).error?.message ?? null;
}
