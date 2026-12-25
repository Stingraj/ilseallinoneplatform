import type { SupabaseClient } from '@supabase/supabase-js';
import { sendFromStudio, studioMail } from '../app/mail.ts';
import { must, service } from '../marketing/db.ts';
import { SITE } from '../site/config.ts';
import { dayIn, daysBetween, hourIn, longDay } from '../studio/dates.ts';
import { studioSettings, type StudioSettings } from '../studio/settings.ts';
import { dueStage, reminderMail } from './reminders.ts';
import { money } from './totals.ts';

export interface OpenInvoice {
  id: string; invoice_number: string; amount: number | string; currency: string | null; due_date: string | null; notes: string | null; contact_id: string | null;
  buyer: { name?: string | null; email?: string | null } | null; seller: { full_name?: string | null; email?: string | null } | null;
}

export const buyerEmail = async (client: Pick<SupabaseClient, 'from'>, invoice: Pick<OpenInvoice, 'buyer' | 'contact_id'>): Promise<string | null> =>
  invoice.buyer?.email?.trim() || (invoice.contact_id ? (await client.from('contacts').select('email').eq('id', invoice.contact_id).maybeSingle()).data?.email?.trim() : null) || null;

/**
 * Emails the buyer once. stage: the automatic reminder of this many days after the due date, or null when the owner pressed the button.
 * It is written down before it goes out, so that two at the same moment, or a second run, never send the same one twice.
 * Returns what went wrong, or null.
 */
export async function remindBuyer(client: Pick<SupabaseClient, 'from'>, invoice: OpenInvoice, stage: number | null, settings: StudioSettings): Promise<string | null> {
  const to = await buyerEmail(client, invoice);
  if (!to) return 'There is no email address for this buyer. Add one under Collectors.';
  const mail = await studioMail();
  if (!mail) return 'No email service is connected yet. Connect one under Marketing, Integrations.';

  const { data: claim, error } = await client.from('invoice_reminders').insert({ invoice_id: invoice.id, stage }).select('id').single();
  if (error) return error.code === '23505' ? (stage === null ? 'A reminder already went out in the last hour.' : 'This reminder already went out.') : error.message;
  const today = dayIn(settings.timezone);
  const failed = await sendFromStudio(mail, {
    to, replyTo: invoice.seller?.email || undefined,
    ...reminderMail({
      number: invoice.invoice_number, amount: money(Number(invoice.amount), invoice.currency ?? 'USD'), due: invoice.due_date && longDay(invoice.due_date, settings.locale),
      late: invoice.due_date ? daysBetween(invoice.due_date, today) : 0, buyer: invoice.buyer?.name ?? null, notes: invoice.notes, artist: invoice.seller?.full_name || SITE.artistName,
    }),
  }).catch((problem: Error) => problem.message);
  await client.from('invoice_reminders').update({ state: failed ? 'failed' : 'sent', error: failed }).eq('id', claim.id);
  return failed;
}

const OFFICE = { from: 9, to: 18 };
/** How many emails one run may send, so that it always ends in time. The rest follow a quarter of an hour later. */
const AT_ONCE = 10;

/** Run by the background worker, for as long as timeLeft() says so: late invoices, quotes that ran out, and the reminders if the owner switched them on. */
export async function keepBooks(now = new Date(), timeLeft: () => boolean = () => true): Promise<{ sent: number; problems: string[] }> {
  const db = service();
  const settings = await studioSettings(db);
  if (!settings.stored) return { sent: 0, problems: [] };
  const today = dayIn(settings.timezone, now);
  const at = now.toISOString();
  await must(db.from('invoices').update({ status: 'overdue', updated_at: at }).eq('kind', 'invoice').eq('status', 'unpaid').lt('due_date', today).select('id'));
  await must(db.from('invoices').update({ status: 'expired', updated_at: at }).eq('kind', 'quote').eq('status', 'open').lt('valid_until', today).select('id'));

  const hour = hourIn(settings.timezone, now);
  const report = { sent: 0, problems: [] as string[] };
  if (!settings.reminders || hour < OFFICE.from || hour >= OFFICE.to || !(await studioMail())) return report;
  type Row = OpenInvoice & { invoice_reminders: { stage: number | null; state: string; created_at: string }[] };
  const late = await must<Row[]>(db.from('invoices').select('*, invoice_reminders(stage, state, created_at)').eq('kind', 'invoice').in('status', ['unpaid', 'overdue']).lt('due_date', today).order('due_date').limit(500));
  let tried = 0;
  for (const invoice of late) {
    const stage = dueStage(invoice.due_date, today, settings.reminderDays, invoice.invoice_reminders.map((r) => r.stage ?? 0));
    // Somebody who heard from the studio yesterday is left in peace. The stage stays due.
    const recent = invoice.invoice_reminders.some((r) => r.state === 'sent' && now.getTime() - Date.parse(r.created_at) < 48 * 3_600_000);
    // Without an address nothing can be sent; the list of invoices says so.
    if (!stage || recent || !(await buyerEmail(db, invoice))) continue;
    if ((tried += 1) > AT_ONCE || !timeLeft()) break;
    // The emails before this one took a while. Perhaps it was paid since.
    const still = await must<{ status: string } | null>(db.from('invoices').select('status').eq('id', invoice.id).maybeSingle());
    if (!still || !['unpaid', 'overdue'].includes(still.status)) continue;
    const failed = await remindBuyer(db, invoice, stage, settings);
    if (failed) report.problems.push(`${invoice.invoice_number}: ${failed}`); else report.sent += 1;
  }
  return report;
}
