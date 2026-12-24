import { HIDDEN_STATUSES, type Work } from './types.ts';

/** The address of a work on the website, or null when a visitor could not open it. */
export function publicLink(work: Pick<Work, 'is_public' | 'slug' | 'status'>, origin = window.location.origin): string | null {
  return work.is_public && work.slug && !HIDDEN_STATUSES.includes(work.status) ? `${origin}/artworks/${work.slug}` : null;
}
