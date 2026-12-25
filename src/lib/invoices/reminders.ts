import { daysBetween } from '../studio/dates.ts';

/** When a buyer is reminded of an invoice. Pure; days are written YYYY-MM-DD. */

export const DEFAULT_REMINDER_DAYS = [3, 10, 21];

/** Days after the due date, in order and each once. The database keeps ten at most. */
export function reminderDays(days: unknown[]): number[] {
  return [...new Set(days.map(Number).filter((d) => Number.isInteger(d) && d >= 1 && d <= 365))].sort((a, b) => a - b).slice(0, 10);
}

/**
 * The reminder to send today, or null. A stage is the number of days after the due date. When some were missed only the
 * latest goes out, never several emails at once, and never one that is not later than one already sent, also when the
 * owner chose other days in the meantime.
 */
export function dueStage(dueDate: string | null, today: string, days: number[], sent: number[]): number | null {
  if (!dueDate) return null;
  const late = daysBetween(dueDate, today);
  const stage = Math.max(0, ...reminderDays(days).filter((d) => late >= d));
  return stage > Math.max(0, ...sent) ? stage : null;
}

export interface ReminderText { number: string; amount: string; due: string | null; late: number; buyer: string | null; notes: string | null; artist: string }
export function reminderMail(r: ReminderText): { subject: string; body: string } {
  const when = !r.due ? '' : r.late > 0 ? ` It was due on ${r.due}.` : ` It is due on ${r.due}.`;
  return {
    subject: `Reminder: invoice ${r.number}`,
    body: [
      `Dear ${r.buyer?.trim() || 'collector'},`,
      `This is a friendly reminder of invoice ${r.number} for ${r.amount}.${when}`,
      r.notes?.trim() ? `How to pay:\n${r.notes.trim()}` : '',
      'If you have already paid, please ignore this message. If something is not right, simply reply to this email.',
      `With kind regards,\n${r.artist}`,
    ].filter(Boolean).join('\n\n'),
  };
}
