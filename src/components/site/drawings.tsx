import { cn } from '@/lib/utils';

/** Drawn once per page; `.charcoal` elements refer to it. */
export function CharcoalFilter() {
  return (
    <svg aria-hidden focusable="false" className="absolute h-0 w-0">
      <filter id="charcoal" x="-5%" y="-10%" width="110%" height="120%">
        <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="4" result="grain" />
        <feDisplacementMap in="SourceGraphic" in2="grain" scale="2.2" />
      </filter>
    </svg>
  );
}

const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

function Drawing({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden focusable="false" className={cn('charcoal h-7 w-7', className)} {...line}>
      {children}
    </svg>
  );
}

export function HouseDrawing({ className }: { className?: string }) {
  return (
    <Drawing className={className}>
      <path d="M5.2 14.6 15.6 4.4c.4-.4.9-.3 1.3.1l10 10.3" />
      <path d="M7.6 13.2c-.3 4.4-.2 9-.1 14.1 5.6.3 11.4.2 17-.1.2-4.6.2-9.4-.2-13.9" />
      <path d="M13.2 27c-.2-3-.2-5.600.1-8.300 1.900-.2 3.700-.2 5.500.1.2 2.800.1 5.400 0 8.200" />
      <path d="M21.300 8.600c0-1.500 0-2.600.1-3.900h2.500c.1 2.100 0 4.200 0 6.400" />
    </Drawing>
  );
}

export function InstagramDrawing({ className }: { className?: string }) {
  return (
    <Drawing className={className}>
      <path d="M6 7.200c6.500-.7 13.300-.7 19.800-.2.6 6 .5 12.400 0 18.500-6.400.6-13.200.6-19.600 0C5.500 19.500 5.500 13.200 6 7.200Z" />
      <path d="M16.200 11.200c3-.1 5 2.100 4.900 5-.1 2.900-2.200 4.900-5.100 4.800-2.900-.1-4.900-2.200-4.700-5 .1-2.800 2.100-4.700 4.900-4.800Z" />
      <path d="M22.200 10.300h.3" />
    </Drawing>
  );
}

export function EnvelopeDrawing({ className }: { className?: string }) {
  return (
    <Drawing className={className}>
      <path d="M4.200 8.400c7.900-.6 15.800-.6 23.500 0 .4 5.200.4 10.400 0 15.600-7.800.5-15.700.5-23.400 0-.5-5.200-.5-10.400-.1-15.600Z" />
      <path d="M4.700 9.300c3.600 3.300 7.200 6.200 11.200 8.900 4-2.700 7.700-5.600 11.300-8.900" />
    </Drawing>
  );
}
