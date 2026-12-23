'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { FileText, ImagePlus, Lightbulb, Pencil, Plus, Trash2, Wand2 } from 'lucide-react';
import { deleteRow, saveRow } from '@/app/actions/marketing';
import { aiImage, aiPlan, aiRewrite } from '@/app/actions/marketing-admin';
import { UploadButton } from '@/components/marketing/asset-picker';
import { Picture } from '@/components/marketing/picture';
import { useResources, type Asset } from '@/components/marketing/resources';
import { buttonClass } from '@/components/marketing/style';
import { AreaField, Badge, Btn, CheckField, ConfirmBtn, CopyText, IconBtn, Panel, Segmented, SelectField, TextField, useAct } from '@/components/marketing/ui';
import { createBlock, emptyDesign } from '@/lib/marketing/design';

export interface Voice { id: string; name: string; description: string | null; tone: string | null; always: string | null; never: string | null; sample: string | null; is_default: boolean }

export function Content({ voices }: { voices: Voice[] }) {
  const [tab, setTab] = useState<'library' | 'voices' | 'assistant'>('library');
  return <div className="space-y-5"><Segmented label="Part" value={tab} onChange={setTab} options={[{ value: 'library', label: 'Library' }, { value: 'voices', label: 'Brand voices' }, { value: 'assistant', label: 'AI assistant' }]} />{tab === 'library' ? <Library /> : tab === 'voices' ? <Voices voices={voices} /> : <Assistant />}</div>;
}

function Library() {
  const { assets, canEdit, products } = useResources();
  const [q, setQ] = useState('');
  const [folder, setFolder] = useState('');
  const [target, setTarget] = useState('');
  const [open, setOpen] = useState<Asset | null>(null);
  const { busy, run } = useAct();
  const folders = [...new Set(assets.map((a) => a.folder).filter(Boolean))].sort();
  const shown = assets.filter((a) => (!folder || a.folder === folder) && `${a.name} ${a.alt ?? ''}`.toLowerCase().includes(q.toLowerCase()));
  const current = open && assets.find((a) => a.id === open.id) ? open : null;
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="space-y-4">
        <div className="flex flex-wrap items-end gap-3"><div className="w-56"><TextField hideLabel label="Search the library" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} /></div>{folders.length > 0 && <div className="w-44"><SelectField hideLabel label="Folder" value={folder} onChange={(e) => setFolder(e.target.value)} options={[{ value: '', label: 'All folders' }, ...folders]} /></div>}
          {canEdit && <><div className="ml-auto w-40"><TextField hideLabel label="Folder for new files" placeholder="Folder (optional)" value={target} maxLength={80} onChange={(e) => setTarget(e.target.value)} /></div><UploadButton multiple folder={target} onDone={() => undefined}>Upload files</UploadButton></>}</div>
        {!shown.length ? <p className="studio-card p-8 text-center text-sm text-slate-600">{assets.length ? 'Nothing matches.' : `Nothing uploaded yet.${products.length ? ' Pictures of your artworks and products are always at hand in the editors, without uploading them.' : ''}`}</p> : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">{shown.map((a) => <li key={a.id}><button type="button" onClick={() => setOpen(a)} aria-pressed={current?.id === a.id} className={`w-full overflow-hidden rounded-xl border-2 bg-white text-left ${current?.id === a.id ? 'border-sky-600' : 'border-transparent shadow-sm hover:border-slate-300'}`}>{a.mime === 'application/pdf' ? <span className="grid aspect-square place-items-center bg-slate-100"><FileText className="h-8 w-8 text-slate-500" aria-hidden /></span> : <Picture src={a.url} className="aspect-square w-full" />}<span className="block truncate px-2.5 py-2 text-xs font-medium text-slate-800">{a.name}</span></button></li>)}</ul>
        )}
      </div>
      <aside aria-label="Details">{current ? (
        <Panel title="Details"><form className="space-y-4" key={current.id} onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); run(() => saveRow('assets', current.id, { name: f.get('name'), folder: f.get('folder'), alt: f.get('alt') }), { done: 'Saved.' }); }}>
          {current.mime !== 'application/pdf' && <Picture src={current.url} className="max-h-48 w-full rounded-lg" />}
          <TextField label="Name" name="name" required defaultValue={current.name} disabled={!canEdit} /><TextField label="Folder" name="folder" defaultValue={current.folder} disabled={!canEdit} /><AreaField label="Description for people who cannot see it" name="alt" defaultValue={current.alt ?? ''} disabled={!canEdit} />
          <p className="text-xs text-slate-500">{current.width ? `${current.width} × ${current.height} pixels` : ''}</p><CopyText value={current.url} label="Copy address" />
          {canEdit && <div className="flex gap-2"><Btn type="submit" busy={busy}>Save</Btn><ConfirmBtn variant="ghost" busy={busy} title="Delete this file?" text="Emails and pages that show it will have a gap." confirm="Delete file" onConfirm={() => run(() => deleteRow('assets', current.id), { done: 'Deleted.', then: () => setOpen(null) })}>Delete</ConfirmBtn></div>}
        </form></Panel>
      ) : <Panel><p className="text-sm text-slate-500">Choose a file to see its details.</p></Panel>}</aside>
    </div>
  );
}

function Voices({ voices }: { voices: Voice[] }) {
  const { canEdit } = useResources();
  const [edit, setEdit] = useState<Omit<Voice, 'id'> & { id: string | null } | null>(null);
  const { busy, run } = useAct();
  if (edit) {
    const area = (key: 'description' | 'tone' | 'always' | 'never' | 'sample', label: string, placeholder: string, big = false) => <AreaField label={label} placeholder={placeholder} value={edit[key] ?? ''} onChange={(e) => setEdit({ ...edit, [key]: e.target.value })} className={big ? 'min-h-[140px]' : undefined} />;
    return <Panel title={edit.id ? edit.name : 'New voice'}><form className="max-w-2xl space-y-4" onSubmit={(e) => { e.preventDefault(); const { id, ...values } = edit; run(() => saveRow('brand_voices', id, values), { done: 'Voice saved.', then: () => setEdit(null) }); }}><TextField label="Name" required value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />{area('description', 'Who is speaking?', 'A painter who writes to people who own or like the work')}{area('tone', 'How does it sound?', 'Warm, brief, a little dry')}{area('always', 'Always', 'Mention where the work was made. Sign with the first name.')}{area('never', 'Never', 'Exclamation marks, “amazing”, pressure to buy')}{area('sample', 'An example of your own writing', 'Paste an email you were happy with', true)}<CheckField label="Use this voice unless another is chosen" checked={edit.is_default} onChange={(is_default) => setEdit({ ...edit, is_default })} /><div className="flex gap-2"><Btn type="submit" busy={busy}>Save voice</Btn><Btn variant="ghost" onClick={() => setEdit(null)}>Cancel</Btn></div></form></Panel>;
  }
  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {voices.map((v) => <li key={v.id} className="studio-card flex flex-col p-5"><h2 className="flex items-center gap-2 font-studio text-base font-semibold text-slate-900">{v.name}{v.is_default && <Badge>Default</Badge>}</h2><p className="mt-1 line-clamp-3 flex-1 text-sm text-slate-600">{v.tone || v.description || 'No description'}</p>{canEdit && <div className="mt-3 flex"><IconBtn label={`Change ${v.name}`} onClick={() => setEdit(v)}><Pencil className="h-4 w-4" aria-hidden /></IconBtn><ConfirmBtn small variant="ghost" className="w-9 px-0" busy={busy} aria-label={`Delete ${v.name}`} title={`Delete “${v.name}”?`} text="Texts that were written with it stay." confirm="Delete voice" onConfirm={() => run(() => deleteRow('brand_voices', v.id), { done: 'Deleted.' })}><Trash2 className="h-4 w-4" aria-hidden /></ConfirmBtn></div>}</li>)}
      {canEdit && <li><button type="button" onClick={() => setEdit({ id: null, name: '', description: '', tone: '', always: '', never: '', sample: '', is_default: !voices.length })} className="flex h-full min-h-[9rem] w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 p-5 text-sm font-semibold text-slate-700 hover:border-slate-900"><Plus className="h-5 w-5" aria-hidden /> New voice</button></li>}
    </ul>
  );
}

type Plan = { name: string; summary: string; audience: string; timing: string; subject: string; steps: { title: string; detail: string }[] };
function Assistant() {
  const { connected, voices, aiImages, canEdit, brand } = useResources();
  const [voice, setVoice] = useState(voices.find((v) => v.is_default)?.id ?? '');
  const [goal, setGoal] = useState('');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [text, setText] = useState('');
  const [how, setHow] = useState('');
  const [result, setResult] = useState('');
  const [picture, setPicture] = useState('');
  const [made, setMade] = useState('');
  const { busy, run } = useAct();
  const router = useRouter();
  if (!connected.includes('ai')) return <Panel title="Connect an AI service first"><p className="mb-4 max-w-xl text-sm text-slate-600">The assistant plans campaigns, writes and rewrites texts, translates emails and suggests subject lines. It uses your own account with Anthropic, or any service that works like OpenAI’s.</p><Link href="/studio/marketing/integrations" className={buttonClass()}>Open Integrations</Link></Panel>;
  const draft = () => run(() => { const intro = createBlock('text'); intro.props = { ...intro.props, html: plan!.steps.map((s) => `<p><strong>${s.title.replace(/[<>&]/g, '')}</strong><br>${s.detail.replace(/[<>&]/g, '')}</p>`).join('') }; return saveRow('campaigns', null, { name: plan!.name.slice(0, 200), channel: 'email', kind: 'regular', subject: plan!.subject.slice(0, 300), design: { ...emptyDesign(brand), blocks: [intro] } }); }, { then: (r) => router.push(`/studio/marketing/campaigns/${r.id}`) });
  return (
    <fieldset disabled={!canEdit} className="grid min-w-0 gap-5 border-0 p-0 lg:grid-cols-2">
      {voices.length > 0 && <div className="max-w-xs lg:col-span-2"><SelectField label="Voice" value={voice} onChange={(e) => setVoice(e.target.value)} options={[{ value: '', label: 'No particular voice' }, ...voices.map((v) => ({ value: v.id, label: v.name }))]} /></div>}
      <Panel title="Plan a campaign"><form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => aiPlan(goal, voice || null), { then: setPlan }); }}><AreaField label="What do you want to achieve?" required value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="Bring collectors to the open studio in May" hint="Your figures of the last 90 days are sent along, without names or addresses." /><Btn type="submit" busy={busy}><Lightbulb className="h-4 w-4" aria-hidden /> Make a plan</Btn></form>
        {plan && <div className="mt-5 space-y-3 border-t border-slate-200 pt-5 text-sm text-slate-700"><h3 className="font-studio text-base font-semibold text-slate-900">{plan.name}</h3><p>{plan.summary}</p><p><strong>Who:</strong> {plan.audience}</p><p><strong>When:</strong> {plan.timing}</p><p><strong>Subject:</strong> {plan.subject}</p><ol className="list-decimal space-y-2 pl-5">{plan.steps.map((s, i) => <li key={i}><strong>{s.title}.</strong> {s.detail}</li>)}</ol><Btn busy={busy} onClick={draft}>Start a draft from this</Btn></div>}</Panel>
      <div className="space-y-5">
        <Panel title="Rewrite a text"><form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => aiRewrite(text, how || 'Make it clearer and shorter.', voice || null), { then: setResult }); }}><AreaField label="Text" required value={text} onChange={(e) => setText(e.target.value)} className="min-h-[120px]" /><TextField label="What should change?" value={how} placeholder="Clearer and shorter" onChange={(e) => setHow(e.target.value)} /><Btn type="submit" busy={busy}><Wand2 className="h-4 w-4" aria-hidden /> Rewrite</Btn></form>{result && <div className="mt-4 space-y-2 rounded-xl bg-slate-50 p-4"><p className="whitespace-pre-wrap text-sm text-slate-900">{result}</p><CopyText value={result} /></div>}</Panel>
        <Panel title="Make a picture">{aiImages ? <><form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => aiImage(picture), { done: 'It is in your library.', then: setMade }); }}><AreaField label="What should it show?" required value={picture} onChange={(e) => setPicture(e.target.value)} hint="For decoration. Do not present a generated picture as an artwork of yours." /><Btn type="submit" busy={busy}><ImagePlus className="h-4 w-4" aria-hidden /> Make it</Btn></form>{made && <Picture src={made} className="mt-4 max-h-72 w-full rounded-lg" />}</> : <p className="text-sm text-slate-600">Add an image model to your AI connection under <Link href="/studio/marketing/integrations" className="font-semibold text-slate-900 underline">Integrations</Link>. Anthropic’s models write but do not draw, so this needs an OpenAI-compatible service.</p>}</Panel>
      </div>
    </fieldset>
  );
}
