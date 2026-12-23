'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Btn, TextField } from '@/components/marketing/ui';
import { createClient } from '@/lib/supabase/client';

export function SignupForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [state, setState] = useState<{ busy?: boolean; error?: string; sent?: boolean }>({});
  const router = useRouter();
  const submit = async () => {
    setState({ busy: true });
    const { data, error } = await createClient().auth.signUp({ email, password, options: { emailRedirectTo: `${window.location.origin}/auth/callback?next=/studio/marketing` } });
    if (error) return setState({ error: error.message });
    // Without a session, the address must be confirmed first. The same answer is given for an address that already has an account.
    if (data.session) router.push('/studio/marketing'); else setState({ sent: true });
  };
  if (state.sent) return <p role="status" className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-950">Check your email. Open the link we sent to <strong>{email}</strong> to finish.</p>;
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <TextField label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      <TextField label="Password" type="password" autoComplete="new-password" required minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} hint="At least 10 characters." />
      {state.error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-900">{state.error}</p>}
      <Btn type="submit" busy={state.busy} className="w-full">Create account</Btn>
      <p className="text-center text-sm text-slate-600">Already have one? <Link href="/login?next=/studio/marketing" className="font-semibold text-slate-900 underline">Sign in</Link></p>
    </form>
  );
}
