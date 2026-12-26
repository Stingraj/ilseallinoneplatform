'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { getOwnerClient } from '@/lib/auth/require-owner';
import { slugify } from '@/lib/slug';
import { isMissingSchema, type OwnerClient } from '@/lib/studio/data';

type ExhibitionResult = { success: boolean; error?: string; id?: string; /** Somebody else saved it in the meantime. */ stale?: boolean };

const exhibitionSchema = z
  .object({
    title: z.string().trim().min(1, 'Title is required').max(300),
    venue: z.string().trim().max(300).optional(),
    location: z.string().trim().max(300).optional(),
    start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    description: z.string().max(20_000).optional(),
    cover_image_url: z.string().url().optional(),
    external_url: z.string().url().optional(),
    is_published: z.boolean(),
  })
  .refine((v) => !v.start_date || !v.end_date || v.start_date <= v.end_date, { message: 'The end date is before the start date.' });

const opt = (value: FormDataEntryValue | null) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

export async function saveExhibitionAction(id: string | null, formData: FormData): Promise<ExhibitionResult> {
  const { client, error } = await getOwnerClient();
  if (!client) return { success: false, error };

  const parsed = exhibitionSchema.safeParse({
    title: formData.get('title'),
    venue: opt(formData.get('venue')),
    location: opt(formData.get('location')),
    start_date: opt(formData.get('start_date')),
    end_date: opt(formData.get('end_date')),
    description: opt(formData.get('description')),
    cover_image_url: opt(formData.get('cover_image_url')),
    external_url: opt(formData.get('external_url')),
    is_published: formData.get('is_published') === 'on',
  });
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message };

  const artworkIds = [...new Set(formData.getAll('artwork_ids').map(String).filter(Boolean))];
  // One step in the database: details, works and their order are saved together, or nothing is.
  const { data: saved, error: problem } = await client.rpc('save_exhibition', {
    p_id: id, p_seen: opt(formData.get('seen')) ?? null, p_fields: { ...parsed.data, slug: slugify(parsed.data.title) }, p_artwork_ids: artworkIds,
  });
  if (problem && !['PGRST202', '42883'].includes(problem.code ?? '')) {
    const why = Object.entries(REFUSED).find(([code]) => problem.message.includes(code));
    return { success: false, error: why?.[1] ?? problem.message, stale: why?.[0] === 'stale_edit' };
  }
  const result = problem ? await saveInSteps(client, id, parsed.data, artworkIds) : { success: true, id: saved as string };
  revalidatePath('/studio/exhibitions');
  revalidatePath('/', 'layout');
  return result;
}

const REFUSED: Record<string, string> = {
  stale_edit: 'This exhibition was changed in another window since you opened it. Nothing was saved, so that you do not overwrite it.',
  not_found: 'This exhibition was deleted in the meantime.',
  unknown_artwork: 'One of the works is no longer in the archive. Reload the page and choose again.',
  end_before_start: 'The end date is before the start date.',
  title_required: 'Title is required',
  not_owner: 'Only the studio owner can do this.',
};

/** Before the database has save_exhibition: the way it was, without an order. */
async function saveInSteps(client: OwnerClient, id: string | null, fields: z.infer<typeof exhibitionSchema>, artworkIds: string[]): Promise<ExhibitionResult> {
  const values = {
    ...fields,
    venue: fields.venue ?? null,
    location: fields.location ?? null,
    start_date: fields.start_date ?? null,
    end_date: fields.end_date ?? null,
    description: fields.description ?? null,
    cover_image_url: fields.cover_image_url ?? null,
    external_url: fields.external_url ?? null,
    updated_at: new Date().toISOString(),
  };
  const save = (record: Record<string, unknown>) =>
    id
      ? client.from('exhibitions').update(record).eq('id', id).select('id').single()
      : client.from('exhibitions').insert(record).select('id').single();
  let { data, error: saveError } = await save(values);
  if (saveError && isMissingSchema(saveError)) {
    // Before the Studio migration: save the original columns only (no publishing, cover or link yet).
    const { is_published: _p, cover_image_url: _c, external_url: _e, ...original } = values;
    void _p; void _c; void _e;
    ({ data, error: saveError } = await save(original));
  }
  if (saveError || !data) return { success: false, error: saveError?.message ?? 'Could not save' };

  await client.from('exhibition_artworks').delete().eq('exhibition_id', data.id);
  if (artworkIds.length) {
    const { error: linkError } = await client.from('exhibition_artworks').insert(artworkIds.map((artwork_id) => ({ exhibition_id: data.id, artwork_id })));
    if (linkError) return { success: false, error: `Saved, but artworks could not be linked: ${linkError.message}`, id: data.id };
  }

  return { success: true, id: data.id };
}
