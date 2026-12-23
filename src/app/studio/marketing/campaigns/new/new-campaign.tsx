'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Bell, Code2, Mail, MessageCircle, MessageSquare, Rss, SplitSquareHorizontal } from 'lucide-react';
import { saveRow } from '@/app/actions/marketing';
import { TemplateCard } from '@/components/marketing/template-card';
import { Btn, TextField, useAct } from '@/components/marketing/ui';
import type { Design } from '@/lib/marketing/types';
import { cn } from '@/lib/utils';

export interface Choice { key: string; name: string; description: string | null; group: string; design: Design | null; html: string | null; picture: string }
const TYPES = [
  { key: 'email', channel: 'email', kind: 'regular', name: 'Email', hint: 'One email, now or later', icon: Mail }, { key: 'ab', channel: 'email', kind: 'ab', name: 'A/B test', hint: 'Try versions, send the best', icon: SplitSquareHorizontal },
  { key: 'rss', channel: 'email', kind: 'rss', name: 'From your blog', hint: 'Sends new posts by itself', icon: Rss }, { key: 'sms', channel: 'sms', kind: 'regular', name: 'Text message', hint: 'Through Twilio', icon: MessageSquare },
  { key: 'whatsapp', channel: 'whatsapp', kind: 'regular', name: 'WhatsApp', hint: 'An approved template', icon: MessageCircle }, { key: 'push', channel: 'push', kind: 'regular', name: 'Notification', hint: 'To browsers that allowed it', icon: Bell },
];

export function NewCampaign({ choices, first }: { choices: Choice[]; first: string | null }) {
  const [type, setType] = useState('email');
  const [name, setName] = useState('');
  const { busy, run } = useAct();
  const router = useRouter();
  const t = TYPES.find((x) => x.key === type)!;
  const create = (choice: Choice | 'html' | null) => run(() => saveRow('campaigns', null, {
    name: name.trim() || `${t.name}, ${new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' }).format(new Date())}`, channel: t.channel, kind: t.kind,
    design: choice === 'html' ? null : choice ? choice.design : null, html: choice === 'html' ? '<h1>Hello {{first_name|friend}}</h1>\n<p>Write your email here.</p>' : choice ? choice.html : null,
    ...(t.kind === 'ab' ? { ab: { metric: 'opens', test_percent: 30, wait_hours: 4, variants: [{ key: 'A', subject: '' }, { key: 'B', subject: '' }] } } : {}), ...(t.kind === 'rss' ? { rss: { url: '', every: 'week', weekday: 1, hour: 9 } } : {}),
  }), { then: (row) => router.push(`/studio/marketing/campaigns/${row.id}`) });
  const shown = t.kind === 'rss' ? [...choices].sort((a, b) => Number(b.key === 'digest') - Number(a.key === 'digest')) : first ? [...choices].sort((a, b) => Number(b.key === first) - Number(a.key === first)) : choices;
  return (
    <div className="space-y-8">
      <div role="radiogroup" aria-label="Kind of campaign" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {TYPES.map(({ key, name: label, hint, icon: Icon }) => (
          <button key={key} type="button" role="radio" aria-checked={type === key} onClick={() => setType(key)} className={cn('flex items-center gap-3 rounded-2xl border-2 bg-white p-4 text-left', type === key ? 'border-slate-900' : 'border-slate-200 hover:border-slate-400')}>
            <Icon className="h-5 w-5 shrink-0 text-slate-700" aria-hidden /><span><span className="block text-sm font-semibold text-slate-900">{label}</span><span className="block text-xs text-slate-500">{hint}</span></span>
          </button>
        ))}
      </div>
      <div className="max-w-md"><TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Only you see this" maxLength={200} /></div>
      {t.channel !== 'email' ? <Btn busy={busy} onClick={() => create(null)}>Continue</Btn> : (
        <div className="space-y-8">
          {[...new Set(shown.map((c) => c.group))].map((group) => (
            <section key={group}>
              <h2 className="mb-3 font-studio text-lg font-semibold text-slate-900">{group}</h2>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {shown.filter((c) => c.group === group).map((c) => <TemplateCard key={c.key} name={c.name} description={c.description} html={c.picture} busy={busy} onPick={() => create(c)} />)}
                {group === 'Ready-made' && <button type="button" disabled={busy} onClick={() => create('html')} className="studio-card flex min-h-[14rem] flex-col items-center justify-center gap-2 p-4 text-center hover:shadow-md"><Code2 className="h-6 w-6 text-slate-600" aria-hidden /><span className="text-sm font-semibold text-slate-900">Your own HTML</span><span className="text-xs text-slate-500">Paste code from another tool</span></button>}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
