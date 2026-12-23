'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { recoverAccount } from '@/app/actions/account';
import { Btn, TextField, useAct } from '@/components/marketing/ui';
import { codeProblem } from '@/lib/auth/code-errors';
import { createClient } from '@/lib/supabase/client';

export function CodeForm({ apps, email, next }: { apps: string[]; email: string; next: string }) {
  const supabase = useMemo(() => createClient(), []);
  const [lost, setLost] = useState(!apps.length);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [leaving, setLeaving] = useState(false);
  const { busy, run } = useAct();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const go = (to: string) => { setLeaving(true); window.location.href = to; };
    if (lost) { run(() => recoverAccount(code), { failed: setError, then: () => go('/studio/account?recovered=1') }); return; }
    run(async () => {
      let problem = '';
      for (const factorId of apps) {
        const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.replace(/\D/g, '') });
        if (!error) return { ok: true as const, data: undefined };
        problem = codeProblem(error);
      }
      return { ok: false as const, error: problem };
    }, { failed: (text) => { setError(text); setCode(''); }, then: () => go(next) });
  };
  const change = (on: boolean) => { setLost(on); setCode(''); setError(''); };

  return (
    <form onSubmit={submit} className="space-y-4">
      <p className="text-sm text-slate-600">{lost ? 'Enter the recovery code you saved when you turned on two-step sign-in. It turns two-step sign-in off, so that you can set it up again on your new phone.' : 'Open the authenticator app on your phone and enter the 6 digits it shows.'}</p>
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-900">{error}</p>}
      {lost
        ? <TextField key="recovery" label="Recovery code" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="XXXX-XXXX-XXXX-XXXX" required autoFocus />
        : <TextField key="code" label="Code" value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" pattern="\s*(\d\s*){6}" title="6 digits" maxLength={12} required autoFocus />}
      <Btn type="submit" busy={busy || leaving} className="w-full">Continue</Btn>
      <div className="flex flex-wrap justify-between gap-x-4 gap-y-2 text-sm">
        {apps.length > 0 && <button type="button" onClick={() => change(!lost)} className="py-1 font-semibold text-slate-900 underline">{lost ? 'Use my authenticator app' : 'I lost my phone'}</button>}
        <button type="button" onClick={async () => { setLeaving(true); await supabase.auth.signOut({ scope: 'local' }); window.location.href = `/login?next=${encodeURIComponent(next)}`; }} className="py-1 text-slate-600 underline">Use another account</button>
      </div>
      {email && <p className="text-xs text-slate-500">Signing in as {email}</p>}
    </form>
  );
}
