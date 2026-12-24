import { praise } from '@/lib/app/helper';
import type { Job } from '@/lib/app/jobs';
import { pickNote } from '@/lib/app/painting';
import { getState, setHelper } from '@/lib/app/store';
import type { HelperNote } from '@/lib/app/types';

export interface Said { text: string; big: boolean; note: HelperNote | null; at: string }

/** What the character says about something that was just done, with a note from somebody close if there are any. */
export function react(job: Job): Said | null {
  const { view, helper } = getState();
  const said = view && praise(job, view);
  if (!said) return null;
  const next = pickNote(view.notes, helper.heard);
  if (next) setHelper({ heard: next.heard });
  return { ...said, note: next?.note ?? null, at: job.key };
}
