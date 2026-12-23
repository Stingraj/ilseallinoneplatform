import { engineReady } from '@/lib/marketing/db';
import { tick } from '@/lib/marketing/engine/worker';
import { sameText } from '@/lib/marketing/tokens';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Called by a scheduler (vercel.json, and every minute from the database when that is set up: see DEPLOYMENT.md), with "Authorization: Bearer <CRON_SECRET>". */
async function run(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 8) return Response.json({ error: 'CRON_SECRET is not set.' }, { status: 503 });
  if (!sameText(request.headers.get('authorization') ?? '', `Bearer ${secret}`)) return Response.json({ error: 'Not allowed.' }, { status: 401 });
  if (!engineReady()) return Response.json({ error: 'SUPABASE_SERVICE_ROLE_KEY is not set.' }, { status: 503 });
  const report = await tick(45_000);
  return Response.json(report, { status: report.errors.length ? 500 : 200, headers: { 'cache-control': 'no-store' } });
}
export const GET = run;
export const POST = run;
