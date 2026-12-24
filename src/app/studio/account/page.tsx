import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/studio/page-header';
import { SetupNotice } from '@/components/studio/setup-notice';
import { isStudioOwner } from '@/lib/auth/owner';
import { signedIn } from '@/lib/auth/two-step';
import { engineReady, service } from '@/lib/marketing/db';
import { isMissingSchema } from '@/lib/studio/data';
import { createClient } from '@/lib/supabase/server';
import { Password } from './password';
import { TwoStep } from './two-step';

export const metadata: Metadata = { title: 'Your account' };

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ recovered?: string; password?: string }> }) {
  const { user } = await signedIn(await createClient());
  const { recovered, password } = await searchParams;
  if (!user) redirect('/login?next=/studio/account');
  const app = (user.factors ?? []).find((f) => f.status === 'verified');
  // Without a place for the recovery code, a lost phone would lock people out for good. So it cannot be turned on before that exists.
  const saved = engineReady() ? await service().from('recovery_codes').select('created_at').eq('user_id', user.id).maybeSingle() : null;
  if (saved?.error && !isMissingSchema(saved.error)) throw new Error(saved.error.message);
  const ready = Boolean(saved && !saved.error);
  const day = (value: string) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(value));
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title="Your account" description={`You are signed in as ${user.email}.`} />
      {recovered && !app && <SetupNotice title="Your old authenticator app was removed">Two-step sign-in is off now, and your recovery code no longer works. Turn it on again with your new phone. You get a new recovery code.</SetupNotice>}
      <Password asked={password === 'new'} email={user.email ?? ''} />
      {ready || app
        ? <TwoStep since={app ? day(app.created_at) : null} recovery={saved?.data ? day(saved.data.created_at) : null} issuer={isStudioOwner(user) ? 'Artist Studio' : process.env.NEXT_PUBLIC_PLATFORM_NAME || 'Linnet'} />
        : isStudioOwner(user)
          ? <SetupNotice title="Two-step sign-in is not set up on this website yet">{engineReady() ? <>Run <code>supabase/migrations/20261223000400_two_step_sign_in.sql</code> in Supabase. DEPLOYMENT.md has the steps.</> : <>Add <code>SUPABASE_SERVICE_ROLE_KEY</code> in Vercel first. DEPLOYMENT.md has the steps.</>}</SetupNotice>
          : <SetupNotice title="Two-step sign-in is not available yet">Ask the person who runs this platform to switch it on.</SetupNotice>}
    </div>
  );
}
