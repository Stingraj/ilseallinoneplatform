import { createElement } from 'react';
import { NextResponse, type NextRequest } from 'next/server';
import { renderToBuffer } from '@react-pdf/renderer';
import { getOwnerClient } from '@/lib/auth/require-owner';
import { InvoiceDocument, type InvoiceDocumentData } from '@/lib/invoices/invoice-pdf';
import { dayIn, longDay } from '@/lib/studio/dates';
import { studioSettings } from '@/lib/studio/settings';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { client } = await getOwnerClient();
  if (!client) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { id } = await params;

  const [{ data: invoice }, settings] = await Promise.all([client.from('invoices').select('*, invoice_items(*)').eq('id', id).maybeSingle(), studioSettings(client)]);
  if (!invoice) return NextResponse.json({ error: 'Invoice not found' }, { status: 404 });

  // ?as=receipt: the same record, printed as a receipt once it is paid.
  const receipt = request.nextUrl.searchParams.get('as') === 'receipt';
  if (receipt && invoice.status !== 'paid') return NextResponse.json({ error: 'There is a receipt once the invoice is marked as paid.' }, { status: 409 });
  const kind = receipt ? 'receipt' : invoice.kind ?? 'invoice';
  const write = (day: string | null | undefined) => (day ? longDay(day, settings.locale) : null);

  const data: InvoiceDocumentData = {
    kind,
    invoice_number: invoice.invoice_number,
    issue_date: longDay(invoice.issue_date, settings.locale),
    due_date: write(invoice.due_date),
    valid_until: write(invoice.valid_until),
    paid_at: invoice.paid_at ? write(dayIn(settings.timezone, invoice.paid_at)) : null,
    currency: invoice.currency ?? 'USD',
    tax_rate: Number(invoice.tax_rate ?? 0),
    tax_label: invoice.tax_label,
    notes: invoice.notes,
    status: invoice.status,
    seller: invoice.seller,
    buyer: invoice.buyer,
    items: [...(invoice.invoice_items ?? [])]
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((item) => ({ description: item.description, quantity: Number(item.quantity), unit_amount: Number(item.unit_amount) })),
  };
  if (data.items.length === 0) data.items = [{ description: 'Artwork', quantity: 1, unit_amount: Number(invoice.amount) }];

  const pdf = await renderToBuffer(createElement(InvoiceDocument, { invoice: data }) as unknown as Parameters<typeof renderToBuffer>[0]);
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${receipt ? 'Receipt-' : ''}${invoice.invoice_number.replace(/[^A-Za-z0-9-]/g, '')}.pdf"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
