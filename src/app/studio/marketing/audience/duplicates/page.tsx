import { PageHeader } from '@/components/studio/page-header';
import { requireMarketing } from '@/lib/marketing/context';
import type { Contact } from '@/lib/marketing/types';
import { Duplicates } from './duplicates';

export default async function DuplicatesPage() {
  const { client, workspace: w } = await requireMarketing('editor');
  const { data } = await client.rpc('mk_duplicates', { ws: w.id });
  // Two people can match for more than one reason. They are shown once, with all of them.
  const found = new Map<string, { a: string; b: string; reason: string }>();
  for (const p of (data ?? []) as { a: string; b: string; reason: string }[]) {
    const key = [p.a, p.b].sort().join();
    const known = found.get(key);
    if (known) known.reason += `, ${p.reason.charAt(0).toLowerCase()}${p.reason.slice(1)}`; else found.set(key, { ...p });
  }
  const pairs = [...found.values()].slice(0, 60);
  const ids = [...new Set(pairs.flatMap((p) => [p.a, p.b]))];
  const { data: people } = ids.length ? await client.from('mk_contacts').select('id, email, phone, first_name, last_name, status, tags, orders_count, last_open_at, created_at').in('id', ids) : { data: [] };
  const by = new Map(((people ?? []) as Contact[]).map((c) => [c.id, c]));
  return (
    <div className="space-y-6">
      <PageHeader title="Duplicates" description="Contacts that look like the same person. Merging keeps the history of both." />
      <Duplicates timezone={w.timezone} pairs={pairs.flatMap((p) => (by.has(p.a) && by.has(p.b) ? [{ a: by.get(p.a)!, b: by.get(p.b)!, reason: p.reason }] : []))} />
    </div>
  );
}
