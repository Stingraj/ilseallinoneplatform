import type { Metadata } from 'next';
import { isStudioOwner } from '@/lib/auth/owner';
import { signedIn } from '@/lib/auth/two-step';
import { createClient } from '@/lib/supabase/server';
import { AuthProvider } from '@/components/auth/auth-provider';
import { StudioShell } from '@/components/studio/studio-shell';
import { Toaster } from '@/components/ui/sonner';

export const metadata: Metadata = {
  title: 'Studio',
  robots: { index: false, follow: false },
};

// Access is enforced in src/proxy.ts (owner-only, except the marketing area) and again inside every action and route.
export default async function StudioLayout({ children }: { children: React.ReactNode }) {
  const { user } = await signedIn(await createClient());
  return (
    <AuthProvider>
      <StudioShell owner={isStudioOwner(user)}>{children}</StudioShell>
      <Toaster position="top-center" offset={72} mobileOffset={72} />
    </AuthProvider>
  );
}
