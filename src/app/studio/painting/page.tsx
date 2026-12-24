import type { Metadata } from 'next';
import { PageHeader } from '@/components/studio/page-header';
import { SetupNotice } from '@/components/studio/setup-notice';
import { loadPainting, PAINTING_HINT } from './load';
import { PaintingStudio } from './painting-studio';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Painting' };

export default async function PaintingPage() {
  const desk = await loadPainting();
  return (
    <>
      <PageHeader title="Painting" description="What is on the easel, one photo a day, and your painting time." />
      {desk ? <PaintingStudio initial={desk} /> : <SetupNotice title="The painting diary is not set up yet">{PAINTING_HINT}</SetupNotice>}
    </>
  );
}
