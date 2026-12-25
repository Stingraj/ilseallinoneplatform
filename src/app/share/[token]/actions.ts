'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { underOnSite } from '@/lib/marketing/public';
import { shareCookie, shareProof } from '@/lib/shares/server';
import { getServiceRoleClient } from '@/lib/supabase-server';
import { viewingRoomSecret } from '@/lib/viewing-rooms/server';
import { hashRoomToken, isWellFormedToken, safeEqual } from '@/lib/viewing-rooms/tokens';

export async function unlockShare(token: string, _previous: string | null, formData: FormData): Promise<string | null> {
  if (!isWellFormedToken(token)) return 'This link is not valid.';
  const secret = viewingRoomSecret();
  const { client } = getServiceRoleClient();
  if (!secret || !client) return 'The files are not available right now. Please try again later.';
  if (!(await underOnSite(`share:${hashRoomToken(token)}`, 30, 60))) return 'Too many attempts. Please try again in an hour.';
  const { data: share } = await client.from('file_shares').select('id, passcode').eq('token_hash', hashRoomToken(token)).maybeSingle();
  if (!share?.passcode || !safeEqual(String(formData.get('passcode') ?? '').trim(), share.passcode)) return 'That passcode is not correct.';
  (await cookies()).set(shareCookie(share.id), shareProof(share.id, share.passcode, secret), { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: `/share/${token}`, maxAge: 60 * 60 * 12 });
  redirect(`/share/${token}`);
}
