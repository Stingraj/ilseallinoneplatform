import 'server-only';
import { PAINTING_FILE, readPainting } from '@/lib/app/server';
import type { PaintingDesk } from '@/lib/app/types';
import { isMissingSchema, requireOwnerPage } from '@/lib/studio/data';
import type { SupabaseClient } from '@supabase/supabase-js';

export const PAINTING_HINT = `Apply supabase/migrations/${PAINTING_FILE} to enable this. DEPLOYMENT.md has the steps.`;
/** null: the database file has not been run yet. */
export async function loadPainting(client?: Awaited<ReturnType<typeof requireOwnerPage>>): Promise<PaintingDesk | null> {
  const owner = client ?? (await requireOwnerPage());
  try { return await readPainting(owner as unknown as SupabaseClient); } catch (error) { if (isMissingSchema(error as { code?: string; message?: string })) return null; throw error; }
}
