import { cn } from '@/lib/utils';

/** Pictures from shops, feeds and libraries: any host, already the right size, so the image optimiser is not used. */
export function Picture({ src, className }: { src: string | null | undefined; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} alt="" loading="lazy" className={cn('bg-slate-50 object-contain', className)} /> : <span className={cn('block bg-slate-100', className)} aria-hidden />;
}
