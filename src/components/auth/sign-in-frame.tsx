import Link from 'next/link';
import type { ReactNode } from 'react';
import { StudioCap, Title } from '@/components/phone/ui';

/** The studio's front door: signing in and entering the code. It looks like the phone app and the website, see THEME.md. */
export function SignInFrame({ title, intro, children }: { title: string; intro?: ReactNode; children?: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-[26rem] flex-col justify-center gap-6 bg-white px-5 py-12 font-sans text-ink">
      <Link href="/" className="flex items-center gap-3 self-start rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink">
        <StudioCap className="h-14 w-14 shrink-0" />
        <span className="font-hand text-[22px] font-bold leading-none">Ilse Sørensen Murdock</span>
      </Link>
      <div className="space-y-3">
        <Title>{title}</Title>
        {intro && <p className="text-[17px] leading-snug text-stone">{intro}</p>}
      </div>
      {children}
    </main>
  );
}
