'use client';

import type { ReactNode } from 'react';

/** A shrunken, inert rendering of the design itself, so the card always shows what you get. */
export function TemplateCard({ name, description, html, onPick, footer, busy }: { name: string; description?: string | null; html: string; onPick?: () => void; footer?: ReactNode; busy?: boolean }) {
  const picture = (
    <>
      <span className="pointer-events-none relative block h-56 overflow-hidden border-b border-slate-200 bg-slate-100" aria-hidden>
        <iframe title="" tabIndex={-1} sandbox="" srcDoc={html} loading="lazy" className="absolute left-0 top-0 h-[560px] w-[250%] origin-top-left scale-[.4] border-0" />
      </span>
      <span className="block p-4"><span className="block text-sm font-semibold text-slate-900">{name}</span>{description && <span className="mt-0.5 block text-xs text-slate-500">{description}</span>}</span>
    </>
  );
  return (
    <div className="studio-card flex flex-col overflow-hidden transition-shadow hover:shadow-md">
      {onPick ? <button type="button" disabled={busy} onClick={onPick} className="block w-full flex-1 text-left focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-slate-900 disabled:opacity-60">{picture}</button> : <div className="flex-1">{picture}</div>}
      {footer && <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-4 py-3">{footer}</div>}
    </div>
  );
}
