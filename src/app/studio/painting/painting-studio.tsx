'use client';

import { useRef, useState, useSyncExternalStore } from 'react';
import type { Desk } from '@/components/painting/desk';
import { Diary, PaintingRow, StartPainting } from '@/components/painting/diary';
import { nextText, Times } from '@/components/painting/times';
import { Btn } from '@/components/phone/ui';
import { celebrate, StudioHelper } from '@/components/studio/studio-helper';
import { localDay } from '@/lib/app/format';
import { praise } from '@/lib/app/helper';
import { applyPainting, type Job } from '@/lib/app/jobs';
import { isCurrent, progress } from '@/lib/app/painting';
import type { Answer, PaintingDesk } from '@/lib/app/types';
import { sendChange } from '../enquiries/reply-box';

async function sendPhoto(job: Extract<Job, { kind: 'day' }> | Omit<Extract<Job, { kind: 'day' }>, 'key' | 'at' | 'error'>): Promise<Answer> {
  const form = new FormData();
  form.set('id', job.id); form.set('photoId', job.photoId); form.set('taken_on', job.taken_on);
  form.set('picture', new File([job.photo], 'photo.jpg', { type: 'image/jpeg' }));
  try { return (await (await fetch('/api/app/days', { method: 'POST', body: form })).json()) as Answer; } catch { return { ok: false, error: 'The studio could not be reached. Try again in a moment.' }; }
}

const never = () => () => {};
/** The same diary as in the phone app, on a large screen. Which day it is, only this computer knows, so the server leaves a gap. */
export function PaintingStudio(props: { initial: PaintingDesk }) {
  const here = useSyncExternalStore(never, () => true, () => false);
  return here ? <Studio {...props} /> : <div aria-busy className="min-h-[80vh]" />;
}

function Studio({ initial }: { initial: PaintingDesk }) {
  const [state, setState] = useState(initial);
  const now = useRef(initial); // the same, for the queue below
  const [open, setOpen] = useState(() => initial.paintings.find(isCurrent)?.id ?? null);
  // Changes go one after the other, so that the last press is also the last one to arrive.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const desk: Desk = {
    ...state,
    photo: (painting, photo) => `/api/app/days/${painting}/${photo}`,
    addWork: () => '/studio/archive/new',
    send: (job) => {
      if (job.kind === 'work') return Promise.reject(new Error('Not here.'));
      const sent = queue.current.then(async () => {
        const result = job.kind === 'day' ? await sendPhoto(job) : await sendChange(job.change);
        if (!result.ok) throw new Error(result.error ?? 'That was not saved.');
        const after = applyPainting(now.current, job);
        now.current = after;
        setState(after);
        celebrate(praise({ ...job, key: '', at: new Date().toISOString() } as Job, { works: [], enquiries: [], reminders: [], paintings: after.paintings }));
      });
      queue.current = sent.catch(() => undefined);
      return sent;
    },
  };
  const today = localDay();
  const current = state.paintings.filter(isCurrent);
  const finished = state.paintings.filter((p) => !isCurrent(p));
  const shown = state.paintings.find((p) => p.id === open) ?? null;
  const list = (paintings: typeof current) => <ul className="space-y-1">{paintings.map((p) => <li key={p.id}><button type="button" aria-pressed={p.id === open} onClick={() => setOpen(p.id)} className={`w-full rounded-xl p-2 text-left ${p.id === open ? 'bg-[#F6F4F1]' : 'hover:bg-slate-50'}`}><PaintingRow painting={p} desk={desk} text={progress(p, today)} /></button></li>)}</ul>;
  const waiting = current.find((p) => !p.photos.some((x) => x.taken_on === today));
  const next = nextText(state.times);
  const line = !current.length ? 'Nothing is on the easel. What shall it be?' : waiting ? `${waiting.title}: ${progress(waiting, today).replace(/^D/, 'd')}. No photo from today yet.` : `Today’s photo is in.${next ? ` Next painting time: ${next.replace(/^T(?=oday|omorrow)/, 't')}.` : ''}`;

  return (
    <div className="space-y-6">
      <StudioHelper line={line} notes={state.notes} />
      <div className="grid grid-cols-1 gap-6 font-sans text-ink xl:grid-cols-3">
        <section aria-label={shown?.title ?? 'Painting diary'} className="studio-card p-6 xl:col-span-2">
          {shown ? <><h2 className="font-hand text-[34px] font-bold leading-none">{shown.title}</h2><p className="mb-6 mt-2 text-[17px] text-stone">{progress(shown, today)}</p><Diary key={shown.id} painting={shown} desk={desk} wide onGone={() => setOpen(null)} /></>
            : <div className="space-y-5 py-6"><h2 className="font-hand text-[34px] font-bold leading-none">One photo a day</h2><p className="max-w-prose text-[17px] leading-snug text-stone">Give your painting a name and add a photo every day, here or with the app on your phone. In 30 days you can watch it grow. Only you can see these photos.</p>{!current.length && <StartPainting desk={desk} first onStart={setOpen} />}</div>}
        </section>
        <div className="space-y-6">
          {(current.length > 0 || finished.length > 0) && (
            <section aria-labelledby="easel" className="studio-card space-y-3 p-6">
              <h2 id="easel" className="font-studio text-lg font-semibold">On the easel</h2>
              {list(current)}
              <StartPainting desk={desk} first={!current.length} onStart={setOpen} />
              {finished.length > 0 && <><h3 className="pt-3 font-studio text-lg font-semibold">Finished</h3>{list(finished)}</>}
            </section>
          )}
          <section aria-labelledby="time" className="studio-card space-y-4 p-6"><h2 id="time" className="font-studio text-lg font-semibold">Painting time</h2><Times desk={desk} notifications={null} /></section>
        </div>
      </div>
    </div>
  );
}

/** The words the character passes on, and the answers to its questions. */
export function NotesEditor({ initial }: { initial: PaintingDesk['notes'] }) {
  const [notes, setNotes] = useState(initial);
  const [text, setText] = useState('');
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFailed(null);
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    let left = lines;
    for (const line of lines) {
      const id = crypto.randomUUID();
      const result = await sendChange({ type: 'note', id, text: line });
      if (!result.ok) { setFailed(result.error ?? 'That was not saved.'); break; }
      setNotes((n) => [...n, { id, text: line, answer: null }]);
      left = left.slice(1);
    }
    setText(left.join('\n'));
    setBusy(false);
  }
  async function remove(id: string) {
    const result = await sendChange({ type: 'note-remove', id });
    if (result.ok) setNotes((n) => n.filter((x) => x.id !== id)); else setFailed(result.error ?? 'That was not saved.');
  }
  return (
    <div className="grid grid-cols-1 gap-6 font-sans text-ink xl:grid-cols-2">
      <form onSubmit={add} className="studio-card space-y-4 p-6">
        <label htmlFor="notes" className="block font-studio text-lg font-semibold">New notes</label>
        <p id="notes-help" className="text-[16px] leading-snug text-stone">Write one on each line. A line that ends with a question mark can be answered.</p>
        <textarea id="notes" aria-describedby="notes-help" value={text} onChange={(e) => setText(e.target.value)} rows={8} className="block w-full rounded-lg border border-[#8E8982] bg-white px-3.5 py-2.5 text-[17px] leading-relaxed focus:border-ink focus:outline focus:outline-2 focus:outline-ink" />
        {failed && <p role="alert" className="text-[16px] text-signal">{failed}</p>}
        <Btn type="submit" look="main" disabled={busy || !text.trim()}>Add them</Btn>
      </form>
      <section aria-labelledby="kept" className="studio-card p-6">
        <h2 id="kept" className="font-studio text-lg font-semibold">{notes.length === 1 ? 'One note' : `${notes.length} notes`}</h2>
        {notes.length === 0 ? <p className="mt-2 text-[16px] text-stone">Nothing yet. The helper then only says well done.</p> : (
          <ul className="mt-2 divide-y divide-slate-100">{notes.map((n) => (
            <li key={n.id} className="flex items-start justify-between gap-4 py-3"><div className="min-w-0"><p className="font-hand text-[23px] font-bold leading-tight">{n.text}</p>{n.answer && <p className="mt-1 whitespace-pre-line border-l-2 border-[#D6009A] pl-3 text-[17px] leading-snug">{n.answer}</p>}</div><Btn look="quiet" className="shrink-0 px-0 text-[15px] text-stone" aria-label={`Remove: ${n.text}`} onClick={() => void remove(n.id)}>Remove</Btn></li>
          ))}</ul>
        )}
      </section>
    </div>
  );
}
