import { createHash, randomBytes } from 'node:crypto';
import type { AuthError, SupabaseClient, User } from '@supabase/supabase-js';

/**
 * Two-step sign-in. Supabase Auth keeps the authenticator apps and checks their codes. What this file adds: someone who
 * uses it and has given only the first step counts as nobody, in every page, action and route. The database applies the
 * same rule by itself (supabase/migrations/20261223000400_two_step_sign_in.sql).
 */

interface Claims { aal?: string; amr?: { method: string; timestamp: number }[] }
/** Reads a session token without checking it. Only for tokens that Supabase Auth has just accepted. */
export function claimsOf(token: string | undefined): Claims {
  try { return JSON.parse(Buffer.from(token!.split('.')[1], 'base64url').toString()) as Claims; } catch { return {}; }
}
export const hasTwoStep = (user: Pick<User, 'factors'>) => (user.factors ?? []).some((f) => f.status === 'verified');
export const codeMissing = (user: Pick<User, 'factors'>, token: string | undefined) => hasTwoStep(user) && claimsOf(token).aal !== 'aal2';
/** True when a code was entered in the last ten minutes. Asked for before anything that weakens the protection. */
export const codeIsFresh = (token: string | undefined, now = Date.now()) => (claimsOf(token).amr ?? []).some((m) => m.method === 'totp' && now / 1000 - m.timestamp < 600);

export interface SignedIn {
  /** Whoever has finished signing in. */
  user: User | null;
  /** Someone who still has to enter their code. Never treat this as signed in. */
  waiting: User | null;
  token?: string;
  error: AuthError | null;
}
/** The one way to ask who is signed in. auth.getUser() alone does not notice a missing second step. */
export async function signedIn(client: Pick<SupabaseClient, 'auth'>): Promise<SignedIn> {
  const { data: { user }, error } = await client.auth.getUser(); // checked by Supabase Auth, token included
  if (!user) return { user: null, waiting: null, error };
  const token = (await client.auth.getSession()).data.session?.access_token;
  return codeMissing(user, token) ? { user: null, waiting: user, token, error: null } : { user, waiting: null, token, error: null };
}

/* Recovery codes: 80 random bits, so a plain hash is enough. Letters that look alike are left out and forgiven. */
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const newRecoveryCode = () => [...randomBytes(16)].map((b) => LETTERS[b & 31]).join('').replace(/(.{4})(?=.)/g, '$1-');
export const hashRecoveryCode = (userId: string, code: string) => createHash('sha256').update(`${userId}:${code.toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-Z]/g, '')}`).digest('hex');
