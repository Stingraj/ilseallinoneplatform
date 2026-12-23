'use client';

import Link from 'next/link';
import { useState } from 'react';
import { acceptInvite, emailJoinLink } from '@/app/actions/marketing-admin';
import { Btn, useAct } from '@/components/marketing/ui';

export function JoinForm({ token, email, signedIn }: { token: string; email: string; signedIn: boolean }) {
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const { busy, run } = useAct();
  if (sent) return <p role="status" className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-950">Check your email. Open the link we sent to <strong>{email}</strong> on this device, in this browser. It brings you back here, signed in.</p>;
  return (
    <div className="space-y-4">
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-900">{error}</p>}
      {signedIn ? <Btn busy={busy} className="w-full" onClick={() => { setError(''); run(() => acceptInvite(token), { failed: setError }); }}>Join</Btn> : (
        <>
          <p className="text-sm text-slate-600">To be sure that this address is yours, we send a sign-in link to it. You do not need a password.</p>
          <Btn busy={busy} className="w-full" onClick={() => { setError(''); run(() => emailJoinLink(token), { failed: setError, then: () => setSent(true) }); }}>Email me the link</Btn>
          <p className="text-center text-sm text-slate-600">Do you already have a password? <Link href={`/login?next=/join/${token}`} className="font-semibold text-slate-900 underline">Sign in</Link></p>
        </>
      )}
    </div>
  );
}
