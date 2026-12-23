'use client';

import Link from 'next/link';
import { useState } from 'react';
import { FileUp } from 'lucide-react';
import { toast } from 'sonner';
import { importContacts, type ImportReport } from '@/app/actions/marketing-admin';
import type { Result } from '@/lib/marketing/context';
import { useResources } from '@/components/marketing/resources';
import { buttonClass } from '@/components/marketing/style';
import { Btn, CheckField, Panel, SelectField, TagsField } from '@/components/marketing/ui';
import { guessColumn, parseCsv } from '@/lib/marketing/csv';

const TARGETS = [['', 'Leave out'], ['email', 'Email'], ['first_name', 'First name'], ['last_name', 'Last name'], ['full_name', 'Full name'], ['phone', 'Phone'], ['tags', 'Tags (separated by commas)'], ['language', 'Language'], ['country', 'Country (two letters)'], ['city', 'City'], ['birthday', 'Birthday']];

export function ImportWizard() {
  const { lists, tags, fields } = useResources();
  const [file, setFile] = useState<{ name: string; head: string[]; rows: string[][] } | null>(null);
  const [map, setMap] = useState<string[]>([]);
  const [o, setO] = useState({ status: '' as '' | 'subscribed' | 'transactional' | 'unsubscribed', agreed: false, tags: [] as string[], list: '', overwrite: true });
  const [progress, setProgress] = useState<number | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);

  const read = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 25_000_000) return toast.error('This file is larger than 25 MB. Split it first.');
    const bytes = new Uint8Array(await f.arrayBuffer());
    let text: string;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { text = new TextDecoder('windows-1252').decode(bytes); } // files from older versions of Excel
    const [head = [], ...rows] = parseCsv(text);
    if (!rows.length) return toast.error('No rows were found. Save the sheet as CSV and try again.');
    setMap(head.map((h) => {
      const own = fields.find((x) => [x.key, x.label.toLowerCase()].includes(h.trim().toLowerCase()));
      return guessColumn(h) || (own ? `field:${own.key}` : '');
    }));
    setReport(null);
    setFile({ name: f.name, head, rows });
  };
  const start = async () => {
    if (!file || !o.status) return;
    const rows = file.rows.map((cells, i) => {
      const row: Record<string, unknown> = { _row: i + 2 };
      const extra: Record<string, string> = {};
      map.forEach((to, c) => {
        const v = (cells[c] ?? '').trim();
        if (!to || !v) return;
        if (to === 'tags') row.tags = v.split(/[,;|]/).map((t) => t.trim()).filter(Boolean).slice(0, 50);
        else if (to === 'full_name') { const [first, ...rest] = v.split(/\s+/); row.first_name ??= first; row.last_name ??= rest.join(' '); }
        else if (to.startsWith('field:')) extra[to.slice(6)] = v.slice(0, 1000);
        else row[to] = v.slice(0, 254);
      });
      return Object.keys(extra).length ? { ...row, fields: extra } : row;
    });
    const sum: ImportReport = { created: 0, updated: 0, skipped: 0, errors: [] };
    let importId: string | null = null;
    setProgress(0);
    for (let at = 0; at < rows.length; at += 500) {
      const r: Result<ImportReport & { importId: string | null }> = await importContacts(rows.slice(at, at + 500), { status: o.status, tags: o.tags, listId: o.list || null, overwrite: o.overwrite, filename: file.name, importId }).catch(() => ({ ok: false as const, error: 'The connection was lost.' }));
      if (!r.ok) { toast.error(`${r.error} ${sum.created + sum.updated} contacts were saved before that. You can run the same file again: nobody is added twice.`); break; }
      importId = r.data.importId;
      sum.created += r.data.created; sum.updated += r.data.updated; sum.skipped += r.data.skipped; sum.errors.push(...r.data.errors);
      setProgress(Math.min(at + 500, rows.length) / rows.length);
    }
    setProgress(null);
    setReport({ ...sum, errors: sum.errors.slice(0, 50) });
  };

  if (report) return (
    <Panel title="Done">
      <p className="text-sm text-slate-700"><strong>{report.created}</strong> new, <strong>{report.updated}</strong> updated, <strong>{report.skipped}</strong> skipped.</p>
      {report.errors.length > 0 && <ul className="mt-4 max-h-64 space-y-1 overflow-y-auto rounded-xl bg-slate-50 p-4 text-sm text-slate-700">{report.errors.map((e, i) => <li key={i}>Row {e.row}: {e.value || 'empty'} ({e.reason.toLowerCase()})</li>)}</ul>}
      <div className="mt-5 flex gap-2"><Link href="/studio/marketing/audience" className={buttonClass()}>See your audience</Link><Btn variant="secondary" onClick={() => { setFile(null); setReport(null); }}>Another file</Btn></div>
    </Panel>
  );
  if (!file) return (
    <label onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); read(e.dataTransfer.files[0]); }} className="studio-card flex cursor-pointer flex-col items-center gap-3 border-2 border-dashed border-slate-300 p-14 text-center hover:border-slate-900 focus-within:border-slate-900">
      <FileUp className="h-8 w-8 text-slate-500" aria-hidden /><span className="font-semibold text-slate-900">Choose a CSV file or drop it here</span><span className="text-sm text-slate-500">The first row should hold the column names.</span>
      <input type="file" accept=".csv,.tsv,.txt,text/csv" className="sr-only" onChange={(e) => read(e.target.files?.[0])} />
    </label>
  );
  const ready = map.includes('email') && o.status && (o.status !== 'subscribed' || o.agreed);
  return (
    <div className="space-y-6">
      <Panel title={`${file.name}: ${file.rows.length.toLocaleString('en-GB')} rows`} actions={<Btn small variant="ghost" onClick={() => setFile(null)}>Another file</Btn>}>
        <div className="relative overflow-x-auto"><table className="w-full min-w-[560px] text-sm"><thead className="text-left text-xs text-slate-600"><tr><th scope="col" className="py-2 pr-3 font-semibold">Column in your file</th><th scope="col" className="px-3 py-2 font-semibold">Examples</th><th scope="col" className="px-3 py-2 font-semibold">Goes to</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{file.head.map((h, i) => <tr key={i}><td className="py-2 pr-3 font-medium text-slate-900">{h || `Column ${i + 1}`}</td><td className="max-w-[14rem] truncate px-3 text-slate-500">{file.rows.slice(0, 3).map((r) => r[i]).filter(Boolean).join(', ')}</td><td className="w-64 px-3 py-2"><SelectField hideLabel label={`Where ${h} goes`} value={map[i] ?? ''} onChange={(e) => setMap(map.map((x, j) => (j === i ? e.target.value : x)))} options={[...TARGETS.map(([value, label]) => ({ value, label })), ...fields.map((f) => ({ value: `field:${f.key}`, label: f.label }))]} /></td></tr>)}</tbody></table></div>
        {!map.includes('email') && <p className="mt-3 text-sm font-medium text-red-800">Choose which column holds the email address.</p>}
      </Panel>
      <Panel title="What may you send them?">
        <div role="radiogroup" aria-label="Status of these contacts" className="space-y-3">
          {([['subscribed', 'They agreed to marketing emails', 'For people who signed up with you.'], ['transactional', 'They did not agree', 'Customers and contacts who only get receipts and personal messages.'], ['unsubscribed', 'They unsubscribed elsewhere', 'Keeps them from being contacted by mistake.']] as const).map(([value, label, hint]) => (
            <label key={value} className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-4 has-[:checked]:border-slate-900"><input type="radio" name="status" value={value} checked={o.status === value} onChange={() => setO({ ...o, status: value })} className="mt-0.5 h-4 w-4 accent-slate-900" /><span><span className="block text-sm font-semibold text-slate-900">{label}</span><span className="text-sm text-slate-600">{hint}</span></span></label>
          ))}
        </div>
        {o.status === 'subscribed' && <div className="mt-4"><CheckField checked={o.agreed} onChange={(agreed) => setO({ ...o, agreed })} label="I can show that these people gave permission. The list was not bought or collected from websites." /></div>}
        <div className="mt-5 grid gap-5 sm:grid-cols-2"><TagsField label="Give everyone these tags" value={o.tags} suggestions={tags} onChange={(t) => setO({ ...o, tags: t })} /><SelectField label="Add to a list" value={o.list} onChange={(e) => setO({ ...o, list: e.target.value })} options={[{ value: '', label: 'No list' }, ...lists.map((l) => ({ value: l.id, label: l.name }))]} /></div>
        <div className="mt-5"><CheckField label="Replace what is already stored" hint="When off, only empty details are filled in for contacts you already have." checked={o.overwrite} onChange={(overwrite) => setO({ ...o, overwrite })} /></div>
      </Panel>
      <div className="flex items-center gap-4"><Btn busy={progress !== null} disabled={!ready} onClick={start}>Import {file.rows.length.toLocaleString('en-GB')} rows</Btn>{progress !== null && <span role="status" className="text-sm text-slate-600">{Math.round(progress * 100)}% done. Keep this page open.</span>}</div>
    </div>
  );
}
