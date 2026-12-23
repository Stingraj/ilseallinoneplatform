import { PageHeader } from '@/components/studio/page-header';
import { requireMarketing } from '@/lib/marketing/context';
import { NewJourney } from './new-journey';

export default async function NewJourneyPage() {
  const { workspace } = await requireMarketing('editor');
  return <div className="space-y-6"><PageHeader title="New journey" description="Pick a recipe and change the words, or build your own." /><NewJourney brand={workspace.brand} /></div>;
}
