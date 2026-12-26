import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { PageHeader } from '@/components/studio/page-header';
import { SetupNotice } from '@/components/studio/setup-notice';
import { MIGRATION_HINT, requireOwnerPage } from '@/lib/studio/data';
import { worksOfShow } from '@/lib/studio/exhibitions';
import { slugify } from '@/lib/slug';
import { formatExhibitionDates } from '@/lib/website/dates';
import { ExhibitionForm } from '../exhibition-form';
import { Catalogue, InvitationCard } from '../extras';

export const dynamic = 'force-dynamic';

export default async function ExhibitionEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await requireOwnerPage();
  const isNew = id === 'new';
  const [{ data: exhibition }, { data: artworks }, works] = await Promise.all([
    isNew ? Promise.resolve({ data: null }) : supabase.from('exhibitions').select('*').eq('id', id).maybeSingle(),
    supabase.from('artworks').select('id, title, image_url, year').order('title'),
    isNew ? [] : worksOfShow(supabase, id),
  ]);
  if (!isNew && !exhibition) notFound();

  // Probe for the publishing column added by the Studio migration.
  const probe = await supabase.from('exhibitions').select('is_published').limit(1);
  const canPublish = !probe.error;
  const campaign: string | null = exhibition?.invitation_campaign_id ?? null;
  const invitation = campaign ? (await supabase.from('mk_campaigns').select('status').eq('id', campaign).maybeSingle()).data : null;

  return (
    <div className="space-y-6">
      <Link href="/studio/exhibitions" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" aria-hidden />Exhibitions</Link>
      <PageHeader title={isNew ? 'New exhibition' : exhibition!.title} description="Details, dates and the works on show." />
      {!canPublish && <SetupNotice title="Publishing is waiting for the database update">{MIGRATION_HINT}</SetupNotice>}
      <section className="studio-card p-6">
        <ExhibitionForm
          key={exhibition?.updated_at ?? 'new'}
          canPublish={canPublish}
          artworks={artworks ?? []}
          initial={exhibition ? { ...exhibition, artwork_ids: works.map((w) => w.id) } : undefined}
        />
      </section>
      {exhibition && (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <Catalogue
            ids={works.map((w) => w.id)}
            title={exhibition.title}
            subtitle={[[exhibition.venue, exhibition.location].filter(Boolean).join(', '), formatExhibitionDates({ startDate: exhibition.start_date, endDate: exhibition.end_date })].filter(Boolean).join('\n')}
            file={`${slugify(exhibition.title) || 'catalogue'}.pdf`}
          />
          <InvitationCard id={exhibition.id} campaign={invitation ? campaign : null} sent={Boolean(invitation && invitation.status !== 'draft')} />
        </div>
      )}
      {exhibition?.is_published && exhibition.slug && (
        <a href={`/exhibitions/${exhibition.slug}`} target="_blank" rel="noreferrer" className="text-sm font-medium text-slate-600 underline">View on the website</a>
      )}
    </div>
  );
}
