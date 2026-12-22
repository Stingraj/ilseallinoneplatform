'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { HEADER_NAV, SITE } from '@/lib/site/config';
import { cn } from '@/lib/utils';
import { EnvelopeDrawing, HouseDrawing, InstagramDrawing } from './drawings';

const target =
  'flex h-11 min-w-11 items-center justify-center transition-transform hover:-rotate-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink';

export function SiteHeader() {
  const pathname = usePathname();
  return (
    <header className={cn('inset-x-0 top-0 z-40 text-ink', pathname === '/' ? 'absolute' : 'sticky bg-paper/95')}>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-10 focus:bg-ink focus:px-3 focus:py-2 focus:text-paper">
        Skip to content
      </a>
      <div className="flex h-[68px] items-center justify-between px-3 sm:px-9">
        <nav aria-label="Main">
          <ul className="flex items-center gap-1 sm:gap-3">
            <li>
              <Link href="/" aria-label={`${SITE.artistName}, home`} className={target}>
                <HouseDrawing />
              </Link>
            </li>
            {HEADER_NAV.map((item) => {
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <li key={item.href}>
                  <Link href={item.href} aria-current={active ? 'page' : undefined} className={cn(target, 'px-2')}>
                    <span className="charcoal relative font-hand text-[22px] font-bold leading-none">
                      {item.name}
                      <svg aria-hidden viewBox="0 0 60 6" preserveAspectRatio="none" className={cn('absolute -bottom-2 left-0 h-1.5 w-full', !active && 'opacity-60')}>
                        <path d="M1 3.500C18 2 40 2.200 59 3" fill="none" stroke="currentColor" strokeWidth={active ? 4 : 2} strokeLinecap="round" />
                      </svg>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <ul className="flex items-center gap-1 sm:gap-3">
          <li>
            <a
              href={`https://instagram.com/${SITE.instagram}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${SITE.instagram} on Instagram (opens in a new tab)`}
              className={cn(target, 'gap-1.5')}
            >
              <InstagramDrawing className="h-6 w-6" />
              <span className="charcoal hidden font-hand text-[20px] font-bold leading-none sm:inline">{SITE.instagram}</span>
            </a>
          </li>
          <li>
            <Link href="/contact" aria-label="Write to the studio" aria-current={pathname === '/contact' ? 'page' : undefined} className={target}>
              <EnvelopeDrawing />
            </Link>
          </li>
        </ul>
      </div>
    </header>
  );
}
