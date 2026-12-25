import type { SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_REMINDER_DAYS } from '../invoices/reminders.ts';

export interface StudioSettings { timezone: string; locale: string; reminders: boolean; reminderDays: number[]; /** False while the table does not exist: nothing can be saved. */ stored: boolean }
export const DEFAULT_SETTINGS: StudioSettings = { timezone: 'UTC', locale: 'en-GB', reminders: false, reminderDays: DEFAULT_REMINDER_DAYS, stored: false };

export async function studioSettings(client: Pick<SupabaseClient, 'from'>): Promise<StudioSettings> {
  const { data, error } = await client.from('studio_settings').select('*').eq('id', true).maybeSingle();
  if (error) return DEFAULT_SETTINGS;
  return data ? { timezone: data.timezone, locale: data.locale, reminders: data.payment_reminders_enabled, reminderDays: data.payment_reminder_days, stored: true } : { ...DEFAULT_SETTINGS, stored: true };
}
