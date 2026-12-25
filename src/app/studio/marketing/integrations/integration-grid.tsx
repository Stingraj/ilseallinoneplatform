'use client';

import { useState } from 'react';
import { Bot, Building2, Megaphone, MessageSquare, Plug, Send, ShoppingBag, Workflow, type LucideIcon } from 'lucide-react';
import { connectService, disconnectService, syncShopAction } from '@/app/actions/marketing-admin';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { when } from '@/components/marketing/style';
import { AreaField, Btn, ConfirmBtn, CopyText, Segmented, SelectField, Status, TextField, useAct } from '@/components/marketing/ui';
import type { Integration } from '@/lib/marketing/integrations';

export interface Connected { slot: string; id: string; config: Record<string, string>; status: string; error: string | null; checkedAt: string | null }
const ICONS: Record<string, LucideIcon> = { 'Email delivery': Send, Messaging: MessageSquare, Social: Building2, Advertising: Megaphone, Shops: ShoppingBag, AI: Bot, Automation: Workflow };

export function IntegrationGrid({ integrations, connected, mayEdit, hooks, workspaceId, timezone }: { integrations: Integration[]; connected: Connected[]; mayEdit: boolean; hooks: string; workspaceId: string; timezone: string }) {
  const [open, setOpen] = useState<Integration | null>(null);
  const [category, setCategory] = useState('all');
  const of = (i: Integration) => connected.find((c) => c.slot === i.slot && c.id === i.id);
  const categories = [...new Set(integrations.map((i) => i.category))];
  return (
    <>
      <Segmented label="Kind" value={category} onChange={setCategory} options={[{ value: 'all', label: 'All' }, { value: 'on', label: 'Connected' }, ...categories.map((c) => ({ value: c, label: c }))]} />
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {integrations.filter((i) => category === 'all' || (category === 'on' ? of(i) : i.category === category)).map((i) => {
          const c = of(i);
          const Icon = ICONS[i.category] ?? Plug;
          return (
            <li key={i.id} className="studio-card flex flex-col p-5">
              <div className="flex items-start justify-between gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-slate-100"><Icon className="h-5 w-5 text-slate-700" aria-hidden /></span>{c && <Status value={c.status} />}</div>
              <h2 className="mt-4 font-studio text-base font-semibold text-slate-900">{i.name}</h2>
              <p className="mt-1 flex-1 text-sm text-slate-600">{i.summary}</p>
              {c?.error && <p className="mt-2 text-xs font-medium text-red-800">{c.error}</p>}
              <div className="mt-4"><Btn small variant={c ? 'secondary' : 'primary'} disabled={!mayEdit} onClick={() => setOpen(i)} aria-label={`${c ? 'Manage' : 'Connect'} ${i.name}`}>{c ? 'Manage' : i.id === 'test' ? 'Switch on' : 'Connect'}</Btn></div>
            </li>
          );
        })}
      </ul>
      {!mayEdit && <p className="text-sm text-slate-600">Only admins can change integrations.</p>}
      <Sheet open={Boolean(open)} onOpenChange={(on) => !on && setOpen(null)}>
        <SheetContent className="w-full overflow-y-auto bg-white sm:max-w-lg">{open && <ConnectForm key={open.id} timezone={timezone} integration={open} connected={of(open)} replaces={connected.find((c) => c.slot === open.slot && c.id !== open.id)?.id} hook={`${hooks}/${open.id}/${workspaceId}`} onClose={() => setOpen(null)} names={Object.fromEntries(integrations.map((i) => [i.id, i.name]))} />}</SheetContent>
      </Sheet>
    </>
  );
}

function ConnectForm({ integration: i, connected, replaces, hook, onClose, names, timezone }: { timezone: string; integration: Integration; connected?: Connected; replaces?: string; hook: string; onClose: () => void; names: Record<string, string> }) {
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(i.fields.map((f) => [f.key, f.secret ? '' : connected?.config[f.key] ?? f.options?.[0]?.value ?? ''])));
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const { busy, run } = useAct();
  const set = (key: string, value: string) => setValues((v) => ({ ...v, [key]: value }));
  return (
    <div className="space-y-6 pb-8">
      <SheetHeader className="text-left"><SheetTitle className="font-studio text-xl">{i.name}</SheetTitle><SheetDescription>{i.summary}</SheetDescription></SheetHeader>
      {replaces && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">This takes the place of {names[replaces] ?? replaces}. Only one service of this kind is active.</p>}
      {i.steps.length > 0 && <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-700">{i.steps.map((s) => <li key={s}>{s}</li>)}</ol>}
      {i.hook && <div><p className="mb-1.5 text-[13px] font-semibold text-slate-700">Webhook address for {i.hook.charAt(0).toLowerCase() + i.hook.slice(1)}</p><CopyText value={hook} /></div>}
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setNote(null); run(() => connectService(i.id, values), { then: (text) => { setNote({ ok: true, text }); if (!i.canTest) onClose(); }, failed: (text) => setNote({ ok: false, text }), done: i.canTest ? undefined : `${i.name} is on.` }); }}>
        {i.fields.map((f) => {
          const common = { label: f.optional ? `${f.label} (optional)` : f.label, hint: f.help, value: values[f.key] ?? '', placeholder: f.secret && connected ? 'Saved. Leave empty to keep it.' : f.placeholder };
          if (f.type === 'select') return <SelectField key={f.key} {...common} options={f.options ?? []} onChange={(e) => set(f.key, e.target.value)} />;
          if (f.type === 'textarea') return <AreaField key={f.key} {...common} className="font-mono text-xs" onChange={(e) => set(f.key, e.target.value)} />;
          return <TextField key={f.key} {...common} type={f.secret ? 'password' : f.type === 'number' ? 'number' : 'text'} autoComplete="off" spellCheck={false} onChange={(e) => set(f.key, e.target.value)} />;
        })}
        {note && <p role="status" className={`rounded-xl p-3 text-sm ${note.ok ? 'bg-emerald-50 text-emerald-900' : 'bg-red-50 text-red-900'}`}>{note.text}</p>}
        <div className="flex flex-wrap gap-2">
          <Btn type="submit" busy={busy}>{i.canTest ? 'Save and test' : connected ? 'Save' : 'Switch on'}</Btn>
          {connected && (i.id === 'shopify' || i.id === 'woocommerce') && <Btn variant="secondary" busy={busy} onClick={() => run(() => syncShopAction(i.id as 'shopify'), { then: (text) => setNote({ ok: true, text }), failed: (text) => setNote({ ok: false, text }) })}>Sync now</Btn>}
          {connected && <ConfirmBtn busy={busy} title={`Disconnect ${i.name}?`} text="The saved keys are deleted. Campaigns and journeys that need it wait until something else is connected." confirm="Disconnect" onConfirm={() => run(() => disconnectService(i.slot), { done: 'Disconnected.', then: onClose })}>Disconnect</ConfirmBtn>}
        </div>
      </form>
      {connected?.checkedAt && <p className="text-xs text-slate-500">Last checked {when(connected.checkedAt, timezone)}</p>}
    </div>
  );
}
