'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useState } from 'react';
import { AlertTriangle, ArrowLeft, CalendarClock, CheckCircle2, Eye, FlaskConical, Languages, LayoutTemplate, Plus, Send, Sparkles, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { campaignProblems, deleteRow, launchCampaign, previewEmail, saveRow, sendTest, type PreviewInput } from '@/app/actions/marketing';
import { aiEmail, aiSubjects, aiTranslate } from '@/app/actions/marketing-admin';
import { AudiencePicker } from '@/components/marketing/audience-picker';
import { SaveState, useAutosave } from '@/components/marketing/autosave';
import { DesignEditor } from '@/components/marketing/editor/design-editor';
import { MergeMenu } from '@/components/marketing/editor/rich-text';
import { useResources } from '@/components/marketing/resources';
import { compact } from '@/components/marketing/style';
import { AreaField, Btn, CheckField, ConfirmBtn, IconBtn, Panel, Segmented, SelectField, TextField, useAct } from '@/components/marketing/ui';
import { emptyDesign } from '@/lib/marketing/design';
import type { AbVariant, Campaign, Design } from '@/lib/marketing/types';

const LANGUAGES = [['no', 'Norwegian'], ['da', 'Danish'], ['sv', 'Swedish'], ['de', 'German'], ['fr', 'French'], ['es', 'Spanish'], ['it', 'Italian'], ['nl', 'Dutch'], ['pt', 'Portuguese'], ['pl', 'Polish'], ['ja', 'Japanese'], ['zh', 'Chinese'], ['en', 'English']];
const nameOf = (code: string) => LANGUAGES.find(([c]) => c === code)?.[1] ?? code;
type Reader = { id: string; email: string; first_name: string | null; last_name: string | null };
type Draft = Pick<Campaign, 'name' | 'audience' | 'subject' | 'preheader' | 'from_name' | 'from_email' | 'reply_to' | 'design' | 'html' | 'body' | 'link_url' | 'translations' | 'ab' | 'rss' | 'delivery' | 'track_opens' | 'track_clicks' | 'utm' | 'show_in_archive'>;
const KEYS = ['name', 'audience', 'subject', 'preheader', 'from_name', 'from_email', 'reply_to', 'design', 'html', 'body', 'link_url', 'translations', 'ab', 'rss', 'delivery', 'track_opens', 'track_clicks', 'utm', 'show_in_archive'] as const;
const textOf = (d: Design | null, html: string | null) => (html ?? JSON.stringify(d?.blocks.map((b) => [b.props.text, b.props.html, b.props.title, b.columns?.flat().map((x) => [x.props.text, x.props.html])]) ?? '')).replace(/<[^>]+>|[[\]",\\]|null/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 6000);

/** GSM text messages hold 160 characters; one emoji or special letter switches the whole message to 70. */
function smsParts(text: string) {
  const plain = /^[\n\r -~£¥èéùìòÇØøÅåΔΦΓΛΩΠΨΣΘΞÆæßÉÄÖÑÜ§¿äöñüà€]*$/.test(text);
  const [one, more] = plain ? [160, 153] : [70, 67];
  return { length: text.length, parts: text.length <= one ? 1 : Math.ceil(text.length / more), plain };
}

export function CampaignEditor({ campaign, me, left, mayTest, readers, sender }: { campaign: Campaign; me: string; left: number | null; mayTest: boolean; readers: Reader[]; sender: { name: string; email: string; reply: string } }) {
  const { connected, canEdit, segments } = useResources();
  const [d, setDraft] = useState<Draft>(() => Object.fromEntries(KEYS.map((k) => [k, campaign[k]])) as Draft);
  const set = (next: Partial<Draft>) => setDraft((now) => ({ ...now, ...next }));
  const save = useCallback((v: Draft) => saveRow('campaigns', campaign.id, v as unknown as Record<string, unknown>), [campaign.id]);
  const auto = useAutosave(d, save, canEdit);
  const [tab, setTab] = useState<'content' | 'audience' | 'options' | 'send'>('content');
  const [version, setVersion] = useState<string>('main'); // "main", a variant "ab:B", or a language "l:fr"
  const [reader, setReader] = useState('');
  const [count, setCount] = useState<number | null>(null);
  const { busy, run } = useAct();
  const router = useRouter();
  const email = campaign.channel === 'email';
  const hasAi = connected.includes('ai');

  /* Which version is on the canvas: the campaign itself, one side of the test, or a translation. */
  const variant = version.startsWith('ab:') ? d.ab?.variants.find((v) => v.key === version.slice(3)) : undefined;
  const language = version.startsWith('l:') ? version.slice(2) : null;
  const setVariant = (key: string, next: Partial<AbVariant>) => set({ ab: { ...d.ab!, variants: d.ab!.variants.map((v) => (v.key === key ? { ...v, ...next } : v)) } });
  const shown = language ? d.translations[language] ?? {} : variant ?? d;
  const change = (next: { subject?: string; preheader?: string; design?: Design | null; body?: string }) => (language ? set({ translations: { ...d.translations, [language]: { ...d.translations[language], ...next } } }) : variant ? setVariant(variant.key, next) : set(next as Partial<Draft>));
  const design = shown.design ?? d.design;
  const ownDesign = version === 'main' || Boolean(shown.design);
  const input = (over?: Design | null): PreviewInput => ({ contactId: reader || null, campaign: { ...campaign, ...d, ...(over === undefined ? {} : version === 'main' ? { design: over } : language ? { translations: { ...d.translations, [language]: { ...d.translations[language], design: over } } } : {}), ...(variant && over !== undefined ? { ab: { ...d.ab!, variants: d.ab!.variants.map((v) => (v.key === variant.key ? { ...v, design: over } : v)) } } : {}) } as Campaign, variant: variant?.key ?? null, language });

  const who = <select aria-label="Preview as" value={reader} onChange={(e) => setReader(e.target.value)} className="h-9 max-w-[13rem] rounded-lg border border-slate-300 bg-white px-2 pr-7 text-xs font-medium text-slate-700"><option value="">Preview as an example person</option>{readers.map((r) => <option key={r.id} value={r.id}>{[r.first_name, r.last_name].filter(Boolean).join(' ') || r.email}</option>)}</select>;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/studio/marketing/campaigns" aria-label="Back to campaigns" className="grid h-10 w-10 place-items-center rounded-xl border border-slate-300 bg-white hover:bg-slate-50"><ArrowLeft className="h-4 w-4" aria-hidden /></Link>
        <input aria-label="Campaign name" value={d.name} disabled={!canEdit} maxLength={200} onChange={(e) => set({ name: e.target.value })} className="min-w-0 flex-1 rounded-lg bg-transparent px-1 font-studio text-2xl font-bold tracking-tight text-slate-900 outline-offset-4" />
        {canEdit && <SaveState state={auto.state} error={auto.error} retry={auto.flush} />}
        {canEdit && <ConfirmBtn variant="ghost" title="Delete this draft?" text="It will be gone for good." confirm="Delete draft" busy={busy} aria-label="Delete draft" onConfirm={() => run(() => deleteRow('campaigns', campaign.id), { done: 'Draft deleted.', then: () => router.push('/studio/marketing/campaigns') })}><Trash2 className="h-4 w-4" aria-hidden /></ConfirmBtn>}
      </div>
      {campaign.error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-900">{campaign.error}</p>}
      <Segmented label="Step" value={tab} onChange={setTab} options={[{ value: 'content', label: '1. Content' }, { value: 'audience', label: '2. Who gets it' }, { value: 'options', label: '3. Options' }, { value: 'send', label: '4. Check and send' }]} />

      {tab === 'content' && (
        <div className="space-y-5">
          {email && campaign.kind === 'ab' && d.ab && <VersionBar label="Versions in this test" value={version} onChange={setVersion} main="Shared content" items={d.ab.variants.map((v) => ({ key: `ab:${v.key}`, name: `Version ${v.key}` }))} add={d.ab.variants.length < 8 && canEdit ? () => { const key = 'ABCDEFGH'.split('').find((k) => !d.ab!.variants.some((v) => v.key === k))!; set({ ab: { ...d.ab!, variants: [...d.ab!.variants, { key, subject: '' }] } }); setVersion(`ab:${key}`); } : undefined} remove={variant && d.ab.variants.length > 2 ? () => { set({ ab: { ...d.ab!, variants: d.ab!.variants.filter((v) => v.key !== variant.key) } }); setVersion('main'); } : undefined} />}
          {email && Object.keys(d.translations).length > 0 && <VersionBar label="Languages" value={version.startsWith('ab:') ? '' : version} onChange={setVersion} main="Original" items={Object.keys(d.translations).map((c) => ({ key: `l:${c}`, name: nameOf(c) }))} remove={language ? () => { const { [language]: _gone, ...rest } = d.translations; void _gone; set({ translations: rest }); setVersion('main'); } : undefined} />}
          {email ? (
            <Panel>
              <div className="grid gap-4 lg:grid-cols-2">
                <SubjectField value={shown.subject ?? ''} placeholder={version === 'main' ? 'What is it about?' : d.subject || 'Same as the shared subject'} onChange={(subject) => change({ subject })} text={() => `${d.subject}\n${textOf(design, d.html)}`} ai={hasAi} />
                <TextField label="Preview text" value={shown.preheader ?? ''} placeholder={version === 'main' ? 'Shown after the subject in the inbox' : d.preheader || 'Same as the shared text'} maxLength={300} onChange={(e) => change({ preheader: e.target.value })} hint={`${(shown.preheader ?? '').length} characters. The first 40 to 90 are usually visible.`} />
                {variant && <TextField label="Sender name in this version" value={variant.from_name ?? ''} placeholder={d.from_name || sender.name} onChange={(e) => setVariant(variant.key, { from_name: e.target.value })} />}
              </div>
            </Panel>
          ) : <MessageText d={d} set={set} channel={campaign.channel} preview={() => previewEmail(input())} />}
          {email && !ownDesign && (
            <div className="studio-card flex flex-wrap items-center justify-between gap-3 p-5 text-sm text-slate-700"><span>{variant ? `Version ${variant.key}` : nameOf(language!)} uses the shared content below. Give it its own copy to change it.</span>
              <div className="flex gap-2">{language && hasAi && <Btn variant="secondary" busy={busy} onClick={() => run(() => aiTranslate(nameOf(language), { subject: d.subject, preheader: d.preheader, design: d.design }), { done: 'Translated. Read it through before you send it.', then: (t) => change({ subject: t.subject, preheader: t.preheader, ...(t.design ? { design: t.design } : {}) }) })}><Sparkles className="h-4 w-4" aria-hidden /> Translate for me</Btn>}{d.design && <Btn onClick={() => change({ design: structuredClone(d.design) })}>Make its own content</Btn>}</div>
            </div>
          )}
          {email && d.html !== null && version === 'main' && <HtmlEditor html={d.html} onChange={(html) => set({ html })} preview={(html) => previewEmail({ ...input(), campaign: { ...campaign, ...d, html } as Campaign })} toBlocks={() => set({ html: null, design: d.design ?? emptyDesign() })} />}
          {email && d.html === null && !design && <Panel><p className="mb-3 text-sm text-slate-600">There is no content yet.</p><Btn onClick={() => change({ design: emptyDesign() })}>Start with an empty email</Btn></Panel>}
          {email && d.html === null && design && (ownDesign
            ? <DesignEditor key={version} kind="email" design={design} onChange={(next) => change({ design: next })} preview={(x) => previewEmail(input(x))} previewKey={reader + version} previewBar={<>{who}<AiWrite ai={hasAi} onDone={(r) => change({ subject: r.subject, preheader: r.preheader, design: r.design })} /><SaveTemplate design={design} />{!Object.keys(d.translations).length && campaign.kind !== 'rss' && <AddLanguage taken={Object.keys(d.translations)} onAdd={(c) => { set({ translations: { ...d.translations, [c]: {} } }); setVersion(`l:${c}`); }} />}</>} />
            : <div className="studio-card overflow-hidden"><PreviewFrame load={() => previewEmail(input())} watch={version + JSON.stringify(d.design).length} /></div>)}
          {email && Object.keys(d.translations).length > 0 && <AddLanguage taken={Object.keys(d.translations)} onAdd={(c) => { set({ translations: { ...d.translations, [c]: {} } }); setVersion(`l:${c}`); }} />}
        </div>
      )}

      {tab === 'audience' && <Panel title="Who gets it"><AudiencePicker value={d.audience} channel={campaign.channel} onChange={(audience) => set({ audience })} onCount={setCount} />{!segments.length && <p className="mt-4 text-sm text-slate-500">Segments pick people by what they did. <Link className="font-semibold text-slate-900 underline" href="/studio/marketing/segments">Make one</Link>.</p>}</Panel>}

      {tab === 'options' && (
        <div className="grid gap-5 lg:grid-cols-2">
          {email && (
            <Panel title="Sender">
              <div className="space-y-4"><TextField label="Name" value={d.from_name ?? ''} placeholder={sender.name} onChange={(e) => set({ from_name: e.target.value })} /><TextField label="Email address" type="email" value={d.from_email ?? ''} placeholder={sender.email || 'Set a default under Settings'} onChange={(e) => set({ from_email: e.target.value })} /><TextField label="Replies go to" type="email" value={d.reply_to ?? ''} placeholder={sender.reply || 'The sender address'} onChange={(e) => set({ reply_to: e.target.value })} /></div>
            </Panel>
          )}
          <Panel title="Results">
            <div className="space-y-4">
              {email && <CheckField label="Count opens" hint="Uses an invisible picture. Some mail programs load it by themselves, so opens are an estimate." checked={d.track_opens} onChange={(track_opens) => set({ track_opens })} />}
              <CheckField label="Count clicks" hint="Links go through your own address first." checked={d.track_clicks} onChange={(track_clicks) => set({ track_clicks })} />
              <CheckField label="Add campaign tags to links" hint="So Google Analytics and similar tools recognise the visit (utm_source, utm_medium, utm_campaign)." checked={d.utm} onChange={(utm) => set({ utm })} />
              {email && <CheckField label="Show in the public archive" hint="Anyone with the archive address can read it after it is sent." checked={d.show_in_archive} onChange={(show_in_archive) => set({ show_in_archive })} />}
            </div>
          </Panel>
          {campaign.kind === 'ab' && d.ab && (
            <Panel title="The test">
              {!mayTest && <p className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">A/B tests are part of a larger plan.</p>}
              <div className="space-y-4">
                <SelectField label="The best version has the most" value={d.ab.metric} onChange={(e) => set({ ab: { ...d.ab!, metric: e.target.value as 'opens' } })} options={[{ value: 'opens', label: 'Opens' }, { value: 'clicks', label: 'Clicks' }, { value: 'revenue', label: 'Sales' }]} />
                <label className="block text-[13px] font-semibold text-slate-700">People in the test: {d.ab.test_percent}%<input type="range" min={10} max={100} step={5} value={d.ab.test_percent} onChange={(e) => set({ ab: { ...d.ab!, test_percent: Number(e.target.value) } })} className="mt-2 w-full accent-slate-900" /></label>
                {d.ab.test_percent < 100 && <TextField label="Hours before the best one goes to everyone else" type="number" min={1} max={168} value={d.ab.wait_hours} onChange={(e) => set({ ab: { ...d.ab!, wait_hours: Math.min(Math.max(Number(e.target.value) || 1, 1), 168) } })} />}
                <p className="text-sm text-slate-600">{d.ab.test_percent < 100 ? `${d.ab.test_percent}% is split over ${d.ab.variants.length} versions. The other ${100 - d.ab.test_percent}% gets the best one.` : `Everyone is split evenly over ${d.ab.variants.length} versions.`}</p>
              </div>
            </Panel>
          )}
          {campaign.kind === 'rss' && d.rss && (
            <Panel title="Your feed">
              <div className="space-y-4">
                <TextField label="Address of the RSS feed" type="url" value={d.rss.url} placeholder="https://example.com/feed.xml" onChange={(e) => set({ rss: { ...d.rss!, url: e.target.value } })} />
                <div className="grid grid-cols-2 gap-3">
                  <SelectField label="Look for new posts" value={d.rss.every} onChange={(e) => set({ rss: { ...d.rss!, every: e.target.value as 'day' } })} options={[{ value: 'day', label: 'Every day' }, { value: 'week', label: 'Every week' }, { value: 'month', label: 'Every month' }]} />
                  <SelectField label="At" value={String(d.rss.hour)} onChange={(e) => set({ rss: { ...d.rss!, hour: Number(e.target.value) } })} options={Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: `${String(h).padStart(2, '0')}:00` }))} />
                  {d.rss.every === 'week' && <SelectField label="On" value={String(d.rss.weekday ?? 1)} onChange={(e) => set({ rss: { ...d.rss!, weekday: Number(e.target.value) } })} options={['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((x, i) => ({ value: String(i), label: x }))} />}
                  {d.rss.every === 'month' && <TextField label="On day" type="number" min={1} max={31} value={d.rss.monthday ?? 1} onChange={(e) => set({ rss: { ...d.rss!, monthday: Math.min(Math.max(Number(e.target.value) || 1, 1), 31) } })} />}
                </div>
                <p className="text-sm text-slate-600">Nothing is sent when there is nothing new.</p>
              </div>
            </Panel>
          )}
          {campaign.kind !== 'rss' && (
            <Panel title="Timing">
              <SelectField label="When each person gets it" value={d.delivery} onChange={(e) => set({ delivery: e.target.value as 'normal' })} options={[{ value: 'normal', label: 'All at once' }, { value: 'optimized', label: 'At the hour they usually open' }, { value: 'timewarp', label: 'At the same local time everywhere' }]} hint={d.delivery === 'optimized' ? 'Within 24 hours. People without a history get your audience’s most common hour.' : d.delivery === 'timewarp' ? 'Uses the time zone of each contact, or yours when it is not known.' : undefined} />
            </Panel>
          )}
        </div>
      )}

      {tab === 'send' && <SendPanel id={campaign.id} rss={campaign.kind === 'rss'} channel={campaign.channel} me={me} left={left} count={count} flush={auto.flush} input={input} canEdit={canEdit} />}
    </div>
  );
}

function VersionBar({ label, value, onChange, main, items, add, remove }: { label: string; value: string; onChange: (value: string) => void; main: string; items: { key: string; name: string }[]; add?: () => void; remove?: () => void }) {
  return <div className="flex flex-wrap items-center gap-2"><span className="text-[13px] font-semibold text-slate-700">{label}</span><Segmented label={label} value={value} onChange={onChange} options={[{ value: 'main', label: main }, ...items.map((i) => ({ value: i.key, label: i.name }))]} />{add && <Btn small variant="ghost" onClick={add}><Plus className="h-4 w-4" aria-hidden /> Add</Btn>}{remove && <Btn small variant="ghost" onClick={remove}><Trash2 className="h-4 w-4" aria-hidden /> Remove this one</Btn>}</div>;
}

export function SubjectField({ value, placeholder, onChange, text, ai }: { value: string; placeholder?: string; onChange: (value: string) => void; text: () => string; ai: boolean }) {
  const [ideas, setIdeas] = useState<string[]>([]);
  const { busy, run } = useAct();
  return (
    <div>
      <TextField label="Subject" value={value} placeholder={placeholder} maxLength={300} onChange={(e) => onChange(e.target.value)} hint={`${value.length} characters${value.length > 60 ? '. Phones cut off after about 40.' : ''}`} />
      <div className="mt-2 flex flex-wrap items-center gap-2"><MergeMenu onPick={(tag) => onChange(`${value}${value && !value.endsWith(' ') ? ' ' : ''}${tag}`)} />{ai && <Btn small variant="ghost" busy={busy} onClick={() => run(() => aiSubjects(text()), { then: setIdeas })}><Sparkles className="h-3.5 w-3.5" aria-hidden /> Ideas</Btn>}</div>
      {ideas.length > 0 && <ul className="mt-2 space-y-1">{ideas.map((idea) => <li key={idea}><button type="button" onClick={() => { onChange(idea); setIdeas([]); }} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-left text-sm hover:border-slate-900">{idea}</button></li>)}</ul>}
    </div>
  );
}

function AiWrite({ ai, onDone }: { ai: boolean; onDone: (r: { subject: string; preheader: string; design: Design }) => void }) {
  const { voices } = useResources();
  const [open, setOpen] = useState(false);
  const [about, setAbout] = useState('');
  const [voice, setVoice] = useState(voices.find((v) => v.is_default)?.id ?? '');
  const { busy, run } = useAct();
  if (!ai) return null;
  return (
    <div className="relative">
      <Btn small variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}><Sparkles className="h-4 w-4" aria-hidden /> Write it</Btn>
      {open && (
        <form className="absolute right-0 top-11 z-30 w-80 space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xl" onSubmit={(e) => { e.preventDefault(); run(() => aiEmail(about, voice || null), { done: 'Draft ready. Check facts, dates and links.', then: (r) => { onDone(r); setOpen(false); } }); }}>
          <AreaField label="What should it say?" required autoFocus value={about} onChange={(e) => setAbout(e.target.value)} placeholder="Invite collectors to the opening on 12 May, 6 pm, at the studio…" />
          {voices.length > 0 && <SelectField label="Voice" value={voice} onChange={(e) => setVoice(e.target.value)} options={[{ value: '', label: 'No particular voice' }, ...voices.map((v) => ({ value: v.id, label: v.name }))]} />}
          <p className="text-xs text-slate-500">This replaces the content. Undo brings it back.</p>
          <Btn type="submit" busy={busy}>Write a draft</Btn>
        </form>
      )}
    </div>
  );
}
function SaveTemplate({ design }: { design: Design }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const { busy, run } = useAct();
  return (
    <div className="relative">
      <Btn small variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}><LayoutTemplate className="h-4 w-4" aria-hidden /> Save as template</Btn>
      {open && <form className="absolute right-0 top-11 z-30 flex w-72 items-end gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-xl" onSubmit={(e) => { e.preventDefault(); run(() => saveRow('templates', null, { name, kind: 'email', category: 'My templates', design, html: null }), { done: 'Saved under Templates.', then: () => setOpen(false) }); }}><div className="flex-1"><TextField label="Name" required autoFocus value={name} onChange={(e) => setName(e.target.value)} /></div><Btn type="submit" busy={busy}>Save</Btn></form>}
    </div>
  );
}
function AddLanguage({ taken, onAdd }: { taken: string[]; onAdd: (code: string) => void }) {
  return <label className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-600"><Languages className="h-4 w-4" aria-hidden /><select aria-label="Add a language" value="" onChange={(e) => e.target.value && onAdd(e.target.value)} className="h-9 rounded-lg border-0 bg-transparent pr-6 font-semibold hover:bg-slate-100"><option value="">Add a language</option>{LANGUAGES.filter(([c]) => !taken.includes(c)).map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></label>;
}

function PreviewFrame({ load, watch }: { load: () => ReturnType<typeof previewEmail>; watch: string }) {
  const [html, setHtml] = useState<string | null>(null);
  const { busy, run } = useAct();
  const [seen, setSeen] = useState('');
  return html && seen === watch ? <iframe title="Preview" sandbox="" srcDoc={html} className="mx-auto block h-[70vh] w-full max-w-[720px] border-0" /> : <div className="grid place-items-center p-16"><Btn variant="secondary" busy={busy} onClick={() => run(load, { then: (r) => { setHtml(r.html); setSeen(watch); } })}><Eye className="h-4 w-4" aria-hidden /> Show the shared content</Btn></div>;
}
function HtmlEditor({ html, onChange, preview, toBlocks }: { html: string; onChange: (html: string) => void; preview: (html: string) => ReturnType<typeof previewEmail>; toBlocks: () => void }) {
  const [shown, setShown] = useState<string | null>(null);
  const { busy, run } = useAct();
  return (
    <Panel title="Your own HTML" actions={<div className="flex gap-2"><Btn small variant="secondary" busy={busy} onClick={() => run(() => preview(html), { then: (r) => setShown(r.html) })}><Eye className="h-4 w-4" aria-hidden /> Refresh preview</Btn><ConfirmBtn small variant="ghost" title="Use the drag-and-drop editor?" text="Your HTML is removed from this campaign. Copy it first if you still need it." confirm="Switch" onConfirm={toBlocks}>Use the block editor</ConfirmBtn></div>}>
      <div className="grid gap-4 xl:grid-cols-2">
        <AreaField hideLabel label="HTML" spellCheck={false} value={html} onChange={(e) => onChange(e.target.value)} className="h-[60vh] font-mono text-xs" hint="Personal details such as {{first_name|friend}} work here too. Your address and the unsubscribe link are added unless you place {{unsubscribe_url}} yourself." />
        {shown ? <iframe title="Preview" sandbox="" srcDoc={shown} className="h-[60vh] w-full rounded-xl border border-slate-200 bg-white" /> : <p className="grid h-[60vh] place-items-center rounded-xl border border-dashed border-slate-300 text-sm text-slate-500">Press Refresh preview</p>}
      </div>
    </Panel>
  );
}

function MessageText({ d, set, channel, preview }: { d: Draft; set: (next: Partial<Draft>) => void; channel: string; preview: () => ReturnType<typeof previewEmail> }) {
  const [shown, setShown] = useState<string | null>(null);
  const { busy, run } = useAct();
  const body = d.body ?? '';
  const sms = smsParts(body);
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <Panel>
        <div className="space-y-4">
          {channel === 'whatsapp' && <div className="grid gap-4 sm:grid-cols-2"><TextField label="Name of the approved template" value={d.subject} onChange={(e) => set({ subject: e.target.value })} hint="Exactly as in WhatsApp Manager. WhatsApp only lets businesses start a conversation with an approved template." /><TextField label="Language code" value={d.preheader} placeholder="en_US" onChange={(e) => set({ preheader: e.target.value })} /></div>}
          {channel === 'push' && <TextField label="Title" value={d.subject} maxLength={80} onChange={(e) => set({ subject: e.target.value })} />}
          <AreaField label={channel === 'whatsapp' ? 'Values for the template, one per line' : 'Message'} value={body} maxLength={1600} onChange={(e) => set({ body: e.target.value })} className="min-h-[160px]" hint={channel === 'sms' ? `${sms.length} characters, sent as ${sms.parts} ${sms.parts === 1 ? 'message' : 'messages'}${sms.plain ? '' : '. An emoji or special character makes each part shorter.'} “Reply STOP to unsubscribe” is added.` : channel === 'whatsapp' ? 'The first line fills {{1}}, the second {{2}}, and so on.' : undefined} />
          <MergeMenu onPick={(tag) => set({ body: `${body}${tag}` })} />
          {channel !== 'whatsapp' && <TextField label="Link" type="url" value={d.link_url ?? ''} placeholder="https://" onChange={(e) => set({ link_url: e.target.value })} />}
        </div>
      </Panel>
      <Panel title="Preview" actions={<IconBtn label="Refresh preview" disabled={busy} onClick={() => run(preview, { then: (r) => setShown(r.body) })}><Eye className="h-4 w-4" aria-hidden /></IconBtn>}>
        <div className="rounded-[28px] border-[6px] border-slate-900 bg-slate-100 p-4"><p className="min-h-[7rem] whitespace-pre-wrap rounded-2xl bg-white p-3 text-sm text-slate-900 shadow-sm">{channel === 'push' && <strong className="block">{d.subject}</strong>}{shown ?? (body || 'Your message')}</p></div>
      </Panel>
    </div>
  );
}

function SendPanel({ id, rss, channel, me, left, count, flush, input, canEdit }: { id: string; rss: boolean; channel: string; me: string; left: number | null; count: number | null; flush: () => Promise<boolean>; input: () => PreviewInput; canEdit: boolean }) {
  const { timezone } = useResources();
  const [problems, setProblems] = useState<string[] | null>(null);
  const [to, setTo] = useState(channel === 'email' ? me : '');
  const [later, setLater] = useState(false);
  const [at, setAt] = useState('');
  const { busy, run } = useAct();
  const check = () => run(async () => { if (!(await flush())) return { ok: false as const, error: 'Your last changes could not be saved yet.' }; return campaignProblems(id); }, { then: setProblems });
  const launch = () => run(async () => {
    if (!(await flush())) return { ok: false as const, error: 'Your last changes could not be saved yet.' };
    return launchCampaign(id, later && !rss ? new Date(at).toISOString() : null); // the page then shows the report, because the campaign is no longer a draft
  }, { done: (r) => (r.status === 'scheduled' ? 'Scheduled.' : `On its way to ${r.queued} ${r.queued === 1 ? 'person' : 'people'}.`), failed: (error) => { toast.error(error); check(); } });
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Panel title="Send yourself a test">
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); run(() => sendTest(to, channel as 'email', input()), { done: (text) => text }); }}>
          <div className="min-w-[14rem] flex-1"><TextField label={channel === 'email' ? 'Email address' : 'Phone number with country code'} value={to} onChange={(e) => setTo(e.target.value)} placeholder={channel === 'email' ? 'you@example.com' : '+47…'} required /></div>
          <Btn type="submit" variant="secondary" busy={busy} disabled={!canEdit || channel === 'push'}><FlaskConical className="h-4 w-4" aria-hidden /> Send test</Btn>
        </form>
        {channel === 'push' && <p className="mt-2 text-sm text-slate-500">Allow notifications on your own website to test them.</p>}
      </Panel>
      <Panel title="Is everything ready?" actions={<Btn small variant="secondary" busy={busy} onClick={check}>Check</Btn>}>
        {problems === null ? <p className="text-sm text-slate-600">Checks the sender, the content, the audience and your plan. The same check runs again when you send.</p> : problems.length ? <ul className="space-y-2">{problems.map((p) => <li key={p} className="flex gap-2 text-sm text-slate-800"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden />{p}</li>)}</ul> : <p className="flex gap-2 text-sm text-slate-800"><CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700" aria-hidden /> Ready to go.</p>}
      </Panel>
      <Panel title={rss ? 'Switch it on' : 'Send'} className="lg:col-span-2">
        {!rss && <div className="mb-4"><Segmented label="When" value={later ? 'later' : 'now'} onChange={(v) => setLater(v === 'later')} options={[{ value: 'now', label: 'Now' }, { value: 'later', label: 'Later' }]} /></div>}
        {later && !rss && <div className="mb-4 max-w-xs"><TextField label="Date and time" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} hint={`In the time of this computer. Your workspace uses ${timezone}.`} /></div>}
        <div className="flex flex-wrap items-center gap-4">
          <ConfirmBtn variant="primary" busy={busy} disabled={!canEdit || (later && !rss && !at)} title={rss ? 'Start sending new posts?' : later ? 'Schedule this campaign?' : 'Send it now?'} confirm={rss ? 'Start' : later ? 'Schedule' : 'Send now'} onConfirm={launch}
            text={rss ? 'New posts go to this audience by themselves until you pause it.' : `${count === null ? 'It' : `It goes to ${compact(count)} ${count === 1 ? 'person' : 'people'} and`} cannot be taken back once it is sent.${later ? ' You can still cancel until then.' : ''}`}>
            {later || rss ? <CalendarClock className="h-4 w-4" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}{rss ? 'Switch on' : later ? 'Schedule' : 'Send now'}
          </ConfirmBtn>
          {left !== null && channel === 'email' && <span className="text-sm text-slate-600">{compact(left)} emails left this month</span>}
        </div>
      </Panel>
    </div>
  );
}
