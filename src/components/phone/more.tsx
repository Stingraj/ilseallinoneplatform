'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { ChevronRight, Share, SquarePlus } from 'lucide-react';
import { moment } from '@/lib/app/format';
import { isApple, isInstalled, pushState, turnOff, turnOn, type PushState } from '@/lib/app/push-client';
import { CHARACTERS, portraitOf } from '@/lib/app/characters';
import { forget, left, waiting, type State } from '@/lib/app/store';
import type { Snapshot } from '@/lib/app/types';
import { createClient } from '@/lib/supabase/client';
import { endSession } from '@/lib/supabase/sign-out';
import { Btn, Heading, Notice, Title, Toggle } from './ui';

/* Android offers to install the app once, early. The offer is kept until somebody asks for it. */
type Offer = Event & { prompt: () => Promise<unknown> };
let offer: Offer | null = null;
const wanting = new Set<() => void>();
export function watchForInstall(): () => void {
  const keep = (e: Event) => { e.preventDefault(); offer = e as Offer; wanting.forEach((l) => l()); };
  const done = () => { offer = null; wanting.forEach((l) => l()); };
  window.addEventListener('beforeinstallprompt', keep);
  window.addEventListener('appinstalled', done);
  return () => { window.removeEventListener('beforeinstallprompt', keep); window.removeEventListener('appinstalled', done); };
}
const onOffer = (l: () => void) => { wanting.add(l); return () => { wanting.delete(l); }; };

export function InstallHelp() {
  const ready = useSyncExternalStore(onOffer, () => Boolean(offer), () => false);
  if (isInstalled()) return null;
  return (
    <section aria-labelledby="install" className="space-y-3">
      <Heading id="install">Put this app on your phone</Heading>
      {ready ? <Btn look="main" onClick={() => { void offer?.prompt(); }}>Install the app</Btn> : isApple() ? (
        <ol className="list-decimal space-y-2 pl-6 text-[17px] leading-snug">
          <li>Open this page in Safari and press <Share className="mx-0.5 inline h-5 w-5 align-text-bottom" aria-hidden /> Share.</li>
          <li>Choose <SquarePlus className="mx-0.5 inline h-5 w-5 align-text-bottom" aria-hidden /> Add to Home Screen.</li>
          <li>Open the app from your home screen and sign in there once more, with your password.</li>
        </ol>
      ) : <p className="text-[17px] leading-snug">Open the menu of your browser and choose Install app, or Add to Home screen.</p>}
    </section>
  );
}

function Notifications({ studio }: { studio: Snapshot }) {
  const [state, setState] = useState<PushState | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { pushState(studio.push).then(setState, () => setState('none')); }, [studio.push]);
  async function set(on: boolean) {
    setBusy(true);
    setProblem(null);
    try { if (on) await turnOn(studio.push!); else await turnOff(); setState(on ? 'on' : 'off'); } catch (error) { setProblem((error as Error).message); }
    setBusy(false);
  }
  return (
    <section aria-labelledby="notes" className="space-y-3">
      <Heading id="notes">Notifications</Heading>
      {!studio.push ? <p className="text-[17px] leading-snug text-stone">They are not set up on this website yet. DEPLOYMENT.md has the steps.</p>
        : state === 'install' ? <p className="text-[17px] leading-snug text-stone">An iPhone allows these only for apps on the home screen. Put the app there first, as described above.</p>
          : state === 'none' ? <p className="text-[17px] leading-snug text-stone">This browser has no notifications.</p>
            : state === 'blocked' ? <p className="text-[17px] leading-snug text-stone">They are blocked on this phone. Allow them for this app in your phone’s settings.</p>
              : <Toggle label="New messages and your day" hint="When somebody writes to you, and in the morning when something is on your list." checked={state === 'on'} disabled={busy || state === null} onChange={(on) => void set(on)} />}
      {problem && <Notice tone="problem">{problem}</Notice>}
    </section>
  );
}

const PLACES = [['/studio', 'The whole studio'], ['/studio/marketing', 'Email and marketing'], ['/studio/sales', 'Sales'], ['/studio/account', 'Password and two-step sign-in'], ['/', 'Your website']] as const;

export function More({ studio, helper }: { studio: Snapshot; helper: State['helper'] }) {
  const [lost, setLost] = useState(0);
  const [leaving, setLeaving] = useState(false);
  async function leave(sure: boolean) {
    const n = await waiting();
    if (n && !sure) { setLost(n); return; }
    setLeaving(true);
    await forget(); // before the session ends: it also signs this phone off from notifications
    await endSession(createClient(), 'local');
    left();
    // Without a signal the sign-in page cannot be opened. The door of the app is shown until there is one.
    const next = () => { window.location.href = '/login?next=/app'; };
    if (navigator.onLine) next(); else window.addEventListener('online', next, { once: true });
  }
  return (
    <div className="space-y-9 pt-2">
      <Title>More</Title>
      <InstallHelp />
      <section aria-labelledby="helper">
        <Heading id="helper">Your helper</Heading>
        <a href="#helper" className="mt-2 flex min-h-20 items-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- a small file that the service worker keeps */}
          <img src={portraitOf(helper.who)} alt="" className="h-20 w-16 shrink-0 object-contain" />
          <span className="min-w-0 flex-1"><span className="block text-[17px]">{helper.names[helper.who] || CHARACTERS[helper.who].name}</span><span className="block text-[15px] leading-snug text-stone">{helper.on ? 'Ask something, or choose another one' : 'Not here at the moment. Ask it back?'}</span></span>
          <ChevronRight className="h-5 w-5 shrink-0 text-stone" aria-hidden />
        </a>
      </section>
      <Notifications studio={studio} />
      <section aria-labelledby="places">
        <Heading id="places">Open</Heading>
        <ul className="mt-1 divide-y divide-[#DDD9D3]">{PLACES.map(([href, label]) => <li key={href}><a href={href} target={href === '/' ? '_blank' : undefined} className="flex min-h-14 items-center justify-between text-[17px]">{label}<ChevronRight className="h-5 w-5 text-stone" aria-hidden /></a></li>)}</ul>
      </section>
      <section aria-labelledby="phone" className="space-y-3">
        <Heading id="phone">On this phone</Heading>
        <p className="text-[17px] leading-snug">Your works, messages and list are kept here, so the app works without a signal. Last updated: {moment(studio.at).replace(/^Y/, 'y')}.</p>
        <p className="text-[17px] leading-snug text-stone">Anyone who can unlock this phone can open them. Signing out removes them.</p>
        {lost > 0 && <Notice tone="problem"><p>{lost === 1 ? 'One change has' : `${lost} changes have`} not reached the studio yet. If you sign out now, {lost === 1 ? 'it is' : 'they are'} lost.</p><div className="mt-2 flex gap-5"><Btn look="quiet" className="px-0" onClick={() => void leave(true)}>Sign out anyway</Btn><Btn look="quiet" className="px-0" onClick={() => setLost(0)}>Stay</Btn></div></Notice>}
        <Btn disabled={leaving} onClick={() => void leave(false)}>Sign out</Btn>
        <p className="break-all text-[15px] text-stone">Signed in as {studio.user.email}</p>
      </section>
    </div>
  );
}
