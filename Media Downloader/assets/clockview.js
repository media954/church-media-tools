// Home's time clock control (the rules and storage are in timeclock.js). It sits in Home's header beside the
// actions: the state and its time, one or two actions, and "Jibble · Local only", which opens a small summary.
// Built once and kept: a refresh of Home never rebuilds it, and while the clock runs only the time's text node
// changes, once a second, while Home is on screen. The time is always worked out from the saved timestamps, so
// sleep, hidden windows and late timers never drift it.
(root => {
  const T = root.VFTimeclock;
  const LABEL = {off: 'Off the clock', working: 'Working', break: 'On break'};
  // The primary and secondary action in each state.
  const ACTIONS = {off: [['in', 'Clock in']], working: [['out', 'Clock out'], ['break', 'Start break']],
                   break: [['resume', 'Resume'], ['out', 'Clock out']]};
  // A brief word in place of the label after an action, and what a screen reader hears.
  const DONE = {in: 'Clocked in', break: 'Break started', resume: 'Resumed', out: 'Clocked out'};
  const time = t => new Date(t).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'});

  function mount(host, {clock, before = null, onError} = {}) {
    const doc = host.ownerDocument;
    const make = (tag, parent, cls, text) => {
      const node = doc.createElement(tag);
      if (cls) node.className = cls;
      if (text != null) node.textContent = text;
      parent?.append(node);
      return node;
    };
    const box = make('div', null, 'tcClock');
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'Time clock, Jibble, local only');
    host.insertBefore(box, before);
    const status = make('span', box, 'tcStatus');
    make('span', status, 'tcDot').setAttribute('aria-hidden', 'true');
    const label = make('span', status, 'tcLabel');
    const timeNode = make('span', status, 'tcTime');
    const timeText = doc.createTextNode('');
    timeNode.append(timeText);
    const primary = make('button', box, 'tcPrimary');
    primary.type = 'button';
    const second = make('button', box, 'ghost tcSecond');
    second.type = 'button';
    // The disclosure, with its summary and any save problem anchored under it.
    const anchor = make('span', box, 'tcAnchor');
    const more = make('button', anchor, 'ghost tcMore');
    more.type = 'button';
    make('span', more, 'tcMoreText', 'Jibble · Local only');
    more.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg>');
    const panel = make('div', anchor, 'tcSummary');
    panel.id = 'tcSummary';
    panel.hidden = true;
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', 'Time summary');
    more.setAttribute('aria-controls', panel.id);
    more.setAttribute('aria-expanded', 'false');
    const note = make('div', anchor, 'tcNote');
    note.hidden = true;
    note.setAttribute('role', 'alert');
    const live = make('span', box, 'sr-only');
    live.setAttribute('aria-live', 'polite');

    let shown = false, timer = 0, midnight = 0, flash = 0, flashText = '', panelNodes = null;
    const actionOf = new WeakMap();

    function announce(text) {
      live.textContent = '';
      // A fresh node each time, so the same words twice are still read.
      setTimeout(() => { live.textContent = text; }, 30);
    }
    const statusText = v => v.mode === 'off' ? 'Today ' + T.hours(v.today.worked)
      : v.mode === 'working' ? T.clock(v.session.worked) : T.clock(v.session.onBreak);

    // The whole control, on a state change (never while ticking).
    function paint() {
      const v = clock.view();
      box.dataset.mode = v.mode;
      box.setAttribute('aria-busy', clock.pending ? 'true' : 'false');
      label.textContent = flashText || LABEL[v.mode];
      timeText.nodeValue = clock.loaded ? statusText(v) : '';
      const [[a, aText], [b, bText] = []] = ACTIONS[v.mode];
      primary.textContent = aText;
      actionOf.set(primary, a);
      second.hidden = !b;
      if (b) { second.textContent = bText; actionOf.set(second, b); }
      primary.setAttribute('aria-disabled', String(!clock.loaded || clock.pending));
      second.setAttribute('aria-disabled', String(!clock.loaded || clock.pending));
      if (!b && doc.activeElement === second) primary.focus();
      note.replaceChildren();
      note.hidden = !clock.error;
      if (clock.error) {
        make('span', note, '', clock.error);
        const retry = make('button', note, 'ghost tcRetry', 'Retry');
        retry.type = 'button';
        retry.onclick = () => clock.canRetry ? clock.retry() : clock.load();
      }
      if (!panel.hidden) {
        const inside = panel.contains(doc.activeElement);
        fillPanel(v);
        if (inside) (panel.querySelector('.tcPanelActions button') || more).focus();
      }
      schedule();
    }

    // Only the visible numbers, once a second.
    function tick() {
      timer = 0;
      if (!shown) return;
      const v = clock.view();
      const text = statusText(v);
      if (timeText.nodeValue !== text) timeText.nodeValue = text;
      if (panelNodes) for (const [node, fn] of panelNodes) { const t = fn(v); if (node.nodeValue !== t) node.nodeValue = t; }
      schedule();
    }
    function schedule() {
      clearTimeout(timer);
      clearTimeout(midnight);
      timer = midnight = 0;
      if (!shown || doc.hidden) return;
      const now = clock.now();
      // Off the clock nothing ticks; today's total only starts again at midnight.
      if (clock.view().mode === 'off') {
        midnight = setTimeout(paint, Math.min(T.dayStart(now, 1) - now + 50, 2147483647));
        return;
      }
      timer = setTimeout(tick, 1000 - (((now % 1000) + 1000) % 1000) + 5);
    }

    // The summary: today and this week, worked and breaks apart, the session under way and today's entries.
    function fillPanel(v = clock.view()) {
      panel.replaceChildren();
      panelNodes = [];
      const live_ = (parent, fn) => { const n = doc.createTextNode(fn(v)); parent.append(n); panelNodes.push([n, fn]); };
      make('p', panel, 'tcLocal', 'Saved on this Mac. Record your hours separately in Jibble.');
      const table = make('dl', panel, 'tcTotals');
      for (const [name, key] of [['Today', 'today'], ['This week', 'week']]) {
        make('dt', table, '', name);
        const worked = make('dd', table);
        worked.append('Worked ');
        live_(make('span', worked, 'tcNum'), x => T.hours(x[key].worked));
        const breaks = make('dd', table);
        breaks.append('Breaks ');
        live_(make('span', breaks, 'tcNum'), x => T.hours(x[key].breaks));
      }
      if (v.session) make('p', panel, 'tcSession', 'Current session started ' + time(v.session.start)
        + (v.session.breakStart ? ' · on break since ' + time(v.session.breakStart) : ''));
      // At compact widths the header keeps only the main action; the other one is here.
      const [, [b, bText] = []] = ACTIONS[v.mode];
      if (b) {
        const row = make('div', panel, 'tcPanelActions');
        const extra = make('button', row, 'tcExtra', bText);
        extra.type = 'button';
        actionOf.set(extra, b);
        extra.onclick = press;
      }
      make('h3', panel, 'tcHead', 'Today’s entries');
      if (!v.entries.length) make('p', panel, 'tcEmpty', 'No entries yet.');
      else {
        const list = make('ul', panel, 'tcEntries');
        v.entries.forEach((e, i) => {
          const row = make('li', list);
          make('span', row, 'tcRange', time(e.start) + ' – ' + (e.end === null ? 'now' : time(e.end)));
          const nums = make('span', row, 'tcNum tcMuted');
          live_(nums, x => T.hours(x.entries[i]?.worked ?? e.worked) + ' worked'
            + ((x.entries[i]?.breaks ?? e.breaks) ? ' · ' + T.hours(x.entries[i]?.breaks ?? e.breaks) + ' break' : ''));
        });
      }
    }
    function outside(e) { if (!box.contains(e.target)) close(false); }
    function open() {
      fillPanel();
      panel.hidden = false;
      more.setAttribute('aria-expanded', 'true');
      doc.addEventListener('pointerdown', outside, true);
      schedule();
    }
    function close(focus = true) {
      if (panel.hidden) return;
      panel.hidden = true;
      panelNodes = null;
      more.setAttribute('aria-expanded', 'false');
      doc.removeEventListener('pointerdown', outside, true);
      if (focus) more.focus();
      schedule();
    }
    more.onclick = () => panel.hidden ? open() : close();
    box.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !panel.hidden) { e.preventDefault(); e.stopPropagation(); close(true); }
    });

    async function press(e) {
      const button = e.currentTarget, type = actionOf.get(button);
      if (!type || clock.pending || !clock.loaded) return;
      const from = clock.view().mode;
      const ok = await clock.act(type);
      if (!ok) return;
      const v = clock.view();
      flashText = DONE[type];
      clearTimeout(flash);
      flash = setTimeout(() => { flashText = ''; label.textContent = LABEL[clock.view().mode]; }, 2500);
      label.textContent = flashText;
      announce(type === 'in' ? 'Clocked in at ' + time(v.session.start) + '.'
        : type === 'break' ? 'On break.'
        : type === 'resume' ? 'Working again.'
        : 'Clocked out' + (from === 'break' ? ', break ended' : '') + '. ' + T.hours(v.today.worked).replace('h', ' hours').replace('m', ' minutes') + ' worked today.');
    }
    primary.onclick = press;
    second.onclick = press;

    const unsubscribe = clock.subscribe(event => {
      paint();
      if (event?.type === 'failed') { announce('Not saved. ' + (event.message || '')); onError?.(event.message); }
    });
    const visibility = () => schedule();
    doc.addEventListener('visibilitychange', visibility);
    paint();

    return {
      element: box,
      // On screen (Home's Today view) or not: tickers only run while shown, and the summary closes on leaving.
      show(on) {
        on = !!on;
        box.hidden = !on;
        if (on === shown) return;
        shown = on;
        if (!on) close(false);
        if (on) paint(); else schedule();
      },
      paint,
      get ticking() { return !!timer; },
      dispose() {
        shown = false; schedule(); close(false); unsubscribe(); clearTimeout(flash); clearTimeout(midnight);
        doc.removeEventListener('visibilitychange', visibility); box.remove();
      },
    };
  }

  root.VFClockView = {mount};
})(typeof window !== 'undefined' ? window : globalThis);
