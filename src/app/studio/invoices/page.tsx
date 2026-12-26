import { Download, FileText } from 'lucide-react';
import { EmptyState } from '@/components/studio/empty-state';
import { Badge, PILL } from '@/components/studio/field';
import { PageHeader } from '@/components/studio/page-header';
import { SetupNotice } from '@/components/studio/setup-notice';
import { studioMail } from '@/lib/app/mail';
import { money } from '@/lib/invoices/totals';
import { EXTRAS_HINT, MIGRATION_HINT, isMissingSchema, requireOwnerPage } from '@/lib/studio/data';
import { addDays, dayIn, longDay } from '@/lib/studio/dates';
import { studioSettings } from '@/lib/studio/settings';
import { InvoiceActions } from './invoice-actions';
import { NewInvoiceForm } from './new-invoice-form';

export const dynamic = 'force-dynamic';

interface Row {
  id: string; invoice_number: string; amount: number; currency: string | null; issue_date: string; due_date: string | null; status: string; buyer: { name?: string; email?: string } | null;
  contacts: { email: string | null } | null; kind?: 'invoice' | 'quote'; valid_until?: string | null; paid_at?: string | null; converted_invoice_id?: string | null;
}

export default async function InvoicesPage() {
  const supabase = await requireOwnerPage();
  const [invoices, reminders, sales, contacts, settings, mail] = await Promise.all([
    supabase.from('invoices').select('*, contacts(email)').order('issue_date', { ascending: false }).order('created_at', { ascending: false }),
    supabase.from('invoice_reminders').select('invoice_id, state, error, created_at').order('created_at', { ascending: false }),
    supabase.from('sales').select('id, sale_price, sale_date, buyer_name, contact_id, artworks(title, currency)').order('sale_date', { ascending: false }),
    supabase.from('contacts').select('id, name').order('name'),
    studioSettings(supabase),
    studioMail(),
  ]);
  const rows = (invoices.data ?? []) as Row[];
  const day = (date: string) => longDay(date, settings.locale);
  const today = dayIn(settings.timezone);
  const numberOf = new Map(rows.map((r) => [r.id, r.invoice_number]));
  // The columns of the first setup, and those that came later.
  const missing = isMissingSchema(invoices.error);

  const saleOptions = (sales.data ?? []).map((sale) => {
    const artwork = Array.isArray(sale.artworks) ? sale.artworks[0] : sale.artworks;
    return { id: sale.id, contactId: sale.contact_id, label: [artwork?.title ?? 'Artwork', sale.buyer_name, sale.sale_date, sale.sale_price && money(Number(sale.sale_price), artwork?.currency ?? 'USD')].filter(Boolean).join(' · ') };
  });

  return (
    <div className="space-y-6">
      <PageHeader title="Invoices & quotes" description="Made from your recorded sales. When a buyer accepts a quote, it becomes an invoice. When an invoice is paid, there is a receipt." />
      {missing && <SetupNotice title="Invoices need the database update">{MIGRATION_HINT}</SetupNotice>}
      {!missing && !settings.stored && <SetupNotice title="Quotes, receipts and reminders are not ready yet">{EXTRAS_HINT} Invoices work already.</SetupNotice>}

      <div className="grid gap-6 xl:grid-cols-5">
        <section className="studio-card h-fit p-6 xl:col-span-2" aria-labelledby="new-invoice">
          <h2 id="new-invoice" className="mb-5 font-studio text-lg font-semibold">{settings.stored ? 'New invoice or quote' : 'New invoice'}</h2>
          {missing ? <p className="text-sm text-slate-500">Available after the database update.</p> : <NewInvoiceForm sales={saleOptions} contacts={contacts.data ?? []} quotes={settings.stored} />}
        </section>

        <section className="xl:col-span-3" aria-labelledby="invoice-list">
          <h2 id="invoice-list" className="sr-only">Invoices and quotes</h2>
          {rows.length === 0 ? (
            <EmptyState icon={FileText} title="No invoices yet">Make one from a recorded sale.</EmptyState>
          ) : (
            <ul className="space-y-3">
              {rows.map((r) => {
                const quote = r.kind === 'quote';
                const last = (reminders.data ?? []).find((x) => x.invoice_id === r.id);
                const became = r.converted_invoice_id && numberOf.get(r.converted_invoice_id);
                return (
                  <li key={r.id} id={r.id} className="studio-card flex scroll-mt-24 flex-col gap-3 p-4">
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900">{r.invoice_number} {quote && <Badge>Quote</Badge>}</p>
                        <p className="text-xs text-slate-500">
                          {[r.buyer?.name ?? 'No name', day(r.issue_date), !quote && r.due_date && r.status !== 'paid' && `due ${day(r.due_date)}`, quote && r.valid_until && `valid until ${day(r.valid_until)}`, r.paid_at && `paid ${day(dayIn(settings.timezone, r.paid_at))}`].filter(Boolean).join(' · ')}
                        </p>
                        {last && r.status !== 'paid' && (last.state === 'failed'
                          ? <p className="mt-1 text-xs text-red-700">Reminder not sent on {day(dayIn(settings.timezone, last.created_at))}: {last.error}</p>
                          : <p className="mt-1 text-xs text-slate-500">Reminded on {day(dayIn(settings.timezone, last.created_at))}</p>)}
                        {settings.reminders && r.status === 'overdue' && !r.buyer?.email && !r.contacts?.email && <p className="mt-1 text-xs text-amber-800">No reminder goes out: there is no email address for this buyer.</p>}
                        {became && <p className="mt-1 text-xs text-slate-500">Accepted: <a href={`#${r.converted_invoice_id}`} className="underline">{became}</a></p>}
                      </div>
                      <span className="font-studio font-semibold tabular-nums">{money(Number(r.amount), r.currency ?? 'USD')}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <InvoiceActions key={r.status} id={r.id} quote={quote} became={Boolean(r.converted_invoice_id)} status={r.status} number={r.invoice_number} due={addDays(today, 14)} canRemind={Boolean(mail) && settings.stored} />
                      <a href={`/api/studio/invoices/${r.id}/pdf`} className={PILL}><Download className="h-3.5 w-3.5" aria-hidden />PDF</a>
                      {!quote && r.status === 'paid' && <a href={`/api/studio/invoices/${r.id}/pdf?as=receipt`} className={PILL}><Download className="h-3.5 w-3.5" aria-hidden />Receipt</a>}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
