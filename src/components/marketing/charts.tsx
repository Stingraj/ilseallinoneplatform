'use client';

import { useId, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { compact } from './style';

/**
 * Charts for the marketing screens. One axis each, hues in a fixed order, a readout on hover and keyboard focus, and
 * the same numbers as a table. The hues are a palette checked for colour-blind readers on white.
 */
export const SERIES = ['#257de0', '#f47230', '#00b894'] as const;
const GRID = '#e9e9ee';
const INK = '#475569';


function ticks(max: number): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max([1, 2, 2.5, 5, 10].map((x) => x * power).find((x) => x >= raw) ?? power * 10, max <= 4 ? 1 : 0);
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}

function Frame({ title, legend, table, children }: { title: string; legend?: { name: string; color: string }[]; table: { head: string[]; rows: (string | number)[][] }; children: ReactNode }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <figure className="min-w-0">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <figcaption className="text-sm font-semibold text-slate-900">{title}</figcaption>
        <div className="flex flex-wrap items-center gap-4">
          {legend && legend.length > 1 && !asTable && legend.map((l) => <span key={l.name} className="inline-flex items-center gap-1.5 text-xs text-slate-600"><span className="h-0.5 w-4 rounded-full" style={{ background: l.color }} aria-hidden />{l.name}</span>)}
          <button type="button" aria-pressed={asTable} onClick={() => setAsTable(!asTable)} className="text-xs font-semibold text-slate-600 underline underline-offset-4 hover:text-slate-900">{asTable ? 'Show chart' : 'Show table'}</button>
        </div>
      </div>
      {asTable ? (
        <div className="max-h-72 overflow-auto rounded-xl border border-slate-200">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-600"><tr>{table.head.map((h, i) => <th key={h} scope="col" className={cn('px-3 py-2 font-semibold', i && 'text-right')}>{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">{table.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className={cn('px-3 py-1.5', j ? 'text-right tabular-nums' : 'text-slate-600')}>{v}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : children}
    </figure>
  );
}

export interface LineSeries { name: string; values: number[]; /** Position in the palette; keeps a measure in its colour when others are hidden. */ slot?: number }
export function LineChart({ title, labels, series, format = compact }: { title: string; labels: string[]; series: LineSeries[]; format?: (n: number) => string }) {
  const [at, setAt] = useState<number | null>(null);
  const id = useId();
  const W = 720, H = 240, L = 46, R = 14, T = 12, B = 28;
  const marks = ticks(Math.max(0, ...series.flatMap((s) => s.values)));
  const top = marks[marks.length - 1];
  const x = (i: number) => L + (labels.length < 2 ? (W - L - R) / 2 : (i / (labels.length - 1)) * (W - L - R));
  const y = (v: number) => T + (1 - v / top) * (H - T - B);
  const color = (s: LineSeries, i: number) => SERIES[(s.slot ?? i) % SERIES.length];
  const every = Math.max(1, Math.ceil(labels.length / 7));
  const move = (clientX: number, box: DOMRect) => setAt(Math.min(labels.length - 1, Math.max(0, Math.round((((clientX - box.left) / box.width) * W - L) / (W - L - R) * (labels.length - 1)))));
  return (
    <Frame title={title} legend={series.map((s, i) => ({ name: s.name, color: color(s, i) }))} table={{ head: ['Date', ...series.map((s) => s.name)], rows: labels.map((l, i) => [l, ...series.map((s) => format(s.values[i]))]) }}>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="block w-full touch-pan-y overflow-visible rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-slate-900" role="group" tabIndex={0} aria-label={`${title}. Use the arrow keys to read each date.`} aria-describedby={`${id}-now`}
          onPointerMove={(e) => move(e.clientX, e.currentTarget.getBoundingClientRect())} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)}
          onKeyDown={(e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); setAt((n) => Math.min(labels.length - 1, Math.max(0, (n ?? (e.key === 'ArrowRight' ? -1 : labels.length)) + (e.key === 'ArrowRight' ? 1 : -1)))); } }}>
          {marks.map((m) => <g key={m}><line x1={L} x2={W - R} y1={y(m)} y2={y(m)} stroke={GRID} /><text x={L - 8} y={y(m) + 4} textAnchor="end" fontSize="11" fill={INK} className="tabular-nums">{format(m)}</text></g>)}
          {labels.map((l, i) => (i % every === 0 && (i === 0 || labels.length - 1 - i >= every / 2) ? <text key={i} x={x(i)} y={H - 8} textAnchor={i ? 'middle' : 'start'} fontSize="11" fill={INK}>{l}</text> : null))}
          {at !== null && <line x1={x(at)} x2={x(at)} y1={T} y2={H - B} stroke="#94a3b8" />}
          {series.map((s, i) => {
            const path = s.values.map((v, j) => `${j ? 'L' : 'M'}${x(j).toFixed(1)},${y(v).toFixed(1)}`).join('');
            return (
              <g key={s.name}>
                {series.length === 1 && s.values.length > 1 && <path d={`${path}L${x(s.values.length - 1)},${y(0)}L${x(0)},${y(0)}Z`} fill={color(s, i)} opacity="0.1" />}
                <path d={path} fill="none" stroke={color(s, i)} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
                {(at !== null || s.values.length === 1) && <circle cx={x(at ?? 0)} cy={y(s.values[at ?? 0])} r="4.5" fill={color(s, i)} stroke="#fff" strokeWidth="2" />}
              </g>
            );
          })}
        </svg>
        {at !== null && (
          <div className="pointer-events-none absolute top-0 z-10 min-w-[130px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg" style={{ left: `${(x(at) / W) * 100}%`, transform: at > labels.length / 2 ? 'translateX(calc(-100% - 12px))' : 'translateX(12px)' }}>
            <p className="mb-1 text-slate-500">{labels[at]}</p>
            {series.map((s, i) => <p key={s.name} className="flex items-center gap-2"><span className="h-0.5 w-3 rounded-full" style={{ background: color(s, i) }} aria-hidden /><strong className="text-slate-900">{format(s.values[at])}</strong><span className="text-slate-500">{s.name}</span></p>)}
          </div>
        )}
        <p id={`${id}-now`} className="sr-only" aria-live="polite">{at !== null ? `${labels[at]}: ${series.map((s) => `${s.name} ${format(s.values[at])}`).join(', ')}` : ''}</p>
      </div>
    </Frame>
  );
}

/** Ranked bars: one measure across names. The value sits at the tip, so nothing has to be read off an axis. */
export function BarList({ title, unit, rows, format = compact, empty = 'Nothing yet.', limit = 8 }: { title: string; unit: string; rows: { name: string; value: number; note?: string; href?: string }[]; format?: (n: number) => string; empty?: string; limit?: number }) {
  const shown = rows.slice(0, limit);
  const rest = rows.slice(limit).reduce((sum, r) => sum + r.value, 0);
  const all = rest ? [...shown, { name: `Other (${rows.length - limit})`, value: rest }] : shown;
  const max = Math.max(1, ...all.map((r) => r.value));
  if (!rows.length) return <div><p className="mb-3 text-sm font-semibold text-slate-900">{title}</p><p className="text-sm text-slate-500">{empty}</p></div>;
  return (
    <Frame title={title} table={{ head: ['Name', unit], rows: rows.map((r) => [r.name, format(r.value)]) }}>
      <ul className="space-y-2.5">
        {all.map((r, i) => (
          <li key={`${i} ${r.name}`} tabIndex={0} title={`${r.name}: ${format(r.value)} ${unit.toLowerCase()}${'note' in r && r.note ? ` · ${r.note}` : ''}`} className="group rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-slate-900">
            <div className="truncate text-[13px] text-slate-700">{'href' in r && r.href ? <a href={r.href} target="_blank" rel="noopener noreferrer" className="hover:underline">{r.name}</a> : r.name}{'note' in r && r.note && <span className="text-slate-500"> · {r.note}</span>}</div>
            <div className="mt-1 flex items-center gap-2">
              <span className="h-3 min-w-[3px] rounded-r-[4px] transition-[filter] group-hover:brightness-90" style={{ width: `${(r.value / max) * 82}%`, background: SERIES[0] }} aria-hidden />
              <span className="text-[13px] font-semibold tabular-nums text-slate-900">{format(r.value)}</span>
            </div>
          </li>
        ))}
      </ul>
    </Frame>
  );
}

/** Columns for a fixed run of slots, such as the hours of a day. */
export function Columns({ title, unit, rows, format = compact }: { title: string; unit: string; rows: { name: string; value: number }[]; format?: (n: number) => string }) {
  const [at, setAt] = useState<number | null>(null);
  const max = Math.max(1, ...rows.map((r) => r.value));
  const best = rows.findIndex((r) => r.value === max);
  return (
    <Frame title={title} table={{ head: ['Time', unit], rows: rows.map((r) => [r.name, format(r.value)]) }}>
      <div className="relative">
        <div className="flex h-40 items-end gap-[2px] border-b border-slate-200" onPointerLeave={() => setAt(null)}>
          {rows.map((r, i) => (
            <button key={r.name} type="button" aria-label={`${r.name}: ${format(r.value)} ${unit.toLowerCase()}`} onPointerEnter={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(null)} className="group flex h-full min-w-0 flex-1 items-end justify-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-slate-900">
              <span className="block w-full max-w-[24px] rounded-t-[4px] group-hover:brightness-90" style={{ height: `${r.value ? Math.max((r.value / max) * 100, 2) : 0}%`, background: SERIES[0] }} />
            </button>
          ))}
        </div>
        <div className="mt-1.5 flex justify-between text-[11px] text-slate-500"><span>{rows[0]?.name}</span><span>{rows[Math.floor(rows.length / 2)]?.name}</span><span>{rows[rows.length - 1]?.name}</span></div>
        <p className="mt-2 text-xs text-slate-600">{at !== null ? <><strong className="text-slate-900">{format(rows[at].value)}</strong> {unit.toLowerCase()} at {rows[at].name}</> : rows[best]?.value ? <>Most at {rows[best].name}: <strong className="text-slate-900">{format(max)}</strong></> : 'Nothing yet.'}</p>
      </div>
    </Frame>
  );
}

export function Stat({ label, value, hint, change, goodWhenUp = true }: { label: string; value: string; hint?: string; change?: { now: number; before: number }; goodWhenUp?: boolean }) {
  const diff = change && change.before ? ((change.now - change.before) / change.before) * 100 : null;
  const good = diff !== null && (diff >= 0) === goodWhenUp;
  return (
    <div className="studio-card p-5">
      <p className="text-[13px] font-medium text-slate-600">{label}</p>
      <p className="mt-1.5 text-[1.75rem] font-semibold leading-none tracking-tight text-slate-900">{value}</p>
      <p className="mt-2 min-h-[1rem] text-xs text-slate-500">
        {diff !== null && Math.abs(diff) >= 0.05 && <span className={cn('mr-1.5 font-semibold', good ? 'text-emerald-800' : 'text-red-800')}>{diff > 0 ? '▲' : '▼'} {Math.abs(diff).toFixed(diff > -10 && diff < 10 ? 1 : 0)}%</span>}
        {hint}
      </p>
    </div>
  );
}
export function Meter({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  const share = limit ? Math.min(used / limit, 1) : 0;
  const tone = share >= 1 ? '#dc3c3d' : share >= 0.8 ? '#b45309' : SERIES[0];
  return (
    <div>
      <div className="mb-1.5 flex justify-between gap-3 text-sm"><span className="text-slate-700">{label}</span><span className="tabular-nums text-slate-900"><strong>{compact(used)}</strong> {limit === null ? 'used, no limit' : `of ${compact(limit)}`}</span></div>
      {limit !== null && <div role="meter" aria-label={label} aria-valuenow={used} aria-valuemin={0} aria-valuemax={limit} className="h-2 overflow-hidden rounded-full" style={{ background: `${tone}26` }}><div className="h-full rounded-full" style={{ width: `${Math.max(share * 100, used ? 1.5 : 0)}%`, background: tone }} /></div>}
      {share >= 0.8 && <p className="mt-1 text-xs font-semibold text-slate-700">{share >= 1 ? 'The limit is reached.' : 'Close to the limit.'}</p>}
    </div>
  );
}
