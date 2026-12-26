import type { Metadata } from 'next';
import Link from 'next/link';
import { ArtworkImage } from '@/components/site/artwork-image';
import { PrivateShell } from '@/components/site/private-shell';
import { isVerifyCode, publicDetails, type CertificateDetails } from '@/lib/certificates/codes';
import { longDay } from '@/lib/studio/dates';
import { getServiceRoleClient } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Certificate check', robots: { index: false, follow: false }, referrer: 'no-referrer' };

interface Certificate { certificate_number: string; issued_on: string; revoked_at: string | null; details: CertificateDetails }
/** "unknown" is an answer about the certificate. When the studio cannot look, the page has to say that instead. */
async function find(code: string): Promise<Certificate | 'unknown' | 'unavailable'> {
  if (!isVerifyCode(code)) return 'unknown';
  const { client } = getServiceRoleClient();
  if (!client) return 'unavailable';
  const { data, error } = await client.from('artwork_certificates').select('certificate_number, issued_on, revoked_at, details').eq('verify_code', code).maybeSingle();
  if (error) console.error('Certificate check', error.message);
  return error ? 'unavailable' : data ?? 'unknown';
}

const Contact = () => <Link href="/contact" className="site-button mt-8">Write to the studio</Link>;

export default async function VerifyPage({ params }: { params: Promise<{ code: string }> }) {
  const found = await find((await params).code);
  if (found === 'unknown' || found === 'unavailable') {
    return (
      <PrivateShell label="Certificate check">
        <h1 className="display-lg max-w-3xl">{found === 'unknown' ? 'No certificate has this code' : 'The check is not available right now'}</h1>
        <p className="mt-6 max-w-md leading-7">{found === 'unknown' ? 'Compare the address with the one printed on the certificate. If it is the same, please ask the studio.' : 'This says nothing about the certificate. Please try again later, or ask the studio.'}</p>
        <Contact />
      </PrivateShell>
    );
  }
  const work = publicDetails(found.details);
  const rows = [['Artist', work.artist], ['Year', work.year], ['Medium', work.medium], ['Dimensions', work.dimensions], ['Edition', work.edition], ['Certificate', found.certificate_number], ['Issued', longDay(found.issued_on)]].filter(([, value]) => value);
  return (
    <PrivateShell label="Certificate check">
      <div className="grid gap-10 lg:grid-cols-12 lg:items-start">
        {work.imageUrl && <div className="relative aspect-square lg:col-span-6"><ArtworkImage src={work.imageUrl} alt={work.title ?? 'The artwork'} sizes="(min-width: 1024px) 50vw, 100vw" fit="contain" eager /></div>}
        <div className="lg:col-span-5 lg:col-start-8">
          <h1 className={`display-lg ${found.revoked_at ? 'text-signal' : ''}`}>{found.revoked_at ? 'This certificate was withdrawn' : 'This certificate is genuine'}</h1>
          <p className="mt-8 font-display text-2xl uppercase">{work.title}</p>
          <dl className="mt-6 grid grid-cols-[7rem_1fr] gap-y-3 text-[15px]">
            {rows.map(([name, value]) => <div key={name} className="contents"><dt className="text-stone">{name}</dt><dd>{value}</dd></div>)}
          </dl>
          {found.revoked_at && <><p className="mt-8 max-w-md leading-7">The studio no longer stands behind this certificate. If you have this work, please get in touch.</p><Contact /></>}
        </div>
      </div>
    </PrivateShell>
  );
}
