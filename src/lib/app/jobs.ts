import type { Change, Snapshot, Work, WorkFields } from './types.ts';

/** A change that waits on the phone until the studio has confirmed it. */
export type Job = { key: string; at: string; error?: string } & (
  | { kind: 'change'; change: Change }
  /** A new work (fields given), or a new photo for a work that exists. The photo is kept as plain bytes, which every phone can store. */
  | { kind: 'work'; id: string; fields: WorkFields | null; photoId: string | null; photo: ArrayBuffer | null }
);
export type NewJob = Job extends infer J ? (J extends Job ? Omit<J, 'key' | 'at' | 'error'> : never) : never;

/** The work, message or reminder a job is about. */
export const subject = (job: Job): string => (job.kind === 'work' ? job.id : job.change.id);
/** Marks a picture that is still only on this phone. The app shows it from the waiting job. */
export const WAITING = 'waiting:';

/** What the studio will look like once this job is done. The app shows that straight away. */
export function applyJob(s: Snapshot, job: Job): Snapshot {
  const patch = <T extends { id: string }>(list: T[], id: string, values: Partial<T>) => list.map((x) => (x.id === id ? { ...x, ...values } : x));
  if (job.kind === 'work') {
    const image_url = job.photoId ? WAITING + job.photoId : null;
    if (!job.fields) return { ...s, works: patch<Work>(s.works, job.id, { image_url }) };
    if (s.works.some((w) => w.id === job.id)) return s;
    const work: Work = { ...job.fields, id: job.id, slug: null, series: null, image_url, created_at: job.at };
    return { ...s, works: [work, ...s.works] };
  }
  const c = job.change;
  switch (c.type) {
    case 'work': return { ...s, works: patch<Work>(s.works, c.id, c.fields) };
    case 'sold': return { ...s, works: patch<Work>(s.works, c.id, { status: 'Sold' }) };
    case 'enquiry': return { ...s, enquiries: patch(s.enquiries, c.id, { status: c.status }) };
    case 'reply': return {
      ...s,
      enquiries: s.enquiries.map((e) => (e.id !== c.id || e.replies.some((r) => r.id === c.replyId) ? e : { ...e, status: 'replied', replies: [...e.replies, { id: c.replyId, text: c.text, at: job.at }] })),
    };
    case 'reminder': return s.reminders.some((r) => r.id === c.id) ? s : { ...s, reminders: [...s.reminders, { id: c.id, title: c.title, due_date: c.due_date, done: false, related_type: c.related_type, related_id: c.related_id }] };
    case 'reminder-done': return { ...s, reminders: patch(s.reminders, c.id, { done: c.done }) };
    case 'reminder-remove': return { ...s, reminders: s.reminders.filter((r) => r.id !== c.id) };
  }
}

/** Jobs that were refused do not count: the app shows what is true, and the refused change next to it. */
export const withJobs = (s: Snapshot, jobs: Job[]): Snapshot => jobs.reduce((now, job) => (job.error && !isNewWork(job) ? now : applyJob(now, job)), s);
/** A new work that was refused still has to be visible, or its photo would seem lost. */
const isNewWork = (job: Job) => job.kind === 'work' && Boolean(job.fields);

/** The next job to send: in order, but a refused job holds back only what came after it for the same thing. */
export function nextJob(jobs: Job[]): Job | undefined {
  const held = new Set<string>();
  for (const job of jobs) {
    if (job.error) held.add(subject(job));
    else if (!held.has(subject(job))) return job;
  }
  return undefined;
}
