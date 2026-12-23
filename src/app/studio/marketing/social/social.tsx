'use client';

import Link from 'next/link';
import { useState } from 'react';
import { CalendarClock, ChevronLeft, ChevronRight, Pencil, Plus, Send, Sparkles, Trash2 } from 'lucide-react';
import { deleteRow, saveRow } from '@/app/actions/marketing';
import { aiPost, publishNow } from '@/app/actions/marketing-admin';
import { PictureField } from '@/components/marketing/asset-picker';
import { Picture } from '@/components/marketing/picture';
import { useResources } from '@/components/marketing/resources';
import { buttonClass, when } from '@/components/marketing/style';
import { AreaField, Btn, ConfirmBtn, IconBtn, Panel, Segmented, Status, TextField, useAct } from '@/components/marketing/ui';
import { fromLocal, toLocal } from '@/lib/marketing/zones';
import { cn } from '@/lib/utils';

export interface Post { id: string; body: string; media_url: string | null; link_url: string | null; networks: string[]; status: string; schedule_at: string | null; results: Record<string, { id?: string; error?: string }>; created_at: string }
const NETWORKS = [{ id: 'facebook', name: 'Facebook', limit: 5000 }, { id: 'instagram', name: 'Instagram', limit: 2200 }, { id: 'linkedin', name: 'LinkedIn', limit: 3000 }];
const nameOf = (id: string) => NETWORKS.find((n) => n.id === id)?.name ?? id;
const BLANK = { id: null as string | null, body: '', media_url: '', link_url: '', networks: [] as string[], at: '' };
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function Social({ posts, ready, month }: { posts: Post[]; ready: string[]; month: string }) {
  const { canEdit, timezone, connected } = useResources();
  const [view, setView] = useState<'calendar' | 'list'>('calendar');
  const [edit, setEdit] = useState<typeof BLANK | null>(null);
  const [about, setAbout] = useState('');
  const { busy, run } = useAct();
  const localDay = (iso: string) => toLocal(iso, timezone).slice(0, 10);
  const [y, m] = month.split('-').map(Number);
  const shift = (by: number) => new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
  const start = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const cells = Array.from({ length: Math.ceil((start + new Date(Date.UTC(y, m, 0)).getUTCDate()) / 7) * 7 }, (_, i) => new Date(Date.UTC(y, m - 1, 1 - start + i)).toISOString().slice(0, 10));
  const open = (p: Post) => setEdit({ id: p.id, body: p.body, media_url: p.media_url ?? '', link_url: p.link_url ?? '', networks: p.networks, at: p.schedule_at ? toLocal(p.schedule_at, timezone) : '' });
  const changeable = (p: Post) => canEdit && ['draft', 'scheduled', 'failed', 'partial'].includes(p.status);

  if (edit) {
    const limit = Math.min(...NETWORKS.filter((n) => edit.networks.includes(n.id)).map((n) => n.limit), 5000);
    const problem = !edit.networks.length ? 'Choose at least one network.' : !edit.body.trim() && !edit.media_url ? 'Write something or add a picture.' : edit.networks.includes('instagram') && !edit.media_url ? 'Instagram needs a picture.' : edit.body.length > limit ? `This is too long. The limit is ${limit.toLocaleString('en-GB')} characters.` : '';
    const values = (status: 'draft' | 'scheduled') => ({ body: edit.body, media_url: edit.media_url || null, link_url: edit.link_url || null, networks: edit.networks, status, schedule_at: edit.at ? fromLocal(edit.at, timezone) : null });
    const missing = edit.networks.filter((n) => !ready.includes(n));
    return (
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Panel title={edit.id ? 'Change post' : 'New post'} actions={<Btn small variant="ghost" onClick={() => setEdit(null)}>Close</Btn>}>
          <div className="space-y-5">
            <fieldset><legend className="mb-2 text-sm font-medium text-slate-800">Where</legend><div className="flex flex-wrap gap-2">{NETWORKS.map((n) => { const on = edit.networks.includes(n.id); return <button key={n.id} type="button" aria-pressed={on} onClick={() => setEdit({ ...edit, networks: on ? edit.networks.filter((x) => x !== n.id) : [...edit.networks, n.id] })} className={cn('h-10 rounded-xl border px-4 text-sm font-semibold', on ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-700 hover:border-slate-900')}>{n.name}{!ready.includes(n.id) && <span className="font-normal opacity-80"> (not connected)</span>}</button>; })}</div></fieldset>
            <AreaField label="Text" value={edit.body} maxLength={5000} onChange={(e) => setEdit({ ...edit, body: e.target.value })} className="min-h-[150px]" hint={`${edit.body.length} of ${limit.toLocaleString('en-GB')} characters`} />
            {connected.includes('ai') && <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); run(() => aiPost(about), { then: (body) => setEdit({ ...edit, body }) }); }}><div className="flex-1"><TextField label="Or describe it and get a draft" required value={about} onChange={(e) => setAbout(e.target.value)} /></div><Btn type="submit" variant="secondary" busy={busy}><Sparkles className="h-4 w-4" aria-hidden /> Write</Btn></form>}
            <PictureField label="Picture" value={edit.media_url} onChange={(media_url) => setEdit({ ...edit, media_url })} />
            <TextField label="Link" type="url" placeholder="https://" value={edit.link_url} onChange={(e) => setEdit({ ...edit, link_url: e.target.value })} hint={edit.networks.includes('instagram') ? 'Instagram does not show links in posts.' : undefined} />
            <TextField label="Publish at" type="datetime-local" value={edit.at} onChange={(e) => setEdit({ ...edit, at: e.target.value })} hint={`${timezone.replace(/_/g, ' ')} time. Leave it empty to decide later.`} />
            <div className="flex flex-wrap items-center gap-2">
              <Btn busy={busy} disabled={Boolean(problem) || !edit.at} onClick={() => run(() => saveRow('social_posts', edit.id, values('scheduled')), { done: 'Planned.', then: () => setEdit(null) })}><CalendarClock className="h-4 w-4" aria-hidden /> Schedule</Btn>
              <ConfirmBtn busy={busy} disabled={Boolean(problem) || missing.length > 0} title="Publish now?" text={`It appears on ${edit.networks.map(nameOf).join(' and ')} right away.`} confirm="Publish" onConfirm={() => run(async () => { const saved = await saveRow('social_posts', edit.id, values('draft')); return saved.ok ? publishNow(saved.data.id) : saved; }, { done: (r) => ('status' in r && r.status === 'published' ? 'Published.' : 'Not everything went out. See the list for details.'), then: () => { setEdit(null); setView('list'); } })}><Send className="h-4 w-4" aria-hidden /> Publish now</ConfirmBtn>
              <Btn variant="ghost" busy={busy} onClick={() => run(() => saveRow('social_posts', edit.id, values('draft')), { done: 'Draft saved.', then: () => setEdit(null) })}>Save draft</Btn>
              {(problem || missing.length > 0) && <span className="text-sm text-amber-900">{problem || `Connect ${missing.map(nameOf).join(' and ')} to publish there.`}</span>}
            </div>
          </div>
        </Panel>
        <Panel title="Roughly how it looks"><div className="overflow-hidden rounded-xl border border-slate-200 bg-white"><p className="whitespace-pre-wrap break-words p-4 text-sm text-slate-900">{edit.body || 'Your text'}</p>{edit.media_url && <Picture src={edit.media_url} className="max-h-96 w-full" />}{edit.link_url && <p className="truncate border-t border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">{edit.link_url.replace(/^https?:\/\//, '')}</p>}</div></Panel>
      </div>
    );
  }
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented label="View" value={view} onChange={setView} options={[{ value: 'calendar', label: 'Calendar' }, { value: 'list', label: `List (${posts.length})` }]} />
        {view === 'calendar' && <div className="flex items-center gap-1"><Link aria-label="Month before" href={`?month=${shift(-1)}`} scroll={false} className={buttonClass('ghost', true)}><ChevronLeft className="h-4 w-4" aria-hidden /></Link><span className="w-36 text-center text-sm font-semibold">{new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</span><Link aria-label="Month after" href={`?month=${shift(1)}`} scroll={false} className={buttonClass('ghost', true)}><ChevronRight className="h-4 w-4" aria-hidden /></Link></div>}
        {canEdit && <Btn className="ml-auto" onClick={() => setEdit({ ...BLANK, networks: ready })}><Plus className="h-4 w-4" aria-hidden /> New post</Btn>}
      </div>
      {view === 'calendar' ? (
        <div className="studio-card relative overflow-x-auto"><div className="min-w-[760px]">
          <div className="grid grid-cols-7 border-b border-slate-200 text-xs font-semibold text-slate-600">{DAYS.map((d) => <div key={d} className="px-3 py-2">{d}</div>)}</div>
          <div className="grid grid-cols-7">{cells.map((c) => (
            <div key={c} className={cn('min-h-[112px] border-b border-r border-slate-100 p-1.5', !c.startsWith(month) && 'bg-slate-50')}>
              <div className="mb-1 flex items-center justify-between"><span className={cn('px-1 text-xs', c.startsWith(month) ? 'text-slate-700' : 'text-slate-500')}>{Number(c.slice(8))}</span>{canEdit && <button type="button" aria-label={`New post on ${c}`} onClick={() => setEdit({ ...BLANK, networks: ready, at: `${c}T10:00` })} className="grid h-6 w-6 place-items-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-900"><Plus className="h-3.5 w-3.5" aria-hidden /></button>}</div>
              {posts.filter((p) => p.schedule_at && localDay(p.schedule_at) === c).map((p) => <button key={p.id} type="button" disabled={!changeable(p)} onClick={() => open(p)} className={cn('mb-1 block w-full rounded-lg px-2 py-1 text-left text-xs', p.status === 'published' ? 'bg-emerald-100 text-emerald-950' : ['failed', 'partial'].includes(p.status) ? 'bg-red-100 text-red-950' : p.status === 'draft' ? 'bg-slate-100 text-slate-800' : 'bg-sky-100 text-sky-950')}><span className="block font-semibold">{toLocal(p.schedule_at!, timezone).slice(11, 16)}{['failed', 'partial'].includes(p.status) && ', not sent'}</span><span className="line-clamp-2">{p.body || 'Picture'}</span></button>)}
            </div>
          ))}</div>
        </div></div>
      ) : !posts.length ? <p className="studio-card p-8 text-center text-sm text-slate-600">No posts yet.</p> : (
        <ul className="studio-card divide-y divide-slate-100">{posts.map((p) => (
          <li key={p.id} className="flex flex-wrap items-start gap-4 p-4">
            <Picture src={p.media_url} className="h-14 w-14 shrink-0 rounded-lg" />
            <div className="min-w-0 flex-1 basis-60"><p className="line-clamp-2 text-sm text-slate-900">{p.body || 'Picture without text'}</p><p className="mt-1 text-xs text-slate-500">{p.networks.map(nameOf).join(', ') || 'No network chosen'}{p.schedule_at && ` · ${when(p.schedule_at, timezone)}`}</p>{Object.entries(p.results).filter(([, r]) => r.error).map(([n, r]) => <p key={n} className="mt-1 text-xs text-red-800">{nameOf(n)}: {r.error}</p>)}</div>
            <Status value={p.status} />
            {canEdit && <div className="flex">{changeable(p) && <IconBtn label="Change post" onClick={() => open(p)}><Pencil className="h-4 w-4" aria-hidden /></IconBtn>}<ConfirmBtn small variant="ghost" className="w-9 px-0" busy={busy} aria-label="Delete post" title="Delete this post here?" text={p.status === 'published' ? 'It stays on the networks. Remove it there as well if you want it gone.' : 'It will not be published.'} confirm="Delete" onConfirm={() => run(() => deleteRow('social_posts', p.id), { done: 'Deleted.' })}><Trash2 className="h-4 w-4" aria-hidden /></ConfirmBtn></div>}
          </li>
        ))}</ul>
      )}
    </div>
  );
}
