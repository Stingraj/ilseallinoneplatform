'use server';

import { revalidatePath } from 'next/cache';
import { getOwnerClient } from '@/lib/auth/require-owner';
import { EXTRAS_HINT, isMissingSchema } from '@/lib/studio/data';
import { MAX_LINKS, checkLink } from '@/lib/website/links';

type Result = { success: boolean; error?: string | null };
type Problem = { code?: string; message: string } | null;
const done = (error: Problem): Result => {
  if (error) return { success: false, error: isMissingSchema(error) ? EXTRAS_HINT : error.message };
  revalidatePath('/links');
  revalidatePath('/studio/website/links');
  return { success: true };
};

/** id: null for a new link, which goes to the end. */
export async function saveLinkAction(id: string | null, formData: FormData): Promise<Result> {
  const { client, error } = await getOwnerClient();
  if (!client) return { success: false, error };
  const link = checkLink(String(formData.get('label') ?? ''), String(formData.get('url') ?? ''));
  if (!link.ok) return { success: false, error: link.error };
  if (id) return done((await client.from('website_links').update({ ...link.value, updated_at: new Date().toISOString() }).eq('id', id)).error);
  const { data: rows, error: problem } = await client.from('website_links').select('sort_order');
  if (problem) return done(problem);
  if (rows.length >= MAX_LINKS) return { success: false, error: `There is room for ${MAX_LINKS} links.` };
  return done((await client.from('website_links').insert({ ...link.value, sort_order: Math.max(-1, ...rows.map((r) => r.sort_order)) + 1 })).error);
}

export async function showLinkAction(id: string, visible: boolean): Promise<Result> {
  const { client, error } = await getOwnerClient();
  if (!client) return { success: false, error };
  return done((await client.from('website_links').update({ is_visible: visible, updated_at: new Date().toISOString() }).eq('id', id)).error);
}

export async function deleteLinkAction(id: string): Promise<Result> {
  const { client, error } = await getOwnerClient();
  if (!client) return { success: false, error };
  return done((await client.from('website_links').delete().eq('id', id)).error);
}

export async function orderLinksAction(ids: string[]): Promise<Result> {
  const { client, error } = await getOwnerClient();
  if (!client) return { success: false, error };
  const { data: rows, error: problem } = await client.from('website_links').select('id, label, url');
  if (problem) return done(problem);
  if (ids.length !== rows.length || rows.some((r) => !ids.includes(r.id))) return { success: false, error: 'The links changed in another window. Reload the page and try again.' };
  return done((await client.from('website_links').upsert(rows.map((r) => ({ ...r, sort_order: ids.indexOf(r.id) })))).error);
}
