import { answer, applyChange, owner } from '@/lib/app/server';

export const dynamic = 'force-dynamic';

/** One change from the phone. 200: done. 422: it can never work like this. 503: worth another try. */
export async function POST(request: Request) {
  const me = await owner(request);
  if (me instanceof Response) return me;
  const text = await request.text();
  let input: unknown = null;
  if (text.length <= 50_000) try { input = JSON.parse(text); } catch { /* refused below */ }
  const result = await applyChange(me.client, input);
  return answer(result.ok ? 200 : result.retry ? 503 : 422, result);
}
