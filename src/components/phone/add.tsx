'use client';

import { useEffect, useState } from 'react';
import { change, recall, remember } from '@/lib/app/store';
import type { Snapshot } from '@/lib/app/types';
import { go } from './nav';
import { PhotoPicker } from './photo';
import { Btn, button, Notice, Title } from './ui';
import { emptyDraft, readDraft, WorkForm, type Draft } from './work-fields';

type Habits = Pick<Draft, 'medium' | 'location' | 'currency'>;

export function Add({ studio, from }: { studio: Snapshot; /** A finished painting of the diary. */ from: string }) {
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [without, setWithout] = useState(false);
  const [draft, setDraft] = useState(() => ({ ...emptyDraft(), title: studio.paintings.find((p) => p.id === from)?.title ?? '' }));
  const [problems, setProblems] = useState<Partial<Record<keyof Draft, string>>>({});
  const [failed, setFailed] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [round, setRound] = useState(0);
  const [saved, setSaved] = useState<{ id: string; title: string } | null>(null);

  // What was used last time is already filled in: the next painting is often made the same way.
  useEffect(() => { recall<Habits>('habits').then((h) => { if (h) setDraft((d) => ({ ...d, ...h })); }).catch(() => undefined); }, [round]);

  async function save() {
    if (saving || preparing) return;
    const read = readDraft(draft);
    if ('problems' in read) { setProblems(read.problems); setFailed('Something still needs a correction, see above.'); return; }
    setProblems({});
    setFailed(null);
    setSaving(true);
    const id = crypto.randomUUID();
    try {
      await change({ kind: 'work', id, fields: read.fields, photoId: photo ? crypto.randomUUID() : null, photo: photo ? await photo.arrayBuffer() : null });
      // Nice to have. The work is stored, so this must not look like a failure.
      void remember('habits', { medium: draft.medium, location: draft.location, currency: draft.currency } satisfies Habits).catch(() => undefined);
      setSaved({ id, title: read.fields.title });
      window.scrollTo(0, 0);
    } catch { setFailed('Your phone could not store this. Free up some space and press Save again.'); }
    setSaving(false);
  }

  if (saved) return (
    <div className="space-y-6 pt-2">
      <Title>{saved.title} is saved</Title>
      <p className="text-[17px] leading-snug text-stone">It goes to your studio as soon as your phone has a signal. You do not have to wait for it.</p>
      <div className="flex flex-col gap-3">
        <Btn look="main" onClick={() => { setPhoto(null); setWithout(false); setSaved(null); setDraft(emptyDraft()); setRound(round + 1); }}>Add another work</Btn>
        <a href={`#work/${saved.id}`} className={button('plain')}>Look at this one</a>
      </div>
    </div>
  );
  const open = photo || without;
  return (
    <form className="space-y-7 pt-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <Title>Add a work</Title>
      <PhotoPicker key={round} onChange={setPhoto} onBusy={setPreparing} />
      {!open && <Btn look="quiet" onClick={() => setWithout(true)}>Add it without a photo</Btn>}
      {open && (
        <>
          <WorkForm draft={draft} set={(v) => setDraft((d) => ({ ...d, ...v }))} problems={problems} works={studio.works} />
          {failed && <Notice tone="problem">{failed}</Notice>}
          <div className="flex gap-3"><Btn type="submit" look="main" disabled={saving || preparing} className="flex-1">Save</Btn><Btn look="quiet" onClick={() => go('today')}>Cancel</Btn></div>
        </>
      )}
    </form>
  );
}
