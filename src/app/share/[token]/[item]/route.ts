import { NextResponse, type NextRequest } from 'next/server';
import { SHARE_BUCKET, isSharePath, pictureDownload } from '@/lib/shares/files';
import { openShare } from '@/lib/shares/server';
import { getServiceRoleClient } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' };

/** Checks the link again, notes the download, and leads to an address in the storage that works for one minute. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ token: string; item: string }> }) {
  const { token, item: id } = await params;
  const back = (note = '') => NextResponse.redirect(new URL(`/share/${encodeURIComponent(token)}${note}`, request.url), { status: 303, headers });
  const share = await openShare(token);
  const { client } = getServiceRoleClient();
  if (share.kind !== 'open' || !client || !share.items.some((i) => i.id === id)) return back();
  const { data: item } = await client.from('file_share_items').select('storage_path, file_name, artworks(image_url)').eq('id', id).eq('share_id', share.id).maybeSingle();
  if (!item) return back();

  let address: string | null = null;
  if (!item.storage_path) address = pictureDownload((item.artworks as unknown as { image_url: string | null } | null)?.image_url, item.file_name);
  else if (isSharePath(share.id, item.storage_path)) address = (await client.storage.from(SHARE_BUCKET).createSignedUrl(item.storage_path, 60, { download: item.file_name })).data?.signedUrl ?? null;
  if (!address) return back('?missing=1');
  const { error } = await client.from('file_share_downloads').insert({ share_id: share.id, item_id: id });
  if (error) console.error('Download not noted', error.message);
  return NextResponse.redirect(address, { status: 302, headers });
}
