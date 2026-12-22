'use client';

import { useEffect, useRef, useState } from 'react';
import { ArtworkImage } from './artwork-image';

/** Click the artwork to see it full screen. Keyboard: Enter/Space opens, Escape closes; focus returns to the trigger. */
export function ArtworkLightbox({ src, alt }: { src: string | null; alt: string }) {
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => src && setOpen(true)}
        className="group relative block h-full w-full cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
        aria-label={`View ${alt} full screen`}
        disabled={!src}
      >
        <ArtworkImage src={src} alt={alt} sizes="(min-width: 1024px) 60vw, 100vw" eager fit="contain" />
      </button>
      <dialog
        ref={dialogRef}
        onClose={() => setOpen(false)}
        onClick={(event) => event.target === event.currentTarget && setOpen(false)}
        className="m-0 h-[100dvh] max-h-none w-screen max-w-none bg-paper p-0 backdrop:bg-paper"
        aria-label={alt}
      >
        {open && (
          <div className="relative h-full w-full p-4 sm:p-10">
            <ArtworkImage src={src} alt={alt} sizes="100vw" fit="contain" original />
          </div>
        )}
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="absolute right-4 top-4 h-11 bg-paper px-4 font-display text-[13px] font-bold uppercase text-ink underline-offset-4 hover:underline"
        >
          Close
        </button>
      </dialog>
    </>
  );
}
