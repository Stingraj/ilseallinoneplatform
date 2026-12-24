import type { NewJob } from '@/lib/app/jobs';
import type { PaintingDesk } from '@/lib/app/types';

/** What the painting screens work with. The phone keeps changes and sends them later; the studio on a computer sends them at once. */
export interface Desk extends PaintingDesk {
  /** Fails with a message a person can read. */
  send: (job: NewJob) => Promise<void>;
  photo: (painting: string, photo: string) => string;
  /** Where a finished painting is added to the works. */
  addWork: (painting: string) => string;
}
