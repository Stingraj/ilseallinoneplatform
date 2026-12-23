/*
 * Website activity for people who came from one of your messages. Nobody else is followed: without the signed token
 * from a message link nothing is stored or sent. Global Privacy Control and Do Not Track are respected.
 * With data-consent="wait" nothing is stored or sent either until your cookie banner calls mk.consent(true).
 * <script async src="…/marketing/track.js" data-key="your-tracking-key"></script>
 */
(function () {
  'use strict';
  var script = document.currentScript;
  if (!script) return;
  var origin = new URL(script.src).origin;
  var key = script.getAttribute('data-key');
  var quiet = navigator.globalPrivacyControl || navigator.doNotTrack === '1';
  var name = 'mk-visitor';
  var held = null; // the visitor token while consent is still open
  function read() { try { return localStorage.getItem(name); } catch (e) { return null; } }
  function write(value) { try { if (value) localStorage.setItem(name, value); else localStorage.removeItem(name); } catch (e) { /* private mode */ } }

  var here = new URL(location.href);
  var token = here.searchParams.get('mk');
  if (token) {
    if (!quiet) { if (script.getAttribute('data-consent') === 'wait' && !read()) held = token; else write(token); }
    here.searchParams.delete('mk'); // so a copied address does not carry someone's identity
    history.replaceState(history.state, '', here.pathname + here.search + here.hash);
  }
  if (quiet) write(null);

  function send(type, data) {
    var visitor = read();
    if (!key || !visitor || quiet) return Promise.resolve(false);
    return fetch(origin + '/api/marketing/track', { method: 'POST', keepalive: true, headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ key: key, visitor: visitor, type: type, data: data || {} }) }).then(function (r) { if (r.status === 401) write(null); return r.ok; }).catch(function () { return false; });
  }
  function view() { send('page_view', { url: location.origin + location.pathname, title: document.title.slice(0, 200) }); }
  view();
  // Sites that change pages without loading them
  var push = history.pushState;
  history.pushState = function () { var before = location.pathname; push.apply(this, arguments); if (location.pathname !== before) setTimeout(view, 50); };

  function bytes(text) { var raw = atob((text + '==='.slice((text.length + 3) % 4)).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(raw, function (c) { return c.charCodeAt(0); }); }
  function subscribe() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return Promise.reject(new Error('This browser does not support notifications.'));
    if (!read()) return Promise.reject(new Error('Open this page from one of our emails first, so we know who is asking.'));
    return fetch(origin + '/api/marketing/track?key=' + encodeURIComponent(key)).then(function (r) { return r.json(); }).then(function (config) {
      if (!config.vapid) throw new Error('Notifications are not switched on.');
      return navigator.serviceWorker.register(script.getAttribute('data-worker') || '/mk-push.js').then(function () { return navigator.serviceWorker.ready; }).then(function (worker) {
        return worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(config.vapid) });
      });
    }).then(function (subscription) { return send('push', subscription.toJSON()); });
  }
  document.addEventListener('click', function (event) {
    var button = event.target.closest && event.target.closest('[data-mk-push]');
    if (!button) return;
    subscribe().then(function (ok) { button.textContent = ok ? 'Notifications are on' : 'That did not work'; button.disabled = ok; }, function (error) { button.textContent = error.message; });
  });

  window.mk = { track: function (event, data) { return send('custom', Object.assign({}, data, { name: String(event) })); }, cart: function (cart) { return send('cart', cart); }, push: subscribe, forget: function () { write(null); }, consent: function (yes) { if (yes && held && !quiet) { write(held); view(); } if (!yes) write(null); held = null; } };
})();
