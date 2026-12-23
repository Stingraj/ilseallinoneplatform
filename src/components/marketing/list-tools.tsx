'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { Search } from 'lucide-react';
import { Btn } from './ui';

/** Filters live in the address, so a filtered list can be bookmarked and the back button works. */
export function useFilters() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [busy, start] = useTransition();
  const set = (next: Record<string, string>) => {
    const q = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) if (v) q.set(k, v); else q.delete(k);
    if (!('page' in next)) q.delete('page');
    start(() => router.replace(`${pathname}${q.size ? `?${q}` : ''}`, { scroll: false }));
  };
  return { get: (key: string) => params.get(key) ?? '', set, busy };
}
export function SearchBox({ label }: { label: string }) {
  const { get, set } = useFilters();
  const stored = get('q');
  const [text, setText] = useState(stored);
  useEffect(() => { if (text === stored) return; const timer = setTimeout(() => set({ q: text }), 350); return () => clearTimeout(timer); });
  return (
    <div className="relative min-w-[12rem] flex-1 sm:max-w-sm">
      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden />
      <input type="search" aria-label={label} placeholder={label} value={text} onChange={(e) => setText(e.target.value)} className="h-10 w-full rounded-xl border border-slate-300 bg-white pl-10 pr-3 text-sm placeholder:text-slate-500" />
    </div>
  );
}
export function FilterSelect({ name, label, options }: { name: string; label: string; options: { value: string; label: string }[] }) {
  const { get, set } = useFilters();
  return <select aria-label={label} value={get(name)} onChange={(e) => set({ [name]: e.target.value })} className="h-10 max-w-[14rem] rounded-xl border border-slate-300 bg-white px-3 pr-8 text-sm font-medium text-slate-800">{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>;
}
export function Pager({ page, size, total }: { page: number; size: number; total: number }) {
  const { set, busy } = useFilters();
  if (total <= size) return null;
  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-sm text-slate-600">
      <span>{(page - 1) * size + 1} to {Math.min(page * size, total)} of {total.toLocaleString('en-GB')}</span>
      <span className="flex gap-2"><Btn small variant="secondary" disabled={page <= 1 || busy} onClick={() => set({ page: String(page - 1) })}>Previous</Btn><Btn small variant="secondary" disabled={page * size >= total || busy} onClick={() => set({ page: String(page + 1) })}>Next</Btn></span>
    </nav>
  );
}
