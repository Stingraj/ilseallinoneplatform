import Link from 'next/link';
import { Badge } from '@/components/studio/field';
import { PageHeader } from '@/components/studio/page-header';
import { SetupNotice } from '@/components/studio/setup-notice';
import { studioMail } from '@/lib/app/mail';
import { EXTRAS_HINT, requireOwnerPage } from '@/lib/studio/data';
import { dayIn, longDay } from '@/lib/studio/dates';
import { studioSettings } from '@/lib/studio/settings';
import { viewingRoomSecret } from '@/lib/viewing-rooms/server';
import { DatesForm, RemindersForm } from './forms';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const client = await requireOwnerPage();
  const [settings, mail] = await Promise.all([studioSettings(client), studioMail()]);
  const zones = [...new Set(['UTC', settings.timezone, ...Intl.supportedValuesOf('timeZone')])];
  const has = (name: string) => Boolean(process.env[name]?.trim());
  // Only whether something is set is ever shown, never what it is.
  const services: { name: string; ok: boolean; what: string }[] = [
    { name: 'Database', ok: has('SUPABASE_SERVICE_ROLE_KEY'), what: has('SUPABASE_SERVICE_ROLE_KEY') ? 'Connected. The website can save messages and sign-ups.' : 'Add SUPABASE_SERVICE_ROLE_KEY in Vercel. Until then the website cannot save messages and sign-ups.' },
    { name: 'Database tables', ok: settings.stored, what: settings.stored ? 'Up to date.' : EXTRAS_HINT },
    { name: 'Email', ok: Boolean(mail), what: mail ? `Sends as ${mail.from}.` : 'Connect a service and confirm your domain under Marketing, Integrations. Until then no reminders or replies go out.' },
    { name: 'Things that run by themselves', ok: has('CRON_SECRET'), what: has('CRON_SECRET') ? 'Every 15 minutes: late invoices, reminders, campaigns and painting time.' : 'Add CRON_SECRET in Vercel. Until then nothing is sent or updated by itself.' },
    { name: 'Passcodes for private links', ok: Boolean(viewingRoomSecret()), what: viewingRoomSecret() ? 'Ready.' : 'Add MARKETING_SECRET in Vercel. Until then links work only without a passcode.' },
  ];
  return (
    <div className="space-y-6">
      <PageHeader title="Studio settings" description="How dates are written, when buyers are reminded, and what is connected." />
      {!settings.stored && <SetupNotice title="Settings cannot be saved yet">{EXTRAS_HINT}</SetupNotice>}
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <section className="studio-card p-6" aria-labelledby="dates">
          <h2 id="dates" className="font-studio text-lg font-semibold">Time and dates</h2>
          <p className="mb-5 mt-1 text-sm text-slate-500">Used on invoices, certificates and reports. Today is written {longDay(dayIn(settings.timezone), settings.locale)}.</p>
          <DatesForm key={`${settings.timezone} ${settings.locale}`} timezone={settings.timezone} locale={settings.locale} zones={zones} disabled={!settings.stored} />
        </section>
        <section className="studio-card p-6" aria-labelledby="reminders">
          <h2 id="reminders" className="font-studio text-lg font-semibold">Payment reminders</h2>
          <p className="mb-5 mt-1 text-sm text-slate-500">A friendly email to the buyer when an invoice is late, once on each of these days. Reminders go out between 9 and 18 o’clock, your time. You can always send one yourself under <Link href="/studio/invoices" className="underline">Invoices</Link>.</p>
          <RemindersForm key={`${settings.reminders} ${settings.reminderDays}`} enabled={settings.reminders} days={settings.reminderDays} disabled={!settings.stored} />
          {settings.reminders && !mail && <p className="mt-4 text-sm text-amber-800">Nothing goes out yet, because no email service is connected.</p>}
        </section>
      </div>
      <section className="studio-card p-6" aria-labelledby="services">
        <h2 id="services" className="mb-2 font-studio text-lg font-semibold">What is connected</h2>
        <ul className="divide-y divide-slate-100">
          {services.map((s) => (
            <li key={s.name} className="flex items-start justify-between gap-4 py-3">
              <div><p className="text-sm font-medium text-slate-900">{s.name}</p><p className="text-sm text-slate-500">{s.what}</p></div>
              <Badge tone={s.ok ? 'good' : 'late'}>{s.ok ? 'Ready' : 'Missing'}</Badge>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
