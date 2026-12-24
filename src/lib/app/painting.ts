import type { HelperNote, Painting, PaintingPhoto, PaintingTimes } from './types.ts';

/** The painting diary and the painting time. Shared by the phone, the studio and the server. */

const DAY = 86_400_000;
const at = (day: string) => Date.parse(`${day}T00:00:00Z`);
export const isDay = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(at(day)) && new Date(at(day)).toISOString().startsWith(day);
/** 1 on the day it was started. */
export const dayNumber = (p: Pick<Painting, 'started_on'>, day: string) => Math.round((at(day) - at(p.started_on)) / DAY) + 1;

export interface Cell { n: number; day: string; photos: PaintingPhoto[]; when: 'past' | 'today' | 'later' }
/** A place for every day. More than planned when the painting takes longer. */
export function cells(p: Painting, today: string): Cell[] {
  const last = Math.max(p.days, ...p.photos.map((x) => dayNumber(p, x.taken_on)), p.finished_on ? 0 : Math.min(dayNumber(p, today), 365));
  return Array.from({ length: last }, (_, i) => {
    const day = new Date(at(p.started_on) + i * DAY).toISOString().slice(0, 10);
    return { n: i + 1, day, photos: p.photos.filter((x) => x.taken_on === day), when: day < today ? 'past' : day === today ? 'today' : 'later' };
  });
}
export const byDay = (photos: PaintingPhoto[]) => photos.map((p, i) => ({ p, i })).sort((a, b) => a.p.taken_on.localeCompare(b.p.taken_on) || a.i - b.i).map(({ p }) => p);
export const isCurrent = (p: Painting) => !p.finished_on;
export function progress(p: Painting, today: string): string {
  const n = dayNumber(p, p.finished_on ?? today);
  if (p.finished_on) return n > 1 ? `Finished after ${n} days` : 'Finished in a day';
  return n > p.days ? `Day ${n}` : `Day ${Math.max(1, n)} of ${p.days}`;
}

/* ── Painting time ──────────────────────────────────────────────────────────────────────────────────── */

export const NO_TIMES: PaintingTimes = { on: false, days: [], at: '10:00' };
/** Monday first, as in Ilse's calendar. */
export const WEEK = [1, 2, 3, 4, 5, 6, 0];
export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const two = (n: number) => String(n).padStart(2, '0');
export const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
/** How long after the time a reminder still makes sense. */
const LATE = 120;

/** The next painting time, today's included until it begins. */
export function nextTime(t: PaintingTimes, now = new Date()): Date | null {
  if (!t.on || !t.days.length) return null;
  for (let i = 0; i <= 7; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, Number(t.at.slice(0, 2)), Number(t.at.slice(3, 5)));
    if (t.days.includes(d.getDay()) && d > now) return d;
  }
  return null;
}
/** Whether it is painting time where the clock shows this. 0: it began today. 1: it began yesterday, shortly before midnight. */
export function began(t: PaintingTimes, weekday: number, minute: number): 0 | 1 | null {
  if (!t.on) return null;
  const late = minute - minutes(t.at);
  if (t.days.includes(weekday) && late >= 0 && late < LATE) return 0;
  return t.days.includes((weekday + 6) % 7) && late + 1440 < LATE ? 1 : null;
}
export const isTime = (t: PaintingTimes, weekday: number, minute: number) => began(t, weekday, minute) !== null;
export const dayBefore = (day: string) => new Date(at(day) - DAY).toISOString().slice(0, 10);

const stamp = (d: Date) => `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}T${two(d.getHours())}${two(d.getMinutes())}00`;
const rule = (days: number[]) => `FREQ=WEEKLY;BYDAY=${WEEK.filter((d) => days.includes(d)).map((d) => CODES[d]).join(',')}`;
/** first: the first date as 20261228T100000. No time zone: ten o'clock stays ten o'clock, also on a journey. */
export function calendarFile(days: number[], first: string): string {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Studio//Painting time//EN', 'BEGIN:VEVENT', 'UID:painting-time@studio', 'DTSTAMP:20261224T000000Z', `DTSTART:${first}`, 'DURATION:PT2H', `RRULE:${rule(days)}`, 'SUMMARY:Painting time',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Painting time', 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
}
/** Addresses that put the painting time in a calendar: a file for Apple and Outlook, a filled-in form for Google. */
export function calendarLinks(t: PaintingTimes, now = new Date()): { file: string; google: string } | null {
  const next = nextTime({ ...t, on: true }, now);
  if (!next) return null;
  const end = new Date(next.getTime() + 2 * 3_600_000);
  return {
    file: `/api/app/calendar?${new URLSearchParams({ days: t.days.join(''), first: stamp(next) })}`,
    google: `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: 'TEMPLATE', text: 'Painting time', dates: `${stamp(next)}/${stamp(end)}`, recur: `RRULE:${rule(t.days)}` })}`,
  };
}

/* ── Notes from somebody close ──────────────────────────────────────────────────────────────────────── */

export const isQuestion = (note: Pick<HelperNote, 'text'>) => note.text.trim().endsWith('?');
/** One that was not said yet. When all were said, they start again; a question that was answered does not come back. */
export function pickNote(notes: HelperNote[], heard: string[], random = Math.random): { note: HelperNote; heard: string[] } | null {
  const open = notes.filter((n) => !n.answer);
  if (!open.length) return null;
  const fresh = open.filter((n) => !heard.includes(n.id));
  // After a whole round, everything may come again, only not the same one twice in a row.
  const from = fresh.length ? fresh : open.length > 1 ? open.filter((n) => n.id !== heard[heard.length - 1]) : open;
  const note = from[Math.min(from.length - 1, Math.floor(random() * from.length))];
  return { note, heard: [...(fresh.length ? heard : []), note.id] };
}
