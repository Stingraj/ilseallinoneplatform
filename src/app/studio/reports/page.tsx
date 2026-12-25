import Link from 'next/link';
import { Download } from 'lucide-react';
import { PageHeader } from '@/components/studio/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { requireOwnerPage } from '@/lib/studio/data';
import { dayIn, longDay } from '@/lib/studio/dates';
import { REPORTS, loadReport, parseRange, rangeInWords, reportName, type ReportName } from '@/lib/studio/reports';
import { studioSettings } from '@/lib/studio/settings';
import { cn } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const SHOWN = 200;

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ report?: string; from?: string; to?: string }> }) {
  const [params, client] = await Promise.all([searchParams, requireOwnerPage()]);
  const settings = await studioSettings(client);
  const name = reportName(params.report);
  const today = dayIn(settings.timezone);
  const range = parseRange(params.from, params.to, today);
  const report = await loadReport(client, name, range, settings);
  const year = Number(today.slice(0, 4));
  const link = (change: Partial<{ report: ReportName; from: string; to: string }>) => `?${new URLSearchParams({ report: name, ...range, ...change })}`;
  const cell = (value: string | number | null, i: number) => (value === null || value === '' ? '–' : report.numbers.includes(i) ? Number(value).toLocaleString('en-GB', { minimumFractionDigits: name === 'exhibitions' ? 0 : 2 }) : /^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? longDay(String(value), settings.locale) : value);
  const file = new URLSearchParams({ report: name, ...range });
  const chip = (on: boolean) => cn('rounded-full px-4 py-1.5 text-sm font-medium', on ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 hover:text-slate-900');

  return (
    <div className="space-y-6">
      <PageHeader title="Reports" description="Taken from your own records. The file opens in Excel, Numbers and Google Sheets." actions={<Button asChild variant="outline"><a href={`/studio/reports/export?${file}`}><Download className="mr-2 h-4 w-4" aria-hidden />Download as a table</a></Button>} />
      <nav aria-label="Reports" className="flex flex-wrap gap-2">
        {(Object.keys(REPORTS) as ReportName[]).map((r) => <Link key={r} href={link({ report: r })} aria-current={r === name ? 'page' : undefined} className={chip(r === name)}>{REPORTS[r]}</Link>)}
      </nav>
      <form key={`${range.from}${range.to}`} className="studio-card flex flex-wrap items-end gap-3 p-4">
        <input type="hidden" name="report" value={name} />
        <label className="text-sm font-medium">From<Input type="date" name="from" defaultValue={range.from} required className="mt-1" /></label>
        <label className="text-sm font-medium">To<Input type="date" name="to" defaultValue={range.to} required className="mt-1" /></label>
        <Button type="submit" className="bg-slate-900 text-white">Show</Button>
        <span className="flex gap-4 pb-2.5 text-sm text-slate-600 sm:ml-2">
          <Link href={link({ from: `${year}-01-01`, to: today })} className="underline">This year</Link>
          <Link href={link({ from: `${year - 1}-01-01`, to: `${year - 1}-12-31` })} className="underline">Last year</Link>
        </span>
      </form>

      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {report.facts.map((f, i) => <div key={i} className="studio-card p-4"><dt className="text-xs text-slate-500">{f.label}</dt><dd className="mt-1 font-studio text-xl font-semibold tabular-nums">{f.value}</dd></div>)}
      </dl>
      {report.rows.length === 0 ? <p className="studio-card p-6 text-sm text-slate-500">Nothing from {rangeInWords(range, settings.locale)}.</p> : (
        <div className="studio-card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">{REPORTS[name]}, {rangeInWords(range, settings.locale)}</caption>
            <thead className="border-b border-slate-100 text-xs text-slate-500"><tr>{report.header.map((h, i) => <th key={h} scope="col" className={cn('whitespace-nowrap px-4 py-3 font-medium', report.numbers.includes(i) && 'text-right')}>{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {report.rows.slice(0, SHOWN).map((row, r) => <tr key={r}>{row.map((value, i) => <td key={i} className={cn('px-4 py-3', report.numbers.includes(i) && 'text-right tabular-nums')}>{cell(value, i)}</td>)}</tr>)}
            </tbody>
          </table>
        </div>
      )}
      {report.rows.length > SHOWN && <p className="text-sm text-slate-500">The first {SHOWN} of {report.rows.length}. The download has all of them.</p>}
      {!report.complete && <p role="alert" className="text-sm text-red-700">There are more records than one report can hold. Choose fewer days: the totals above are not complete.</p>}
    </div>
  );
}
