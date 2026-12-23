/* Shows a sign-up form or pop-up on any website: <script async src="…/marketing/embed.js" data-form="abc123"></script> */
(function () {
  'use strict';
  var script = document.currentScript;
  if (!script) return;
  var origin = new URL(script.src).origin;
  var slug = script.getAttribute('data-form');
  if (!/^[a-z0-9-]{4,60}$/i.test(slug || '')) return;
  var frame = document.createElement('iframe');
  frame.src = origin + '/f/' + slug;
  frame.loading = 'lazy';
  frame.style.cssText = 'width:100%;border:0;display:block;height:320px;color-scheme:normal';

  function listen(onDone) {
    window.addEventListener('message', function (event) {
      if (event.origin !== origin || event.source !== frame.contentWindow || !event.data || event.data.source !== 'marketing-form') return;
      if (event.data.height) frame.style.height = Math.min(event.data.height, 4000) + 'px';
      if (typeof event.data.redirect === 'string' && /^https:\/\//.test(event.data.redirect)) window.location.assign(event.data.redirect);
      if (event.data.done && onDone) onDone();
    });
  }
  fetch(origin + '/f/' + slug + '?config=1').then(function (r) { return r.ok ? r.json() : null; }).then(function (config) {
    if (!config) return;
    frame.title = config.title || 'Form';
    if (config.kind !== 'popup') { listen(); script.parentNode.insertBefore(frame, script); return; }

    var key = 'mk-popup-' + slug;
    var store = { get: function () { try { return Number(localStorage.getItem(key)) || 0; } catch (e) { return 0; } }, set: function (days) { try { localStorage.setItem(key, String(Date.now() + days * 864e5)); } catch (e) { /* private mode */ } } };
    if (store.get() > Date.now()) return;
    var rules = config.popup || {};
    var shown = false;
    function open() {
      if (shown) return;
      shown = true;
      var back = document.activeElement;
      var dialog = document.createElement('dialog');
      dialog.setAttribute('aria-label', frame.title);
      dialog.style.cssText = 'border:0;padding:0;width:min(560px,calc(100vw - 32px));max-height:calc(100vh - 32px);overflow:auto;border-radius:8px;box-shadow:0 20px 60px rgba(0,0,0,.35);background:#fff';
      var close = document.createElement('button');
      close.type = 'button';
      close.setAttribute('aria-label', 'Close');
      close.textContent = '\u00d7';
      close.style.cssText = 'position:absolute;top:8px;right:8px;width:40px;height:40px;border:0;border-radius:50%;background:rgba(255,255,255,.9);color:#111;font:24px/1 sans-serif;cursor:pointer;z-index:1';
      close.onclick = function () { dialog.close(); };
      dialog.addEventListener('close', function () { store.set(Number(rules.every_days) || 30); dialog.remove(); if (back && back.focus) back.focus(); });
      dialog.addEventListener('click', function (event) { if (event.target === dialog) dialog.close(); });
      dialog.append(close, frame);
      frame.loading = 'eager';
      document.body.append(dialog);
      dialog.showModal();
      listen(function () { store.set(3650); });
    }
    if (rules.scroll) window.addEventListener('scroll', function () { var room = document.documentElement.scrollHeight - window.innerHeight; if (room > 0 && window.scrollY / room * 100 >= rules.scroll) open(); }, { passive: true });
    if (rules.exit) document.addEventListener('mouseout', function (event) { if (!event.relatedTarget && event.clientY <= 0) open(); });
    if (rules.after || (!rules.scroll && !rules.exit)) setTimeout(open, (Number(rules.after) || 5) * 1000);
  });
})();
