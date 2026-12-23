'use client';

import { useState } from 'react';
import { acceptInvite } from '@/app/actions/marketing-admin';
import { Btn, TextField, useAct } from '@/components/marketing/ui';

export function JoinForm({ token, signedIn }: { token: string; signedIn: boolean }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const { busy, run } = useAct();
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setError(''); run(() => acceptInvite(token, signedIn ? null : password), { failed: setError }); }}>
      {!signedIn && <TextField label="Password" type="password" autoComplete="current-password" required minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} hint="Choose one of at least 10 characters. If you already have an account here, enter its password." />}
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-900">{error}</p>}
      <Btn type="submit" busy={busy} className="w-full">Join</Btn>
    </form>
  );
}
