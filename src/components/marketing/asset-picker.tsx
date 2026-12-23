'use client';

import { useRef, useState } from 'react';
import { ImagePlus, Loader2, Sparkles, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { aiImage, uploadAsset } from '@/app/actions/marketing-admin';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useResources } from './resources';
import { Btn, TextField, useAct } from './ui';

/** Large photos are made smaller in the browser first: emails load faster and mailboxes do not clip them. */
async function shrink(file: File): Promise<{ file: Blob; width: number; height: number }> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return { file, width: 0, height: 0 };
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const size = { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) };
  if (scale === 1 && file.size < 900_000) return { file, ...size };
  const canvas = Object.assign(document.createElement('canvas'), size);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, size.width, size.height);
  const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.86));
  return blob && blob.size < file.size ? { file: blob, ...size } : { file, width: bitmap.width, height: bitmap.height };
}

export async function uploadFile(original: File, folder = ''): Promise<{ id: string; url: string } | null> {
  try {
    const { file, width, height } = await shrink(original);
    const data = new FormData();
    data.set('file', new File([file], original.name, { type: file.type }));
    if (width) { data.set('width', String(width)); data.set('height', String(height)); }
    data.set('folder', folder);
    const result = await uploadAsset(data);
    if (!result.ok) { toast.error(result.error); return null; }
    return result.data;
  } catch { toast.error(`${original.name} could not be read as a picture.`); return null; }
}

export function UploadButton({ onDone, folder, multiple, children = 'Upload' }: { onDone: (url: string) => void; folder?: string; multiple?: boolean; children?: React.ReactNode }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Btn variant="secondary" busy={busy} onClick={() => input.current?.click()}>{!busy && <Upload className="h-4 w-4" aria-hidden />}{children}</Btn>
      <input ref={input} type="file" multiple={multiple} accept="image/png,image/jpeg,image/gif,image/webp,application/pdf" aria-label="Choose a file" className="sr-only" tabIndex={-1} onChange={async (e) => {
        const files = [...(e.target.files ?? [])];
        e.target.value = '';
        setBusy(true);
        for (const file of files) { const saved = await uploadFile(file, folder); if (saved) onDone(saved.url); }
        setBusy(false);
      }} />
    </>
  );
}

export function AssetPicker({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (picture: { url: string; alt: string }) => void }) {
  const { assets, products, aiImages } = useResources();
  const [query, setQuery] = useState('');
  const [prompt, setPrompt] = useState('');
  const { busy, run } = useAct();
  const pick = (url: string, alt = '') => { onPick({ url, alt }); onClose(); };
  const q = query.toLowerCase();
  const pictures = [...assets.filter((a) => a.mime.startsWith('image/')).map((a) => ({ key: a.id, url: a.url, name: a.name, alt: a.alt ?? '' })), ...products.filter((p) => p.image_url).map((p) => ({ key: p.id, url: p.image_url!, name: p.title, alt: p.title }))].filter((x) => x.name.toLowerCase().includes(q));
  return (
    <Dialog open={open} onOpenChange={(on) => !on && onClose()}>
      <DialogContent className="max-h-[88vh] max-w-3xl overflow-y-auto bg-white">
        <DialogHeader><DialogTitle>Choose a picture</DialogTitle><DialogDescription>From your library, your products, or a new upload.</DialogDescription></DialogHeader>
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[12rem] flex-1"><TextField label="Search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name" /></div>
          <UploadButton onDone={(url) => pick(url)} />
        </div>
        {aiImages && (
          <form className="flex items-end gap-3" onSubmit={(e) => { e.preventDefault(); run(() => aiImage(prompt), { then: (url) => pick(url, prompt.slice(0, 120)) }); }}>
            <div className="flex-1"><TextField label="Or describe a picture to make" value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="A quiet harbour at dawn, soft light" /></div>
            <Btn type="submit" variant="secondary" busy={busy}>{!busy && <Sparkles className="h-4 w-4" aria-hidden />} Make</Btn>
          </form>
        )}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {pictures.map((x) => (
            <button key={x.key} type="button" onClick={() => pick(x.url, x.alt)} className="group overflow-hidden rounded-xl border border-slate-200 text-left hover:border-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-slate-900">
              {/* eslint-disable-next-line @next/next/no-img-element -- library pictures come from any connected shop */}
              <img src={x.url} alt="" loading="lazy" className="aspect-square w-full bg-slate-50 object-contain" />
              <span className="block truncate px-2.5 py-2 text-xs text-slate-700">{x.name}</span>
            </button>
          ))}
        </div>
        {!pictures.length && <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">{query ? 'Nothing has that name.' : 'Your library is empty. Upload the first picture.'}</p>}
      </DialogContent>
    </Dialog>
  );
}

export function PictureField({ label, value, onChange }: { label: string; value: string; onChange: (url: string, alt?: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <p className="mb-1.5 text-[13px] font-semibold text-slate-700">{label}</p>
      <button type="button" onClick={() => setOpen(true)} className="flex w-full items-center gap-3 rounded-xl border border-slate-300 bg-white p-2 text-left text-sm hover:border-slate-900">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {value ? <img src={value} alt="" className="h-12 w-12 rounded-lg bg-slate-50 object-contain" /> : <span className="grid h-12 w-12 place-items-center rounded-lg bg-slate-100"><ImagePlus className="h-5 w-5 text-slate-500" aria-hidden /></span>}
        <span className="font-medium text-slate-700">{value ? 'Change picture' : 'Choose a picture'}</span>
      </button>
      <div className="mt-2"><TextField hideLabel label={`${label}: address`} value={value} placeholder="or paste an https:// address" onChange={(e) => onChange(e.target.value)} /></div>
      <AssetPicker open={open} onClose={() => setOpen(false)} onPick={(x) => onChange(x.url, x.alt)} />
    </div>
  );
}
export const Spinner = () => <Loader2 className="h-4 w-4 animate-spin" aria-label="Loading" />;
