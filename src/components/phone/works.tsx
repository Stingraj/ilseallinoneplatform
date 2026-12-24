'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Search, Share2, X } from 'lucide-react';
import { localDay, money, parsePrice } from '@/lib/app/format';
import { subject, type Job } from '@/lib/app/jobs';
import { attempt, discard, pictureOf, retry } from '@/lib/app/store';
import { publicLink } from '@/lib/app/link';
import { HIDDEN_STATUSES, type Snapshot, type Work, type WorkFields } from '@/lib/app/types';
import { cn } from '@/lib/utils';
import { back } from './nav';
import { PhotoPicker } from './photo';
import { Btn, button, Field, Heading, input, Notice, Picture, StatusMark, Title, useOne } from './ui';
import { changedFields, draftOf, readDraft, StatusPicker, WorkForm, type Draft } from './work-fields';

export const BackButton = ({ to, label }: { to: string; label: string }) => <button type="button" onClick={() => back(to)} className="-ml-2 inline-flex min-h-12 items-center gap-2 px-2 text-[17px]"><ArrowLeft className="h-5 w-5" aria-hidden />{label}</button>;

/** A change that the studio refused, with the two ways out. */
export function Refused({ jobs, about }: { jobs: Job[]; about: string }) {
  return jobs.filter((j) => j.error && subject(j) === about).map((job) => (
    <Notice key={job.key} tone="problem">
      <p>{job.kind === 'change' && job.change.type === 'reply' ? `Your reply was not sent. ${job.error}` : `This change was not saved. ${job.error}`}</p>
      {job.kind === 'change' && job.change.type === 'reply' && <p className="mt-2 whitespace-pre-line border-l-2 border-[#B9B4AC] pl-3 text-stone">{job.change.text}</p>}
      <div className="mt-2 flex gap-5"><Btn look="quiet" className="px-0" onClick={() => void retry(job)}>Try again</Btn><Btn look="quiet" className="px-0" onClick={() => void discard(job)}>Discard it</Btn></div>
    </Notice>
  ));
}

const FILTERS = [['all', 'All'], ['Available', 'Available'], ['Reserved', 'Reserved'], ['Sold', 'Sold'], ['other', 'Other']] as const;
type Filter = (typeof FILTERS)[number][0];
// Kept while the app is open, so that coming back from a work shows the same list.
let last: { filter: Filter; query: string } = { filter: 'all', query: '' };

function choose(works: Work[], { filter, query }: typeof last): Work[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return works.filter((w) => (filter === 'all' || (filter === 'other' ? !['Available', 'Reserved', 'Sold'].includes(w.status) : w.status === filter))
    && words.every((word) => [w.title, w.medium, w.location, w.series, w.dimensions, w.year].join(' ').toLowerCase().includes(word)));
}

export function Works({ studio, waiting }: { studio: Snapshot; waiting: Set<string> }) {
  const [view, setView] = useState(last);
  const set = (values: Partial<typeof last>) => { last = { ...last, ...values }; setView(last); };
  const works = useMemo(() => choose(studio.works, view), [studio.works, view]);
  const showable = works.filter((w) => w.image_url && !HIDDEN_STATUSES.includes(w.status));
  return (
    <div className="space-y-5 pt-2">
      <Title>Works</Title>
      {studio.works.length === 0 ? <p className="text-[17px] leading-snug text-stone">No works yet. Press the cap at the bottom to add the first one with your camera.</p> : (
        <>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-stone" aria-hidden />
            <input type="search" value={view.query} onChange={(e) => set({ query: e.target.value })} placeholder="Title, year, place" aria-label="Search your works" enterKeyHint="search" className={cn(input, 'pl-11')} />
          </div>
          <div role="group" aria-label="Status" className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none]">
            {FILTERS.map(([key, label]) => <button key={key} type="button" aria-pressed={view.filter === key} onClick={() => set({ filter: key })} className={cn('min-h-11 shrink-0 rounded-full border-2 px-4 text-[16px]', view.filter === key ? 'border-ink bg-ink text-white' : 'border-[#DDD9D3]')}>{label}</button>)}
          </div>
          <div className="flex items-center justify-between gap-3">
            <p role="status" className="text-[15px] text-stone">{works.length === 1 ? 'One work' : `${works.length} works`}</p>
            {showable.length > 0 && <a href="#show" className="inline-flex min-h-11 items-center text-[16px] underline underline-offset-4">Show them to someone</a>}
          </div>
          {works.length === 0 && <p className="text-[17px] text-stone">Nothing matches. Try another word, or press All.</p>}
          <ul className="grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-3">
            {works.map((w) => (
              <li key={w.id}>
                <a href={`#work/${w.id}`} className="block">
                  <span className="flex aspect-square items-end justify-center"><Picture src={pictureOf(w, true)} alt="" className="max-h-full max-w-full min-h-10 min-w-24" /></span>
                  <span className="mt-2.5 block truncate text-[17px] leading-tight">{w.title}</span>
                  <span className="mt-1 flex items-center justify-between gap-2"><StatusMark status={w.status} />{waiting.has(w.id) && <span className="text-[14px] text-stone">Waiting</span>}</span>
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** Full-screen pictures for a studio visit or a fair. No prices, no status, nothing private. */
export function Show({ studio }: { studio: Snapshot }) {
  const works = choose(studio.works, last).filter((w) => w.image_url && !HIDDEN_STATUSES.includes(w.status));
  const strip = useRef<HTMLUListElement>(null);
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    (navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<typeof lock> } }).wakeLock?.request('screen').then((l) => { lock = l; }).catch(() => undefined);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') back('works'); if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') strip.current?.scrollBy({ left: (e.key === 'ArrowRight' ? 1 : -1) * strip.current.clientWidth, behavior: 'smooth' }); };
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('keydown', key); void lock?.release(); };
  }, []);
  return (
    <div className="fixed inset-0 z-50 bg-white">
      <h1 tabIndex={-1} className="sr-only">Your works, one by one</h1>
      <ul ref={strip} className="flex h-full snap-x snap-mandatory overflow-x-auto overscroll-contain [scrollbar-width:none]">
        {works.map((w, i) => (
          <li key={w.id} className="flex h-full w-full shrink-0 snap-center flex-col items-center justify-center gap-5 px-5 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] pt-[calc(env(safe-area-inset-top)+4rem)]">
            <Picture src={pictureOf(w)} alt={w.title} eager={i < 2} className="min-h-0 max-w-full flex-shrink object-contain" />
            <p className="shrink-0 text-center"><span className="block font-hand text-[28px] font-bold leading-none">{w.title}</span><span className="mt-2 block text-[16px] text-stone">{[w.medium, w.dimensions, w.year].filter(Boolean).join(', ')}</span></p>
          </li>
        ))}
      </ul>
      <button type="button" aria-label="Close" onClick={() => back('works')} className="absolute right-3 top-[calc(env(safe-area-inset-top)+.5rem)] grid h-12 w-12 place-items-center rounded-full bg-white"><X className="h-6 w-6" aria-hidden /></button>
    </div>
  );
}

function Sale({ work, onDone }: { work: Work; onDone: () => void }) {
  const [price, setPrice] = useState(work.price === null ? '' : String(work.price));
  const [buyer, setBuyer] = useState('');
  const [date, setDate] = useState(localDay());
  const [problem, setProblem] = useState<string | null>(null);
  const one = useOne();
  const record = () => one(async () => {
    const amount = parsePrice(price);
    if (amount === null || Number.isNaN(amount)) { setProblem('Write the price as a number, such as 1900.'); return; }
    if (await attempt({ kind: 'change', change: { type: 'sold', id: work.id, saleId: crypto.randomUUID(), price: amount, buyer: buyer.trim() || null, date: date || localDay() } })) onDone();
  });
  const mark = () => one(async () => { if (await attempt({ kind: 'change', change: { type: 'work', id: work.id, fields: { status: 'Sold' } } })) onDone(); });
  return (
    <form className="space-y-4 rounded-lg bg-[#F6F4F1] p-4" onSubmit={(e) => { e.preventDefault(); void record(); }}>
      <Heading>Sold!</Heading>
      <Field label={`Sold for (${work.currency || 'USD'})`} value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" error={problem} />
      <Field label="Who bought it?" value={buyer} onChange={(e) => setBuyer(e.target.value)} maxLength={200} autoComplete="off" />
      <Field label="When?" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      <Btn type="submit" look="main" className="w-full">Record the sale</Btn>
      <div className="flex justify-between"><Btn look="quiet" onClick={() => void mark()}>Only mark it as sold</Btn><Btn look="quiet" onClick={onDone}>Cancel</Btn></div>
    </form>
  );
}

export function WorkScreen({ studio, id, jobs }: { studio: Snapshot; id: string; jobs: Job[] }) {
  const work = studio.works.find((w) => w.id === id);
  if (!work) return <div className="space-y-4"><BackButton to="works" label="Works" /><Title>This work is not here</Title><p className="text-[17px] text-stone">It was deleted, or it was never saved.</p><Refused jobs={jobs} about={id} /></div>;
  return <OpenWork key={work.id} work={work} studio={studio} jobs={jobs} />;
}

function OpenWork({ work, studio, jobs }: { work: Work; studio: Snapshot; jobs: Job[] }) {
  const [mode, setMode] = useState<'look' | 'edit' | 'photo' | 'sale'>('look');
  const [draft, setDraft] = useState<Draft>(() => draftOf(work));
  /** What the form began with. The work itself can change behind it, on the computer. */
  const [began, setBegan] = useState(draft);
  const [problems, setProblems] = useState<Partial<Record<keyof Draft, string>>>({});
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [preparing, setPreparing] = useState(false);
  const one = useOne();
  const [note, setNote] = useState<string | null>(null);
  const waiting = jobs.some((j) => !j.error && subject(j) === work.id);
  const onSite = work.is_public && !HIDDEN_STATUSES.includes(work.status);
  const update = (fields: Partial<WorkFields>) => attempt({ kind: 'change', change: { type: 'work', id: work.id, fields } });

  async function save() {
    const read = readDraft(draft);
    if ('problems' in read) { setProblems(read.problems); return; }
    const fields = changedFields(began, draft, read.fields);
    if (Object.keys(fields).length && !(await update(fields))) return;
    setMode('look');
    window.scrollTo(0, 0);
  }

  const savePhoto = () => one(async () => {
    if (photo && !preparing && await attempt({ kind: 'work', id: work.id, fields: null, photoId: crypto.randomUUID(), photo: await photo.arrayBuffer() })) { setPhoto(null); setMode('look'); }
  });

  async function share() {
    setNote(null);
    const caption = [work.title, work.medium, work.dimensions, work.year].filter(Boolean).join(', ');
    try {
      const url = publicLink(work);
      if (url) {
        if (navigator.share) await navigator.share({ title: work.title, text: caption, url });
        else { await navigator.clipboard.writeText(url); setNote('The link to this work is copied.'); }
        return;
      }
      const picture = pictureOf(work);
      const file = picture && new File([await (await fetch(picture)).blob()], `${work.title.replace(/[^\p{L}\p{N}]+/gu, '-')}.jpg`, { type: 'image/jpeg' });
      if (file && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], text: caption });
      else setNote('This phone cannot share the picture. Put the work on the website first, then you can share a link.');
    } catch (error) { if ((error as Error).name !== 'AbortError') setNote('Sharing did not work. Try again when you have a signal.'); }
  }

  if (mode === 'edit') return (
    <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); void one(save); }}>
      <Title className="pt-2">Change {work.title}</Title>
      <WorkForm draft={draft} set={(v) => setDraft((d) => ({ ...d, ...v }))} problems={problems} works={studio.works} status={false} />
      <div className="flex gap-3"><Btn type="submit" look="main" className="flex-1">Save</Btn><Btn look="quiet" onClick={() => setMode('look')}>Cancel</Btn></div>
    </form>
  );
  if (mode === 'photo') return (
    <div className="space-y-6">
      <Title className="pt-2">{work.image_url ? 'New photo' : 'Add a photo'}</Title>
      <PhotoPicker onChange={setPhoto} onBusy={setPreparing} />
      <div className="flex gap-3">
        {photo && <Btn look="main" className="flex-1" disabled={preparing} onClick={() => void savePhoto()}>{work.image_url ? 'Replace the old photo' : 'Save the photo'}</Btn>}
        <Btn look="quiet" onClick={() => { setPhoto(null); setMode('look'); }}>Cancel</Btn>
      </div>
    </div>
  );
  return (
    <div className="space-y-6">
      <BackButton to="works" label="Works" />
      <Refused jobs={jobs} about={work.id} />
      <Picture src={pictureOf(work)} alt={`Photo of ${work.title}`} eager className="mx-auto max-h-[56vh] min-h-24 w-auto max-w-full object-contain" />
      <div>
        <Title>{work.title}</Title>
        <p className="mt-2 text-[17px] text-stone">{[work.medium, work.dimensions, work.year].filter(Boolean).join(', ') || 'No size or medium yet'}</p>
        <p className="mt-3 text-[17px]">{work.price === null ? 'No price yet' : money(work.price, work.currency)}{work.price !== null && <span className="text-stone">{work.is_price_visible && onSite && work.status === 'Available' ? ', shown on the website' : ', only you see this'}</span>}</p>
        <p className="mt-1 text-[17px]">{onSite ? 'On the website' : 'Not on the website'}{work.location && <span className="text-stone">, now in {work.location}</span>}</p>
        {waiting && <p role="status" className="mt-2 text-[15px] text-stone">Your last change is waiting for a signal.</p>}
      </div>
      {mode === 'sale' ? <Sale work={work} onDone={() => setMode('look')} /> : <StatusPicker value={work.status} onChange={(status) => { if (status === 'Sold') setMode('sale'); else void update({ status }); }} />}
      {note && <Notice>{note}</Notice>}
      <div className="flex flex-wrap gap-3">
        <Btn onClick={() => void share()}><Share2 className="h-5 w-5" aria-hidden />Share</Btn>
        <Btn onClick={() => { setDraft(draftOf(work)); setBegan(draftOf(work)); setProblems({}); setMode('edit'); window.scrollTo(0, 0); }}>Change details</Btn>
        <Btn onClick={() => { setMode('photo'); window.scrollTo(0, 0); }}>{work.image_url ? 'New photo' : 'Add a photo'}</Btn>
        <a href={`/studio/archive/${work.id}`} className={button('quiet')}>Open in the studio</a>
      </div>
    </div>
  );
}
