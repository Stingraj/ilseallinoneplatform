import { Award, Download, ExternalLink } from 'lucide-react';
import { EmptyState } from '@/components/studio/empty-state';
import { Badge, PILL } from '@/components/studio/field';
import { PageHeader } from '@/components/studio/page-header';
import { SetupNotice } from '@/components/studio/setup-notice';
import { EXTRAS_HINT, isMissingSchema, requireOwnerPage } from '@/lib/studio/data';
import { dayIn, longDay } from '@/lib/studio/dates';
import { studioSettings } from '@/lib/studio/settings';
import { IssueCertificate, WithdrawCertificate } from './certificates';

export const dynamic = 'force-dynamic';

export default async function CertificatesPage({ searchParams }: { searchParams: Promise<{ artwork?: string }> }) {
  const [{ artwork }, client] = await Promise.all([searchParams, requireOwnerPage()]);
  const [certificates, artworks, contacts, settings] = await Promise.all([
    client.from('artwork_certificates').select('id, certificate_number, verify_code, details, issued_to, issued_on, revoked_at, revoke_reason').order('created_at', { ascending: false }),
    client.from('artworks').select('id, title, year').order('title'),
    client.from('contacts').select('id, name').order('name'),
    studioSettings(client),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader title="Certificates" description="A certificate of authenticity for a work. Its QR code opens a page that says whether the certificate is genuine." />
      {certificates.error && <SetupNotice title="Certificates are not ready yet">{isMissingSchema(certificates.error) ? EXTRAS_HINT : certificates.error.message}</SetupNotice>}
      {!certificates.error && (
        <div className="grid gap-6 xl:grid-cols-5">
          <section className="studio-card h-fit p-6 xl:col-span-2" aria-labelledby="issue">
            <h2 id="issue" className="mb-5 font-studio text-lg font-semibold">New certificate</h2>
            <IssueCertificate
              artworks={(artworks.data ?? []).map((a) => ({ id: a.id, name: a.year ? `${a.title} (${a.year})` : a.title }))}
              contacts={contacts.data ?? []}
              chosen={artwork}
              today={dayIn(settings.timezone)}
            />
          </section>
          <section className="xl:col-span-3" aria-labelledby="issued">
            <h2 id="issued" className="sr-only">Issued certificates</h2>
            {certificates.data.length === 0 ? (
              <EmptyState icon={Award} title="No certificates yet">Make one when a work is sold or leaves the studio.</EmptyState>
            ) : (
              <ul className="space-y-3">
                {certificates.data.map((c) => (
                  <li key={c.id} className="studio-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900">{(c.details as { title: string }).title} {c.revoked_at && <Badge tone="bad">Withdrawn</Badge>}</p>
                      <p className="text-xs text-slate-500">{[c.certificate_number, longDay(c.issued_on, settings.locale), c.issued_to && `for ${c.issued_to}`].filter(Boolean).join(' · ')}</p>
                      {c.revoke_reason && <p className="mt-1 text-xs text-slate-500">Reason: {c.revoke_reason}</p>}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <a href={`/api/studio/certificates/${c.id}/pdf`} className={PILL}><Download className="h-3.5 w-3.5" aria-hidden />PDF</a>
                      <a href={`/verify/${c.verify_code}`} target="_blank" rel="noreferrer" className={PILL}><ExternalLink className="h-3.5 w-3.5" aria-hidden />Check page</a>
                      {!c.revoked_at && <WithdrawCertificate id={c.id} number={c.certificate_number} />}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
