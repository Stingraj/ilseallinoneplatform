import { z } from 'zod';
import { answer, dayPath, DIARY, owner } from '@/lib/app/server';

export const dynamic = 'force-dynamic';

/** A picture of the diary. Unfinished paintings are private, so every request asks who is there, also for a copy the browser still has. */
export async function GET(request: Request, { params }: { params: Promise<{ painting: string; photo: string }> }) {
  const me = await owner(request);
  if (me instanceof Response) return me;
  const { painting, photo } = await params;
  if (!z.uuid().safeParse(painting).success || !z.uuid().safeParse(photo).success) return answer(404, { ok: false });
  const headers = { 'cache-control': 'private, no-cache', etag: `"${photo}"` };
  if (request.headers.get('if-none-match') === headers.etag) return new Response(null, { status: 304, headers });
  const { data, error } = await me.client.storage.from(DIARY).download(dayPath(painting, photo));
  if (error || !data) return answer(404, { ok: false });
  return new Response(data, { headers: { ...headers, 'content-type': 'image/jpeg' } });
}
