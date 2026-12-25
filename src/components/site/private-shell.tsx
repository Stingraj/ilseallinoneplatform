import Link from 'next/link';
import { SITE } from '@/lib/site/config';
import { CharcoalFilter } from './drawings';

/** Pages that people reach through a link of their own: no menu, only the name and what the page is. */
export function PrivateShell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="site relative min-h-screen">
      <CharcoalFilter />
      <header className="site-container flex h-20 items-center justify-between gap-4">
        <Link href="/" className="charcoal font-hand text-2xl font-bold">{SITE.artistName}</Link>
        <span className="eyebrow text-right">{label}</span>
      </header>
      <main id="main" className="site-container pb-28 pt-10">{children}</main>
    </div>
  );
}
