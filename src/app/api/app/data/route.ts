import { answer, failed, owner, readSnapshot } from '@/lib/app/server';

export const dynamic = 'force-dynamic';

/** Everything the app shows, in one answer, so that the phone can keep a copy that fits together. */
export async function GET(request: Request) {
  const me = await owner(request);
  if (me instanceof Response) return me;
  try { return answer(200, await readSnapshot(me.client, me.user)); } catch (error) { return answer(503, failed(error)); }
}
