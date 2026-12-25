'use server';

import { revalidatePath } from 'next/cache';
import { getOwnerClient } from '@/lib/auth/require-owner';
import { ownPicture } from '@/lib/pdf/images';
import { MAX_FILES, SHARE_BUCKET, isSharePath, pictureName } from '@/lib/shares/files';
import { SITE } from '@/lib/site/config';
import { EXTRAS_HINT, isMissingSchema } from '@/lib/studio/data';
import { endOfDay, isDay } from '@/lib/studio/dates';
import { studioSettings } from '@/lib/studio/settings';
import { viewingRoomSecret } from '@/lib/viewing-rooms/server';
import { createRoomToken } from '@/lib/viewing-rooms/tokens';

type Result = { success: boolean; error?: string | null; id?: string; link?: string };
const linkFor = (token: string) => `${SITE.url}/share/${token}`;

/** First the share with its artwork pictures. The browser then uploads the files and reports them below. */
export async function createShareAction(formData: FormData): Promise<Result> {
  const { client, error } = await getOwnerClient();
  if (!client) return { success: false, error };
  const text = (name: string) => String(formData.get(name) ?? '').trim();
  const passcode = text('passcode');
  const until = text('until');
  const artworkIds = formData.getAll('artwork_ids').map(String);
  if (!text('title')) return { success: false, error: 'Give it a title.' };
  if (artworkIds.length > MAX_FILES) return { success: false, error: `Choose up to ${MAX_FILES} pictures for one link.` };
  if (!artworkIds.length && !Number(text('files'))) return { success: false, error: 'Add at least one file or picture.' };
  if (passcode && passcode.length < 6) return { success: false, error: 'Use at least 6 characters for the passcode, or leave it empty.' };
  if (passcode && !viewingRoomSecret()) return { success: false, error: 'Passcodes are not set up yet. Leave it empty, or set MARKETING_SECRET first.' };
  if (until && !isDay(until)) return { success: false, error: 'Choose a day that exists.' };
  const expires = until ? endOfDay(until, (await studioSettings(client)).timezone) : null;
  if (expires && expires < new Date()) return { success: false, error: 'That day is already over.' };

  const artworks = artworkIds.length ? await client.from('artworks').select('id, title, image_url').in('id', artworkIds) : { data: [], error: null };
  if (artworks.error) return { success: false, error: artworks.error.message };
  const pictures = artworks.data.filter((a) => ownPicture(a.image_url));
  const without = artworks.data.filter((a) => !ownPicture(a.image_url));
  if (without.length) return { success: false, error: `There is no picture in the archive for ${without.map((a) => a.title).join(', ')}.` };

  const { token, tokenHash } = createRoomToken();
  const { data: share, error: problem } = await client.from('file_shares').insert({
    title: text('title').slice(0, 200), message: text('message').slice(0, 4000) || null, token_hash: tokenHash, passcode: passcode || null, contact_id: text('contact_id') || null, expires_at: expires?.toISOString() ?? null,
  }).select('id').single();
  if (problem) return { success: false, error: isMissingSchema(problem) ? EXTRAS_HINT : problem.message };
  if (pictures.length) {
    const added = await client.from('file_share_items').insert(pictures.map((a, i) => ({ share_id: share.id, artwork_id: a.id, file_name: pictureName(a.title, a.image_url), sort_order: 1000 + i })));
    if (added.error) {
      await client.from('file_shares').delete().eq('id', share.id);
      return { success: false, error: added.error.message };
    }
  }
  if (text('contact_id')) {
    const { error: note } = await client.from('contact_interactions').insert({ contact_id: text('contact_id'), kind: 'note', summary: `Files shared: ${text('title')}` });
    if (note) console.error('Files shared, but not noted with the collector', note.message);
  }
  revalidatePath('/studio/tools/shares');
  return { success: true, id: share.id, link: linkFor(token) }; // shown once: only its hash is stored
}

/** Lists the uploaded files on the share. What did not arrive in the storage is not listed. */
export async function addShareFilesAction(id: string, files: { path: string; name: string; size: number }[]): Promise<Result> {
  const { client, error } = await getOwnerClient();
  if (!client) return { success: false, error };
  if (!files.length || files.length > MAX_FILES || files.some((f) => !isSharePath(id, f.path))) return { success: false, error: 'These files do not belong here.' };
  const { data: stored, error: listing } = await client.storage.from(SHARE_BUCKET).list(`shares/${id}`, { limit: 100 });
  if (listing) return { success: false, error: listing.message };
  const there = new Set(stored.map((f) => `shares/${id}/${f.name}`));
  const arrived = files.filter((f) => there.has(f.path));
  if (arrived.length) {
    const { error: problem } = await client.from('file_share_items').insert(arrived.map((f) => ({ share_id: id, storage_path: f.path, file_name: f.name.trim().slice(-200) || 'File', size_bytes: f.size, sort_order: files.indexOf(f) })));
    if (problem) return { success: false, error: problem.message };
  }
  revalidatePath('/studio/tools/shares');
  return arrived.length === files.length ? { success: true } : { success: false, error: `${files.length - arrived.length} of the files did not arrive.` };
}

export async function withdrawShareAction(id: string): Promise<Result> {
  const { client, error } = await getOwnerClient();
  if (!client) return { success: false, error };
  const { error: problem } = await client.from('file_shares').update({ revoked_at: new Date().toISOString() }).eq('id', id);
  revalidatePath('/studio/tools/shares');
  return { success: !problem, error: problem?.message };
}

/** A new link; the old one stops working. It also opens a share that was withdrawn. */
export async function renewShareAction(id: string): Promise<Result> {
  const { client, error } = await getOwnerClient();
  if (!client) return { success: false, error };
  const { token, tokenHash } = createRoomToken();
  const { error: problem } = await client.from('file_shares').update({ token_hash: tokenHash, revoked_at: null }).eq('id', id);
  revalidatePath('/studio/tools/shares');
  return problem ? { success: false, error: problem.message } : { success: true, link: linkFor(token) };
}

/** The files go first: when that fails the share is still there, and it can be tried again. */
export async function deleteShareAction(id: string): Promise<Result> {
  const { client, error } = await getOwnerClient();
  if (!client) return { success: false, error };
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { success: false, error: 'This share does not exist.' };
  const files = await client.storage.from(SHARE_BUCKET).list(`shares/${id}`, { limit: 100 });
  if (files.error) return { success: false, error: files.error.message };
  if (files.data.length) {
    const { error: problem } = await client.storage.from(SHARE_BUCKET).remove(files.data.map((f) => `shares/${id}/${f.name}`));
    if (problem) return { success: false, error: problem.message };
  }
  const { error: problem } = await client.from('file_shares').delete().eq('id', id);
  revalidatePath('/studio/tools/shares');
  return { success: !problem, error: problem?.message };
}
