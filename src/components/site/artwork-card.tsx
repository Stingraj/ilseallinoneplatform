import Link from 'next/link';
import type { PublicArtwork } from '@/lib/website/types';
import { formatPrice } from '@/lib/website/mappers';
import { cn } from '@/lib/utils';
import { ArtworkImage } from './artwork-image';

export function AvailabilityLabel({ artwork, className }: { artwork: PublicArtwork; className?: string }) {
  if (artwork.availability === 'Available') {
    return <span className={className}>{artwork.price !== null ? formatPrice(artwork.price, artwork.currency) : 'Available'}</span>;
  }
  return (
    <span className={cn('inline-flex items-center gap-1.5', className)}>
      <span className={cn('h-1.5 w-1.5 rounded-full', artwork.availability === 'Sold' ? 'bg-signal' : 'bg-stone')} aria-hidden />
      {artwork.availability}
    </span>
  );
}

/** A work on white with a centred typewriter caption, like a page from a stock book. */
export function ArtworkCard({
  artwork,
  sizes = '(min-width: 1024px) 25vw, 50vw',
  eager,
}: {
  artwork: PublicArtwork;
  sizes?: string;
  eager?: boolean;
}) {
  return (
    <Link href={`/artworks/${artwork.slug}`} className="group block text-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink">
      <div className="relative aspect-square">
        <ArtworkImage
          src={artwork.imageUrl}
          alt={`${artwork.title}${artwork.medium ? `, ${artwork.medium}` : ''}`}
          sizes={sizes}
          eager={eager}
          fit="contain"
          className="transition-transform duration-700 ease-out group-hover:scale-[1.03]"
        />
      </div>
      <div className="mt-4 px-1 font-display text-[13px] uppercase leading-snug sm:text-[14px]">
        <h3 className="tracking-normal group-hover:underline group-hover:underline-offset-4">{artwork.title}</h3>
        <p className="mt-0.5 font-bold"><AvailabilityLabel artwork={artwork} /></p>
      </div>
    </Link>
  );
}
