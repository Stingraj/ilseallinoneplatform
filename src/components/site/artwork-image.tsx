import Image from 'next/image';
import { cn } from '@/lib/utils';
import { preparedPhotograph } from '@/lib/website/prepared-photographs';

const supabaseHost = process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname : null;

function isOptimisable(src: string) {
  try {
    const url = new URL(src);
    return url.protocol === 'https:' && url.hostname === supabaseHost && url.pathname.startsWith('/storage/v1/object/public/');
  } catch {
    return false;
  }
}

/**
 * Artwork photographs from the archive's Supabase storage, served through the image optimiser. Images hosted
 * anywhere else (for example stock placeholders left in old seed data) are not shown on the public site.
 */
export function ArtworkImage({
  src,
  alt,
  sizes,
  eager,
  className,
  fit = 'cover',
  original,
}: {
  src: string | null;
  alt: string;
  sizes: string;
  /** For the images visible when the page opens; everything else loads as it is scrolled to. */
  eager?: boolean;
  className?: string;
  fit?: 'cover' | 'contain';
  /** Show the archive's own photograph even when a white-background version exists. */
  original?: boolean;
}) {
  if (!src || !isOptimisable(src)) {
    return (
      <div
        role="img"
        aria-label={`${alt} (image not available)`}
        className={cn('flex h-full w-full items-center justify-center border border-ink/10 bg-white font-display text-xs uppercase text-stone', className)}
      >
        Image forthcoming
      </div>
    );
  }
  return (
    <Image
      src={(!original && fit === 'contain' && preparedPhotograph(src)) || src}
      alt={alt}
      fill
      sizes={sizes}
      loading={eager ? 'eager' : 'lazy'}
      className={cn(fit === 'cover' ? 'object-cover' : 'object-contain', className)}
    />
  );
}
