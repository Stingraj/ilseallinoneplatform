import { answer, owner, saveDay } from '@/lib/app/server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** A photo for one day of the painting diary. */
export async function POST(request: Request) {
  const me = await owner(request);
  if (me instanceof Response) return me;
  let form: FormData;
  try { form = await request.formData(); } catch { return answer(503, { ok: false, retry: true, error: 'The photo did not arrive completely.' }); }
  const result = await saveDay(me.client, form);
  return answer(result.ok ? 200 : result.retry ? 503 : 422, result);
}
