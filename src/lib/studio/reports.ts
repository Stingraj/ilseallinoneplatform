import { isSale } from '../catalog.ts';
import { addDays, dayIn, endOfDay, isDay, longDay } from './dates.ts';
import type { OwnerClient } from './data';
import type { StudioSettings } from './settings.ts';

export const REPORTS = { sales: 'Sales', invoices: 'Invoices', artworks: 'New artworks', enquiries: 'Enquiries', exhibitions: 'Exhibitions' };
export type ReportName = keyof typeof REPORTS;
export const reportName = (name: unknown): ReportName => (Object.hasOwn(REPORTS, String(name)) ? (name as ReportName) : 'sales');

export interface Range { from: string; to: string }
/** This year until today, unless both days are given. The wrong way round is put right. */
export function parseRange(from: unknown, to: unknown, today: string): Range {
  const end = isDay(String(to)) ? String(to) : today;
  const start = isDay(String(from)) ? String(from) : `${end.slice(0, 4)}-01-01`;
  return start > end ? { from: end, to: start } : { from: start, to: end };
}

/** One sum for each currency: amounts in different currencies are never added up. */
export function sums(rows: { amount: number | string | null; currency: string | null }[]): { currency: string; total: number }[] {
  const cents = new Map<string, number>();
  for (const { amount, currency } of rows) if (Number.isFinite(Number(amount)) && amount !== null) cents.set(currency ?? 'USD', (cents.get(currency ?? 'USD') ?? 0) + Math.round(Number(amount) * 100));
  return [...cents].map(([currency, total]) => ({ currency, total: total / 100 })).sort((a, b) => b.total - a.total);
}
export interface SaleRow { sale_date: string; sale_price: number | null; discount: number | null; commission_percentage: number | null; status: string | null; buyer_name: string | null; artworks: { title: string; currency: string | null } | null }
/** What was really sold, at the price that was agreed: no enquiries and reservations, and the discount taken off. */
export const soldRows = (rows: SaleRow[]) => rows.filter(isSale).map((s) => {
  const price = s.sale_price === null ? null : Math.round(Number(s.sale_price) * (100 - Number(s.discount ?? 0))) / 100;
  return { ...s, currency: s.artworks?.currency ?? 'USD', price, kept: price === null ? null : Math.round(price * (100 - Number(s.commission_percentage ?? 0))) / 100 };
});
const written = (total: { currency: string; total: number }) => `${total.currency} ${total.total.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export interface Report { header: string[]; rows: (string | number | null)[][]; facts: { label: string; value: string }[]; /** Which columns are amounts. */ numbers: number[]; complete: boolean }

const PAGE = 1000;
const AT_MOST = 20_000;
type Query = { range: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }> };
/** The database gives a thousand rows at a time, and a report with some of them missing would be wrong. */
async function every<T>(query: () => Query): Promise<{ rows: T[]; complete: boolean }> {
  const rows: T[] = [];
  while (rows.length < AT_MOST) {
    const { data, error } = await query().range(rows.length, rows.length + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data as T[]));
    if ((data as T[]).length < PAGE) return { rows, complete: true };
  }
  return { rows, complete: false };
}

export async function loadReport(client: OwnerClient, name: ReportName, { from, to }: Range, { timezone }: StudioSettings): Promise<Report> {
  // Moments in time belong to a day of the studio, wherever the server is.
  const [first, last] = [new Date(endOfDay(addDays(from, -1), timezone).getTime() + 1).toISOString(), endOfDay(to, timezone).toISOString()];
  const day = (value: string | null) => (value ? value.length === 10 ? value : dayIn(timezone, value) : null);

  if (name === 'sales') {
    const { rows: all, complete } = await every<SaleRow>(() => client.from('sales').select('sale_date, sale_price, discount, commission_percentage, status, buyer_name, artworks(title, currency)').gte('sale_date', from).lte('sale_date', to).order('sale_date', { ascending: false }).order('id'));
    const rows = soldRows(all);
    const totals = (label: string, amount: 'price' | 'kept') => sums(rows.map((s) => ({ amount: s[amount], currency: s.currency }))).map((t) => ({ label, value: written(t) }));
    return {
      header: ['Date', 'Artwork', 'Buyer', 'Status', 'Currency', 'Price', 'After commission'], numbers: [5, 6], complete,
      rows: rows.map((s) => [day(s.sale_date), s.artworks?.title ?? null, s.buyer_name, s.status, s.currency, s.price, s.kept]),
      facts: [{ label: 'Sales', value: String(rows.length) }, ...totals('Total', 'price'), ...(rows.some((s) => s.kept !== s.price) ? totals('After commission', 'kept') : [])],
    };
  }
  if (name === 'invoices') {
    type Invoice = { invoice_number: string; issue_date: string; due_date: string | null; status: string; amount: number; currency: string | null; buyer: { name?: string } | null; kind?: string; paid_at?: string | null };
    const { rows: all, complete } = await every<Invoice>(() => client.from('invoices').select('*').gte('issue_date', from).lte('issue_date', to).order('issue_date', { ascending: false }).order('id'));
    const rows = all.filter((i) => i.kind !== 'quote' && i.status !== 'cancelled');
    const part = (label: string, wanted: (i: Invoice) => boolean) => sums(rows.filter(wanted)).map((t) => ({ label, value: written(t) }));
    return { header: ['Issued', 'Number', 'Buyer', 'Status', 'Due', 'Paid', 'Currency', 'Amount'], numbers: [7], complete, rows: rows.map((i) => [i.issue_date, i.invoice_number, i.buyer?.name ?? null, i.status, i.due_date, day(i.paid_at ?? null), i.currency ?? 'USD', i.amount]), facts: [{ label: 'Invoices', value: String(rows.length) }, ...part('Paid', (i) => i.status === 'paid'), ...part('Still open', (i) => i.status !== 'paid')] };
  }
  if (name === 'artworks') {
    type Work = { title: string; year: number | null; medium: string | null; status: string | null; created_at: string };
    const { rows, complete } = await every<Work>(() => client.from('artworks').select('title, year, medium, status, created_at').gte('created_at', first).lte('created_at', last).order('created_at', { ascending: false }).order('id'));
    const states = new Map<string, number>();
    for (const w of rows) states.set(w.status ?? 'No status', (states.get(w.status ?? 'No status') ?? 0) + 1);
    return { header: ['Added', 'Title', 'Year', 'Medium', 'Status'], numbers: [], complete, rows: rows.map((w) => [day(w.created_at), w.title, w.year, w.medium, w.status]), facts: [{ label: 'Added', value: String(rows.length) }, ...[...states].map(([label, n]) => ({ label, value: String(n) }))] };
  }
  if (name === 'enquiries') {
    type Enquiry = { created_at: string; name: string | null; email: string | null; status: string; source_page: string | null };
    const { rows, complete } = await every<Enquiry>(() => client.from('enquiries').select('created_at, name, email, status, source_page').neq('status', 'spam').gte('created_at', first).lte('created_at', last).order('created_at', { ascending: false }).order('id'));
    return { header: ['Received', 'Name', 'Email', 'Status', 'Page'], numbers: [], complete, rows: rows.map((e) => [day(e.created_at), e.name, e.email, e.status, e.source_page]), facts: [{ label: 'Received', value: String(rows.length) }, { label: 'Not answered yet', value: String(rows.filter((e) => e.status === 'new').length) }] };
  }
  // Shows that were open on any of these days. One without a last day counts as still open.
  type Show = { title: string; venue: string | null; location: string | null; start_date: string | null; end_date: string | null; exhibition_artworks: { artwork_id: string }[] };
  const { rows, complete } = await every<Show>(() => client.from('exhibitions').select('title, venue, location, start_date, end_date, exhibition_artworks(artwork_id)').lte('start_date', to).or(`end_date.gte.${from},end_date.is.null`).order('start_date', { ascending: false }).order('id'));
  return { header: ['Opened', 'Closed', 'Title', 'Venue', 'Place', 'Works'], numbers: [5], complete, rows: rows.map((x) => [x.start_date, x.end_date, x.title, x.venue, x.location, x.exhibition_artworks.length]), facts: [{ label: 'Exhibitions', value: String(rows.length) }] };
}

export const rangeInWords = ({ from, to }: Range, locale: string) => `${longDay(from, locale)} to ${longDay(to, locale)}`;
