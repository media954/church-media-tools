// Settings › Open at Login. The switch always shows what macOS reports (the login agent in App.swift), never a
// saved preference: the page asks on load and when the window comes back to the front (App.swift also pushes a
// status then), and after every change. Swift answers through window.vfLoginItem({status, error, action}).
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
    disabledInSettings: 'Turned off in System Settings › General › Login Items (Allow in the Background). Turn Media Tools on there.',
    notFound: 'macOS can’t find Media Tools to add it. Move the app to Applications, open it from there and try again.',
    unsupported: MANUAL,
  };
  const KNOWN = ['enabled', 'notRegistered', 'requiresApproval', 'notFound', 'disabledInSettings', 'unsupported'];
  const WAIT_MS = 10000;
  // inflight: the change ('enable' or 'disable') waiting on macOS. pending: a change clicked meanwhile, sent after.
  let inflight = '', pending = '', timer = 0, status = '';

  const say = (el, text) => { el.textContent = text || ''; el.classList.toggle('hidden', !text); };
  const isOn = () => status === 'enabled' || status === 'requiresApproval';   // disabledInSettings: off until allowed there

  function render(problem) {
    const busy = Boolean(inflight);
    box.checked = isOn();
    // Never `disabled` during a change: that would drop keyboard focus. aria-disabled and the guard below instead.
    box.disabled = !status || status === 'unsupported';
    box.setAttribute('aria-disabled', String(busy || box.disabled));
    box.setAttribute('aria-busy', String(busy));
    say(note, busy ? '' : NOTES[status] || '');
    say(error, busy ? '' : problem);
    open.classList.toggle('hidden', busy || !['requiresApproval', 'notFound', 'disabledInSettings'].includes(status));
  }

  // No first answer: the switch still works (shown off), with a line saying macOS didn't answer.
  function firstTimeout() {
    if (status) return;
    status = 'notRegistered';
    render('macOS didn’t answer, so this shows Off. Try the switch again.');
  }

  function send(action) {
    const handler = bridge();
    if (!handler) { status = 'unsupported'; inflight = pending = ''; render(); return; }   // the bridge went away
    if (action === 'status') {   // silent: never blocks the switch
      if (!status) { clearTimeout(timer); timer = setTimeout(firstTimeout, WAIT_MS); }
      try { handler.postMessage({action}); } catch {}
      return;
    }
    inflight = action;
    render();
    clearTimeout(timer);
    timer = setTimeout(() => { inflight = pending = ''; render('macOS didn’t answer. Try again.'); }, WAIT_MS);
    try { handler.postMessage({action}); }
    catch (e) { clearTimeout(timer); inflight = pending = ''; render('Couldn’t reach macOS: ' + (e?.message || e)); }
  }

  window.vfLoginItem = (result = {}) => {
    // While a change is in flight only its own answer counts: an older status answer would show a stale state.
    if (inflight && result.action !== inflight) return;
    clearTimeout(timer);
    inflight = '';
    status = KNOWN.includes(result.status) ? result.status : '';
    render(result.error || (status ? '' : 'macOS gave an unexpected answer. Try again.'));
    const next = pending;
    pending = '';
    if (next && status && !result.error && (next === 'enable') !== isOn()) send(next);
  };

  box.addEventListener('change', () => {
    const want = box.checked ? 'enable' : 'disable';
    box.checked = !box.checked;   // until macOS answers, show what it last reported
    if (inflight) {
      // Each click while waiting flips what should happen next; back to the change in flight means nothing more.
      const next = (pending || inflight) === 'enable' ? 'disable' : 'enable';
      pending = next === inflight ? '' : next;
      return;
    }
    send(want);
  });
  open.addEventListener('click', () => bridge()?.postMessage({action: 'openSettings'}));

  // One recheck from the page; App.swift pushes a status too when the app becomes active.
  window.addEventListener('focus', () => { if (!inflight && !document.hidden && bridge()) send('status'); });

  send('status');
})();
