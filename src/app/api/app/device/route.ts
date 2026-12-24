import { z } from 'zod';
import { isPushAddress } from '@/lib/app/push-keys';
import { answer, failed, owner } from '@/lib/app/server';
import { must, service } from '@/lib/marketing/db';

export const dynamic = 'force-dynamic';

const bytes = (length: number) => z.string().max(200).refine((v) => Buffer.from(v, 'base64url').length === length);
const zone = z.string().max(60).refine((v) => { try { new Intl.DateTimeFormat('en', { timeZone: v }); return true; } catch { return false; } });
const device = z.object({ endpoint: z.string().refine(isPushAddress), keys: z.object({ p256dh: bytes(65), auth: bytes(16) }), timezone: zone });
const body = async (request: Request): Promise<unknown> => { try { return JSON.parse((await request.text()).slice(0, 5000)); } catch { return null; } };

/** Notifications for this phone. The address belongs to whoever signed up last, so a shared phone never tells the wrong person. */
export async function POST(request: Request) {
  const me = await owner(request);
  if (me instanceof Response) return me;
  const parsed = device.safeParse(await body(request));
  if (!parsed.success) return answer(422, { ok: false, error: 'This phone gave an address for notifications that the studio does not know.' });
  try {
    await must(service().from('app_devices').upsert({ user_id: me.user.id, ...parsed.data, seen_at: new Date().toISOString() }, { onConflict: 'endpoint' }).select('id'));
    return answer(200, { ok: true });
  } catch (error) { return answer(503, failed(error)); }
}

export async function DELETE(request: Request) {
  const me = await owner(request);
  if (me instanceof Response) return me;
  const parsed = z.object({ endpoint: z.string().max(1000) }).safeParse(await body(request));
  if (!parsed.success) return answer(422, { ok: false, error: 'That does not look right.' });
  try {
    await must(service().from('app_devices').delete().eq('user_id', me.user.id).eq('endpoint', parsed.data.endpoint).select('id'));
    return answer(200, { ok: true });
  } catch (error) { return answer(503, failed(error)); }
}
