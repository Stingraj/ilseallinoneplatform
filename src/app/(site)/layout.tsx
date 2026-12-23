import { CharcoalFilter } from '@/components/site/drawings';
import { SiteFooter } from '@/components/site/site-footer';
import { SiteHeader } from '@/components/site/site-header';

/** Shows the studio which pages people open after clicking a link in an email. Nobody else is followed. */
const TRACKING_KEY = process.env.NEXT_PUBLIC_MARKETING_TRACKING_KEY;

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="site relative flex min-h-[100svh] flex-col">
      <CharcoalFilter />
      <SiteHeader />
      <main id="main" className="flex flex-1 flex-col">{children}</main>
      <SiteFooter />
      {TRACKING_KEY && <script async src="/marketing/track.js" data-key={TRACKING_KEY} />}
    </div>
  );
}
