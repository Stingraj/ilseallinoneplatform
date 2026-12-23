'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { switchWorkspace } from '@/app/actions/marketing';

export function WorkspaceSwitcher({ current, workspaces, mayCreate }: { current: string; workspaces: { id: string; name: string }[]; mayCreate: boolean }) {
  const [busy, start] = useTransition();
  const router = useRouter();
  return (
    <div className="flex items-center gap-3">
      {workspaces.length > 1 ? (
        <select aria-label="Workspace" value={current} disabled={busy} onChange={(e) => start(async () => { await switchWorkspace(e.target.value); router.push('/studio/marketing'); })} className="h-9 max-w-[16rem] rounded-xl border border-slate-300 bg-white px-3 pr-8 text-sm font-semibold text-slate-800">
          {workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
      ) : <span className="font-semibold text-slate-700">{workspaces[0]?.name}</span>}
      {mayCreate && <Link href="/studio/marketing/start?new=1" className="text-[13px] font-medium text-slate-500 underline-offset-4 hover:text-slate-900 hover:underline">New workspace</Link>}
    </div>
  );
}
