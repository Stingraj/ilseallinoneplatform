import type { SupabaseClient } from '@supabase/supabase-js';

export interface ShownWork { id: string; title: string; image_url: string | null; year: number | null }

/** The works of a show, in its order. Before the database keeps an order, they come by title. */
export async function worksOfShow(client: Pick<SupabaseClient, 'from'>, id: string): Promise<ShownWork[]> {
  const { data, error } = await client.from('exhibition_artworks').select('*, artworks(id, title, image_url, year)').eq('exhibition_id', id);
  if (error) throw new Error(error.message);
  return (data as { position?: number; artworks: ShownWork | null }[])
    .filter((row) => row.artworks)
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || a.artworks!.title.localeCompare(b.artworks!.title))
    .map((row) => row.artworks!);
}
