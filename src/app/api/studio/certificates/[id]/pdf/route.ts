import { createElement } from 'react';
import { NextResponse, type NextRequest } from 'next/server';
import { renderToBuffer } from '@react-pdf/renderer';
import QRCode from 'qrcode';
import { getOwnerClient } from '@/lib/auth/require-owner';
import { CertificateDocument } from '@/lib/certificates/certificate-pdf';
import type { CertificateDetails } from '@/lib/certificates/codes';
import { pictureForPdf } from '@/lib/pdf/images';
import { SITE } from '@/lib/site/config';
import { longDay } from '@/lib/studio/dates';
import { studioSettings } from '@/lib/studio/settings';

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { client } = await getOwnerClient();
  if (!client) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { id } = await params;
  const [{ data: c }, settings] = await Promise.all([client.from('artwork_certificates').select('*').eq('id', id).maybeSingle(), studioSettings(client)]);
  if (!c) return NextResponse.json({ error: 'Certificate not found' }, { status: 404 });

  const details = c.details as CertificateDetails;
  const verifyUrl = `${SITE.url}/verify/${c.verify_code}`;
  const [qrDataUri, imageDataUri] = await Promise.all([QRCode.toDataURL(verifyUrl, { margin: 0, width: 300 }), pictureForPdf(details.imageUrl)]);
  const data = { certificateNumber: c.certificate_number, issuedOn: longDay(c.issued_on, settings.locale), issuedTo: c.issued_to, details, imageDataUri, qrDataUri, verifyUrl, revoked: Boolean(c.revoked_at) };
  const pdf = await renderToBuffer(createElement(CertificateDocument, { data }) as unknown as Parameters<typeof renderToBuffer>[0]);
  return new NextResponse(new Uint8Array(pdf), {
    headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${c.certificate_number}.pdf"`, 'Cache-Control': 'private, no-store' },
  });
}
