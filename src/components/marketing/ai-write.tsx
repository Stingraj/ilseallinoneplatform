'use client';

import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { aiEmail, aiSubjects } from '@/app/actions/marketing-admin';
import type { Design } from '@/lib/marketing/types';
import { MergeMenu } from './editor/rich-text';
import { useResources } from './resources';
import { AreaField, Btn, SelectField, TextField, useAct } from './ui';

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

/** Writes a whole first draft from a short brief. Only shown when an AI service is connected. */
export function AiWrite({ ai, onDone }: { ai: boolean; onDone: (r: { subject: string; preheader: string; design: Design }) => void }) {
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
