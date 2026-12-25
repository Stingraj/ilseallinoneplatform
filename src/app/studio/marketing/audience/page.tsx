import Link from 'next/link';
import { Copy, Plus, Upload, Users } from 'lucide-react';
import { EmptyState } from '@/components/studio/empty-state';
import { PageHeader } from '@/components/studio/page-header';
import { FilterSelect, Pager, SearchBox } from '@/components/marketing/list-tools';
import { ResourcesProvider } from '@/components/marketing/resources';
import { buttonClass, compact } from '@/components/marketing/style';
import { requireMarketing } from '@/lib/marketing/context';
import { allowanceOf, loadResources } from '@/lib/marketing/resources';
import { likeOf } from '@/lib/marketing/export';
import type { Contact } from '@/lib/marketing/types';
import { AudienceTable } from './audience-table';
import { AddContact, ListsPanel } from './audience-tools';

const SIZE = 50;
type Filters = { q?: string; status?: string; tag?: string; list?: string; segment?: string; page?: string };

export default async function AudiencePage({ searchParams }: { searchParams: Promise<Filters> }) {
  const m = await requireMarketing();
  const { client, workspace: w, role } = m;
  const f = await searchParams;
  const page = Math.max(Number(f.page) || 1, 1);
  const resources = await loadResources(m);
  const columns = 'id, email, phone, first_name, last_name, status, sms_status, tags, lifecycle, score, engagement, total_spent, last_open_at, created_at';
  let contacts: Contact[] = [];
  let total = 0;
  const segment = resources.segments.find((s) => s.id === f.segment);
  if (segment) {
    const { data: row } = await client.from('mk_segments').select('rules').eq('id', segment.id).single();
    const [people, count] = await Promise.all([client.rpc('mk_segment_contacts', { ws: w.id, rules: row!.rules, p_limit: SIZE, p_offset: (page - 1) * SIZE }), client.rpc('mk_segment_count', { ws: w.id, rules: row!.rules })]);
    contacts = (people.data ?? []) as Contact[];
    total = Number(count.data ?? 0);
  } else {
    const inList = f.list && resources.lists.some((l) => l.id === f.list) ? f.list : null;
    let query = client.from('mk_contacts').select(inList ? `${columns}, mk_list_members!inner(list_id)` : columns, { count: 'exact' }).eq('workspace_id', w.id);
    if (inList) query = query.eq('mk_list_members.list_id', inList);
    if (f.status) query = query.eq('status', f.status);
    if (f.tag) query = query.contains('tags', [f.tag]);
    if (f.q) { const like = likeOf(f.q); query = query.or(`email.ilike.${like},first_name.ilike.${like},last_name.ilike.${like},phone.ilike.${like}`); }
    const r = await query.order('created_at', { ascending: false }).range((page - 1) * SIZE, page * SIZE - 1);
    contacts = (r.data ?? []) as unknown as Contact[];
    total = r.count ?? 0;
  }
  const allowance = await allowanceOf(m);
  const filtered = Boolean(f.q || f.status || f.tag || f.list || f.segment);
  const query = new URLSearchParams(Object.entries(f).filter(([k, v]) => v && k !== 'page') as [string, string][]);
  return (
    <ResourcesProvider value={resources}>
      <div className="space-y-6">
        <PageHeader title="Audience" description={`${compact(allowance?.contacts ?? total)} contacts${allowance?.contact_limit ? ` of ${compact(allowance.contact_limit)} on your plan` : ''}.`} actions={<><a href={`/studio/marketing/export?what=contacts&${query}`} className={buttonClass('secondary')}>Download CSV</a>{role !== 'viewer' && <><Link href="/studio/marketing/audience/duplicates" className={buttonClass('secondary')}><Copy className="h-4 w-4" aria-hidden /> Duplicates</Link><Link href="/studio/marketing/audience/import" className={buttonClass()}><Upload className="h-4 w-4" aria-hidden /> Import</Link></>}</>} />
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_280px]">
          <div className="min-w-0 space-y-4">
            <div className="flex flex-wrap gap-3">
              <SearchBox label="Search name, email or phone" />
              <FilterSelect name="status" label="Status" options={[{ value: '', label: 'Any status' }, { value: 'subscribed', label: 'Subscribed' }, { value: 'pending', label: 'Not confirmed yet' }, { value: 'unsubscribed', label: 'Unsubscribed' }, { value: 'cleaned', label: 'Bounced' }, { value: 'transactional', label: 'Receipts only' }]} />
              <FilterSelect name="segment" label="Segment" options={[{ value: '', label: 'Any segment' }, ...resources.segments.map((s) => ({ value: s.id, label: s.name }))]} />
              <FilterSelect name="tag" label="Tag" options={[{ value: '', label: 'Any tag' }, ...resources.tags.map((t) => ({ value: t, label: t }))]} />
            </div>
            {contacts.length ? <div className="studio-card overflow-hidden"><AudienceTable contacts={contacts} currency={w.currency} timezone={w.timezone} mayEdit={role !== 'viewer'} /><Pager page={page} size={SIZE} total={total} /></div>
              : <EmptyState icon={Users} title={filtered ? 'Nobody matches' : 'Your audience is empty'} action={!filtered && role !== 'viewer' && <Link href="/studio/marketing/audience/import" className={buttonClass()}><Plus className="h-4 w-4" aria-hidden /> Import contacts</Link>}>{filtered ? 'Try fewer filters.' : 'Import a file, add someone by hand, or put a sign-up form on your website.'}</EmptyState>}
          </div>
          <aside className="space-y-4">{role !== 'viewer' && <AddContact />}<ListsPanel lists={resources.lists} fields={resources.fields} current={f.list ?? ''} /></aside>
        </div>
      </div>
    </ResourcesProvider>
  );
}
