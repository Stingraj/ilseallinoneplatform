'use client';

import { useEffect, useMemo, useState } from 'react';
import { safeNext } from '@/lib/auth/next-page';
import { createClient } from '@/lib/supabase/client';
import { SignInFrame } from '@/components/auth/sign-in-frame';
import { Btn, Field, Notice } from '@/components/phone/ui';

const nextPage = () => safeNext(new URLSearchParams(window.location.search).get('next'));

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [magicLinkSent, setMagicLinkSent] = useState(false);
  const supabase = useMemo(() => createClient(), []);

  // Messages from the proxy and the magic-link callback.
  useEffect(() => {
    const reason = new URLSearchParams(window.location.search).get('error');
    if (reason === 'not-owner') setError('This account is not allowed to manage the studio.');
    if (reason === 'link') setError('That sign-in link is invalid or has expired. Please request a new one.');
  }, []);

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      setError(error.code === 'invalid_credentials' ? 'That email and password do not belong together. Try again, or let us email you a link.' : error.message);
      setLoading(false);
    } else {
      window.location.href = nextPage();
    }
  };

  const handleMagicLink = async () => {
    if (!email) {
      setError('Please enter your email address');
      return;
    }
    setLoading(true);
    setError(null);

    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextPage())}`,
        // Only existing accounts may sign in; a magic link must never create a new user.
        shouldCreateUser: false,
      },
    });

    if (error) {
      setError(error.message);
      setLoading(false);
    } else {
      setMagicLinkSent(true);
      setLoading(false);
    }
  };

  const handleForgotten = async () => {
    if (!email) {
      setError('Enter your email address first. We send you a link to set a new password.');
      return;
    }
    setLoading(true);
    setError(null);
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent('/studio/account?password=new')}` });
    if (error) setError(error.message);
    else setMagicLinkSent(true);
    setLoading(false);
  };

  if (magicLinkSent) {
    return (
      <SignInFrame title="Check your email" intro={`If ${email} has an account, a link is on its way. Open it on this device to go on.`}>
        <Btn onClick={() => setMagicLinkSent(false)}>Back to sign in</Btn>
      </SignInFrame>
    );
  }

  return (
    <SignInFrame title="Sign in" intro="To your studio.">
      <form onSubmit={handleEmailLogin} className="flex flex-col gap-5">
        {error && <Notice tone="problem">{error}</Notice>}
        <Field id="email" label="Email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <Field id="password" label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <Btn type="submit" look="main" disabled={loading}>{loading ? 'One moment' : 'Sign in'}</Btn>
        <Btn onClick={handleMagicLink} disabled={loading}>Email me a link to sign in</Btn>
        <Btn look="quiet" onClick={handleForgotten} disabled={loading}>Forgot your password, or never had one?</Btn>
      </form>
    </SignInFrame>
  );
}
