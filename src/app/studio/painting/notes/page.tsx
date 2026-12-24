import type { Metadata } from 'next';
import { PageHeader } from '@/components/studio/page-header';
import { SetupNotice } from '@/components/studio/setup-notice';
import { loadPainting, PAINTING_HINT } from '../load';
import { NotesEditor } from '../painting-studio';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Helper notes' };

export default async function HelperNotesPage() {
  const desk = await loadPainting();
  return (
    <>
      <PageHeader title="Helper notes" description="The dolphin, the baby or the butterfly says one of these after a finished task, in the app and in the studio. They are kept in the studio’s own database. Everyone who can sign in to the studio can read this page." />
      {desk ? <NotesEditor initial={desk.notes} /> : <SetupNotice title="Notes are not set up yet">{PAINTING_HINT}</SetupNotice>}
    </>
  );
}
