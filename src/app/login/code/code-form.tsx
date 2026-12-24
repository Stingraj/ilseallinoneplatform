'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { recoverAccount } from '@/app/actions/account';
import { useAct } from '@/components/marketing/ui';
import { Btn, Field, Notice } from '@/components/phone/ui';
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
    <form onSubmit={submit} className="flex flex-col gap-5">
      <p className="text-[17px] leading-snug text-stone">{lost ? 'Enter the recovery code you saved when you turned on two-step sign-in. It turns two-step sign-in off, so that you can set it up again on your new phone.' : 'Open the authenticator app on your phone and enter the 6 digits it shows.'}</p>
      {error && <Notice tone="problem">{error}</Notice>}
      {lost
        ? <Field key="recovery" label="Recovery code" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="XXXX-XXXX-XXXX-XXXX" required autoFocus />
        : <Field key="code" label="Code" value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" pattern="\s*(\d\s*){6}" title="6 digits" maxLength={12} required autoFocus />}
      <Btn type="submit" look="main" disabled={busy || leaving}>{busy || leaving ? 'One moment' : 'Continue'}</Btn>
      <div className="flex flex-wrap justify-between gap-x-4">
        {apps.length > 0 && <Btn look="quiet" onClick={() => change(!lost)}>{lost ? 'Use my authenticator app' : 'I lost my phone'}</Btn>}
        <Btn look="quiet" onClick={async () => { setLeaving(true); await supabase.auth.signOut({ scope: 'local' }); window.location.href = `/login?next=${encodeURIComponent(next)}`; }}>Use another account</Btn>
      </div>
      {email && <p className="break-words text-[15px] text-stone">Signing in as {email}</p>}
    </form>
  );
}
