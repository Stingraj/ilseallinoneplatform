'use client';

import { useRef } from 'react';
import { NewsletterForm } from './newsletter-form';

/** The pink note on the home page. Escape, the backdrop and Close all shut it; focus returns to the note. */
export function StudioNote({ className }: { className?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
        className={className}
      >
        <span className="charcoal block font-hand text-[1.7rem] font-bold leading-[0.95] text-magenta">
          Important
          <br />
          &nbsp;message!
        </span>
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="studio-note-title"
        onClick={(event) => event.target === event.currentTarget && event.currentTarget.close()}
        className="m-auto w-[min(34rem,calc(100vw-2rem))] max-h-[calc(100dvh-2rem)] overflow-y-auto bg-paper p-0 text-ink shadow-2xl backdrop:bg-ink/25"
      >
        <div className="p-7 sm:p-10">
          <h2 id="studio-note-title" className="charcoal font-hand text-3xl font-bold text-magenta">Important message!</h2>
          <blockquote className="mt-6 font-display text-lg leading-relaxed">
            “I paint outdoors to be closer to nature, to listen to it, not to capture it.”
            <footer className="mt-2 text-sm text-stone">Ilse</footer>
          </blockquote>
          <p className="mb-2 mt-8 border-t border-ink/10 pt-6 text-sm text-stone">Hear about new works and exhibitions, a few times a year.</p>
          <NewsletterForm />
          <button type="button" onClick={() => dialog.current?.close()} className="site-button mt-8">Close</button>
        </div>
      </dialog>
    </>
  );
}
