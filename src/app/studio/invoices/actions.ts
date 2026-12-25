'use server';

import { revalidatePath } from 'next/cache';
import { getOwnerClient } from '@/lib/auth/require-owner';
import { remindBuyer } from '@/lib/invoices/remind';
import { invoiceTotals, nextNumber } from '@/lib/invoices/totals';
import { EXTRAS_HINT, isMissingSchema } from '@/lib/studio/data';
import { dayIn, isDay } from '@/lib/studio/dates';
import { settleArtwork } from '@/lib/studio/sales';
import { studioSettings } from '@/lib/studio/settings';

type Client = NonNullable<Awaited<ReturnType<typeof getOwnerClient>>['client']>;
type Result = { success: boolean; error?: string | null; id?: string };
type Kind = 'invoice' | 'quote';

/**
 * An invoice moves its sale along, and the sale its artwork: sent and paid count as sold. When the only invoice is
 * cancelled before it was paid, the work is held for the buyer again. It is not offered to others without asking.
 */
async function followInvoice(client: Client, saleId: string, invoice: string): Promise<string | null> {
  const { data: sale, error } = await client.from('sales').select('artwork_id, status').eq('id', saleId).maybeSingle();
  if (error || !sale) return error?.message ?? null;
  const open = ['lead', 'reserved'].includes(sale.status ?? '');
  let next: string | null = null;
  if (invoice === 'paid') { if (open || sale.status === 'invoice_sent') next = 'paid'; } else if (invoice === 'cancelled') {
    if (sale.status !== 'invoice_sent') return null;
    const others = await client.from('invoices').select('*').eq('sale_id', saleId).neq('status', 'cancelled');
    if (others.error) return others.error.message;
    if (!others.data.some((i) => i.kind !== 'quote')) next = 'reserved';
  } else if (open) next = 'invoice_sent';
  if (!next) return null;
  const { error: saleError } = await client.from('sales').update({ status: next }).eq('id', saleId);
  if (saleError) return saleError.message;
  const problem = sale.artwork_id ? await settleArtwork(client, sale.artwork_id, sale.status) : null;
  revalidatePath('/studio/sales');
  revalidatePath('/studio/archive');
  revalidatePath('/', 'layout');
  return problem;
}

/** Gives an invoice or a quote the next free number and writes it. Two at the same moment never get the same one. */
async function insertNumbered(client: Client, kind: Kind, today: string, row: Record<string, unknown>): Promise<Result> {
  const year = Number(today.slice(0, 4));
  const prefix = kind === 'quote' ? 'Q' : 'INV';
  const { data: numbers, error } = await client.from('invoices').select('invoice_number').like('invoice_number', `${prefix}-${year}-%`);
  if (error) return { success: false, error: error.message };
  let number = nextNumber(numbers.map((r) => r.invoice_number), year, prefix);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    // "kind" only when it is needed: invoices also work before the database knows quotes.
    const { data, error: problem } = await client.from('invoices').insert({ ...row, issue_date: today, invoice_number: number, ...(kind === 'quote' ? { kind } : {}) }).select('id').single();
    if (!problem) return { success: true, id: data.id };
    if (problem.code !== '23505') return { success: false, error: isMissingSchema(problem) ? EXTRAS_HINT : problem.message };
    number = nextNumber([number], year, prefix);
  }
  return { success: false, error: 'The number was taken by another one. Please try again.' };
}

interface Line { description: string; quantity: number; unit_amount: number; artwork_id: string | null; sort_order: number }
/** Without its lines a document would say nothing about what it is for, so then there is no document either. */
async function insertLines(client: Client, id: string, lines: Line[]): Promise<string | null> {
  if (!lines.length) return null;
  const { error } = await client.from('invoice_items').insert(lines.map((line) => ({ ...line, invoice_id: id })));
  if (error) await client.from('invoices').delete().eq('id', id);
  return error?.message ?? null;
}

export async function createFromSaleAction(formData: FormData): Promise<Result> {
  const { client, error } = await getOwnerClient();
  if (!client) return { success: false, error };
  const text = (name: string) => String(formData.get(name) ?? '').trim();
  const kind: Kind = text('kind') === 'quote' ? 'quote' : 'invoice';
  const until = text('until') || null;
  if (until && !isDay(until)) return { success: false, error: 'Choose a day that exists.' };
  const taxRate = Math.max(0, Math.min(100, Number(text('tax_rate')) || 0));

  const { data: sale } = await client
    .from('sales')
    .select('id, sale_price, discount, buyer_name, contact_id, artworks(id, title, medium, dimensions, year, inventory_number, currency)')
    .eq('id', text('sale_id'))
    .maybeSingle();
  if (!sale) return { success: false, error: 'Choose a recorded sale. Invoices and quotes are always based on one.' };
  const artwork = Array.isArray(sale.artworks) ? sale.artworks[0] : sale.artworks;
  const contactId = text('contact_id') || sale.contact_id;

  const [{ data: profile }, { data: contact }, settings] = await Promise.all([
    client.from('artist_profile').select('*').order('updated_at', { ascending: false }).limit(1).maybeSingle(),
    contactId ? client.from('contacts').select('id, name, company, email, address, phone').eq('id', contactId).maybeSingle() : Promise.resolve({ data: null }),
    studioSettings(client),
  ]);

  const price = Number(sale.sale_price ?? 0);
  const discount = Number(sale.discount ?? 0);
  const lines: Line[] = [{ description: [artwork?.title, artwork?.medium, artwork?.dimensions, artwork?.year].filter(Boolean).join(', ') || 'Artwork', quantity: 1, unit_amount: price, artwork_id: artwork?.id ?? null, sort_order: 0 }];
  if (discount > 0) lines.push({ description: `Discount (${discount}%)`, quantity: 1, unit_amount: -Math.round(price * discount) / 100, artwork_id: null, sort_order: 1 });

  const seller = profile && { full_name: profile.full_name, email: profile.email, phone: profile.phone, studio_address: profile.studio_address, website: profile.website ?? profile.website_url ?? null };
  const created = await insertNumbered(client, kind, dayIn(settings.timezone), {
    sale_id: sale.id, contact_id: contact?.id ?? null, amount: invoiceTotals(lines, taxRate).total, currency: artwork?.currency ?? 'USD',
    tax_rate: taxRate, tax_label: text('tax_label') || null, notes: text('notes') || null, seller, buyer: contact ?? { name: sale.buyer_name },
    ...(kind === 'quote' ? { status: 'open', valid_until: until } : { status: 'unpaid', due_date: until }),
  });
  if (!created.id) return created;
  const problem = await insertLines(client, created.id, lines);
  if (problem) return { success: false, error: problem };

  if (contact && contact.id !== sale.contact_id) await client.from('sales').update({ contact_id: contact.id }).eq('id', sale.id);
  // A quote is only an offer: the sale and the artwork stay as they are.
  const followed = kind === 'invoice' ? await followInvoice(client, sale.id, 'unpaid') : null;
  if (followed) console.error('Invoice made, but its sale was not updated', followed);
  revalidatePath('/studio/invoices');
  return created;
}

/** The buyer said yes: an invoice with the same lines, buyer and terms. The quote is claimed first, so two clicks make one invoice. */
export async function acceptQuoteAction(id: string, dueDate: string): Promise<Result> {
  const { client, error } = await getOwnerClient();
  if (!client) return { success: false, error };
  if (dueDate && !isDay(dueDate)) return { success: false, error: 'Choose a due date that exists.' };
  const claimed = await client.from('invoices').update({ status: 'accepted', updated_at: new Date().toISOString() }).eq('id', id).eq('kind', 'quote').in('status', ['open', 'expired']).is('converted_invoice_id', null).select('*, invoice_items(*)');
  if (claimed.error) return { success: false, error: claimed.error.message };
  const quote = claimed.data[0];
  if (!quote) return { success: false, error: 'This quote is not open any more. Reload the page to see what happened to it.' };
  const reopen = async (why: string | null | undefined): Promise<Result> => {
    await client.from('invoices').update({ status: 'open' }).eq('id', id).is('converted_invoice_id', null);
    return { success: false, error: `The invoice could not be made: ${why ?? 'unknown reason'}` };
  };

  const created = await insertNumbered(client, 'invoice', dayIn((await studioSettings(client)).timezone), {
    sale_id: quote.sale_id, contact_id: quote.contact_id, amount: quote.amount, currency: quote.currency, tax_rate: quote.tax_rate, tax_label: quote.tax_label,
    notes: quote.notes, seller: quote.seller, buyer: quote.buyer, status: 'unpaid', due_date: dueDate || null,
  });
  if (!created.id) return reopen(created.error);
  const problem = await insertLines(client, created.id, (quote.invoice_items as Line[]).map(({ description, quantity, unit_amount, artwork_id, sort_order }) => ({ description, quantity, unit_amount, artwork_id, sort_order })));
  if (problem) return reopen(problem);
  const link = await client.from('invoices').update({ converted_invoice_id: created.id }).eq('id', id);
  if (link.error) {
    await client.from('invoices').delete().eq('id', created.id);
    return reopen(link.error.message);
  }
  const followed = quote.sale_id ? await followInvoice(client, quote.sale_id, 'unpaid') : null;
  if (followed) console.error('Invoice made, but its sale was not updated', followed);
  revalidatePath('/studio/invoices');
  return created;
}

const STATUSES: Record<Kind, string[]> = { invoice: ['unpaid', 'paid', 'overdue', 'cancelled'], quote: ['open', 'declined', 'expired'] };

export async function setInvoiceStatusAction(id: string, status: string): Promise<Result> {
  const { client, error } = await getOwnerClient();
  if (!client) return { success: false, error };
  const { data: current, error: problem } = await client.from('invoices').select('*').eq('id', id).maybeSingle();
  if (!current) return { success: false, error: problem?.message ?? 'This invoice no longer exists.' };
  const kind: Kind = current.kind ?? 'invoice';
  if (!STATUSES[kind].includes(status)) return { success: false, error: 'Unknown status' };
  if (current.status === 'accepted') {
    if (current.converted_invoice_id) return { success: false, error: 'This quote became an invoice. Change the invoice instead.' };
    // Its invoice was deleted, or making it stopped halfway. Unless it is being made right now, the quote may be opened again.
    if (Date.now() - Date.parse(current.updated_at) < 60_000) return { success: false, error: 'Its invoice is being made right now. Reload the page in a minute.' };
  }

  const now = new Date().toISOString();
  // The day of payment, for the receipt. The column is missing before the database update.
  const paid = kind === 'invoice' && 'paid_at' in current ? { paid_at: status === 'paid' ? current.paid_at ?? now : null } : {};
  const { data: changed, error: updateError } = await client.from('invoices').update({ status, updated_at: now, ...paid }).eq('id', id).eq('status', current.status).select('id');
  if (updateError) return { success: false, error: updateError.message };
  if (!changed.length) return { success: false, error: 'It was changed somewhere else in the meantime. Reload the page to see it.' };
  const followed = kind === 'invoice' && current.sale_id ? await followInvoice(client, current.sale_id, status) : null;
  if (followed) return { success: false, error: followed };
  revalidatePath('/studio/invoices');
  return { success: true };
}

export async function sendReminderAction(id: string): Promise<Result> {
  const { client, error } = await getOwnerClient();
  if (!client) return { success: false, error };
  const { data: invoice, error: problem } = await client.from('invoices').select('*').eq('id', id).maybeSingle();
  if (!invoice) return { success: false, error: problem?.message ?? 'This invoice no longer exists.' };
  if (!['unpaid', 'overdue'].includes(invoice.status)) return { success: false, error: 'Only an unpaid invoice can be reminded of.' };
  const failed = await remindBuyer(client, invoice, null, await studioSettings(client));
  revalidatePath('/studio/invoices');
  return { success: !failed, error: failed };
}
