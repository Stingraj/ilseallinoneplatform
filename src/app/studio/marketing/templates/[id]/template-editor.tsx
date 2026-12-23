'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useState } from 'react';
import { ArrowLeft, Send } from 'lucide-react';
import { previewEmail, previewPage, saveRow } from '@/app/actions/marketing';
import { SaveState, useAutosave } from '@/components/marketing/autosave';
import { DesignEditor } from '@/components/marketing/editor/design-editor';
import { useResources } from '@/components/marketing/resources';
import { AreaField, Btn, Panel, TextField, useAct } from '@/components/marketing/ui';
import { emptyDesign } from '@/lib/marketing/design';
import type { Design } from '@/lib/marketing/types';

export function TemplateEditor({ template: t }: { template: { id: string; name: string; category: string; description: string | null; kind: 'email' | 'page'; design: Design | null; html: string | null } }) {
  const { canEdit, brand } = useResources();
  const [d, setD] = useState({ name: t.name, category: t.category, description: t.description ?? '', design: t.design ?? (t.html ? null : emptyDesign(brand)), html: t.html });
  const save = useCallback((v: typeof d) => saveRow('templates', t.id, v), [t.id]);
  const auto = useAutosave(d, save, canEdit);
  const { busy, run } = useAct();
  const router = useRouter();
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/studio/marketing/templates" aria-label="Back to templates" className="grid h-10 w-10 place-items-center rounded-xl border border-slate-300 bg-white hover:bg-slate-50"><ArrowLeft className="h-4 w-4" aria-hidden /></Link>
        <input aria-label="Template name" value={d.name} disabled={!canEdit} maxLength={200} onChange={(e) => setD({ ...d, name: e.target.value })} className="min-w-0 flex-1 rounded-lg bg-transparent px-1 font-studio text-2xl font-bold tracking-tight text-slate-900 outline-offset-4" />
        {canEdit && <SaveState state={auto.state} error={auto.error} retry={auto.flush} />}
        {canEdit && t.kind === 'email' && <Btn busy={busy} onClick={() => run(() => saveRow('campaigns', null, { name: d.name, channel: 'email', kind: 'regular', design: d.design, html: d.html }), { then: (r) => router.push(`/studio/marketing/campaigns/${r.id}`) })}><Send className="h-4 w-4" aria-hidden /> Use in a campaign</Btn>}
      </div>
      <Panel><fieldset disabled={!canEdit} className="grid min-w-0 gap-4 border-0 p-0 sm:grid-cols-2"><TextField label="Category" value={d.category} maxLength={60} onChange={(e) => setD({ ...d, category: e.target.value })} /><TextField label="Description" value={d.description} maxLength={300} onChange={(e) => setD({ ...d, description: e.target.value })} /></fieldset></Panel>
      {d.design ? <DesignEditor kind={t.kind} design={d.design} onChange={(design) => setD({ ...d, design })} previewKey={t.id} preview={async (x) => { if (t.kind === 'email') return previewEmail({ design: x, subject: d.name }); const r = await previewPage(x, d.name); return r.ok ? { ok: true, data: { html: r.data } } : r; }} />
        : <div className="grid gap-5 lg:grid-cols-2"><Panel title="HTML"><AreaField hideLabel label="HTML" value={d.html ?? ''} onChange={(e) => setD({ ...d, html: e.target.value })} className="min-h-[60vh] font-mono text-xs" /></Panel><div className="studio-card overflow-hidden"><iframe title="Preview" sandbox="" srcDoc={d.html ?? ''} className="h-[70vh] w-full border-0 bg-white" /></div></div>}
    </div>
  );
}
