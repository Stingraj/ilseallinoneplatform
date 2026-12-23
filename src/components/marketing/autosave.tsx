'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, CloudOff, Loader2 } from 'lucide-react';
import type { Result } from '@/lib/marketing/context';

/**
 * Saves a moment after the last change, one request at a time and always with the newest version. "flush" waits until
 * everything is stored: call it before anything that reads the row on the server, such as sending.
 */
export function useAutosave<T>(value: T, save: (value: T) => Promise<Result<unknown>>, enabled = true) {
  const [state, setState] = useState<'saved' | 'saving' | 'failed'>('saved');
  const [error, setError] = useState('');
  const current = useRef({ value, save });
  const stored = useRef(JSON.stringify(value));
  const work = useRef<Promise<boolean> | null>(null);
  useEffect(() => { current.current = { value, save }; });

  const flush = useCallback(async (): Promise<boolean> => {
    for (;;) {
      if (work.current) { await work.current; continue; }
      const next = JSON.stringify(current.current.value);
      if (next === stored.current) return true;
      setState('saving');
      work.current = current.current.save(current.current.value).then((r) => (r.ok ? '' : r.error), () => 'No connection. Your changes are kept here.').then((problem) => {
        if (problem) setError(problem); else stored.current = next;
        setState(problem ? 'failed' : 'saved');
        work.current = null;
        return !problem;
      });
      if (!(await work.current)) return false;
    }
  }, []);

  const text = JSON.stringify(value);
  useEffect(() => { if (!enabled || text === stored.current) return; const timer = setTimeout(flush, 1100); return () => clearTimeout(timer); }, [text, enabled, flush]);
  useEffect(() => {
    const leave = (e: BeforeUnloadEvent) => { if (JSON.stringify(current.current.value) !== stored.current) e.preventDefault(); };
    window.addEventListener('beforeunload', leave);
    return () => { window.removeEventListener('beforeunload', leave); if (JSON.stringify(current.current.value) !== stored.current) void flush(); };
  }, [flush]);
  return { state, error, flush };
}
export function SaveState({ state, error, retry }: { state: 'saved' | 'saving' | 'failed'; error: string; retry: () => void }) {
  return (
    <span role="status" className="inline-flex items-center gap-1.5 text-[13px] text-slate-600">
      {state === 'saving' ? <><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Saving</> : state === 'failed' ? <span className="inline-flex items-center gap-1.5 text-red-800"><CloudOff className="h-3.5 w-3.5" aria-hidden /> {error} <button type="button" onClick={retry} className="font-semibold underline">Try again</button></span> : <><Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden /> Saved</>}
    </span>
  );
}
