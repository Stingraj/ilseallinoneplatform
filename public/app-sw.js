/* The phone app's service worker. It only looks after /app: the public website and the studio never go through it.
   It keeps the app itself and the pictures on the phone, and shows notifications. The studio's data is not here but in
   the phone's own database (src/lib/app/store.ts). Signing out deletes every cache whose name starts with "ilse-". */
const SHELL = 'ilse-shell-1';
const PICTURES = 'ilse-pictures-1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('ilse-') && name !== SHELL && name !== PICTURES) await caches.delete(name);
  await self.clients.claim();
})()));

/** Goes up when somebody signs out. What was started before that keeps nothing any more. */
let turn = 0;

/** The page, and every file it names. Stored together, so that an update never leaves half of an old version behind. */
async function keepShell(response, extra, mine) {
  const html = await response.clone().text();
  const files = new Set([...html.matchAll(/\/_next\/static\/[^"'\\\s)>]+/g)].map((m) => m[0]).concat((extra || []).map((u) => new URL(u).pathname + new URL(u).search)));
  const cache = await caches.open(SHELL);
  const before = await cache.match('/app');
  const same = before && (await before.text()) === html;
  for (const file of files) if (!(await cache.match(file))) { const r = await fetch(file); if (!r.ok || turn !== mine) return; await cache.put(file, r); }
  if (turn !== mine) return;
  await cache.put('/app', response);
  if (same) return; // the same version: what it loaded later stays too
  for (const request of await cache.keys()) { const u = new URL(request.url); if (u.pathname !== '/app' && !files.has(u.pathname + u.search)) await cache.delete(request); }
}

async function keepPictures(urls, mine) {
  const cache = await caches.open(PICTURES);
  const wanted = new Set(urls.map((u) => new URL(u, self.location.origin).href));
  for (const request of await cache.keys()) if (!wanted.has(request.url)) await cache.delete(request);
  const missing = [];
  for (const url of wanted) if (!(await cache.match(url))) missing.push(url);
  const next = async () => { for (let url = missing.shift(); url; url = missing.shift()) try { const r = await fetch(url, { mode: 'cors' }); if (turn !== mine) return; if (r.ok) await cache.put(url, r); } catch { return; } };
  await Promise.all([next(), next(), next()]);
}

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'forget') {
    turn += 1;
    event.waitUntil((async () => { for (const name of await caches.keys()) if (name.startsWith('ilse-')) await caches.delete(name); if (event.ports[0]) event.ports[0].postMessage('done'); })());
    return;
  }
  if (!event.data || event.data.type !== 'keep') return;
  event.waitUntil((async () => {
    const mine = turn;
    const page = await fetch('/app', { cache: 'no-cache' }).catch(() => null);
    if (turn !== mine) return;
    if (page && page.ok && !page.redirected) await keepShell(page, event.data.files, mine).catch(() => undefined);
    if (turn !== mine) return;
    await keepPictures(event.data.pictures || [], mine).catch(() => undefined);
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (request.mode === 'navigate') {
    if (url.origin !== self.location.origin || url.pathname !== '/app') return;
    // The newest version when there is a signal; the kept one when there is none, or when it is too weak to wait for.
    event.respondWith((async () => {
      const kept = await caches.match('/app', { cacheName: SHELL });
      const fresh = fetch(request);
      if (!kept) return fresh;
      const slow = new Promise((resolve) => setTimeout(resolve, 4000, kept));
      return Promise.race([fresh.then((r) => (r.ok ? r : kept), () => kept), slow]);
    })());
    return;
  }
  const picture = url.pathname === '/_next/image' || url.pathname.startsWith('/site/works/') || (url.origin === self.location.origin && url.pathname.startsWith('/api/app/days/')) || url.pathname.includes('/storage/v1/object/public/');
  if (!picture && !(url.origin === self.location.origin && /^\/(_next\/static|characters)\//.test(url.pathname))) return;
  event.respondWith(caches.match(request.url, { cacheName: picture ? PICTURES : SHELL }).then((kept) => kept || fetch(request)));
});

self.addEventListener('push', (event) => {
  let note = {};
  try { note = event.data.json(); } catch { /* shown without details */ }
  event.waitUntil(self.registration.showNotification(note.title || 'News from your studio', { body: note.body || '', tag: note.tag, icon: '/app-icons/icon-192.png', badge: '/app-icons/badge.png', data: { url: note.url || '/app' } }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data.url, self.location.origin);
  if (url.origin !== self.location.origin || url.pathname !== '/app') return;
  event.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: 'window' })).find((c) => new URL(c.url).pathname === '/app');
    if (!open) return self.clients.openWindow(url.href);
    open.postMessage({ type: 'go', hash: url.hash });
    return open.focus();
  })());
});
