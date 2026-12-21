// The time clock control (the rules and storage are in timeclock.js). One control in the app's chrome, on every
// page: at the trailing end of the top bar when the bar has room for it, else in its own row under the bar. It
// never moves with a page, never rides in Home's outgoing copy, and is built once: only the time's text node
// changes, once a second, while the window is visible. The time is always worked out from the saved timestamps,
// so sleep, hidden windows and late timers never drift it; coming back (visible, focused, a new day) repaints it.
// Reading order: "Time clock · this Mac" (opens the summary), then the state and its time, then the actions. It
// never says Jibble on its own: nothing here reaches Jibble, and the summary says the hours still go in there.
// Also here: the optional reminders' in-app cue, the Settings section for them, and window.vfClockQuit, which
// App.swift asks before the window closes or the app quits.
(root => {
  const T = root.VFTimeclock;
  const LABEL = {off: 'Off the clock', working: 'Working', break: 'On break'};
  // The secondary and primary action in each state (the primary sits at the trailing edge and never moves).
  // Working, the filled button is Start break: ending the shift is the quieter choice, and never the easy mistake.
  const ACTIONS = {off: [['in', 'Clock in']], working: [['break', 'Start break'], ['out', 'Clock out']],
                   break: [['resume', 'Resume'], ['out', 'Clock out']]};
  // A brief word in place of the label after an action, and what a screen reader hears.
  const DONE = {in: 'Clocked in', break: 'Break started', resume: 'Resumed', out: 'Clocked out'};
  // One physical gesture acts once: a click this soon after the last action (or the second click of a
  // double-click) is the same gesture, even when the save landed at once and the button now means something else.
  const GUARD_MS = 500;
  const LOCAL_NOTE = 'This time clock is on this Mac only, so record your hours in Jibble too.';
  const QUALIFIER = 'Time clock · this Mac';
  const time = t => new Date(t).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'});
  // A time, with its weekday when it isn't today (a shift that crossed midnight shows where it really began).
  const when = (t, day) => t >= day ? time(t) : new Date(t).toLocaleDateString([], {weekday: 'short'}) + ' ' + time(t);
  const CLOCK_SVG = '<svg class="tcIcon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.25"/><path d="M12 7.75V12l2.75 1.75"/></svg>';
  const CHEVRON_SVG = '<svg class="tcChevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg>';
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  function maker(doc) {
    return (tag, parent, cls, text) => {
      const node = doc.createElement(tag);
      if (cls) node.className = cls;
      if (text != null) node.textContent = text;
      parent?.append(node);
      return node;
    };
  }

  /* host: the top bar's slot; row: the dedicated row under the bar (optional). Both stay in the page's chrome,
     outside #workspace, so page motion and Home's outgoing copy never include the clock. */
  function mount(host, {clock, row = null, onError} = {}) {
    const doc = host.ownerDocument, win = doc.defaultView;
    const make = maker(doc);
    const box = make('div', null, 'tcClock');
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'Time clock, on this Mac only');
    box.dataset.fit = 'full';
    host.append(box);
    // 1. The qualifier, which is also the summary's disclosure.
    const more = make('button', box, 'ghost tcMore');
    more.type = 'button';
    more.insertAdjacentHTML('beforeend', CLOCK_SVG);
    make('span', more, 'tcMoreText', QUALIFIER);
    more.insertAdjacentHTML('beforeend', CHEVRON_SVG);
    // 2. The state and its time.
    const status = make('span', box, 'tcStatus');
    make('span', status, 'tcDot').setAttribute('aria-hidden', 'true');
    const label = make('span', status, 'tcLabel');
    const timeNode = make('span', status, 'tcTime');
    const timeText = doc.createTextNode('');
    timeNode.append(timeText);
    // 3. The actions: a fixed area, the primary at the trailing edge.
    const actions = make('span', box, 'tcActions');
    const second = make('button', actions, 'tcSecond');
    second.type = 'button';
    const primary = make('button', actions, 'tcPrimary');
    primary.type = 'button';
    // Each button's words in their own span; the CSS sizes the button to its longest words (so nothing moves).
    const secondFace = make('span', second, 'tcFace'), primaryFace = make('span', primary, 'tcFace');
    // Under the control, stacked so nothing covers anything: a save problem, a reminder, then the summary.
    const pop = make('div', box, 'tcPop');
    const note = make('div', pop, 'tcNote');
    note.hidden = true;
    note.setAttribute('role', 'alert');
    const cue = make('div', pop, 'tcCue');
    cue.hidden = true;
    cue.setAttribute('role', 'status');
    const panel = make('div', pop, 'tcSummary');
    panel.id = 'tcSummary';
    panel.hidden = true;
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', 'Time summary');
    more.setAttribute('aria-controls', panel.id);
    more.setAttribute('aria-expanded', 'false');
    const live = make('span', box, 'sr-only');
    live.setAttribute('aria-live', 'polite');

    let shown = true, timer = 0, idle = 0, flash = 0, flashText = '', panelNodes = null, paintedDay = null;
    let lastPress = -Infinity, lastChange = -Infinity, foreground = '', blurred = false, reminder = null;
    const fired = new Set();
    const actionOf = new WeakMap();

    function announce(text) {
      live.textContent = '';
      // A fresh node each time, so the same words twice are still read.
      setTimeout(() => { live.textContent = text; }, 30);
    }
    const today = v => T.dateKey(v.now);
    // "Ready to clock in?": off the clock, nothing yet today, and the person has used the app today (a click, a
    // key, or coming back to the window). Opening at login on its own never counts as the start of work.
    const ready = v => clock.loaded && v.mode === 'off' && !v.entries.length && foreground === today(v) && !clock.unsaved;
    const statusText = v => v.mode === 'off' ? (ready(v) ? '' : 'Today ' + T.hours(v.today.worked))
      : v.mode === 'working' ? T.clock(v.session.worked) : T.clock(v.session.onBreak);

    // The whole control, on a state change (never while ticking).
    // Writes only what changed, so a repaint that changes nothing touches nothing.
    const text = (node, value) => { if (node.textContent !== value) node.textContent = value; };
    const attr = (node, name, value) => {
      if (value == null) { if (node.hasAttribute(name)) node.removeAttribute(name); }
      else if (node.getAttribute(name) !== value) node.setAttribute(name, value);
    };
    function paint() {
      const v = clock.view();
      paintedDay = v.day;
      const isReady = ready(v);
      attr(box, 'data-mode', v.mode);
      box.classList.toggle('tcReady', isReady);
      attr(box, 'aria-busy', clock.pending ? 'true' : 'false');
      text(label, flashText || (isReady ? 'Ready to clock in?' : LABEL[v.mode]));
      const shownTime = clock.loaded ? statusText(v) : '';
      if (timeText.nodeValue !== shownTime) timeText.nodeValue = shownTime;
      const [[a, aText], [b, bText] = []] = ACTIONS[v.mode];
      text(primaryFace, aText);
      actionOf.set(primary, a);
      // Off the clock the secondary's room is kept (so nothing moves), empty and out of reach.
      text(secondFace, b ? bText : 'Clock out');
      second.classList.toggle('tcVoid', !b);
      attr(second, 'tabindex', b ? null : '-1');
      attr(second, 'aria-hidden', b ? null : 'true');
      if (b) actionOf.set(second, b); else actionOf.delete(second);
      const busy = !clock.loaded || clock.pending, unsaved = clock.unsaved;
      // While a change is unsaved, only that same action (which saves it at its own time) stays available.
      attr(primary, 'aria-disabled', String(busy || (!!unsaved && unsaved.type !== a)));
      attr(second, 'aria-disabled', String(busy || !b || (!!unsaved && unsaved.type !== b)));
      if (!b && doc.activeElement === second) primary.focus();
      paintNote();
      checkReminder(v);
      if (isReady) nudge(v);
      if (!panel.hidden) {
        const inside = panel.contains(doc.activeElement);
        fillPanel(v);
        if (inside) more.focus();
      }
      schedule();
    }

    // A save problem: the last saved state stays; an unsaved change can be saved at its own time or discarded.
    let noteKey = '';
    function paintNote() {
      // An entry dated in the future (the Mac's date was wrong): nothing can be saved until it goes.
      if (clock.future && !clock.unsaved) {
        const text = 'An entry is dated in the future. If this Mac’s date is right, remove entries after now?';
        const key = 'future|' + clock.error;
        if (key === noteKey && !note.hidden) return;
        noteKey = key;
        note.replaceChildren();
        note.hidden = false;
        make('span', note, 'tcNoteText', text);
        const remove = make('button', note, 'ghost tcRemoveFuture', 'Remove');
        remove.type = 'button';
        remove.onclick = async () => { if (await clock.dropFuture()) primary.focus(); };
        return;
      }
      if (!clock.error) { noteKey = ''; if (!note.hidden) { note.hidden = true; note.replaceChildren(); } return; }
      const u = clock.unsaved;
      const text = u ? (clock.uncertain ? `Couldn’t confirm ${T.NAME[u.type]} at ${when(u.at, clock.view().day)} was saved.`
                                        : `${T.NAME[u.type]} at ${when(u.at, clock.view().day)} wasn’t saved.`) : clock.error;
      // Rebuilt only when it says something new, so focus on Retry survives a repaint.
      const key = text + '|' + !!u + '|' + clock.loaded;
      if (key === noteKey && !note.hidden) return;
      noteKey = key;
      note.replaceChildren();
      note.hidden = false;
      make('span', note, 'tcNoteText', text);
      const button = (text, fn, cls = 'ghost') => { const b = make('button', note, cls, text); b.type = 'button'; b.onclick = fn; return b; };
      if (u) {
        button('Retry', () => clock.retry(), 'ghost tcRetry');
        button('Discard', () => { clock.discard(); primary.focus(); }, 'ghost tcDiscard');
      } else if (!clock.loaded) button('Retry', () => clock.load(), 'ghost tcRetry');
      else button('OK', () => { clock.discard(); primary.focus(); }, 'ghost tcDismiss');
    }

    // One short accent emphasis on the first use of the day, once a day. Remembered in a cookie only
    // (best effort, never a write to the Mac's files: using the app shouldn't save anything).
    const CUE_KEY = 'vf.timeclock.cue';
    const cueSeen = day => { try { return T.pageStore.getItem(CUE_KEY) === day; } catch { return false; } };
    function nudge(v) {
      const day = today(v);
      if (box.dataset.nudged === day || clock.reminders.seen.cue === day || cueSeen(day)) return;
      box.dataset.nudged = day;
      try { T.pageStore.setItem(CUE_KEY, day); } catch {}
      primary.classList.remove('tcNudge');
      void primary.offsetWidth;
      primary.classList.add('tcNudge');
      setTimeout(() => primary.classList.remove('tcNudge'), 1200);
    }
    function useToday(event) {
      if (event?.target && box.contains(event.target)) { foreground = T.dateKey(clock.now()); return; }
      const day = T.dateKey(clock.now());
      if (foreground === day) return;
      foreground = day;
      paint();
    }

    /* ---- Reminders: shown in the app, once per day each, snoozed or dismissed; never a punch on their own. ---- */
    // A cue goes when it no longer applies, when its day is over, or once it is as old as a stale reminder.
    const dayOf = t => clock.dateKey ? clock.dateKey(t) : T.dateKey(t);
    function checkReminder(v = clock.view()) {
      if (!clock.loaded) return;
      if (reminder) {
        const still = (reminder.kind === 'start' ? v.mode === 'off' && !v.entries.length : v.mode !== 'off')
          && reminder.date === dayOf(v.now) && v.now - (reminder.snoozed || reminder.at) <= T.STALE;
        if (still) return;
        hideReminder();
      }
      const due = clock.due(v.now);
      if (!due) return;
      const key = `${due.kind}:${due.date}:${due.snoozed || 0}`;
      if (fired.has(key)) return;
      fired.add(key);
      showReminder(due);
      // Remembered, so wake, focus and a relaunch never show this one again.
      const r = clock.reminders;
      r.seen[due.kind] = due.date;
      if (r.snooze?.kind === due.kind && r.snooze.date === due.date) r.snooze = null;
      clock.saveReminders(r);
    }
    function showReminder(due) {
      reminder = due;
      cue.replaceChildren();
      const start = due.kind === 'start';
      make('strong', cue, 'tcCueTitle', `It’s ${time(due.at)}. Time to clock ${start ? 'in' : 'out'}?`);
      make('span', cue, 'tcCueNote', `A reminder from Media Tools. ${LOCAL_NOTE}`);
      const row_ = make('div', cue, 'tcCueActions');
      const go = make('button', row_, 'tcCueGo', start ? 'Clock in' : 'Clock out');
      go.type = 'button';
      actionOf.set(go, start ? 'in' : 'out');
      go.onclick = press;
      const snooze = make('button', row_, 'ghost tcSnooze', 'Snooze 10 min');
      snooze.type = 'button';
      snooze.onclick = () => {
        const r = clock.reminders;
        r.snooze = {kind: due.kind, date: due.date, until: Math.round(clock.now()) + T.SNOOZE};
        hideReminder(true);
        clock.saveReminders(r).then(schedule);
      };
      const dismiss = make('button', row_, 'ghost tcDismissCue', 'Dismiss');
      dismiss.type = 'button';
      dismiss.onclick = () => hideReminder(true);
      cue.hidden = false;
      box.classList.add('tcCueing');
    }
    function hideReminder(focus = false) {
      const inside = cue.contains(doc.activeElement);
      reminder = null;
      cue.hidden = true;
      cue.replaceChildren();
      box.classList.remove('tcCueing');
      if (focus || inside) primary.focus();
    }

    // Only the visible numbers, once a second. A new day (or a long gap: the Mac slept) repaints everything.
    function tick() {
      timer = 0;
      if (!shown || doc.hidden) return;
      const v = clock.view();
      if (v.day !== paintedDay) { paint(); return; }
      const text = statusText(v);
      if (timeText.nodeValue !== text) timeText.nodeValue = text;
      if (panelNodes) for (const [node, fn] of panelNodes) { const t = fn(v); if (node.nodeValue !== t) node.nodeValue = t; }
      checkReminder(v);
      schedule();
    }
    // Off the clock nothing ticks: it looks again at midnight, when a reminder could come due, or after a snooze.
    function wake() {
      idle = 0;
      if (!shown || doc.hidden) return;
      const v = clock.view();
      if (v.day !== paintedDay) paint(); else { checkReminder(v); schedule(); }
    }
    function schedule() {
      clearTimeout(timer);
      clearTimeout(idle);
      timer = idle = 0;
      if (!shown || doc.hidden) return;
      const now = clock.now();
      if (clock.view().mode === 'off') {
        // A cue left up goes when it is stale, so that moment counts too.
        const stale = reminder ? (reminder.snoozed || reminder.at) + T.STALE + 1 : Infinity;
        const next = Math.min(T.dayStart(now, 1), clock.nextReminder(now), stale);
        idle = setTimeout(wake, Math.max(1000, Math.min(next - now + 50, 2147483647)));
        return;
      }
      timer = setTimeout(tick, 1000 - (((now % 1000) + 1000) % 1000) + 5);
    }

    // The summary: today and this week, worked and breaks apart, the session under way and today's entries.
    function fillPanel(v = clock.view()) {
      panel.replaceChildren();
      panelNodes = [];
      const live_ = (parent, fn) => { const n = doc.createTextNode(fn(v)); parent.append(n); panelNodes.push([n, fn]); };
      make('p', panel, 'tcLocal', 'Saved on this Mac only. Your hours still go into Jibble: enter them there.');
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
      if (v.session) make('p', panel, 'tcSession', 'Current session started ' + when(v.session.start, v.day)
        + (v.session.breakStart ? ' · on break since ' + when(v.session.breakStart, v.day) : ''));
      make('h3', panel, 'tcHead', 'Today’s entries');
      if (!v.entries.length) make('p', panel, 'tcEmpty', 'No entries yet.');
      else {
        const list = make('ul', panel, 'tcEntries');
        v.entries.forEach((e, i) => {
          const row_ = make('li', list);
          make('span', row_, 'tcRange', when(e.start, v.day) + ' – ' + (e.end === null ? 'now' : time(e.end)));
          const nums = make('span', row_, 'tcNum tcMuted');
          live_(nums, x => T.hours(x.entries[i]?.worked ?? e.worked) + ' worked'
            + ((x.entries[i]?.breaks ?? e.breaks) ? ' · ' + T.hours(x.entries[i]?.breaks ?? e.breaks) + ' break' : ''));
        });
      }
      const settingsNav = doc.getElementById('updatesNav');
      if (settingsNav) {
        const link = make('button', panel, 'ghost tcToSettings', 'Reminder settings');
        link.type = 'button';
        link.onclick = () => {
          close(false);
          settingsNav.click();
          const toggle = doc.getElementById('tcSetToggle');
          if (toggle?.getAttribute('aria-expanded') === 'false') toggle.click();
          doc.getElementById('tcSetBody')?.querySelector('input')?.focus({preventScroll: false});
        };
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
      // A held Return or Space repeats: only its first press acts (a deliberate second press still does).
      else if (e.repeat && (e.key === 'Enter' || e.key === ' ') && e.target.closest?.('button')) e.preventDefault();
    });

    async function press(e) {
      const button = e.currentTarget, type = actionOf.get(button), at = performance.now();
      if (e.detail > 1 || at - lastPress < GUARD_MS || at - lastChange < GUARD_MS / 2) return;
      if (!type || clock.pending || !clock.loaded || button.getAttribute('aria-disabled') === 'true') return;
      lastPress = at;
      const from = clock.view().mode;
      const ok = await clock.act(type);
      if (!ok) return;
      lastChange = performance.now();
      const v = clock.view();
      flashText = DONE[type];
      clearTimeout(flash);
      flash = setTimeout(() => { flashText = ''; paint(); }, 2500);
      label.textContent = flashText;
      if (!box.contains(doc.activeElement) || button.closest('.tcCue')) primary.focus();
      announce(type === 'in' ? 'Clocked in at ' + time(v.session.start) + '. Saved on this Mac.'
        : type === 'break' ? 'On break.'
        : type === 'resume' ? 'Working again.'
        : 'Clocked out' + (from === 'break' ? ', break ended' : '') + '. ' + T.hours(v.today.worked).replace('h', ' hours').replace('m', ' minutes') + ' worked today.');
    }
    primary.onclick = press;
    second.onclick = press;

    const unsubscribe = clock.subscribe(event => {
      if (event?.type === 'reminders') return;
      paint();
      if (event?.type === 'failed') { announce('Not saved. ' + (event.message || '')); onError?.(event.message); }
    });

    // Coming back (the window shown again, refocused, the Mac awake): everything is worked out again from now.
    const visibility = () => { if (!doc.hidden) paint(); else schedule(); };
    const onBlur = () => { blurred = true; };
    const onFocus = e => { if (blurred) { blurred = false; useToday(e); } paint(); };
    const onUse = e => useToday(e);
    doc.addEventListener('visibilitychange', visibility);
    win.addEventListener('blur', onBlur);
    win.addEventListener('focus', onFocus);
    win.addEventListener('pageshow', visibility);
    doc.addEventListener('pointerdown', onUse, true);
    doc.addEventListener('keydown', onUse, true);

    /* ---- Where it sits: the top bar when its trailing side has room, else the row under it ----
       The control keeps the same width in every state, so only the window's size decides. The off-duty total is
       dropped first ("lean"); then the control takes the row. Never offsets the centred tabs or hides an action. */
    const FITS = ['full', 'lean'];
    let widths = null, widthKey = '', placing = 0;
    let placements = 0;
    function place() {
      if (placing) { cancelAnimationFrame(placing.frame); clearTimeout(placing.timer); }
      placing = 0;
      placements++;
      if (!row) return;
      const bar = host.closest('.topbar'), tabs = bar?.querySelector('nav.tabs'), end = host.parentElement;
      if (!bar || !tabs || !end) return;
      const key = win.getComputedStyle(box).fontSize + '|' + win.devicePixelRatio;
      if (!widths || key !== widthKey) {
        const was = box.dataset.fit;
        widths = {};
        for (const fit of FITS) { box.dataset.fit = fit; widths[fit] = box.getBoundingClientRect().width; }
        box.dataset.fit = was;
        widthKey = key;
      }
      const style = win.getComputedStyle(bar);
      let others = 0;
      for (const node of end.children) if (node !== host) others += node.getBoundingClientRect().width;
      const room = bar.getBoundingClientRect().right - (parseFloat(style.paddingRight) || 0) - tabs.getBoundingClientRect().right
        - others - 28;   // the slot's own margin, and a clear gap after the tabs
      const fit = FITS.find(f => widths[f] && widths[f] <= room);
      box.dataset.fit = fit || 'full';
      const target = fit ? host : row;
      if (box.parentElement !== target) {
        const active = doc.activeElement, had = box.contains(active);
        target.append(box);
        if (had) active.focus({preventScroll: true});
      }
      row.hidden = target !== row;
    }
    // Next frame, or a short timer if no frame comes (a paused or headless view): a lost frame must never leave
    // placement "pending" for good, which would ignore every later resize.
    const replace = () => { if (!placing) placing = {frame: requestAnimationFrame(place), timer: setTimeout(place, 100)}; };
    const resized = new ResizeObserver(replace);
    const bar = host.closest('.topbar');
    if (bar) resized.observe(bar);
    win.addEventListener('resize', replace);
    doc.fonts?.ready.then(() => { widths = null; replace(); });
    paint();
    place();

    // App.swift asks this before the window closes or the app quits (one question with any download in progress).
    // Besides the words: saving (a punch is still on its way), unsaved and uncertain (one failed or wasn't confirmed),
    // with its type and time. Older App.swift reads only the words and still asks the right question.
    let asked = null;
    const quit = {
      // null when nothing needs asking; otherwise the question's words.
      check() {
        asked = null;
        if (!clock.loaded) return null;
        const v = clock.view(), u = clock.unsaved, p = clock.saving;
        if (clock.pending) return asked = {title: 'The time clock is still saving',
          detail: `${p ? `${T.NAME[p.type]} at ${when(p.at, clock.view().day)}` : 'A change'} is still being saved on this Mac. Try Again waits for it to finish; quitting now may lose it. ${LOCAL_NOTE}`,
          save: 'Try Again', leave: 'Quit Without Saving', saving: true, unsaved: false, uncertain: false, type: p?.type ?? null, at: p?.at ?? null};
        if (u) return asked = {title: 'A time clock change isn’t saved',
          detail: `${T.NAME[u.type]} at ${when(u.at, clock.view().day)} wasn’t saved on this Mac. Try Again saves it at that time. ${LOCAL_NOTE}`,
          save: 'Try Again', leave: 'Quit Without Saving', saving: false, unsaved: true, uncertain: clock.uncertain, type: u.type, at: u.at};
        if (v.mode === 'off') return null;
        const since = v.mode === 'break' ? `On a break since ${when(v.session.breakStart, v.day)}` : `Clocked in since ${when(v.session.start, v.day)}`;
        return asked = {title: 'Still clocked in',
          detail: `${since}, ${T.hours(v.session.worked)} worked. Quitting doesn’t clock you out: Leave Running keeps this shift open for when you come back. ${LOCAL_NOTE}`,
          save: 'Clock Out', leave: 'Leave Running', saving: false, unsaved: false, uncertain: false, type: null, at: null};
      },
      // Clock out (or save the unsaved change, or let the one on its way finish) and answer only once it is saved:
      // {ok, message}. After "still saving", it only waits: it never clocks out on its own.
      async save() {
        const waiting = !!asked?.saving;
        for (let i = 0; i < 360 && clock.pending; i++) await sleep(25);
        if (clock.pending) return {ok: false, message: 'Still saving.'};
        let ok;
        if (clock.unsaved) ok = await clock.retry();
        else if (waiting || clock.view().mode === 'off') return {ok: true, message: ''};
        else {
          ok = await clock.act('out');
          if (ok) { lastChange = performance.now(); announce('Clocked out. Saved on this Mac.'); }
        }
        return {ok, message: ok ? '' : clock.error};
      },
    };
    win.vfClockQuit = quit;

    return {
      element: box,
      // Kept for callers: the control is always shown now. Off, it stops ticking (tests and teardown).
      show(on) {
        on = !!on;
        if (on === shown) return;
        shown = on;
        if (!on) close(false);
        if (on) paint(); else schedule();
      },
      paint, place,
      get ticking() { return !!timer; },
      // How many times placement has run, and whether one is still to come (tests wait on these, not on a delay).
      get placements() { return placements; },
      get placing() { return !!placing; },
      get reminder() { return reminder && {...reminder}; },
      get placement() { return box.parentElement === row ? 'row' : 'bar'; },
      dispose() {
        shown = false; schedule(); close(false); unsubscribe(); clearTimeout(flash); clearTimeout(idle);
        resized.disconnect();
        win.removeEventListener('resize', replace);
        doc.removeEventListener('visibilitychange', visibility);
        win.removeEventListener('blur', onBlur);
        win.removeEventListener('focus', onFocus);
        win.removeEventListener('pageshow', visibility);
        doc.removeEventListener('pointerdown', onUse, true);
        doc.removeEventListener('keydown', onUse, true);
        if (win.vfClockQuit === quit) delete win.vfClockQuit;
        box.remove();
        if (row) row.hidden = true;
      },
    };
  }

  /* Settings › Time clock reminders: days and local times chosen by the person (none assumed). Saved on this Mac
     with the clock (timeclock-reminders.json). Built after the page's own sections, in its own grid column.
     Collapsed to one line (what's set, or "Off") until opened, so Settings stays short in a small window. */
  function settings(host, {clock} = {}) {
    const doc = host.ownerDocument, make = maker(doc);
    const heading = make('div', host, 'section-label tcSetLabel', 'Time clock reminders');
    heading.id = 'tcSetHeading';
    heading.setAttribute('role', 'heading');
    heading.setAttribute('aria-level', '3');
    const card = make('div', host, 'card tcSettings');
    card.id = 'tcSettings';
    card.setAttribute('role', 'group');
    card.setAttribute('aria-labelledby', heading.id);
    const toggle = make('button', card, 'tcSetOpen');
    toggle.type = 'button';
    toggle.id = 'tcSetToggle';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', 'tcSetBody');
    make('span', toggle, 'tcSetName', 'Reminders');
    const summary = make('span', toggle, 'tcSetSummary', 'Off');
    summary.id = 'tcSetSummary';
    const chevron = make('span', toggle, 'tcSetChevron');
    chevron.setAttribute('aria-hidden', 'true');
    const panelBody = make('div', card, 'tcSetBody');
    panelBody.id = 'tcSetBody';
    panelBody.hidden = true;
    toggle.onclick = () => {
      const open = toggle.getAttribute('aria-expanded') !== 'true';
      toggle.setAttribute('aria-expanded', String(open));
      panelBody.hidden = !open;
    };
    make('p', panelBody, 'muted tcSetAbout', 'Optional reminders inside Media Tools while it’s open. They never clock you in or out. '
      + 'Your hours still go into Jibble: enter them there.');
    const days = make('div', panelBody, 'tcDays');
    days.setAttribute('role', 'group');
    days.setAttribute('aria-label', 'Reminder days');
    const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const full = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const first = root.VFWork?.WEEK_START ?? 0, boxes = [];
    for (let i = 0; i < 7; i++) {
      const d = (first + i) % 7;
      const chip = make('label', days, 'tcDay');
      const input = make('input', chip);
      input.type = 'checkbox';
      input.value = String(d);
      input.setAttribute('aria-label', full[d]);
      make('span', chip, '', names[d]).setAttribute('aria-hidden', 'true');
      boxes.push(input);
    }
    const line = (kind, words) => {
      const wrap = make('div', panelBody, 'tcSetRow');
      const toggle = make('label', wrap, 'tcSetToggle');
      const on = make('input', toggle);
      on.type = 'checkbox';
      on.id = 'tcRemind' + kind;
      make('span', toggle, '', words);
      const at = make('input', wrap, 'tcSetTime');
      at.type = 'time';
      at.id = 'tcRemindAt' + kind;
      at.setAttribute('aria-label', words + ', time');
      return {on, at};
    };
    const start = line('Start', 'Remind me to clock in at');
    const end = line('End', 'Remind me to clock out at');
    const status = make('p', panelBody, 'tcSetStatus');
    status.setAttribute('role', 'status');
    // The one-line summary: "Off", or the days and the times that are on ("Weekdays · in 9:00 AM · out 5:00 PM").
    const clockTime = hhmm => { const [h, m] = hhmm.split(':').map(Number); return time(new Date(2000, 0, 1, h, m).getTime()); };
    function describe(r) {
      const on = [r.start.on && r.start.at && 'in ' + clockTime(r.start.at), r.end.on && r.end.at && 'out ' + clockTime(r.end.at)].filter(Boolean);
      if (!on.length) return 'Off';
      const set = [...r.days].sort().join(',');
      const dayText = !r.days.length ? 'No days chosen' : set === '0,1,2,3,4,5,6' ? 'Every day' : set === '1,2,3,4,5' ? 'Weekdays'
        : set === '0,6' ? 'Weekends' : boxes.map(b => +b.value).filter(d => r.days.includes(d)).map(d => names[d]).join(', ');
      return [dayText, ...on].join(' · ');
    }
    function fill() {
      const r = clock.reminders;
      for (const b of boxes) b.checked = r.days.includes(+b.value);
      start.on.checked = r.start.on; start.at.value = r.start.at;
      end.on.checked = r.end.on; end.at.value = r.end.at;
      summary.textContent = describe(r);
    }
    let round = 0;
    async function save() {
      const r = clock.reminders;
      r.days = boxes.filter(b => b.checked).map(b => +b.value);
      r.start = {on: start.on.checked, at: start.at.value || ''};
      r.end = {on: end.on.checked, at: end.at.value || ''};
      const missing = (r.start.on && !r.start.at) || (r.end.on && !r.end.at) ? 'Choose a time to turn that reminder on.'
        : (r.start.on || r.end.on) && !r.days.length ? 'Choose at least one day.' : '';
      const mine = ++round;
      const ok = await clock.saveReminders(r);
      if (mine !== round) return;
      summary.textContent = describe(clock.reminders);
      status.textContent = missing || (ok ? 'Saved on this Mac.' : 'Couldn’t save the reminders. Try again.');
      status.classList.toggle('tcSetProblem', !!missing || !ok);
    }
    card.addEventListener('change', save);
    const off = clock.subscribe(e => { if (e?.type === 'load') fill(); });
    fill();
    return {element: card, fill, dispose() { off(); heading.remove(); card.remove(); }};
  }

  root.VFClockView = {mount, settings};
})(typeof window !== 'undefined' ? window : globalThis);
