/* Conditional fields, sending without leaving the page, and telling the surrounding website how tall the form is. The form also works without this script. */
(function () {
  'use strict';
  var framed = window.parent !== window;
  function tell(message) { if (framed) window.parent.postMessage(Object.assign({ source: 'marketing-form' }, message), '*'); }
  function height() { tell({ height: Math.ceil(document.querySelector('main').getBoundingClientRect().height) }); }
  function valueOf(form, name) {
    return Array.prototype.filter.call(form.elements, function (el) { return el.name === name && (!/checkbox|radio/.test(el.type) || el.checked); }).map(function (el) { return el.value; }).join(', ');
  }
  function conditions(form) {
    form.querySelectorAll('[data-if]').forEach(function (box) {
      var actual = valueOf(form, box.getAttribute('data-if')).toLowerCase();
      var wanted = (box.getAttribute('data-value') || '').toLowerCase();
      var op = box.getAttribute('data-op');
      var show = op === 'neq' ? actual !== wanted : op === 'contains' ? actual.indexOf(wanted) >= 0 : actual === wanted;
      box.hidden = !show;
      box.querySelectorAll('input,select,textarea').forEach(function (el) { el.disabled = !show; });
    });
    if (framed) height();
  }
  function setError(form, name, text) {
    var control = form.querySelector('[name="' + (window.CSS && CSS.escape ? CSS.escape(name) : name) + '"]');
    var box = control && control.closest('.f');
    var note = document.createElement('p');
    note.className = 'err';
    note.textContent = text;
    note.setAttribute('role', 'alert');
    if (box) { box.appendChild(note); control.setAttribute('aria-invalid', 'true'); } else form.insertBefore(note, form.firstChild);
    return control;
  }
  document.querySelectorAll('form.mkf, .mkf form').forEach(function (form) {
    form.addEventListener('input', function () { conditions(form); });
    conditions(form);
    form.addEventListener('submit', function (event) {
      if (!window.fetch) return;
      event.preventDefault();
      var button = form.querySelector('button[type=submit],button:not([type])');
      if (button) button.disabled = true;
      form.querySelectorAll('.err').forEach(function (el) { el.remove(); });
      form.querySelectorAll('[aria-invalid]').forEach(function (el) { el.removeAttribute('aria-invalid'); });
      fetch(form.action, { method: 'POST', body: new FormData(form), headers: { accept: 'application/json' } }).then(function (response) { return response.json(); }).then(function (result) {
        if (!result.ok) {
          var first = Object.keys(result.errors).map(function (name) { return setError(form, name, result.errors[name]); }).filter(Boolean)[0];
          if (first) first.focus();
          if (button) button.disabled = false;
          return height();
        }
        if (result.redirect) { if (framed) tell({ redirect: result.redirect }); else window.location.assign(result.redirect); return; }
        var done = document.createElement('p');
        done.className = 'done';
        done.tabIndex = -1;
        done.setAttribute('role', 'status');
        done.textContent = result.message;
        form.replaceWith(done);
        done.focus();
        tell({ done: true });
        height();
      }).catch(function () { setError(form, '_', 'That did not work. Please check your connection and try again.'); if (button) button.disabled = false; });
    });
  });
  if (framed) { height(); if (window.ResizeObserver) new ResizeObserver(height).observe(document.querySelector('main')); }
})();
