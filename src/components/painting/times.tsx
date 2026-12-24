'use client';

import { useRef, useState } from 'react';
import { CalendarPlus } from 'lucide-react';
import { dayName, localDay } from '@/lib/app/format';
import { calendarLinks, DAY_NAMES, nextTime, WEEK } from '@/lib/app/painting';
import type { PaintingTimes } from '@/lib/app/types';
import { isApple } from '@/lib/app/push-client';
import { cn } from '@/lib/utils';
import { button, Cap, Field, Notice, Toggle } from '../phone/ui';
import type { Desk } from './desk';

export function nextText(times: PaintingTimes, now = new Date()): string | null {
  const next = nextTime(times, now);
  // As this device writes the time, because its own time field does the same.
  return next && `${dayName(localDay(next), localDay(now))} at ${next.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
}

/** Which days, what time. The phone then says when it is time to paint. */
export function Times({ desk, notifications }: { desk: Desk; /** Whether this phone shows notifications. null: not known, or not a phone. */ notifications: boolean | null }) {
  // What was pressed counts at once, so that two quick presses do not undo each other.
  const pressed = useRef<PaintingTimes | null>(null);
  const [draft, setDraft] = useState<PaintingTimes | null>(null);
  const times = draft ?? desk.times;
  const [failed, setFailed] = useState<string | null>(null);
  const [at, setAt] = useState(times.at);
  const set = (values: (now: PaintingTimes) => Partial<PaintingTimes>) => {
    const now = pressed.current ?? desk.times;
    const next = { ...now, ...values(now) };
    pressed.current = next;
    setDraft(next);
    setFailed(null);
    desk.send({ kind: 'change', change: { type: 'painting-times', id: 'times', ...next } })
      .catch((error: Error) => setFailed(error.message || 'That was not saved.'))
      .finally(() => { if (pressed.current === next) { pressed.current = null; setDraft(null); } });
  };
  const links = times.on ? calendarLinks(times) : null;
  return (
    <div className="space-y-5">
      <Toggle label="Remind me to paint" checked={times.on} onChange={(on) => set((now) => ({ on, ...(on && !now.days.length ? { days: [1, 3, 5] } : {}) }))} />
      {failed && <Notice tone="problem">{failed}</Notice>}
      {times.on && (
        <>
          <div role="group" aria-label="Days" className="flex max-w-md justify-between gap-1">
            {WEEK.map((d) => {
              const on = times.days.includes(d);
              return <button key={d} type="button" aria-pressed={on} aria-label={DAY_NAMES[d]} onClick={() => set((now) => ({ days: now.days.includes(d) ? now.days.filter((x) => x !== d) : [...now.days, d].sort() }))} className="relative aspect-square w-full min-w-0 max-w-[3.25rem] rounded-full transition-transform active:scale-95"><Cap color={on ? '#D6009A' : '#ECE8E2'} className="absolute inset-0 h-full w-full" /><span className={cn('relative font-hand text-[20px] font-bold leading-none', on ? 'text-white' : 'text-stone')}>{DAY_NAMES[d][0]}</span></button>;
            })}
          </div>
          <Field label="What time?" type="time" value={at} required className="max-w-[11rem]" onChange={(e) => { setAt(e.target.value); if (/^\d{2}:\d{2}$/.test(e.target.value)) set(() => ({ at: e.target.value })); }} />
          {times.days.length ? <p className="text-[17px]">Next: {nextText(times)}</p> : <p className="text-[17px] text-stone">Choose at least one day.</p>}
          {notifications === false && <Notice><p>This phone does not show notifications yet.</p><a href="#more" className={cn(button('quiet'), 'px-0')}>Turn them on</a></Notice>}
          {links && (
            <div className="space-y-2">
              <p className="text-[16px] leading-snug text-stone">The notification can come up to half an hour late. Your calendar is exact:</p>
              <div className="flex flex-wrap gap-3">
                {notifications === null ? <><a href={links.file} className={button('plain')}><CalendarPlus className="h-5 w-5" aria-hidden />Apple or Outlook</a><a href={links.google} target="_blank" rel="noreferrer" className={button('plain')}><CalendarPlus className="h-5 w-5" aria-hidden />Google</a></>
                  : <a href={isApple() ? links.file : links.google} target="_blank" rel="noreferrer" className={button('plain')}><CalendarPlus className="h-5 w-5" aria-hidden />Put it in my calendar</a>}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
