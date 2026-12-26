import 'server-only';

import { cookies } from 'next/headers';
import { dayIn } from '@/lib/studio/dates';
import { studioSettings } from '@/lib/studio/settings';
import { getServiceRoleClient } from '@/lib/supabase-server';
import { viewingRoomSecret } from '@/lib/viewing-rooms/server';
import { hashRoomToken, isWellFormedToken, passcodeProof, roomState } from '@/lib/viewing-rooms/tokens';

export interface ShareItem { id: string; name: string; size: number | null; artwork: boolean }
export type Share =
  | { kind: 'not_found' | 'expired' | 'revoked' | 'unavailable' }
  | { kind: 'passcode'; id: string; title: string }
  | { kind: 'open'; id: string; title: string; message: string | null; /** In the time zone of the studio, which is where the day ends. */ lastDay: string | null; items: ShareItem[] };

export const shareCookie = (id: string) => `fs_${id.slice(0, 8)}`;
/** Bound to the passcode too: when it changes, everybody has to enter the new one. */
export const shareProof = (id: string, passcode: string, secret: string) => passcodeProof(`share:${id}:${passcode}`, secret);

/** Checks a link from top to bottom. Called for the page and again for every single download. */
export async function openShare(token: string): Promise<Share> {
  if (!isWellFormedToken(token)) return { kind: 'not_found' };
  const { client } = getServiceRoleClient();
  if (!client) return { kind: 'unavailable' };
  const { data: share, error } = await client.from('file_shares').select('id, title, message, passcode, revoked_at, expires_at').eq('token_hash', hashRoomToken(token)).maybeSingle();
  if (error) { console.error('Shared files', error.message); return { kind: 'unavailable' }; }
  if (!share) return { kind: 'not_found' };
  const state = roomState({ is_active: true, revoked_at: share.revoked_at, expires_at: share.expires_at });
  if (state === 'expired' || state === 'revoked') return { kind: state };
  if (share.passcode) {
    const secret = viewingRoomSecret();
    if (!secret || (await cookies()).get(shareCookie(share.id))?.value !== shareProof(share.id, share.passcode, secret)) return { kind: 'passcode', id: share.id, title: share.title };
  }
  const { data: items } = await client.from('file_share_items').select('id, file_name, size_bytes, artwork_id').eq('share_id', share.id).order('sort_order');
  return { kind: 'open', id: share.id, title: share.title, message: share.message, lastDay: share.expires_at && dayIn((await studioSettings(client)).timezone, share.expires_at), items: (items ?? []).map((i) => ({ id: i.id, name: i.file_name, size: i.size_bytes, artwork: Boolean(i.artwork_id) })) };
}
