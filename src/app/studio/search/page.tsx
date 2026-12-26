import Link from 'next/link';
import { PageHeader } from '@/components/studio/page-header';
import { Input } from '@/components/ui/input';
import { requireOwnerPage } from '@/lib/studio/data';
import { searchPattern } from '@/lib/studio/search';

export const dynamic = 'force-dynamic';

const AT_MOST = 20;
const joined = (...parts: unknown[]) => parts.filter(Boolean).join(', ');

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const client = await requireOwnerPage();
  const { q: raw } = await searchParams;
  const q = String(Array.isArray(raw) ? raw[0] : raw ?? '').trim().slice(0, 80);
  const like = searchPattern(q);
  const any = (...columns: string[]) => columns.map((c) => `${c}.ilike.${like}`).join(',');

  const results = q ? await Promise.all([
    client.from('artworks').select('id, title, year, status').or(any('title', 'medium', 'inventory_number', 'series')).order('title').limit(AT_MOST),
    client.from('contacts').select('id, name, email').or(any('name', 'email', 'company')).order('name').limit(AT_MOST),
    client.from('exhibitions').select('id, title, venue, start_date').or(any('title', 'venue', 'location')).order('start_date', { ascending: false }).limit(AT_MOST),
    client.from('enquiries').select('id, name, email, message').neq('status', 'spam').or(any('name', 'email', 'message')).order('created_at', { ascending: false }).limit(AT_MOST),
    client.from('invoices').select('id, invoice_number, status, buyer').or(any('invoice_number', 'buyer->>name')).order('issue_date', { ascending: false }).limit(AT_MOST),
  ]) : null;
  const groups = results && [
    { name: 'Artworks', error: results[0].error, rows: (results[0].data ?? []).map((a) => ({ href: `/studio/archive/${a.id}`, title: a.title, note: joined(a.year, a.status) })) },
    { name: 'Collectors', error: results[1].error, rows: (results[1].data ?? []).map((c) => ({ href: `/studio/collectors/${c.id}`, title: c.name || c.email, note: c.name && c.email })) },
    { name: 'Exhibitions', error: results[2].error, rows: (results[2].data ?? []).map((x) => ({ href: `/studio/exhibitions/${x.id}`, title: x.title, note: joined(x.venue, x.start_date) })) },
    { name: 'Enquiries', error: results[3].error, rows: (results[3].data ?? []).map((e) => ({ href: '/studio/enquiries', title: e.name || e.email, note: String(e.message ?? '').slice(0, 90) })) },
    { name: 'Invoices & quotes', error: results[4].error, rows: (results[4].data ?? []).map((i) => ({ href: `/studio/invoices#${i.id}`, title: i.invoice_number, note: joined((i.buyer as { name?: string } | null)?.name, i.status) })) },
  ];
  const found = groups?.filter((g) => g.rows.length || g.error) ?? [];

  return (
    <div className="space-y-6">
      <PageHeader title={q ? `Results for “${q}”` : 'Search'} description={q && !found.length ? 'Nothing found. Try a shorter word, or part of a name.' : 'Artworks, collectors, exhibitions, enquiries and invoices.'} />
      <form action="/studio/search" role="search" className="max-w-md lg:hidden"><Input type="search" name="q" defaultValue={q} maxLength={80} aria-label="Search the studio" placeholder="Search the studio" autoFocus={!q} /></form>
      <div className="grid gap-5 lg:grid-cols-2">
        {found.map((g) => (
          <section key={g.name} className="studio-card p-5" aria-label={g.name}>
            <h2 className="mb-2 font-studio text-lg font-semibold">{g.name}</h2>
            {g.error ? <p className="text-sm text-slate-500">Could not be searched right now.</p> : (
              <ul className="divide-y divide-slate-100">
                {g.rows.map((r, i) => (
                  <li key={i}><Link href={r.href} className="block py-2.5"><span className="block text-sm font-medium text-slate-900 hover:underline">{r.title}</span>{r.note && <span className="block truncate text-xs text-slate-500">{r.note}</span>}</Link></li>
                ))}
              </ul>
            )}
            {g.rows.length === AT_MOST && <p className="mt-2 text-xs text-slate-500">The first {AT_MOST}. Add a word to see fewer.</p>}
          </section>
        ))}
      </div>
    </div>
  );
}
