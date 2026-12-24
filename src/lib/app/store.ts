import { applyJob, nextJob, subject, withJobs, WAITING, type Job, type NewJob } from './jobs';
import { preparedPhotograph } from '@/lib/website/prepared-photographs';
import { modelOf, portraitOf, WHO, type Who } from './characters';
import { NO_TIMES } from './painting';
import type { Answer, Painting, Snapshot, Work } from './types';

/**
 * The app's memory. It lives in the phone's own database, so everything can be read and changed without a signal. Changes
 * wait in a queue and are sent in order when the studio can be reached. Runs in the browser only.
 */

export interface State {
  /** False until the phone's memory has been read. */
  ready: boolean;
  /** What the studio last sent. */
  saved: Snapshot | null;
  jobs: Job[];
  /** The two together: what every screen shows. */
  view: Snapshot | null;
  session: 'ok' | 'signed-out' | 'refused' | 'leaving';
  busy: boolean;
  /** The last attempt did not reach the studio. */
  offline: boolean;
  problem: string | null;
  helper: Helper;
}
/** The character that helps, as chosen on this phone. met: it has introduced itself. heard: the notes it has already passed on. */
export interface Helper { who: Who; names: Partial<Record<Who, string>>; on: boolean; met: boolean; heard: string[] }

const NAME = 'ilse-studio';
const initial: State = { ready: false, saved: null, jobs: [], view: null, session: 'ok', busy: false, offline: false, problem: null, helper: { who: 'dolphin', names: {}, on: true, met: false, heard: [] } };
let state = initial;
const listeners = new Set<() => void>();
export const getState = () => state;
export const getServerState = () => initial;
export const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
function set(values: Partial<State>) {
  state = { ...state, ...values };
  if ('saved' in values || 'jobs' in values) state.view = state.saved && withJobs(state.saved, state.jobs);
  listeners.forEach((listener) => listener());
}

/* ── The phone's database ───────────────────────────────────────────────────────────────────────────── */

let opened: Promise<IDBDatabase> | null = null;
/** Whether this browser lets the app keep anything, as the first try showed. If not, everything lives only as long as the page. */
let keeps: boolean | null = null;
/** Somebody signed out. From here on this page writes nothing any more, whatever is still under way. */
let over = false;
function end(session: 'leaving' | 'signed-out') { over = true; clearTimeout(timer); set({ ...initial, ready: true, session }); }

function open(): Promise<IDBDatabase> {
  opened ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => { request.result.createObjectStore('memory'); request.result.createObjectStore('jobs', { keyPath: 'key' }); };
    request.onsuccess = () => {
      // Signing out deletes the database, also when a second window has it open.
      request.result.onversionchange = (e) => { request.result.close(); opened = null; if (e.newVersion === null) end('signed-out'); };
      // iPhones close it by themselves while the app is in the background.
      request.result.onclose = () => { opened = null; };
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  });
  opened.catch(() => { opened = null; });
  return opened;
}
class Over extends Error {}
/** undefined: this browser keeps nothing. */
async function db<T>(store: 'memory' | 'jobs', mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  if (over) throw new Over();
  if (keeps === false) return undefined;
  let database: IDBDatabase;
  try { database = await open(); keeps ??= true; } catch (error) { if (keeps) throw error; keeps = false; return undefined; }
  if (over) { database.close(); throw new Over(); }
  let transaction: IDBTransaction;
  // Closed without a word: the first use after that fails, and a new connection works.
  try { transaction = database.transaction(store, mode); } catch { opened = null; transaction = (await open()).transaction(store, mode); }
  const request = work(transaction.objectStore(store));
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });
}
export const remember = (key: string, value: unknown) => db('memory', 'readwrite', (s) => s.put(value, key));
export const recall = <T,>(key: string) => db<T | undefined>('memory', 'readonly', (s) => s.get(key) as IDBRequest<T | undefined>);
const readJobs = async () => (await db<Job[]>('jobs', 'readonly', (s) => s.getAll()))?.sort((a, b) => a.key.localeCompare(b.key)) ?? state.jobs;

/* ── Pictures that are still only here ──────────────────────────────────────────────────────────────── */

const previews = new Map<string, string>();
/** The address of a picture. small: for a grid. Both sizes are kept on the phone by the service worker. */
export function pictureOf(work: Pick<Work, 'image_url'>, small = false): string | null {
  const url = work.image_url;
  if (!url) return null;
  if (url.startsWith(WAITING)) {
    const id = url.slice(WAITING.length);
    if (!previews.has(id)) {
      const job = state.jobs.find((j) => j.kind === 'work' && j.photoId === id);
      if (job?.kind !== 'work' || !job.photo) return null;
      previews.set(id, URL.createObjectURL(new Blob([job.photo], { type: 'image/jpeg' })));
    }
    return previews.get(id)!;
  }
  // Works that were cut out for the website look the same here: a painting on white.
  const cutOut = preparedPhotograph(url);
  if (cutOut) return cutOut;
  return url.startsWith('https://') ? `/_next/image?url=${encodeURIComponent(url)}&w=${small ? 384 : 1080}&q=75` : url;
}

/** A photo of the diary: from this phone while it still has it, else from the studio, which asks who is there. */
export function dayPhoto(painting: Painting['id'], photo: string): string {
  if (!previews.has(photo)) {
    const job = state.jobs.find((j) => j.kind === 'day' && j.photoId === photo);
    if (job?.kind !== 'day') return dayUrl(painting, photo);
    previews.set(photo, URL.createObjectURL(new Blob([job.photo], { type: 'image/jpeg' })));
  }
  return previews.get(photo)!;
}
export const dayUrl = (painting: string, photo: string) => `/api/app/days/${painting}/${photo}`;

/* ── Changing things ────────────────────────────────────────────────────────────────────────────────── */

let count = 0;
/** Keeps a change on the phone, shows it at once, and sends it as soon as possible. Fails only when the phone cannot store it. */
export async function change(input: NewJob): Promise<Job> {
  const at = new Date();
  const job = { ...input, at: at.toISOString(), key: `${at.toISOString()}-${String(count++).padStart(4, '0')}` } as Job;
  await db('jobs', 'readwrite', (s) => s.put(job));
  if (!state.jobs.some((j) => j.key === job.key)) set({ jobs: [...state.jobs, job] });
  if (state.problem === FULL) set({ problem: null }); // there is room again
  told.forEach((listener) => listener(job));
  void sync();
  return job;
}
const told = new Set<(job: Job) => void>();
/** Hears of every change that is made here, as soon as the phone has it. */
export const onChange = (listener: (job: Job) => void) => { told.add(listener); return () => { told.delete(listener); }; };

const FULL = 'Your phone could not store this. Free up some space and try again.';
/** The same for a button that has no place for a message: it says so at the top. Tells whether it worked. */
export async function attempt(input: NewJob): Promise<boolean> {
  try { await change(input); return true; } catch { set({ problem: FULL }); window.scrollTo(0, 0); return false; }
}

/** Another character, another name, or none at all. Only this phone knows. */
export function setHelper(values: Partial<Helper>) {
  set({ helper: { ...state.helper, ...values } });
  void remember('helper', state.helper).catch(() => undefined); // it is only forgotten again
}
async function drop(key: string) {
  await db('jobs', 'readwrite', (s) => s.delete(key));
  set({ jobs: state.jobs.filter((j) => j.key !== key) });
}
/** Gives up on a change that was refused, and on what was built on top of it. */
export async function discard(job: Job) {
  const lost = (job.kind === 'work' && job.fields) || (job.kind === 'change' && job.change.type === 'painting') ? state.jobs.filter((j) => subject(j) === subject(job)) : [job];
  for (const j of lost) await drop(j.key);
  void sync();
}
/** Tries a refused change again. A reply gets a new number, because the studio sends each number only once. */
export async function retry(job: Job) {
  const again: Job = { ...job, error: undefined };
  if (again.kind === 'change' && again.change.type === 'reply') again.change = { ...again.change, replyId: crypto.randomUUID() };
  await db('jobs', 'readwrite', (s) => s.put(again));
  set({ jobs: state.jobs.map((j) => (j.key === job.key ? again : j)) });
  void sync();
}

/* ── Talking to the studio ──────────────────────────────────────────────────────────────────────────── */

class Unreachable extends Error {}
class Ended extends Error {}

async function call<T>(path: string, init?: RequestInit): Promise<{ status: number; data: T }> {
  let response: Response;
  let data: T;
  try {
    response = await fetch(path, { ...init, headers: { ...init?.headers, ...(state.saved ? { 'x-studio-user': state.saved.user.id } : {}) }, cache: 'no-store', signal: AbortSignal.timeout(init?.method === 'POST' ? 60_000 : 20_000) });
    data = (await response.json()) as T;
  } catch { if (over) throw new Ended(); throw new Unreachable(); } // also hotel WiFi that answers with a page of its own
  if (over) throw new Ended();
  if (response.status === 409) {
    // Somebody else signed in on this phone. Nothing of the person before may stay, or be sent in their name.
    await db('jobs', 'readwrite', (s) => s.clear());
    await db('memory', 'readwrite', (s) => s.clear());
    set({ jobs: [], saved: null, helper: initial.helper });
    return call(path === '/api/app/data' ? path : '/api/app/data');
  }
  if (response.status === 401 || response.status === 403) {
    set({ session: response.status === 401 ? 'signed-out' : 'refused' });
    throw new Ended();
  }
  return { status: response.status, data };
}
const json = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

function send(job: Job): Promise<{ status: number; data: Answer }> {
  if (job.kind === 'change') return call('/api/app/change', json(job.change));
  const form = new FormData();
  form.set('id', job.id);
  if (job.kind === 'day') {
    form.set('photoId', job.photoId); form.set('taken_on', job.taken_on); form.set('picture', new File([job.photo], 'photo.jpg', { type: 'image/jpeg' }));
    return call('/api/app/days', { method: 'POST', body: form });
  }
  if (job.fields) form.set('fields', JSON.stringify(job.fields));
  if (job.photoId && job.photo) { form.set('photoId', job.photoId); form.set('picture', new File([job.photo], 'photo.jpg', { type: 'image/jpeg' })); }
  return call('/api/app/works', { method: 'POST', body: form });
}

async function round(): Promise<void> {
  const who = state.saved?.user.id;
  for (let job = nextJob(state.jobs); job; job = nextJob(state.jobs)) {
    const { status, data } = await send(job);
    if (who !== state.saved?.user.id) return round(); // the phone changed hands
    if (data.ok) {
      // First into the memory, then out of the queue: a phone that switches off in between only repeats the job.
      let saved = state.saved && applyJob(state.saved, job);
      if (saved && data.work) { const work = data.work; saved = { ...saved, works: saved.works.map((w) => (w.id === work.id ? work : w)) }; }
      if (saved) { await remember('snapshot', saved); set({ saved }); }
      await drop(job.key);
    } else if (status === 422) {
      const refused = { ...job, error: data.error ?? 'The studio did not accept this.' };
      await db('jobs', 'readwrite', (s) => s.put(refused));
      set({ jobs: state.jobs.map((j) => (j.key === refused.key ? refused : j)) });
    } else { set({ problem: data.error ?? null }); throw new Unreachable(); }
  }
  const { status, data } = await call<Snapshot & Answer>('/api/app/data');
  if (status !== 200) { set({ problem: data.error ?? null }); throw new Unreachable(); }
  set({ saved: data, session: 'ok', problem: keeps ? null : NOTHING_KEPT });
  await remember('snapshot', data);
  keep(data);
}

let running: Promise<void> | null = null;
let timer = 0;
/** Sends what is waiting and fetches what is new. Calls during a run share it; anything added meanwhile gets another. */
export function sync(): Promise<void> {
  if (over) return Promise.resolve();
  running ??= (async () => {
    clearTimeout(timer);
    set({ busy: true });
    try {
      const work = async () => { do { await round(); } while (nextJob(state.jobs)); };
      // One window at a time, or a change could be sent by two of them.
      await (navigator.locks ? navigator.locks.request('ilse-studio-sync', async () => { set({ jobs: await readJobs() }); await work(); }) : work());
      set({ offline: false });
    } catch (error) {
      if (over) return;
      if (error instanceof Unreachable) set({ offline: true });
      else if (!(error instanceof Ended)) { console.error(error); set({ problem: 'This phone could not save the latest changes. Free up some storage and open the app again.' }); }
      if (!(error instanceof Ended)) timer = window.setTimeout(() => { if (document.visibilityState === 'visible') void sync(); }, 30_000);
    } finally { running = null; if (!over) set({ busy: false }); }
  })();
  return running;
}

/** Asks the service worker to keep the app and the pictures of all works on the phone. */
function keep(snapshot: Snapshot) {
  const pictures = [...new Set(snapshot.works.flatMap((w) => [pictureOf(w, true), pictureOf(w)])), ...snapshot.paintings.flatMap((p) => p.photos.map((x) => dayUrl(p.id, x.id)))].filter((url) => url && !url.startsWith('blob:'));
  const files = performance.getEntriesByType('resource').map((r) => r.name).filter((name) => name.startsWith(`${location.origin}/_next/static/`));
  if (state.helper.on) files.push(...[modelOf(state.helper.who), ...WHO.map(portraitOf)].map((path) => location.origin + path));
  navigator.serviceWorker?.ready.then((r) => r.active?.postMessage({ type: 'keep', files, pictures })).catch(() => undefined);
}

/** After something was loaded that the app did not start with, such as the 3D character. */
export const keepNow = () => { if (state.saved && !state.offline) keep(state.saved); };

const NOTHING_KEPT = 'This browser does not let the app keep anything, for example in a private window. It works only with a signal, and only while this page is open.';
/** For a copy that an older version of the app has kept. */
const NOTHING_PAINTED = { paintings: [], times: NO_TIMES, notes: [] };

export async function start(): Promise<() => void> {
  // A page that somebody signed out from can come back with the browser's back button.
  const back = (e: PageTransitionEvent) => { if (e.persisted && over) window.location.reload(); };
  window.addEventListener('pageshow', back);
  try {
    const saved = await recall<Snapshot>('snapshot');
    set({ saved: saved ? { ...NOTHING_PAINTED, ...saved } : null, jobs: await readJobs(), helper: { ...initial.helper, ...(await recall<Helper>('helper')) }, ready: true, problem: keeps ? null : NOTHING_KEPT });
  } catch (error) { if (!(error instanceof Over)) set({ ready: true, problem: NOTHING_KEPT }); }
  const again = () => { if (document.visibilityState === 'visible') void sync(); };
  window.addEventListener('online', again);
  document.addEventListener('visibilitychange', again);
  void sync();
  return () => { window.removeEventListener('online', again); document.removeEventListener('visibilitychange', again); window.removeEventListener('pageshow', back); };
}

/** How many changes would be lost by signing out now. */
export async function waiting(): Promise<number> {
  if (keeps === false) return state.jobs.length;
  try { return (await indexedDB.databases?.())?.some((d) => d.name === NAME) === false ? 0 : (await readJobs()).length; } catch { return 0; }
}

/** Leaves nothing of the studio on this phone: called when signing out, in the app and in the studio. What is private goes first. */
export async function forget(): Promise<void> {
  end('leaving'); // before anything else, so that nothing that is still under way writes it back
  try {
    const database = await opened;
    if (database) { database.onversionchange = null; database.close(); }
    opened = null;
    await new Promise<void>((resolve) => { const r = indexedDB.deleteDatabase(NAME); r.onsuccess = r.onerror = r.onblocked = () => resolve(); });
  } catch { /* nothing was kept */ }
  const registration = await navigator.serviceWorker?.getRegistration('/app').catch(() => undefined);
  try {
    // The service worker may be fetching pictures at this moment: it has to stop before the caches go.
    const worker = registration?.active;
    if (worker) await new Promise<void>((done) => { const { port1, port2 } = new MessageChannel(); port1.onmessage = () => done(); setTimeout(done, 1500); worker.postMessage({ type: 'forget' }, [port2]); });
    for (const name of await caches.keys()) if (name.startsWith('ilse-')) await caches.delete(name);
  } catch { /* not kept here */ }
  try {
    const subscription = await registration?.pushManager?.getSubscription();
    if (subscription) {
      if (navigator.onLine) await fetch('/api/app/device', { method: 'DELETE', body: JSON.stringify({ endpoint: subscription.endpoint }), signal: AbortSignal.timeout(5000) }).catch(() => undefined);
      await subscription.unsubscribe();
    }
  } catch { /* the phone gets no more notifications once its sign-up is found to be gone */ }
}
/** After the session has ended too. Until then the app says that it is signing out, and offers nothing else. */
export const left = () => set({ session: 'signed-out' });
