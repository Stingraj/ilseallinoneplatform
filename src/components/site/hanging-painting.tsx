import Image from 'next/image';
import Link from 'next/link';
import type { PublicArtwork } from '@/lib/website/types';

/** Ilse's round painting "Surface" (2022) on a wire from the top of the page, moving a little in the air. */
export function HangingPainting({ artworks }: { artworks: PublicArtwork[] }) {
  const work = artworks.find((artwork) => artwork.title === 'Surface');
  return (
    <Link
      href={work ? `/artworks/${work.slug}` : '/artworks'}
      aria-label={work ? 'Surface, a painting by Ilse. See this work' : 'See the works'}
      className="absolute left-[63%] top-0 z-10 block w-[96px] max-[359px]:w-[64px] -translate-x-1/2 sm:left-1/2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink sm:w-[150px]"
    >
      <span className="block origin-top animate-sway hover:[animation-play-state:paused]">
        <svg aria-hidden viewBox="0 0 150 46" className="-mb-[9%] block w-full text-ink">
          <path d="M66 0c.6 14-.4 26 .2 34M66.200 33 47 46M66.200 33 85 46" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" className="charcoal" />
        </svg>
        <Image src="/site/works/surface.webp" alt="" width={620} height={740} sizes="150px" preload className="h-auto w-full mix-blend-multiply" />
      </span>
    </Link>
  );
}
