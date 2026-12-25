/** Days of the studio, written YYYY-MM-DD. Pure, shared by the server and the browser. */

const DAY = 86_400_000;
const at = (day: string) => Date.parse(`${day}T00:00:00Z`);

export const isDay = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(at(day)) && new Date(at(day)).toISOString().startsWith(day);
/** Whole days from a to b. */
export const daysBetween = (a: string, b: string) => Math.round((at(b) - at(a)) / DAY);
export const addDays = (day: string, days: number) => new Date(at(day) + days * DAY).toISOString().slice(0, 10);

export function isTimeZone(zone: string): boolean {
  try { new Intl.DateTimeFormat('en-GB', { timeZone: zone }); return Boolean(zone); } catch { return false; }
}
/** The day it is in the studio, whatever the server's clock is set to. */
export const dayIn = (timeZone: string, when: Date | string = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: isTimeZone(timeZone) ? timeZone : 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(when));
export const hourIn = (timeZone: string, when = new Date()) =>
  Number(new Intl.DateTimeFormat('en-GB', { timeZone: isTimeZone(timeZone) ? timeZone : 'UTC', hour: '2-digit', hourCycle: 'h23' }).format(when));
/** The last moment of a day in the studio. Around a change of the clocks it is looked up, not assumed. */
export function endOfDay(day: string, timeZone: string): Date {
  let end = at(day) + DAY - 1;
  for (let i = 0; i < 2; i += 1) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: isTimeZone(timeZone) ? timeZone : 'UTC', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(end)).map((p) => [p.type, p.value]));
    end -= Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}.999Z`) - (at(day) + DAY - 1);
  }
  return new Date(end);
}

export const LOCALES = [
  { value: 'en-GB', name: 'English (UK)' }, { value: 'en-US', name: 'English (US)' }, { value: 'da-DK', name: 'Dansk' }, { value: 'de-DE', name: 'Deutsch' }, { value: 'fr-FR', name: 'Français' },
];
export const isLocale = (locale: string) => LOCALES.some((l) => l.value === locale);
/** 24 December 2026, in the way the studio writes its dates. */
export const longDay = (day: string, locale = 'en-GB') => new Intl.DateTimeFormat(isLocale(locale) ? locale : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(at(day));
