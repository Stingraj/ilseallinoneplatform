import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { HangingPainting } from '@/components/site/hanging-painting';
import { StudioNote } from '@/components/site/studio-note';
import { SITE } from '@/lib/site/config';
import { getPublicArtworks } from '@/lib/website/public-artwork-service';

export const metadata: Metadata = { alternates: { canonical: '/' } };
// Pages are regenerated whenever the archive changes (server actions call revalidatePath); this is a safety net.
export const revalidate = 300;

const corner =
  'group relative block transition-transform duration-500 ease-out hover:-translate-y-1 hover:rotate-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink';

/** One white page: a painting on its wire, the name, and two trees to walk towards. */
export default async function HomePage() {
  const { artworks } = await getPublicArtworks();
  return (
    <div className="relative flex min-h-[600px] flex-1 sm:min-h-[760px] flex-col overflow-hidden">
      <HangingPainting artworks={artworks} />

      <div className="absolute left-1/2 top-[43%] z-20 w-[330px] -translate-x-1/2 -translate-y-1/2 sm:w-[400px] lg:top-[40%]">
        <h1 aria-label={SITE.artistName} className="relative h-[190px] sm:h-[225px]">
          <span aria-hidden className="charcoal absolute left-3 top-1 font-hand text-[92px] font-bold leading-none sm:text-[112px]">Ilse</span>{' '}
          <span aria-hidden className="absolute bottom-0 right-2 font-script text-[78px] leading-[1.25] sm:text-[98px]">Murdock</span>
        </h1>
        <StudioNote className="absolute -top-3 right-2 -rotate-6 px-2 py-2 text-left transition-transform hover:-rotate-3 hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-magenta sm:-top-6 sm:right-6" />
      </div>

      <div className="mt-auto flex items-end justify-between px-4 pb-4 sm:px-12 sm:pb-8">
        <Link href="/artworks" className={corner}>
          <Image src="/site/tree.webp" width={720} height={759} alt="" sizes="(min-width: 640px) max(210px, 17vw), 36vw" preload className="h-auto w-[36vw] max-w-[clamp(210px,17vw,320px)]" />
          <span className="-mt-1 block -rotate-3 text-center font-script text-[38px] leading-[1.25] text-[#A3301C] sm:text-[52px]">Explore</span>
          <span className="sr-only"> the works</span>
        </Link>
        <Link href="/about" className={corner}>
          <Image src="/site/birch.webp" width={600} height={831} alt="" sizes="(min-width: 640px) max(165px, 13vw), 27vw" preload className="h-auto w-[27vw] max-w-[clamp(165px,13vw,250px)]" />
          <span className="sr-only">About the artist</span>
        </Link>
      </div>
    </div>
  );
}
