'use server';

import type { SupabaseClient, User } from '@supabase/supabase-js';
import { codeIsFresh, hashRecoveryCode, hasTwoStep, newRecoveryCode, signedIn } from '@/lib/auth/two-step';
import type { Result } from '@/lib/marketing/context';
import { must, service } from '@/lib/marketing/db';
import { under } from '@/lib/marketing/public';
import { createClient } from '@/lib/supabase/server';

/* Two-step sign-in. Turning it on and entering codes happens in the browser, directly with Supabase Auth. */

const FAILED = 'That did not work. Try again.';
const report = (error: unknown): { ok: false; error: string } => { console.error('Account', error instanceof Error ? error.message : error); return { ok: false, error: FAILED }; };

/** Shown in the activity list of every workspace the person belongs to. */
async function note(user: User, action: string): Promise<void> {
  const rows = await must<{ workspace_id: string }[]>(service().from('mk_members').select('workspace_id').eq('user_id', user.id));
  if (rows.length) await must(service().from('mk_audit_log').insert(rows.map((r) => ({ workspace_id: r.workspace_id, actor_email: user.email, action }))));
}
/** The person, if they entered a code of their authenticator app within the last minutes. */
async function confirmed(): Promise<{ client: SupabaseClient; user: User } | null> {
  const client = (await createClient()) as unknown as SupabaseClient;
  const { user, token } = await signedIn(client);
  return user && hasTwoStep(user) && codeIsFresh(token) ? { client, user } : null;
}
const AGAIN = 'Enter a new code from your authenticator app first.';

/** Makes a new recovery code and forgets the old one. It is shown once: only its hash is kept. */
export async function createRecoveryCode(): Promise<Result<string>> {
  try {
    const me = await confirmed();
    if (!me) return { ok: false, error: AGAIN };
    const code = newRecoveryCode();
    const before = await must<{ user_id: string } | null>(service().from('recovery_codes').select('user_id').eq('user_id', me.user.id).maybeSingle());
    await must(service().from('recovery_codes').upsert({ user_id: me.user.id, code_hash: hashRecoveryCode(me.user.id, code), created_at: new Date().toISOString() }));
    await note(me.user, before ? 'New recovery code for two-step sign-in' : 'Two-step sign-in turned on');
    return { ok: true, data: code };
  } catch (error) { return report(error); }
}

export async function turnOffTwoStep(): Promise<Result> {
  try {
    const me = await confirmed();
    if (!me) return { ok: false, error: AGAIN };
    for (const factor of me.user.factors ?? []) {
      const { error } = await me.client.auth.mfa.unenroll({ factorId: factor.id });
      if (error) throw error;
    }
    await must(service().from('recovery_codes').delete().eq('user_id', me.user.id));
    await note(me.user, 'Two-step sign-in turned off');
    return { ok: true, data: undefined };
  } catch (error) { return report(error); }
}

/** For a lost phone: the password was right, and the recovery code takes the place of the authenticator app, which is removed. */
export async function recoverAccount(code: string): Promise<Result> {
  try {
    const { waiting } = await signedIn(await createClient());
    if (!waiting) return { ok: false, error: 'Sign in with your email and password first.' };
    if (!(await under(`recovery:${waiting.id}`, 5, 60))) return { ok: false, error: 'Too many attempts. Try again in an hour.' };
    const known = typeof code === 'string' && code.length < 100 ? await must<{ user_id: string } | null>(service().from('recovery_codes').select('user_id').eq('user_id', waiting.id).eq('code_hash', hashRecoveryCode(waiting.id, code)).maybeSingle()) : null;
    if (!known) return { ok: false, error: 'That is not your recovery code.' };
    // The code goes last, so that it still works if something fails on the way.
    for (const factor of waiting.factors ?? []) {
      const { error } = await service().auth.admin.mfa.deleteFactor({ userId: waiting.id, id: factor.id });
      if (error) throw error;
    }
    await must(service().from('recovery_codes').delete().eq('user_id', waiting.id));
    await note(waiting, 'Signed in with a recovery code; two-step sign-in is off');
    return { ok: true, data: undefined };
  } catch (error) { return report(error); }
}
