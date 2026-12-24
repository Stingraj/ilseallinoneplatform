'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Camera, Images, Play } from 'lucide-react';
import { dayName, localDay } from '@/lib/app/format';
import { byDay, cells, dayNumber, type Cell } from '@/lib/app/painting';
import type { Painting } from '@/lib/app/types';
import { preparePicture } from '@/lib/picture';
import { cn } from '@/lib/utils';
import { Btn, button, Cap, Field, Notice } from '../phone/ui';
import type { Desk } from './desk';

/* The blues and pinks of the bottle caps that Ilse puts around paintings. */
const CAPS = ['#1F8FE0', '#D6009A', '#0E9AA7', '#F2B705', '#2F6FD0', '#2E9F57'];
export const capOf = (n: number) => CAPS[(n * 5) % CAPS.length];

/** Opens the camera, or the photos on this device, and puts one picture into the diary. */
export function useCamera(desk: Desk, onDone?: (photo: string) => void) {
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const target = useRef<{ id: string; day: string }>({ id: '', day: '' });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const open = (from: 'camera' | 'library', id: string, day = localDay()) => { target.current = { id, day }; setProblem(null); (from === 'camera' ? camera : library).current?.click(); };
  async function chosen(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const photoId = crypto.randomUUID();
      const ready = await preparePicture(file, { longest: 1280, quality: 0.8 });
      await desk.send({ kind: 'day', id: target.current.id, photoId, taken_on: target.current.day, photo: await ready.arrayBuffer() });
      onDone?.(photoId);
    } catch (error) { setProblem(error instanceof Error && error.message ? error.message : 'Your phone could not store this. Free up some space and try again.'); }
    setBusy(false);
  }
  const inputs = <><input ref={camera} type="file" accept="image/*" capture="environment" onChange={chosen} className="hidden" aria-hidden tabIndex={-1} data-from="camera" /><input ref={library} type="file" accept="image/*" onChange={chosen} className="hidden" aria-hidden tabIndex={-1} data-from="library" /></>;
  return { open, inputs, busy, problem };
}

/** A bottle cap for one day: with its photo, or with its number. */
function Day({ cell, src, chosen, onClick }: { cell: Cell; src: string | null; chosen: boolean; onClick?: () => void }) {
  const today = cell.when === 'today';
  const inside = (
    <span className="relative block aspect-square w-full">
      <Cap color={src ? capOf(cell.n) : today ? '#D6009A' : '#ECE8E2'} className="absolute inset-0 h-full w-full" />
      {/* eslint-disable-next-line @next/next/no-img-element -- a private picture */}
      {src ? <img src={src} alt="" loading="lazy" decoding="async" className="absolute inset-[15%] h-[70%] w-[70%] rounded-full object-cover" /> : <span className={cn('absolute inset-0 grid place-items-center font-hand text-[19px] font-bold leading-none', today ? 'text-white' : 'text-stone')}>{cell.n}</span>}
    </span>
  );
  if (!onClick) return <span aria-label={`Day ${cell.n}`} role="img" className="block">{inside}</span>;
  return <button type="button" onClick={onClick} aria-pressed={src ? chosen : undefined} aria-label={`Day ${cell.n}, ${dayName(cell.day)}. ${src ? 'Show the photo.' : 'Add a photo.'}`} className={cn('block w-full rounded-full transition-transform active:scale-95', chosen && 'outline outline-[3px] outline-offset-1 outline-ink')}>{inside}</button>;
}

/** All photos, one after the other. */
function Grow({ painting, desk, onEnd }: { painting: Painting; desk: Desk; onEnd: () => void }) {
  const photos = byDay(painting.photos);
  const [i, setI] = useState(0);
  const end = useRef(onEnd);
  useEffect(() => { end.current = onEnd; });
  useEffect(() => {
    if (photos[i + 1]) new window.Image().src = desk.photo(painting.id, photos[i + 1].id);
    const next = setTimeout(() => { if (i + 1 < photos.length) setI(i + 1); else end.current(); }, i + 1 < photos.length ? 750 : 2200);
    return () => clearTimeout(next);
  }, [i, photos.length]); // eslint-disable-line react-hooks/exhaustive-deps -- the photos do not change while it plays
  return (
    <figure>
      <button type="button" onClick={onEnd} aria-label="Stop" className="relative block h-[52vh] max-h-[34rem] w-full">
        {photos.slice(Math.max(0, i - 1), i + 1).map((p) => (
          // eslint-disable-next-line @next/next/no-img-element -- a private picture
          <img key={p.id} src={desk.photo(painting.id, p.id)} alt="" className={cn('absolute inset-0 h-full w-full object-contain', p === photos[i] && i > 0 && 'grow-in')} />
        ))}
      </button>
      <figcaption className="mt-2 text-center font-hand text-[24px] font-bold leading-none">Day {dayNumber(painting, photos[i].taken_on)}</figcaption>
    </figure>
  );
}

/** One painting: its latest photo, a cap for every day, and what can be done with it. */
export function Diary({ painting, desk, onGone, wide = false }: { painting: Painting; desk: Desk; onGone?: () => void; /** On a computer. */ wide?: boolean }) {
  const today = localDay();
  const [chosen, setChosen] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [asking, setAsking] = useState<'photo' | 'painting' | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  // The photo is above the caps, so pressing one further down has to bring it back into sight.
  const top = useRef<HTMLDivElement>(null);
  const look = () => requestAnimationFrame(() => { const box = top.current?.getBoundingClientRect(); if (box && (box.top < 0 || box.top > window.innerHeight * (wide ? 0.75 : 0.5))) top.current!.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); });
  const show = (photo: string | null, play = false) => { setChosen(photo); setPlaying(play); look(); };
  const camera = useCamera(desk, show);
  const photos = byDay(painting.photos);
  const shown = photos.find((p) => p.id === chosen) ?? photos[photos.length - 1];
  const all = cells(painting, today);
  const hasToday = photos.some((p) => p.taken_on === today);
  const full = !painting.finished_on && photos.length > 1 && dayNumber(painting, today) >= painting.days;
  const send = (job: Parameters<Desk['send']>[0], then?: () => void) => { setFailed(null); setAsking(null); desk.send(job).then(then, (error: Error) => setFailed(error.message || 'That was not saved.')); };

  return (
    <div className="space-y-6">
      {camera.inputs}
      {(camera.problem || failed) && <Notice tone="problem">{camera.problem ?? failed}</Notice>}
      <div ref={top} className="scroll-mt-6 empty:hidden">{playing ? <Grow painting={painting} desk={desk} onEnd={() => setPlaying(false)} /> : shown ? (
        <figure>
          {/* eslint-disable-next-line @next/next/no-img-element -- a private picture */}
          <img src={desk.photo(painting.id, shown.id)} alt={`${painting.title} on day ${dayNumber(painting, shown.taken_on)}`} className="mx-auto max-h-[52vh] max-w-full" />
          <figcaption className="mt-2 flex min-h-11 flex-wrap items-center justify-center gap-x-4 text-[16px] text-stone">Day {dayNumber(painting, shown.taken_on)}, {dayName(shown.taken_on, today).replace(/^[TY](?=oday|omorrow|esterday)/, (c) => c.toLowerCase())}<button type="button" onClick={() => setAsking('photo')} className="min-h-11 underline underline-offset-4">Remove</button></figcaption>
        </figure>
      ) : null}</div>
      {asking === 'photo' && shown && <Notice><p>Remove this photo from the diary?</p><div className="mt-2 flex gap-5"><Btn look="quiet" className="px-0" onClick={() => send({ kind: 'change', change: { type: 'painting-photo-remove', id: painting.id, photoId: shown.id } }, () => setChosen(null))}>Remove it</Btn><Btn look="quiet" className="px-0" onClick={() => setAsking(null)}>Keep it</Btn></div></Notice>}

      {!painting.finished_on && (
        <div className="flex flex-wrap items-center justify-center gap-3">
          {!wide && <Btn look={hasToday ? 'plain' : 'main'} disabled={camera.busy} onClick={() => camera.open('camera', painting.id)}><Camera className="h-5 w-5" aria-hidden />{hasToday ? 'Take another' : 'Take today’s photo'}</Btn>}
          <Btn look={wide && !hasToday ? 'main' : 'plain'} disabled={camera.busy} onClick={() => camera.open('library', painting.id)}><Images className="h-5 w-5" aria-hidden />{!wide ? 'Choose a photo' : hasToday ? 'Add another' : 'Add today’s photo'}</Btn>
        </div>
      )}
      {camera.busy && <p role="status" className="text-center text-[16px] text-stone">Getting your photo ready</p>}

      <ol aria-label="Days" className={cn('grid gap-2', wide ? 'grid-cols-6 sm:grid-cols-10' : 'grid-cols-6')}>
        {all.map((cell) => {
          const photo = cell.photos[cell.photos.length - 1];
          return <li key={cell.n}><Day cell={cell} src={photo ? desk.photo(painting.id, photo.id) : null} chosen={Boolean(photo && !playing && photo.id === shown?.id)} onClick={photo ? () => show(photo.id) : painting.finished_on || cell.when === 'later' ? undefined : () => camera.open('library', painting.id, cell.day)} /></li>;
        })}
      </ol>
      {!photos.length && <p className="text-center text-[16px] leading-snug text-stone">One photo a day. Every photo fills a cap.</p>}

      <div className="flex flex-wrap items-center justify-center gap-3">
        {photos.length > 1 && !playing && <Btn look={full ? 'main' : 'plain'} onClick={() => show(null, true)}><Play className="h-5 w-5" aria-hidden />Watch it grow</Btn>}
        {painting.finished_on ? <a href={desk.addWork(painting.id)} className={button('plain')}>Add it to your works</a> : photos.length > 0 && <Btn onClick={() => send({ kind: 'change', change: { type: 'painting-finish', id: painting.id, date: today } })}>It is finished</Btn>}
      </div>
      <div className="flex flex-wrap justify-center gap-x-5">
        {painting.finished_on && <Btn look="quiet" onClick={() => send({ kind: 'change', change: { type: 'painting-finish', id: painting.id, date: null } })}>Go on painting</Btn>}
        <Btn look="quiet" className="text-stone" onClick={() => setAsking('painting')}>Delete this diary</Btn>
      </div>
      {asking === 'painting' && <Notice tone="problem"><p>Delete {painting.title} and {photos.length === 1 ? 'its photo' : `its ${photos.length} photos`}? They cannot be brought back.</p><div className="mt-2 flex gap-5"><Btn look="quiet" className="px-0" onClick={() => { onGone?.(); send({ kind: 'change', change: { type: 'painting-remove', id: painting.id } }); }}>Delete them</Btn><Btn look="quiet" className="px-0" onClick={() => setAsking(null)}>Keep them</Btn></div></Notice>}
    </div>
  );
}

export function StartPainting({ desk, onStart, first }: { desk: Desk; onStart?: (id: string) => void; /** Nothing is on the easel yet. */ first: boolean }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [failed, setFailed] = useState<string | null>(null);
  async function start(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    const id = crypto.randomUUID();
    try { await desk.send({ kind: 'change', change: { type: 'painting', id, title: title.trim(), started_on: localDay(), days: 30 } }); setTitle(''); setOpen(false); onStart?.(id); } catch (error) { setFailed((error as Error).message || 'That was not saved.'); }
  }
  if (!open) return <Btn look={first ? 'main' : 'plain'} onClick={() => setOpen(true)}>{first ? 'Start a painting' : 'Start another painting'}</Btn>;
  return (
    <form onSubmit={start} className="space-y-4 rounded-lg bg-[#F6F4F1] p-4">
      <Field label="What are you painting?" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} autoFocus autoComplete="off" enterKeyHint="done" error={failed} />
      <div className="flex gap-3"><Btn type="submit" look="main" disabled={!title.trim()}>Start</Btn><Btn look="quiet" onClick={() => setOpen(false)}>Cancel</Btn></div>
    </form>
  );
}

/** A painting in a list: its latest photo in a cap, its name, and the day. */
export function PaintingRow({ painting, desk, text }: { painting: Painting; desk: Desk; text: string }) {
  const last = byDay(painting.photos).pop();
  return (
    <span className="flex items-center gap-3">
      <span className="relative block h-16 w-16 shrink-0"><Cap color={last ? '#D6009A' : '#ECE8E2'} className="absolute inset-0 h-full w-full" />
        {/* eslint-disable-next-line @next/next/no-img-element -- a private picture */}
        {last && <img src={desk.photo(painting.id, last.id)} alt="" className="absolute inset-[14%] h-[72%] w-[72%] rounded-full object-cover" />}
      </span>
      <span className="min-w-0"><span className="block truncate text-[17px] font-medium text-ink">{painting.title}</span><span className="block text-[15px] text-stone">{text}</span></span>
    </span>
  );
}
