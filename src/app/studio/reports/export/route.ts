import { NextResponse, type NextRequest } from 'next/server';
import { getOwnerClient } from '@/lib/auth/require-owner';
import { toCsv } from '@/lib/marketing/csv';
import { dayIn } from '@/lib/studio/dates';
import { loadReport, parseRange, reportName } from '@/lib/studio/reports';
import { studioSettings } from '@/lib/studio/settings';

export async function GET(request: NextRequest) {
  const { client, error } = await getOwnerClient();
  if (!client) return NextResponse.json({ error }, { status: 401 });
  const params = request.nextUrl.searchParams;
  const settings = await studioSettings(client);
  const name = reportName(params.get('report'));
  const range = parseRange(params.get('from'), params.get('to'), dayIn(settings.timezone));
  const report = await loadReport(client, name, range, settings);
  if (!report.complete) return NextResponse.json({ error: 'There are more records than one file can hold. Choose fewer days.' }, { status: 413 });
  return new NextResponse(toCsv([report.header, ...report.rows]), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}-${range.from}-to-${range.to}.csv"`, 'Cache-Control': 'private, no-store' },
  });
}
