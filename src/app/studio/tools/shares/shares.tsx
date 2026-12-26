'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Field, PILL, Select } from '@/components/studio/field';
import { LinkReveal } from '@/components/studio/link-reveal';
import { useAct } from '@/components/studio/use-act';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { MAX_FILES, MAX_FILE_BYTES, SHARE_BUCKET, sharePath } from '@/lib/shares/files';
import { submitted } from '@/lib/studio/submit';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import { formatBytes } from '@/lib/tools/format';
import { addShareFilesAction, createShareAction, deleteShareAction, renewShareAction, withdrawShareAction } from './actions';

export function NewShare({ artworks, contacts }: { artworks: { id: string; title: string }[]; contacts: { id: string; name: string }[] }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [step, setStep] = useState('');
  const [made, setMade] = useState<{ link: string; note?: string } | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  if (made) return <LinkReveal {...made} onDone={() => { setMade(null); setFiles([]); }} />;

  const choose = (list: FileList | null) => {
    const all = [...(list ?? [])];
    const large = all.filter((f) => f.size > MAX_FILE_BYTES);
    if (large.length) toast.error(`Too large (at most ${formatBytes(MAX_FILE_BYTES)} each): ${large.map((f) => f.name).join(', ')}`);
    if (all.length - large.length > MAX_FILES) toast.error(`At most ${MAX_FILES} files in one link. The first ${MAX_FILES} are used.`);
    setFiles(all.filter((f) => f.size <= MAX_FILE_BYTES).slice(0, MAX_FILES));
  };

  const send = (data: FormData) => start(async () => {
    data.delete('chosen'); // the files go straight to the private storage, not through this form
    data.set('files', String(files.length));
    setStep('Making the link…');
    const share = await createShareAction(data).catch(() => null);
    if (!share?.id || !share.link) { setStep(''); return void toast.error(share?.error ?? 'No answer from the studio. Check the connection and try again.'); }
    // From here on the link exists and is shown whatever happens to the files.
    const lost: string[] = [];
    const sent: { path: string; name: string; size: number }[] = [];
    const storage = createClient().storage.from(SHARE_BUCKET);
    for (const [i, file] of files.entries()) {
      setStep(`Sending ${i + 1} of ${files.length}: ${file.name}`);
      const path = sharePath(share.id, i, file.name);
      const { error } = await storage.upload(path, file, { contentType: file.type || undefined }).catch((e: Error) => ({ error: e }));
      if (error) lost.push(`${file.name} (${error.message})`); else sent.push({ path, name: file.name, size: file.size });
    }
    const listed = sent.length ? await addShareFilesAction(share.id, sent).catch(() => ({ success: false, error: 'No answer from the studio.' })) : { success: true };
    if (!listed.success) lost.push(listed.error ?? 'Some files could not be added.');
    setStep('');
    setMade({ link: share.link, note: lost.length ? `These are missing: ${lost.join('; ')}. Delete the link and make a new one.` : undefined });
    router.refresh();
  });

  return (
    <form method="post" onSubmit={submitted(send)} className="grid gap-4 sm:grid-cols-2">
      <Field id="fs-title" label="Title" wide><Input id="fs-title" name="title" maxLength={200} placeholder="Press pictures, spring show" required /></Field>
      <Field id="fs-files" label="Files" hint={files.length ? `${files.length} chosen, ${formatBytes(files.reduce((n, f) => n + f.size, 0))}` : `Up to ${MAX_FILES} files, ${formatBytes(MAX_FILE_BYTES)} each.`} wide>
        <input id="fs-files" name="chosen" type="file" multiple onChange={(e) => choose(e.target.files)} className="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-sm file:font-medium" />
      </Field>
      {artworks.length > 0 && (
        <details className="rounded-md border border-slate-200 p-3 sm:col-span-2">
          <summary className="cursor-pointer text-sm font-medium">Add pictures from the archive</summary>
          <ul className="mt-3 max-h-56 space-y-1 overflow-y-auto text-sm">
            {artworks.map((a) => <li key={a.id}><label className="flex items-center gap-2 py-0.5"><input type="checkbox" name="artwork_ids" value={a.id} className="h-4 w-4" />{a.title}</label></li>)}
          </ul>
        </details>
      )}
      <Field id="fs-message" label="Message (optional)" wide><Textarea id="fs-message" name="message" rows={3} maxLength={4000} /></Field>
      <Field id="fs-until" label="Available until (optional)"><Input id="fs-until" name="until" type="date" /></Field>
      <Field id="fs-pass" label="Passcode (optional)"><Input id="fs-pass" name="passcode" autoComplete="off" minLength={6} maxLength={200} /></Field>
      <Field id="fs-contact" label="For a collector (optional)" wide>
        <Select id="fs-contact" name="contact_id" defaultValue=""><option value="">Nobody in particular</option>{contacts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
      </Field>
      <div className="space-y-2 sm:col-span-2">
        <Button type="submit" disabled={busy} className="bg-slate-900 text-white">{busy ? 'Working…' : 'Make the link'}</Button>
        <p role="status" className="text-sm text-slate-600">{step}</p>
      </div>
    </form>
  );
}

export function ShareActions({ id, title, open }: { id: string; title: string; open: boolean }) {
  const { act, busy } = useAct();
  const [link, setLink] = useState<string | null>(null);
  if (link) return <LinkReveal link={link} onDone={() => setLink(null)} />;
  return (
    <>
      <button type="button" disabled={busy} className={PILL} onClick={() => (!open || confirm('Make a new link? The one you sent stops working.')) && act(() => renewShareAction(id), 'New link made', (r) => setLink(r.link ?? null))}>New link</button>
      {open && <button type="button" disabled={busy} className={PILL} onClick={() => act(() => withdrawShareAction(id), 'Link withdrawn')}>Withdraw</button>}
      <button type="button" disabled={busy} className={cn(PILL, 'text-red-700')} onClick={() => confirm(`Delete “${title}” and its files? This cannot be undone.`) && act(() => deleteShareAction(id), 'Deleted')}>Delete</button>
    </>
  );
}
