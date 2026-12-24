'use client';

import { useEffect, useState } from 'react';
import { ArrowLeft, Camera, ChevronRight } from 'lucide-react';
import { localDay } from '@/lib/app/format';
import { isCurrent, progress } from '@/lib/app/painting';
import { pushState } from '@/lib/app/push-client';
import { change, dayPhoto } from '@/lib/app/store';
import type { Job } from '@/lib/app/jobs';
import type { Snapshot } from '@/lib/app/types';
import { cn } from '@/lib/utils';
import type { Desk } from '../painting/desk';
import { Diary, PaintingRow, StartPainting, useCamera } from '../painting/diary';
import { nextText, Times } from '../painting/times';
import { back, go } from './nav';
import { Btn, button, Heading, Notice, Title } from './ui';
import { Refused } from './works';

const deskOf = (studio: Snapshot): Desk => ({ paintings: studio.paintings, times: studio.times, notes: studio.notes, send: async (job) => { await change(job); }, photo: dayPhoto, addWork: (id) => `#add/${id}` });

/** On Today: what is on the easel, and one press for today's photo. */
export function PaintingToday({ studio }: { studio: Snapshot }) {
  const desk = deskOf(studio);
  const today = localDay();
  const camera = useCamera(desk);
  const current = studio.paintings.filter(isCurrent);
  const next = nextText(studio.times);
  return (
    <section aria-labelledby="easel">
      {camera.inputs}
      <Heading id="easel">On the easel</Heading>
      {camera.problem && <div className="mt-3"><Notice tone="problem">{camera.problem}</Notice></div>}
      {current.length ? (
        <ul className="mt-2 divide-y divide-[#DDD9D3]">
          {current.map((p) => (
            <li key={p.id} className="flex items-center gap-3 py-2">
              <a href={`#painting/${p.id}`} className="min-w-0 flex-1"><PaintingRow painting={p} desk={desk} text={`${progress(p, today)}${p.photos.some((x) => x.taken_on === today) ? ', photo taken' : ''}`} /></a>
              {p.photos.some((x) => x.taken_on === today) ? <ChevronRight className="h-5 w-5 shrink-0 text-stone" aria-hidden /> : <button type="button" disabled={camera.busy} aria-label={`Take today’s photo of ${p.title}`} onClick={() => camera.open('camera', p.id)} className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-ink text-white transition-transform active:scale-95 disabled:opacity-50"><Camera className="h-6 w-6" aria-hidden /></button>}
            </li>
          ))}
        </ul>
      ) : <p className="mt-2 text-[16px] leading-snug text-stone">Take one photo a day for 30 days, and see your painting grow.</p>}
      <a href="#painting" className={cn(button(current.length ? 'quiet' : 'plain'), 'mt-2', current.length && 'px-0')}>{!current.length ? 'Start a painting' : next ? `Next painting time: ${next.replace(/^T(?=oday|omorrow)/, 't')}` : 'Choose your painting time'}</a>
    </section>
  );
}

export function PaintingScreen({ studio, id, jobs }: { studio: Snapshot; id: string; jobs: Job[] }) {
  const desk = deskOf(studio);
  const today = localDay();
  const [notifications, setNotifications] = useState(true);
  useEffect(() => { if (!id) pushState(studio.push).then((s) => setNotifications(s === 'on'), () => setNotifications(false)); }, [studio.push, id]);
  const painting = studio.paintings.find((p) => p.id === id);
  const leave = <Btn look="quiet" className="-ml-2 gap-2 no-underline" onClick={() => back(id ? 'painting' : 'today')}><ArrowLeft className="h-5 w-5" aria-hidden />Back</Btn>;
  if (id) return painting ? (
    <div className="space-y-6">
      <div>{leave}<Title>{painting.title}</Title><p className="mt-2 text-[17px] text-stone">{progress(painting, today)}</p></div>
      <Refused jobs={jobs} about={id} />
      <Diary key={painting.id} painting={painting} desk={desk} onGone={() => go('painting')} />
    </div>
  ) : <div className="space-y-6">{leave}<Title>This diary is not here any more</Title><Refused jobs={jobs} about={id} /><a href="#painting" className={button('plain')}>All paintings</a></div>;

  const current = studio.paintings.filter(isCurrent);
  const finished = studio.paintings.filter((p) => !isCurrent(p));
  const list = (paintings: typeof current) => <ul className="mt-2 divide-y divide-[#DDD9D3]">{paintings.map((p) => <li key={p.id}><a href={`#painting/${p.id}`} className="flex items-center justify-between gap-3 py-2"><PaintingRow painting={p} desk={desk} text={progress(p, today)} /><ChevronRight className="h-5 w-5 shrink-0 text-stone" aria-hidden /></a></li>)}</ul>;
  return (
    <div className="space-y-9">
      <div>{leave}<Title>Painting</Title></div>
      <Refused jobs={jobs} about="times" />
      <section aria-labelledby="now"><Heading id="now">On the easel</Heading>{current.length ? list(current) : <p className="mt-2 text-[16px] leading-snug text-stone">Give it a name, then take one photo a day. In 30 days you can watch it grow.</p>}<div className="mt-3"><StartPainting desk={desk} first={!current.length} onStart={(started) => go(`painting/${started}`)} /></div></section>
      <section aria-labelledby="time" className="space-y-4"><Heading id="time">Painting time</Heading><Times desk={desk} notifications={notifications} /></section>
      {finished.length > 0 && <section aria-labelledby="done"><Heading id="done">Finished</Heading>{list(finished)}</section>}
    </div>
  );
}
