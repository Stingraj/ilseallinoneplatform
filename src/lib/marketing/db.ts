import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * The engine's database access. It uses the service role, which bypasses row-level security, so every query in the
 * engine and in public routes must carry the workspace it is about. Studio screens use the signed-in session instead.
 */
let shared: SupabaseClient | null = null;
export function service(): SupabaseClient {
  if (shared) return shared;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('SUPABASE_SERVICE_ROLE_KEY is not set, so the marketing engine cannot run.');
  shared = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return shared;
}
export const engineReady = () => Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);

export class DbError extends Error {
  readonly code: string;
  constructor(message: string, code = '') { super(message); this.code = code; }
}
/** True when trying again cannot help, because the data itself is wrong. A database that was out of reach for a moment is not that. */
export const lasting = (error: unknown) => !(error instanceof DbError) || /^(22|23|42|P0)/.test(error.code);

export async function must<T>(query: PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>): Promise<T> {
  const { data, error } = await query;
  if (error) throw new DbError(error.message, error.code);
  return data as T;
}
export async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await service().rpc(name, args);
  if (error) throw new DbError(`${name}: ${error.message}`, error.code);
  return data as T;
}
export const siteUrl = () => (process.env.NEXT_PUBLIC_SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'http://localhost:3000')).replace(/\/$/, '');

export async function inParallel<T>(items: T[], width: number, work: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(width, queue.length) }, async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item);
  }));
}
