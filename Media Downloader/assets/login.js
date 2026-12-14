// Settings › Open at Login. The switch always shows what macOS reports (SMAppService in App.swift), never a
// saved preference: the page asks on load, when the window comes back to the front, and after every change.
// Swift answers through window.vfLoginItem({status, error}).
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const box = $('loginSwitch');
  if (!box) return;
  const note = $('loginNote'), error = $('loginError'), open = $('loginOpenSettings');
  const bridge = () => window.webkit?.messageHandlers?.loginItem;
  // Outside the Mac app (a plain browser) there's no app to open at login: no control at all.
  if (!bridge()) { $('loginRow')?.classList.add('hidden'); return; }
  const MANUAL = 'Add Media Tools in System Settings › General › Login Items.';
  const NOTES = {
    requiresApproval: 'Waiting for approval in System Settings › Login Items.',
    notFound: 'macOS can’t find Media Tools to add it. Move the app to Applications, open it from there and try again.',
    unsupported: MANUAL,
  };
  const WAIT_MS = 10000;
  let busy = false, timer = 0, status = '';

  const say = (el, text) => { el.textContent = text || ''; el.classList.toggle('hidden', !text); };

  function render(problem) {
    const on = status === 'enabled' || status === 'requiresApproval';
    box.checked = on;
    box.disabled = busy || !status || status === 'unsupported';
    box.setAttribute('aria-busy', String(busy));
    say(note, busy ? '' : NOTES[status] || '');   // while asking, the switch is just disabled (aria-busy)
    say(error, busy ? '' : problem);
    open.classList.toggle('hidden', busy || !['requiresApproval', 'notFound'].includes(status));
  }

  function send(action) {
    const handler = bridge();
    if (!handler) { status = 'unsupported'; busy = false; render(); return; }   // the bridge went away
    busy = true;
    render();
    clearTimeout(timer);
    timer = setTimeout(() => { busy = false; render('macOS didn’t answer. Try again.'); }, WAIT_MS);
    try { handler.postMessage({action}); }
    catch (e) { clearTimeout(timer); busy = false; render('Couldn’t reach macOS: ' + (e?.message || e)); }
  }

  window.vfLoginItem = (result = {}) => {
    clearTimeout(timer);
    busy = false;
    const known = ['enabled', 'notRegistered', 'requiresApproval', 'notFound', 'unsupported'];
    status = known.includes(result.status) ? result.status : '';
    render(result.error || (status ? '' : 'macOS gave an unexpected answer. Try again.'));
  };

  box.addEventListener('change', () => {
    const want = box.checked;
    box.checked = !want;   // until macOS answers, show what it last reported
    if (!busy) send(want ? 'enable' : 'disable');
  });
  open.addEventListener('click', () => bridge()?.postMessage({action: 'openSettings'}));

  const recheck = () => { if (!busy && !document.hidden && bridge()) send('status'); };
  window.addEventListener('focus', recheck);
  document.addEventListener('visibilitychange', recheck);

  send('status');
})();
