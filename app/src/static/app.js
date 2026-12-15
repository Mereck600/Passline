// Passline progressive enhancement. Every feature works without this file.
(function () {
  'use strict';

  // Confirm destructive or important actions.
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!(form instanceof HTMLFormElement)) return;
    var msg = form.getAttribute('data-confirm');
    if (msg && !window.confirm(msg)) {
      e.preventDefault();
      return;
    }
    if (form.hasAttribute('data-submit-once')) {
      if (form.dataset.submitted === '1') {
        e.preventDefault();
        return;
      }
      form.dataset.submitted = '1';
      var btn = form.querySelector('button[type="submit"]');
      if (btn) {
        btn.setAttribute('aria-busy', 'true');
        btn.dataset.label = btn.textContent;
        btn.textContent = 'Working…';
      }
    }
    form.dataset.clean = '1';
  });

  // Re-enable submit buttons when the page is restored from the back/forward cache.
  window.addEventListener('pageshow', function () {
    document.querySelectorAll('form[data-submitted="1"]').forEach(function (f) {
      f.dataset.submitted = '';
      var btn = f.querySelector('button[aria-busy="true"]');
      if (btn) {
        btn.removeAttribute('aria-busy');
        if (btn.dataset.label) btn.textContent = btn.dataset.label;
      }
    });
  });

  // Warn before leaving a form with unsaved edits.
  var dirty = false;
  document.addEventListener('input', function (e) {
    var t = e.target;
    if (t && t.form && t.form.hasAttribute('data-dirty-guard')) dirty = true;
  });
  window.addEventListener('beforeunload', function (e) {
    var submitting = document.querySelector('form[data-clean="1"]');
    if (dirty && !submitting) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  // Read a chosen CSV file into the textarea.
  document.addEventListener('change', function (e) {
    var input = e.target;
    if (!(input instanceof HTMLInputElement) || !input.dataset.csvInto) return;
    var file = input.files && input.files[0];
    var target = document.getElementById(input.dataset.csvInto);
    if (!file || !target) return;
    if (file.size > 3 * 1024 * 1024) {
      window.alert('That file is larger than 3 MB. Split it into smaller files and import them one at a time.');
      input.value = '';
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      target.value = String(reader.result || '');
      target.dispatchEvent(new Event('input', { bubbles: true }));
    };
    reader.readAsText(file);
  });

  // Copy-to-clipboard buttons.
  document.addEventListener('click', function (e) {
    var btn = e.target instanceof Element ? e.target.closest('[data-copy]') : null;
    if (btn) {
      var src = document.getElementById(btn.getAttribute('data-copy'));
      if (!src) return;
      var done = function () {
        var prev = btn.textContent;
        btn.textContent = 'Copied';
        setTimeout(function () { btn.textContent = prev; }, 1600);
      };
      if (navigator.clipboard) navigator.clipboard.writeText(src.value).then(done, function () { src.select(); });
      else { src.select(); document.execCommand('copy'); done(); }
      return;
    }
    var p = e.target instanceof Element ? e.target.closest('[data-print]') : null;
    if (p) window.print();
  });

  // Auto-submit the status filter for faster triage.
  var status = document.getElementById('f-status');
  if (status && status.form) status.addEventListener('change', function () { status.form.requestSubmit ? status.form.requestSubmit() : status.form.submit(); });
})();
