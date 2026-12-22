import Link from 'next/link';
import { FOOTER_NAV, SITE } from '@/lib/site/config';

export function SiteFooter() {
  return (
    <footer className="border-t border-ink/10 text-[12px] text-stone sm:text-[13px]">
      <div className="flex flex-col items-center justify-between gap-x-8 gap-y-1 px-5 py-3 sm:px-9 md:flex-row">
        <p>© {new Date().getFullYear()} {SITE.artistName}</p>
        <nav aria-label="More pages">
          <ul className="flex flex-wrap items-center justify-center gap-x-4 sm:gap-x-5">
            {[...FOOTER_NAV, { name: 'Studio', href: '/login' }].map((item) => (
              <li key={item.href}>
                <Link href={item.href} className="inline-block py-2 hover:text-ink hover:underline hover:underline-offset-4">{item.name}</Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </footer>
  );
}
