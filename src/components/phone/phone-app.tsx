'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { localDay } from '@/lib/app/format';
import { subject, type Job } from '@/lib/app/jobs';
import { pushState } from '@/lib/app/push-client';
import { forget, getServerState, getState, left, start, subscribe, sync, type State } from '@/lib/app/store';
import { createClient } from '@/lib/supabase/client';
import { endSession } from '@/lib/supabase/sign-out';
import { cn } from '@/lib/utils';
import { Add } from './add';
import { Cheer } from './helper/cheer';
import { HelperScreen } from './helper/helper-screen';
import { nameOf, TodayHelper } from './helper/today-helper';
import { MessageScreen, Messages } from './messages';
import { InstallHelp, More, watchForInstall } from './more';
import { PaintingScreen } from './painting';
import { go, useScreen, useScreenChange } from './nav';
import { isWaiting, Today } from './today';
import { Btn, button, Cap, Notice, Title } from './ui';
import { Refused, Show, Works, WorkScreen } from './works';

const SETUP: Record<string, string> = { '20261224000000_phone_app.sql': 'Notifications and the history of your replies', '20261225000000_painting.sql': 'The painting diary and your painting time' };

/** Where somebody can look at a change that was refused. */
function placeOf(job: Job): string {
  if (job.kind === 'day') return `#painting/${job.id}`;
  if (job.kind === 'work') return `#work/${job.id}`;
  const { type, id } = job.change;
  return type === 'reply' || type === 'enquiry' ? `#message/${id}` : type === 'painting-times' ? '#painting' : type.startsWith('painting') ? `#painting/${id}` : type === 'work' || type === 'sold' ? `#work/${id}` : '#today';
}

/* Drawn in the same uneven line as the pictures in the website's header. */
const pen = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
const DRAWINGS = {
  today: <><path d="M16 11.200c2.900 0 5 2.200 4.900 5-.1 2.800-2.200 4.700-5 4.700-2.700-.1-4.800-2.100-4.700-4.900 0-2.700 2.100-4.700 4.800-4.800Z" /><path d="M16 4.200v2.900M16.100 25.200v2.700M4.300 16.100h2.800M25 16h2.800M7.800 7.900l1.900 1.900M22.500 22.300l1.800 2M24.300 7.700l-2 2M9.600 22.500l-1.900 1.800" /></>,
  works: <><path d="M5 9.400c7.200-.5 14.700-.5 22-.1.4 5.600.3 11.300 0 17-7.300.4-14.700.4-21.900 0-.4-5.600-.4-11.300-.1-16.900Z" /><path d="M11.500 9 16 3.900 20.400 9" /><path d="M8.300 22.800c2.300-2.800 4.200-5.200 6.200-7.300 1.800 1.900 3 3.600 4.200 5.100 1.100-1.200 1.900-2.100 2.900-3 1.100 1.200 2.100 2.900 2.900 4.900" /></>,
  messages: <><path d="M4.200 8.400c7.900-.6 15.800-.6 23.500 0 .4 5.200.4 10.400 0 15.600-7.800.5-15.700.5-23.400 0-.5-5.200-.5-10.400-.1-15.600Z" /><path d="M4.700 9.300c3.600 3.300 7.200 6.200 11.200 8.900 4-2.700 7.700-5.600 11.300-8.900" /></>,
  more: <path d="M6 9.300c6.600-.4 13.400-.4 20-.1M6.100 16.200c6.500-.3 13.200-.3 19.700.1M6 23c6.700-.4 13.300-.3 19.900 0" />,
};

function Bar({ name, waiting }: { name: string; waiting: number }) {
  const tab = (key: keyof typeof DRAWINGS, label: string, active: boolean) => (
    <a href={`#${key}`} aria-current={active ? 'page' : undefined} className={cn('relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5', active ? 'text-ink' : 'text-stone')}>
      <svg viewBox="0 0 32 32" aria-hidden className="h-7 w-7" {...pen} strokeWidth={active ? 2.8 : 2}>{DRAWINGS[key]}</svg>
      <span className={cn('font-hand text-[17px] leading-none', active && 'font-bold')}>{label}</span>
      {key === 'messages' && waiting > 0 && <span className="absolute left-1/2 top-0.5 ml-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-signal px-1 text-[13px] font-bold leading-none text-white"><span aria-hidden>{waiting > 99 ? '99' : waiting}</span><span className="sr-only">, {waiting} to answer</span></span>}
    </a>
  );
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 border-t border-[#DDD9D3] bg-white pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto flex max-w-xl items-end px-1">
        {tab('today', 'Today', name === 'today' || name === 'painting')}
        {tab('works', 'Works', name === 'works' || name === 'work')}
        <a href="#add" aria-label="Add a work" aria-current={name === 'add' ? 'page' : undefined} className="-mt-5 block shrink-0 rounded-full px-1 transition-transform active:scale-95">
          <Cap color="#D6009A" className="h-[74px] w-[74px]"><path d="M32 21.500c.2 7 .1 14 0 21M21.600 32.100c7-.3 14-.2 20.900 0" fill="none" stroke="#fff" strokeWidth="4.200" strokeLinecap="round" /></Cap>
        </a>
        {tab('messages', 'Messages', name === 'messages' || name === 'message')}
        {tab('more', 'More', name === 'more')}
      </div>
    </nav>
  );
}

/** Before there is anything to show. */
function Door({ state }: { state: State }) {
  const leave = async () => { await forget(); await endSession(createClient(), 'local'); left(); window.location.href = '/login?next=/app'; };
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-6 px-5 py-16">
      <Cap color="#D6009A" className="h-24 w-24"><g transform="translate(32 31.5) scale(.96) translate(-16.200 -16)" {...pen} stroke="#fff"><path d="M5.200 14.600 15.600 4.400c.4-.4.9-.3 1.300.1l10 10.300M7.600 13.200c-.3 4.400-.2 9-.1 14.100 5.600.3 11.400.2 17-.1.2-4.600.2-9.400-.2-13.900M13.200 27c-.2-3-.2-5.600.1-8.300 1.900-.2 3.700-.2 5.500.1.2 2.800.1 5.400 0 8.200M21.300 8.600c0-1.500 0-2.600.1-3.900h2.500c.1 2.100 0 4.200 0 6.400" /></g></Cap>
      {state.session === 'leaving' ? <p role="status" className="font-hand text-[28px] font-bold">Signing out</p> : state.session === 'signed-out' ? (<><Title>Your studio, on your phone</Title><p className="text-[17px] leading-snug text-stone">Photograph a painting and it is in your archive. Answer messages from your website. It works without a signal too.</p><a href="/login?next=/app" className={button('main')}>Sign in</a><InstallHelp /></>)
        : state.session === 'refused' ? (<><Title>This account is not the studio’s</Title><p className="text-[17px] leading-snug text-stone">The app is only for the person who owns the studio. Sign in with that account.</p><Btn look="main" onClick={() => void leave()}>Use another account</Btn></>)
          : state.offline || (state.problem && !state.busy) ? (<><Title>{state.offline ? 'No connection to the studio' : 'Your studio did not open'}</Title><p className="text-[17px] leading-snug text-stone">{state.problem ?? 'Your phone keeps nothing of the studio yet. Open the app once with a signal, and from then on it works without.'}</p><Btn look="main" disabled={state.busy} onClick={() => void sync()}>Try again</Btn></>)
            : <p role="status" className="font-hand text-[28px] font-bold">Opening your studio</p>}
    </main>
  );
}

const hourNow = () => `${localDay()} ${new Date().getHours()}`;

export function PhoneApp() {
  const state = useSyncExternalStore(subscribe, getState, getServerState);
  const screen = useScreen();
  const main = useRef<HTMLElement>(null);
  const [hour, setHour] = useState(hourNow);
  useScreenChange(`${screen.name}/${screen.id}`, main);

  useEffect(() => {
    const stops = [watchForInstall()];
    let gone = false;
    void start().then((stop) => { if (gone) stop(); else stops.push(stop); });
    // Coming back at another time draws the screens again. Only the helper starts anew, with its greeting: the camera may be
    // about to hand over a photo to the others.
    const wake = () => { if (document.visibilityState === 'visible') setHour(hourNow()); };
    document.addEventListener('visibilitychange', wake);
    stops.push(() => document.removeEventListener('visibilitychange', wake));
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/app-sw.js', { scope: '/app', updateViaCache: 'none' }).catch((error) => console.error('Service worker', error));
      const told = (e: MessageEvent) => { if (e.data?.type === 'go') { go(String(e.data.hash).slice(1) || 'today'); void sync(); } };
      navigator.serviceWorker.addEventListener('message', told);
      stops.push(() => navigator.serviceWorker.removeEventListener('message', told));
    }
    void navigator.storage?.persist?.();
    return () => { gone = true; stops.forEach((stop) => stop()); };
  }, []);
  const key = state.saved?.push ?? null;
  useEffect(() => { if (key) void pushState(key).catch(() => undefined); }, [key]);

  const { view, jobs } = state;
  if (!view || state.session === 'refused') return <Door state={state} />;
  if (screen.name === 'show') return <Show studio={view} />;

  const unsent = jobs.filter((j) => !j.error);
  const refused = jobs.filter((j) => j.error);
  const here = `#${[screen.name, screen.id].filter(Boolean).join('/')}`;
  const elsewhere = refused.filter((j) => placeOf(j) !== here);
  const waiting = new Set(unsent.map(subject));
  const screens = {
    today: () => <Today studio={view} helper={state.helper.on ? <TodayHelper key={hour} studio={view} helper={state.helper} offline={state.offline} unsent={unsent.length} /> : null} />,
    works: () => <Works studio={view} waiting={waiting} />,
    work: () => <WorkScreen studio={view} id={screen.id} jobs={jobs} />,
    add: () => <Add key={screen.id} studio={view} from={screen.id} />,
    painting: () => <PaintingScreen studio={view} id={screen.id} jobs={jobs} />,
    messages: () => <Messages studio={view} jobs={jobs} />,
    message: () => <MessageScreen studio={view} id={screen.id} jobs={jobs} offline={state.offline} />,
    more: () => <More studio={view} helper={state.helper} />,
    helper: () => <HelperScreen studio={view} helper={state.helper} offline={state.offline} unsent={unsent.length} />,
  };
  return (
    <>
      <main ref={main} className="mx-auto min-h-dvh max-w-xl px-5 pb-[calc(env(safe-area-inset-bottom)+8rem)] pt-[calc(env(safe-area-inset-top)+1.25rem)]">
        <div className="space-y-3 [&:not(:empty)]:mb-6">
          {state.session === 'signed-out' && <Notice tone="problem"><p>Sign in again to send and receive. What you see is from your last visit.</p><a href="/login?next=/app" className={cn(button('quiet'), 'px-0')}>Sign in</a></Notice>}
          {state.session === 'ok' && state.offline && <Notice>{state.problem ?? (unsent.length ? `No signal. ${unsent.length === 1 ? 'One change is' : `${unsent.length} changes are`} kept here and sent when it is back.` : 'No signal. Everything here still works.')}</Notice>}
          {!state.offline && state.problem && <Notice tone="problem">{state.problem}</Notice>}
          {elsewhere.length > 0 && <Notice tone="problem"><p>{elsewhere.length === 1 ? 'One change was' : `${elsewhere.length} changes were`} not accepted by the studio.</p><a href={placeOf(elsewhere[0])} className={cn(button('quiet'), 'px-0')}>Look at it</a></Notice>}
          {here === '#today' && refused.filter((j) => placeOf(j) === here).map((j) => <Refused key={j.key} jobs={[j]} about={subject(j)} />)}
          {view.setup && screen.name === 'today' && <Notice>{SETUP[view.setup] ?? 'Some of the studio'} still {SETUP[view.setup] ? 'need' : 'needs'} a database update: {view.setup}. DEPLOYMENT.md has the steps.</Notice>}
        </div>
        {(screens[screen.name as keyof typeof screens] ?? screens.today)()}
      </main>
      {state.helper.on && <Cheer who={state.helper.who} name={nameOf(state.helper)} />}
      <Bar name={screen.name} waiting={view.enquiries.filter(isWaiting).length} />
    </>
  );
}
