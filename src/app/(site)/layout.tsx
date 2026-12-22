import { CharcoalFilter } from '@/components/site/drawings';
import { SiteFooter } from '@/components/site/site-footer';
import { SiteHeader } from '@/components/site/site-header';

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="site relative flex min-h-[100svh] flex-col">
      <CharcoalFilter />
      <SiteHeader />
      <main id="main" className="flex flex-1 flex-col">{children}</main>
      <SiteFooter />
    </div>
  );
}
