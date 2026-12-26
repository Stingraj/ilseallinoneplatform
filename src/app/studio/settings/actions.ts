'use server';

import { revalidatePath } from 'next/cache';
import { getOwnerClient } from '@/lib/auth/require-owner';
import { reminderDays } from '@/lib/invoices/reminders';
import { EXTRAS_HINT, isMissingSchema } from '@/lib/studio/data';
import { isLocale, isTimeZone } from '@/lib/studio/dates';

async function save(values: Record<string, unknown>): Promise<{ success: boolean; error?: string | null }> {
  const { client, error } = await getOwnerClient();
  if (!client) return { success: false, error };
  const { error: problem } = await client.from('studio_settings').upsert({ id: true, ...values, updated_at: new Date().toISOString() });
  if (problem) return { success: false, error: isMissingSchema(problem) ? EXTRAS_HINT : problem.message };
  revalidatePath('/studio', 'layout');
  return { success: true };
}

export async function saveDatesAction(formData: FormData) {
  const timezone = String(formData.get('timezone') ?? '');
  const locale = String(formData.get('locale') ?? '');
  if (!isTimeZone(timezone) || !isLocale(locale)) return { success: false, error: 'Choose one from the list.' };
  return save({ timezone, locale });
}

export async function saveRemindersAction(formData: FormData) {
  const typed = String(formData.get('days') ?? '').split(/[\s,;]+/).filter(Boolean);
  const days = reminderDays(typed);
  if (!days.length || days.length !== new Set(typed.map(Number)).size) return { success: false, error: 'Write whole numbers from 1 to 365 with commas between them, ten at most. For example: 3, 10, 21' };
  return save({ payment_reminders_enabled: formData.get('enabled') === 'on', payment_reminder_days: days });
}
