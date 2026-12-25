'use client';

import { ArrowLeft, ArrowRight, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { submitted } from '@/lib/studio/submit';
import { moveId } from '@/lib/website/links';
import { saveExhibitionAction } from './actions';

export interface ArtworkOption { id: string; title: string; image_url: string | null; year: number | null }
export interface ExhibitionValues {
  id?: string;
  title?: string | null;
  venue?: string | null;
  location?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  description?: string | null;
  cover_image_url?: string | null;
  external_url?: string | null;
  is_published?: boolean | null;
  updated_at?: string | null;
  artwork_ids?: string[];
}

export function ExhibitionForm({ initial, artworks, canPublish }: { initial?: ExhibitionValues; artworks: ArtworkOption[]; canPublish: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<string[]>(initial?.artwork_ids ?? []);
  const [filter, setFilter] = useState('');
  const shown = useMemo(() => artworks.filter((a) => !selected.includes(a.id) && a.title.toLowerCase().includes(filter.trim().toLowerCase())), [artworks, filter, selected]);
  const byId = useMemo(() => new Map(artworks.map((a) => [a.id, a])), [artworks]);
  const [stale, setStale] = useState(false);
  const [cover, setCover] = useState(initial?.cover_image_url ?? '');

  return (
    <form
      method="post"
      onSubmit={submitted((formData) =>
        startTransition(async () => {
          const result = await saveExhibitionAction(initial?.id ?? null, formData);
          if (!result.success) { setStale(Boolean(result.stale)); return void toast.error(result.error ?? 'Could not save'); }
          toast.success('Exhibition saved');
          if (!initial?.id && result.id) router.push(`/studio/exhibitions/${result.id}`);
          else router.refresh();
        })
      )}
      className="space-y-6"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="ex-title">Title</Label><Input id="ex-title" name="title" defaultValue={initial?.title ?? ''} required /></div>
        <div className="space-y-1.5"><Label htmlFor="ex-venue">Venue</Label><Input id="ex-venue" name="venue" defaultValue={initial?.venue ?? ''} /></div>
        <div className="space-y-1.5"><Label htmlFor="ex-location">City / country</Label><Input id="ex-location" name="location" defaultValue={initial?.location ?? ''} /></div>
        <div className="space-y-1.5"><Label htmlFor="ex-start">Opens</Label><Input id="ex-start" name="start_date" type="date" defaultValue={initial?.start_date ?? ''} /></div>
        <div className="space-y-1.5"><Label htmlFor="ex-end">Closes</Label><Input id="ex-end" name="end_date" type="date" defaultValue={initial?.end_date ?? ''} /></div>
        <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="ex-desc">Description</Label><Textarea id="ex-desc" name="description" rows={5} defaultValue={initial?.description ?? ''} /></div>
        <div className="space-y-1.5"><Label htmlFor="ex-url">Venue website</Label><Input id="ex-url" name="external_url" type="url" defaultValue={initial?.external_url ?? ''} placeholder="https://" /></div>
        <input type="hidden" name="cover_image_url" value={cover} />
        <input type="hidden" name="seen" value={initial?.updated_at ?? ''} />
      </div>

      <section className="space-y-3" aria-labelledby="ex-works">
        <h2 id="ex-works" className="text-sm font-semibold text-slate-800">Works in this exhibition ({selected.length})</h2>
        {selected.length > 0 && (
          <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {selected.map((id, i) => {
              const work = byId.get(id);
              if (!work) return null;
              const step = 'flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-700 hover:bg-slate-200 disabled:opacity-40';
              return (
                <li key={id} className="rounded-xl border border-slate-200 bg-white p-2">
                  <input type="hidden" name="artwork_ids" value={id} />
                  <div className="aspect-square overflow-hidden rounded-lg bg-slate-100">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {work.image_url && <img src={work.image_url} alt="" className="h-full w-full object-cover" />}
                  </div>
                  <p className="mt-1.5 truncate text-xs font-medium">{i + 1}. {work.title}</p>
                  <div className="mt-1.5 flex gap-1">
                    <button type="button" className={step} disabled={i === 0} onClick={() => setSelected(moveId(selected, id, 'up'))} aria-label={`Move ${work.title} earlier`}><ArrowLeft className="h-3.5 w-3.5" aria-hidden /></button>
                    <button type="button" className={step} disabled={i === selected.length - 1} onClick={() => setSelected(moveId(selected, id, 'down'))} aria-label={`Move ${work.title} later`}><ArrowRight className="h-3.5 w-3.5" aria-hidden /></button>
                    <button type="button" className={`${step} ml-auto`} onClick={() => { setSelected(selected.filter((x) => x !== id)); if (cover === work.image_url) setCover(''); }} aria-label={`Take ${work.title} out`}><X className="h-3.5 w-3.5" aria-hidden /></button>
                  </div>
                  {work.image_url && (
                    <button type="button" onClick={() => setCover(cover === work.image_url ? '' : work.image_url!)} aria-pressed={cover === work.image_url} className={`mt-1.5 text-[11px] font-semibold ${cover === work.image_url ? 'text-orange-700' : 'text-slate-500 hover:text-slate-800'}`}>{cover === work.image_url ? 'Cover image' : 'Use as cover'}</button>
                  )}
                </li>
              );
            })}
          </ol>
        )}
        <div className="rounded-xl bg-slate-50 p-3">
          <Input value={filter} onChange={(e) => setFilter(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} placeholder="Find a work to add" aria-label="Find a work to add" className="bg-white" />
          <ul className="mt-3 grid max-h-72 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-5 lg:grid-cols-8">
            {shown.map((work) => (
              <li key={work.id}>
                <button type="button" onClick={() => setSelected([...selected, work.id])} className="block w-full rounded-lg p-1 text-left hover:bg-white" aria-label={`Add ${work.title}`}>
                  <span className="block aspect-square overflow-hidden rounded-md bg-slate-200">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {work.image_url && <img src={work.image_url} alt="" loading="lazy" className="h-full w-full object-cover" />}
                  </span>
                  <span className="mt-1 block truncate text-[11px]">{work.title}</span>
                </button>
              </li>
            ))}
          </ul>
          {!shown.length && <p className="mt-3 text-sm text-slate-500">{artworks.length ? 'No other work with this name.' : 'Add works to the archive first.'}</p>}
        </div>
      </section>

      <label className="flex items-start gap-2 text-sm text-slate-700">
        <input type="checkbox" name="is_published" defaultChecked={Boolean(initial?.is_published)} disabled={!canPublish} className="mt-0.5 h-4 w-4" />
        <span>Publish on the website{!canPublish && ' (available after the database update)'}. Only published exhibitions and their public artworks are shown.</span>
      </label>
      {stale && (
        <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">
          This exhibition was changed in another window. Copy anything you still need from here, then <button type="button" onClick={() => location.reload()} className="font-semibold underline">load the newest version</button>.
        </p>
      )}
      <Button type="submit" disabled={pending} className="bg-slate-900 text-white">{pending ? 'Saving…' : 'Save exhibition'}</Button>
    </form>
  );
}
