'use client';

import { useLayoutEffect, useSyncExternalStore } from 'react';

/* The app is one page. The part after # says which screen is open, so the phone's own back button and gesture work. */

/* The way here, screen by screen. Next.js keeps its own notes in the browser's history, so this is not written there. */
const path: string[] = [];
const places = new Map<string, number>();
let returned = false;
const listeners = new Set<() => void>();
const moved = () => {
  const now = window.location.hash;
  returned = path.length > 1 && path[path.length - 2] === now;
  if (returned) path.pop(); else path.push(now);
  // Only now is the new screen drawn: it has to know whether somebody is coming back to it.
  listeners.forEach((listener) => listener());
};
const listen = (listener: () => void) => {
  if (!listeners.size) {
    if (!path.length) path.push(window.location.hash);
    window.history.scrollRestoration = 'manual';
    window.addEventListener('hashchange', moved);
  }
  listeners.add(listener);
  return () => { listeners.delete(listener); if (!listeners.size) window.removeEventListener('hashchange', moved); };
};
export function useScreen(): { name: string; id: string } {
  const hash = useSyncExternalStore(listen, () => window.location.hash, () => '');
  const [name, id] = hash.slice(1).split('/');
  return { name: name || 'today', id: id ?? '' };
}

export const go = (screen: string) => { window.location.hash = screen; };
/** Where the person came from, or the given screen when they arrived from a notification. */
export const back = (parent: string) => { if (path.length > 1) window.history.back(); else window.location.replace(`#${parent}`); };

/** A new screen starts at the top. A screen that somebody returns to is where they left it. */
export function useScreenChange(key: string, main: React.RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    window.scrollTo(0, returned ? places.get(key) ?? 0 : 0);
    if (path.length > 1 || returned) main.current?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
    const save = () => { places.set(key, window.scrollY); };
    window.addEventListener('scroll', save, { passive: true });
    return () => window.removeEventListener('scroll', save);
  }, [key, main]);
}
