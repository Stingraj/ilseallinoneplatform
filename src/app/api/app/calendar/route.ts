import { calendarFile } from '@/lib/app/painting';

/** The painting time as a calendar file. Everything in it comes from the address, and nothing in it is private, so nobody has to sign in. */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const [days, first] = [searchParams.get('days') ?? '', searchParams.get('first') ?? ''];
  if (!/^[0-6]{1,7}$/.test(days) || !/^\d{8}T([01]\d|2[0-3])[0-5]\d00$/.test(first)) return new Response('Choose at least one day.', { status: 400 });
  return new Response(calendarFile([...days].map(Number), first), { headers: { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': 'inline; filename="painting-time.ics"' } });
}
