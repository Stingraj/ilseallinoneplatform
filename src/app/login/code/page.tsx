import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Door } from '@/components/marketing/door';
import { safeNext } from '@/lib/auth/next-page';
import { signedIn } from '@/lib/auth/two-step';
import { createClient } from '@/lib/supabase/server';
import { CodeForm } from './code-form';

export const metadata: Metadata = { title: 'Enter your code', robots: { index: false, follow: false } };

/** The second step. The proxy sends everyone here who gave the right password and has not entered a code yet. */
export default async function CodePage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next: raw } = await searchParams;
  const next = safeNext(typeof raw === 'string' ? raw : null);
  const { user, waiting } = await signedIn(await createClient());
  if (!waiting) redirect(user ? next : '/login');
  const apps = (waiting.factors ?? []).filter((f) => f.status === 'verified' && f.factor_type === 'totp').map((f) => f.id);
  return <Door name="Ilse Sørensen Murdock" title="Enter your code"><CodeForm apps={apps} email={waiting.email ?? ''} next={next} /></Door>;
}
