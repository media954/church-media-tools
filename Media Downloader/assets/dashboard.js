// Home: "Today" (what needs attention now), My tasks (what I own and can change), Projects, Services and Calendar
// (when things happen). The server owns persistence because the web view's port changes on launch; the
// ordering, date and filter rules are in work.js (VFWork) so home.test.html can check them without a page.
(() => {
  const W = window.VFWork;
  const ICONS = {
    'My tasks': 'M3 3h18v18H3Z M7 12l3 3 7-7',
    Projects: 'M4 6h16 M4 12h16 M4 18h10',
    Services: 'M2 7l10-5 10 5-10 5Z M2 12l10 5 10-5 M2 17l10 5 10-5',
    Calendar: 'M3 5h18v16H3Z M3 10h18 M8 3v4 M16 3v4',
    // A folder with an arrow just above its top-right corner. The folder's corner is left out around the
    // arrow, so a gap separates them (asks which folder to open, starting in the download folder).
    folder: 'M14 8h-4l-2-3H2v15h18v-9 M16 10l6-6 M17 4h5v5',
    profile: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21v-2a8 6 0 0 1 16 0v2Z',
    more: 'M5 12h.01 M12 12h.01 M19 12h.01',
    star: 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9Z',
    synced: 'M20 12a8 8 0 0 1-14.3 4.9 M4 12a8 8 0 0 1 14.3-4.9 M18.5 3v4.2h-4.2 M5.5 21v-4.2h4.2',
    plus: 'M12 5v14 M5 12h14',
    back: 'm15 6-6 6 6 6',
    next: 'm9 6 6 6-6 6',
    status: 'M12 8v5 M12 16.5h.01 M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0',
    // Home's Recent media: a type icon for each file (no thumbnail to load, so Home never waits on one).
    audio: 'M9 18V5l11-2v13 M9 18a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M20 16a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
    video: 'M3 5h18v14H3Z M10 9.2v5.6l4.8-2.8Z',
    file: 'M6 2h8l5 5v15H6Z M14 2v5h5',
    check: 'm7 12.5 3.2 3.2L17 9',
  };
  const GROUPS = {overdue: 'Overdue', today: 'Today', upcoming: 'Upcoming', none: 'No date'};
  const steps = ['Confirm the service order', 'Check slides and lyrics', 'Test audio', 'Check cameras and stream', 'Confirm recording is ready'];
  let selectedProject = '', view = 'Home', state = null, loadError = '', saving = false;
  let today = W.localKey(new Date()), focusAfter = null;
  // Calendar: one selected local day; the visible month or week is derived from it.
  let calMode = 'month', selectedDay = today;
  // My tasks: one filter, kept while details open and closed, reset on a fresh visit.
  let filter = {...W.FILTER}, groupBy = 'due', hideAction = false;
  let calendarRows = [], calendarStatus = '', calendarRead = null, calendarStale = '', allOpen = [];
  // The church calendar connection (App.swift churchCalendar): which calendar, why it isn't connected, and whether a
  // request or a native sheet is open. Only the newest request's answer counts.
  let calendarInfo = null, calendarMessage = '', calendarBusy = '', calendarFlags = {};
  let calendarSeq = 0, calendarLatest = 0, calendarTimer = 0, calendarVisited = false, calendarVisitTimer = 0;
  const home = $('homeTab'), grid = $('hubGrid'), dialog = $('hubDialog'), nav = $('hubNav');
  const bridge = () => window.webkit?.messageHandlers?.churchCalendar;
  const dateOf = key => new Date(key + 'T12:00');
  const stars = () => state?.stars || [];

  const el = (tag, parent, text, cls) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    parent.append(node);
    return node;
  };
  function button(parent, label, action, cls) {
    const node = el('button', parent, label, cls);
    node.type = 'button';
    node.onclick = action;
    return node;
  }
  function icon(node, path) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const line = document.createElementNS(svg.namespaceURI, 'path');
    line.setAttribute('d', path);
    svg.append(line);
    node.prepend(svg);
    return node;
  }
  // An icon-only button: its name is spoken and shown as a tooltip.
  function iconButton(parent, path, label, action, cls = 'ghost') {
    const node = icon(button(parent, '', action, cls + ' hubIconButton'), path);
    node.title = label;
    node.setAttribute('aria-label', label);
    return node;
  }
  const focusKey = (node, key) => { node.dataset.focus = key; return node; };

  // ---- Errors: a failed save keeps what was there, says so, and offers a reload ----
  function error(e) {
    const box = $('hubError');
    box.replaceChildren();
    if (!e) return;
    el('span', box, e.message || String(e));
    button(box, 'Reload', () => { box.replaceChildren(); load(); }, 'ghost');
  }
  /* Every service has an id, kept through saves (the server stores services as sent), so an edit, a delete or a
     checkbox always finds the service it was opened for, never one at an old position. One saved before ids gets
     one from its own title and time (the same on every read until it is saved with it); a new one a random id. */
  const hash = text => { let h = 2166136261; for (const c of text) h = Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0; return h.toString(36); };
  const newServiceId = () => 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  function serviceIds(list) {
    const seen = new Map(), taken = new Set(list.map(s => s.id).filter(id => typeof id === 'string' && id));
    return list.map(s => {
      if (typeof s.id === 'string' && s.id) return s;
      const base = 'k' + hash(String(s.title) + '\n' + String(s.when)), n = seen.get(base) || 0;
      seen.set(base, n + 1);
      let id = base + '-' + n;
      while (taken.has(id)) id += '+';
      taken.add(id);
      return {...s, id};
    });
  }
  // A service by id in a planner, or -1. An action on one that is gone is refused, never done to another.
  const serviceAt = (p, id) => id ? p.services.findIndex(s => s.id === id) : -1;
  const SERVICE_GONE = 'This service changed. Reload.';
  const gone = text => Object.assign(new Error(text), {stale: true});
  // Today now, for any action that means "today" (the `today` a view was drawn with can be yesterday's).
  const todayNow = () => W.localKey(new Date());
  /* The planner as the page keeps it: lists are always lists, and it holds no tasks (Home and My tasks come from
     Chaser; tasks once made on this Mac are kept aside by the server, see keptTasks). A damaged reply never
     reaches the drawing code as nulls. */
  const planner = p => {
    const s = p && typeof p === 'object' ? p : {};
    return {...s, tasks: [], services: serviceIds(Array.isArray(s.services) ? s.services.filter(x => x && typeof x === 'object') : []),
      stars: Array.isArray(s.stars) ? s.stars.filter(k => typeof k === 'string') : [],
      remote: Array.isArray(s.remote) ? s.remote : [], sources: Array.isArray(s.sources) ? s.sources.filter(x => x && typeof x === 'object') : []};
  };
  let reading = false;
  async function load() {
    if (reading || saving) return;
    reading = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    const before = state;
    try {
      const incoming = await api('/dashboard', {}, controller.signal);
      if (saving || before !== state) return;
      state = planner(incoming);
      loadError = '';
      error(null);
    } catch (e) {
      if (saving || before !== state) return;
      loadError = controller.signal.aborted ? 'The planner timed out.' : e.message || 'The planner couldn’t be read.';
      if (state) error(new Error(loadError));   // already showing work: keep it, and say the reload failed
    } finally {
      clearTimeout(timeout);
      reading = false;
    }
    render();
  }
  async function save(change) {
    if (saving || !state) return false;
    saving = true;
    grid.inert = true;
    let ok = false;
    // The change runs inside try too: whatever it throws, saving and the grid are always released below.
    try {
      const next = structuredClone(state);
      change(next);
      state = planner(await api('/dashboard', next));
      error(null);
      ok = true;
      dialog.close();
    } catch (e) {
      // The dialog stays open with what was typed, so Save is the retry (not for a service that is gone).
      const text = e?.message || String(e);
      if (dialog.open) $('hubFormError').textContent = e?.stale ? text : text + ' Nothing was changed. Try Save again.';
      else error(new Error(e?.stale ? text : text + ' Nothing was changed.'));
      focusAfter = null;
    } finally {
      saving = false;
      grid.inert = false;
      render();
    }
    return ok;
  }
  const setDone = (row, done) => save(next => { const t = next.tasks.find(t => t.id === row.id); if (t) t.done = done; });
  // Completing moves focus to whatever row takes its place, by position among the rows on screen.
  function complete(row) {
    const at = [...grid.querySelectorAll('.hubRow')].findIndex(n => n.dataset.key === row.key);
    focusAfter = row.done || at < 0 ? null : {index: at};
    setDone(row, !row.done);
  }
  const setDue = (row, due) => save(next => { const t = next.tasks.find(t => t.id === row.id); if (t) t.due = due; });
  const toggleStar = row => save(next => {
    const list = next.stars || [];
    next.stars = list.includes(row.key) ? list.filter(k => k !== row.key) : [...list, row.key];
  });

  // ---- The task, service and profile dialog ----
  const projects = (rows = state?.tasks || []) => [...new Set(rows.map(t => t.project).filter(Boolean))];
  function edit(key, item, project = '') {
    // Tasks are made and changed in Chaser, never kept on this Mac: no local fallback.
    if (key === 'tasks') { newTask(); return; }
    closePops(false);
    const profile = key === 'displayName', service = key === 'services';
    // A service is found again by id in the planner as it is now: the one shown may be from before a reload.
    const id = service && item ? item.id : '';
    if (id) {
      item = state.services[serviceAt(state, id)];
      if (!item) { error(new Error(SERVICE_GONE)); return; }
    }
    $('hubFormError').textContent = '';
    $('hubNameLabel').textContent = profile ? 'Display name on this Mac' : 'Title';
    $('hubName').maxLength = profile ? 40 : 100;
    $('hubPrompt').textContent = profile ? 'Your profile' : (item ? 'Edit ' : 'New ') + (service ? 'service' : 'task');
    $('hubName').value = profile ? state.displayName || '' : item?.title || '';
    $('hubWhen').hidden = !service;
    $('hubTime').required = service;
    $('hubTime').value = item?.when || '';
    $('hubGroup').hidden = service || profile;
    $('hubDueRow').hidden = service || profile;
    $('hubDue').value = item?.due || '';
    $('hubProject').value = item?.project || project;
    $('hubSuggestions').replaceChildren(...projects().map(name => new Option(name)));
    $('hubDelete').hidden = !item;
    $('hubDelete').textContent = 'Delete';
    $('hubDelete').onclick = () => {
      // WKWebView has no native confirm handler. Confirm inside this dialog.
      $('hubDelete').textContent = 'Confirm delete';
      $('hubDelete').onclick = () => save(next => {
        if (!service) return;
        const at = serviceAt(next, id);
        if (at < 0) throw gone(SERVICE_GONE);
        next.services.splice(at, 1);
      });
    };
    $('hubCancel').onclick = () => dialog.close();
    $('hubForm').onsubmit = event => {
      event.preventDefault();
      const title = $('hubName').value.trim();
      if (!title) return;
      if (profile) return save(next => { next.displayName = title; });
      if (service) {
        const when = $('hubTime').value;
        return save(next => {
          if (!id) { next.services.push({id: newServiceId(), title, when, checks: steps.map(() => false)}); return; }
          const at = serviceAt(next, id);
          if (at < 0) throw gone(SERVICE_GONE);
          next.services[at] = {...next.services[at], title, when};
        });
      }
    };
    dialog.showModal();
    $('hubName').focus();
  }
  $('hubDueClear').onclick = () => { $('hubDue').value = ''; $('hubDue').focus(); };
  dialog.addEventListener('close', () => { if (pendingRender) render(); });
  /* New task: Chaser makes tasks (from Slack messages; its API here can only list, acknowledge, complete and
     reschedule), so this opens Chaser or Slack. Nothing is created on this Mac. A new assignment appears in Home
     and My tasks with the next Chaser read. day is kept for callers (Calendar's add menu); Chaser asks for it. */
  const CHASER_APP = 'https://app.trychaser.com/';
  function newTask(day = '', anchor) {
    const shown = node => node?.isConnected && node !== document.body && !node.closest('[hidden]') && node.getClientRects().length;
    const from = [anchor, document.activeElement, $('hubNew')].find(shown);
    if (!from || (anchor && !opening(anchor))) return;
    menu(from, 'New task', [
      {label: 'New task in Chaser ↗', run: () => window.open(state?.chaserLink || CHASER_APP, '_blank', 'noopener')},
      {label: 'Open Slack ↗', run: () => window.open('slack://open', '_blank', 'noopener')},
    ]);
  }
  function newService(day) {
    edit('services');
    $('hubTime').value = (day || todayNow()) + 'T09:00';
  }

  // ---- Popovers: the day list, task details and small menus. Anchored to what opened them, kept inside the
  // window, one stack: Escape or a click outside closes the innermost and returns focus to its opener. ----
  const pops = [];
  let pendingRender = false;
  function pop(anchor, cls, label) {
    const box = el('div', home, null, 'hubPop ' + cls);
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', label);
    box.tabIndex = -1;
    pops.push({box, anchor, key: anchor?.dataset?.focus || ''});
    return box;
  }
  function place(box, anchor) {
    const a = anchor.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight, gap = 6, edge = 8;
    let left = Math.min(Math.max(edge, a.left), innerWidth - edge - w);
    let top = a.bottom + gap;
    if (top + h > innerHeight - edge) top = a.top - gap - h >= edge ? a.top - gap - h : Math.max(edge, innerHeight - edge - h);
    // Opened from inside another popover: sit beside it, level with the item, not on top of the list.
    const parent = anchor.closest('.hubPop');
    if (parent && parent !== box) {
      const p = parent.getBoundingClientRect();
      left = p.right + gap + w <= innerWidth - edge ? p.right + gap : p.left - gap - w >= edge ? p.left - gap - w : left;
      if (left !== a.left) top = Math.min(Math.max(edge, a.top - 8), innerHeight - edge - h);
    }
    box.style.left = Math.max(edge, left) + 'px';
    box.style.top = top + 'px';
    (box.querySelector('[data-first]') || box).focus({preventScroll: true});
  }
  function closeTop(refocus = true, later = false) {
    const top = pops.pop();
    if (!top) return;
    top.box.remove();
    if (refocus) {
      const target = top.anchor?.isConnected ? top.anchor : top.key && home.querySelector(`[data-focus="${CSS.escape(top.key)}"]`);
      target?.focus({preventScroll: true});
    }
    // Closed by a press elsewhere: redraw after that click lands, or the element under the pointer is replaced first.
    if (!pops.length && pendingRender) later ? setTimeout(() => { if (!pops.length && pendingRender) render(); }) : render();
  }
  function closePops(refocus = true) {
    while (pops.length) closeTop(refocus && pops.length === 1);
  }
  document.addEventListener('pointerdown', e => {
    if (!pops.length || dialog.open) return;
    // Close everything stacked above the popover the click is in (all of them for a click outside).
    let keep = -1;
    pops.forEach((p, i) => { if (p.box.contains(e.target)) keep = i; });
    if (keep === pops.length - 1) return;
    // A click on the control that opened one of those toggles it closed rather than opening it again.
    for (const p of pops.slice(keep + 1)) if (p.anchor?.contains(e.target)) {
      const anchor = p.anchor;
      anchor.dataset.skipOpen = '1';
      setTimeout(() => delete anchor.dataset.skipOpen, 500);
    }
    while (pops.length > keep + 1) closeTop(false, true);
  }, true);
  function menu(anchor, label, items) {
    const box = pop(anchor, 'hubMenu', label);
    box.setAttribute('role', 'menu');
    items.forEach((item, i) => {
      // A disabled item stays listed (and focusable) so the menu doesn't change shape while Chaser refreshes.
      // The item acts first, on the page it was chosen from: a redraw a refresh left waiting comes after (its
      // anchor still in place, so a form or detail it opens sits beside it).
      const b = button(box, item.label, () => { if (item.disabled) return; closeTop(true, true); item.run(); }, 'hubMenuItem' + (item.sep ? ' sep' : ''));
      b.setAttribute('role', 'menuitem');
      if (item.disabled) b.setAttribute('aria-disabled', 'true');
      if (item.title) b.title = item.title;
      if (!i) b.dataset.first = '';
    });
    box.addEventListener('keydown', e => {
      const all = [...box.querySelectorAll('button')], i = all.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length].focus();
      }
    });
    place(box, anchor);
  }
  // A click on an open popover's own opener closes it without opening it again.
  const opening = anchor => { if (anchor?.dataset?.skipOpen) { delete anchor.dataset.skipOpen; return false; } return true; };

  // ---- What a task offers: one primary action, the rest secondary. Never a fake completion for synced work. ----
  const slackLink = link => { try { const u = new URL(link); return u.protocol === 'https:' && (u.hostname === 'slack.com' || u.hostname.endsWith('.slack.com')); } catch { return false; } };
  async function copyText(text, anchor, note = 'Link copied') {
    try { await navigator.clipboard.writeText(text); }
    catch {
      const area = el('textarea', document.body, text);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    toast(anchor, note);
  }
  function toast(anchor, text) {
    const note = el('div', home, text, 'hubToast');
    note.setAttribute('role', 'status');
    const a = anchor?.isConnected ? anchor.getBoundingClientRect() : null;
    if (a) { note.style.left = Math.min(a.left, innerWidth - 140) + 'px'; note.style.top = Math.max(8, a.top - 34) + 'px'; }
    setTimeout(() => note.remove(), 1400);
  }
  let chaser = {rows: [], connected: false, valid: false, message: ''};
  const sendChaser = (action, key = '', due) => window.webkit?.messageHandlers?.chaser?.postMessage(due ? {action, key, due} : {action, key});
  // An update sent and not yet answered (chaserUpdate), and what the page says about one that didn't go through.
  let chaserPending = null, chaserNotice = '';
  const chaserTimeout = {ms: 90000};
  let chaserKeys = new Set();
  const liveSeen = new Set();
  const liveTask = row => row.source === 'Chaser' && chaserKeys.has(row.key);
  const chaserBusy = () => (chaser.message || '').endsWith('…');
  let restoring = !!window.webkit?.messageHandlers?.chaser;
  const waitingForTasks = () => restoring || (chaserBusy() && !chaser.rows.length);
  const taskProblem = () => !chaser.valid && !!chaser.message && !chaserBusy();
  // Swift is reading the saved key back after a lock (Chaser.swift KeychainRecovery): it reconnects by itself.
  const chaserWaits = () => !chaser.connected && chaser.keychain === 'waiting';
  /* Chaser refused the saved key (Chaser.swift reason(): invalid_api_key, HTTP 401, or 403 "denied access"; a
     status field if a later bridge sends one). Trying again can't help: only another key can. */
  const keyRejected = () => chaser.connected && !chaser.valid && !chaserBusy() && ([401, 403].includes(+chaser.status) ||
    /invalid_api_key|\bHTTP 40[13]\b|denied access/i.test(chaser.message || ''));
  // The one fix a Chaser problem offers: wait for the unlock (Try now), allow the saved key, replace a refused key,
  // try again, or connect.
  function chaserFix() {
    if (!chaser.connected && chaser.keychain === 'waiting') return {label: 'Try now', run: () => sendChaser('restore')};
    if (!chaser.connected && chaser.keychain === 'permission') return {label: 'Allow Keychain Access', run: () => sendChaser('permit')};
    if (keyRejected()) return {label: 'Replace API key…', run: () => sendChaser('connect')};
    return chaser.connected ? {label: 'Try again', run: () => sendChaser('refresh')} : {label: 'Connect Chaser', run: () => sendChaser('connect')};
  }
  /* On the Mac, not connected (a first run, or after Disconnect or a lost key) and not waiting for the Keychain:
     Home and My tasks say what to do, Connect Chaser, instead of an empty list or a New task button. */
  const needsConnect = () => !!window.webkit?.messageHandlers?.chaser && !chaser.connected
    && !['waiting', 'permission'].includes(chaser.keychain) && !waitingForTasks() && !chaserBusy();
  function connectNote(parent) {
    const hint = taskProblem() ? chaser.message : 'Media Tools shows the tasks assigned to you in Chaser, with their due dates.';
    const note = emptyNote(parent, 'Connect Chaser to see your assignments', hint, () => sendChaser('connect'), 'Connect Chaser');
    note.classList.add('hubConnect');
    return note;
  }
  const unavailableTitle = () => chaserWaits() ? 'Reconnecting to Chaser' : 'Chaser tasks unavailable';
  // Swift dictionaries have no guaranteed key order. Compare the projected
  // values in stable order so an unchanged refresh preserves row identity.
  const signature = rows => JSON.stringify(rows, (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(k => [k, value[k]])) : value);
  let chaserRowsSig = '[]';
  // Background reads (W.chaserRefreshDue): when the last one was asked for, the last good read, failures in a row.
  const chaserClock = {lastTry: Date.now(), lastGood: 0, fails: 0};
  // The featured "To acknowledge" task, from the rows alone: changing it (or any acknowledgment) changes the rows'
  // signature, so chaserQuick never keeps a stale section. Checked again here so that stays true.
  const featuredKey = rows => W.toAcknowledge(W.mine(rows), today)[0]?.key || '';
  window.vfChaserResult = result => {
    const waiting = waitingForTasks(), failed = taskProblem(), wasBusy = chaserBusy(), connect = needsConnect();
    restoring = false;
    const sig = signature(result?.rows || []);
    const sameRows = sig === chaserRowsSig && featuredKey(result?.rows || []) === featuredKey(chaser.rows);
    chaser = {rows: [], connected: false, valid: false, message: '', ...result};
    if (!Array.isArray(chaser.rows)) chaser.rows = [];
    chaserRowsSig = sig;
    // Live (actionable) only when the bridge checked the assignment: the same scope Home and My tasks use.
    chaserKeys = new Set(W.mine(chaser.rows).map(r => r.key));
    // Calendar: every task this session has seen live, so a completed or reassigned one's stale mirror stays hidden.
    // Disconnected, nothing is live any more: the church calendar's copies show again.
    if (!chaser.connected) liveSeen.clear();
    for (const r of W.mine(chaser.rows)) for (const id of linkedIds(r)) liveSeen.add(id);
    // A finished read: a good one resets the backoff; a failed one (after "Refreshing…") lengthens it.
    if (chaser.valid && !chaserBusy()) { chaserClock.lastGood = Date.now(); chaserClock.fails = 0; }
    else if (wasBusy && chaser.connected && !chaserBusy()) chaserClock.fails++;
    // A good read after a refresh clears an old "didn't change" line. Then the answer to a pending update: final,
    // or a busy reply that dropped it (no "sending").
    if (wasBusy && !chaserBusy() && chaser.valid) chaserNotice = '';
    if (answersPending(result) && (!chaserBusy() || result?.action && result.update !== 'sending')) settleChaser(result?.update);
    if (!state || page !== 'home' || saving) return;
    if (dialog.open) { pendingRender = true; return; }
    // Calendar projects the same live deadlines: a changed read redraws it (never under an open detail).
    if (view === 'Calendar') {
      if (sameRows && failed === taskProblem() && waiting === waitingForTasks()) { paintScope(); return; }
      if (pops.length) pendingRender = true; else render();
      return;
    }
    // "Refreshing…" and an unchanged result only change the status: update that in place instead of rebuilding
    // every row (which cost a full layout twice per refresh and moved focus and scroll).
    if (sameRows && !pops.length && waiting === waitingForTasks() && connect === needsConnect() &&
        (allRows.length || failed === taskProblem()) && chaserQuick()) return;
    render();
  };
  // Returns false when the change needs a full render (a status line appearing where there was none).
  function chaserQuick() {
    const old = grid.querySelector('.chaserLine');
    const fresh = document.createDocumentFragment();
    chaserLine(fresh, view === 'Home');
    const line = fresh.firstChild;
    if (!old && line) return false;
    if (old && line) old.replaceWith(line); else if (old) old.remove();
    paintChaserControls();
    grid.querySelector('.mineChaser')?.classList.toggle('failed', chaser.connected && !chaser.valid && !chaserBusy());
    if (view === 'Home') scheduleFit();
    return true;
  }
  // Home only hears about Chaser when something is wrong; connecting and the rest live in My tasks' Chaser menu.
  function chaserLine(parent, problemsOnly) {
    if (!window.webkit?.messageHandlers?.chaser || !chaser.message) return;
    if (!allRows.length && needsConnect()) return;   // the Connect Chaser note says it, with the message
    const problem = taskProblem(), notice = !problem && chaser.connected && !chaserBusy() && chaserNotice;
    if (problemsOnly && !problem && !notice) return;
    const line = el('p', parent, null, 'hubSource chaserLine' + ((problem && !chaserWaits()) || notice ? ' failed' : ''));
    line.setAttribute('role', 'status');
    el('span', line, notice || chaser.message);
    if (notice) button(line, 'Refresh', () => sendChaser('refresh'), 'ghost');
    else if (problem) { const fix = chaserFix(); button(line, fix.label, fix.run, 'ghost'); }
  }
  function chaserMenu(anchor) {
    const items = chaser.connected ? [
      {label: 'Refresh', run: () => sendChaser('refresh')},
      {label: 'Open Chaser ↗', run: () => window.open('https://app.trychaser.com/', '_blank', 'noopener')},
      {label: 'API keys ↗', run: () => window.open('https://app.trychaser.com/integrations', '_blank', 'noopener')},
      {label: 'Disconnect Chaser', run: () => sendChaser('disconnect')},
    ] : [
      {label: 'Connect Chaser…', run: () => sendChaser('connect')},
      {label: 'API keys ↗', run: () => window.open('https://app.trychaser.com/integrations', '_blank', 'noopener')},
    ];
    const kept = keptCount();
    if (kept) items.push({label: `Tasks from this Mac (${kept})…`, run: () => keptTasks(anchor)});
    menu(anchor, 'Chaser', items);
  }
  /* Tasks made on this Mac before tasks moved to Chaser. The server kept them aside, exactly as stored, in
     local-tasks.json; they never return to Home or My tasks and are never uploaded or turned into Chaser tasks.
     Here they can be read, copied as text (to recreate any that still matter in Chaser) or shown in Finder. */
  const keptCount = () => (state?.localTasks?.count || 0) + (state?.localTasks?.skipped || 0);
  // My tasks says once, quietly, where they went, with the way to them. Nothing kept: nothing said.
  function keptNote(parent) {
    const n = keptCount();
    if (!n) return;
    const line = el('p', parent, null, 'hubSource keptNote');
    el('span', line, `${n === 1 ? '1 task' : n + ' tasks'} made on this Mac before tasks moved to Chaser ${n === 1 ? 'is' : 'are'} kept aside.`);
    const show = focusKey(button(line, 'View', e => { if (opening(e.currentTarget)) keptTasks(e.currentTarget); }, 'ghost'), 'mine:kept');
    show.setAttribute('aria-haspopup', 'dialog');
  }
  async function keptTasks(anchor) {
    let kept;
    try { kept = await api('/dashboard/local', {}); }
    catch (e) { error(new Error('Tasks from this Mac couldn’t be read. ' + (e.message || ''))); return; }
    // A redraw while it was read replaces the opener: open beside the same control in the new page.
    const key = anchor?.dataset?.focus;
    if (!anchor?.isConnected && key) anchor = home.querySelector(`[data-focus="${CSS.escape(key)}"]`);
    if (!anchor?.isConnected || pops.length) return;
    const tasks = Array.isArray(kept?.tasks) ? kept.tasks.filter(t => t && typeof t.title === 'string') : [];
    const box = pop(anchor, 'taskPop keptPop', 'Tasks from this Mac');
    el('h3', box, 'Tasks from this Mac', 'hubPopTitle');
    el('p', box, 'Made in Media Tools before tasks moved to Chaser. They stay on this Mac only and aren’t shown in Home or My tasks.', 'hubMuted');
    const line = t => (t.done ? '[done] ' : '') + t.title + (t.due ? ' · due ' + W.fullDate(t.due) : '') + (t.project ? ' · ' + t.project : '');
    const list = el('ul', box, null, 'keptList');
    for (const t of tasks) el('li', list, line(t));
    const skipped = +kept?.skipped || 0;
    if (skipped) el('p', box, `${skipped === 1 ? '1 damaged record is' : skipped + ' damaged records are'} kept in the file as it was.`, 'hubMuted');
    const actions = el('div', box, null, 'hubPopActions');
    if (tasks.length) button(actions, 'Copy as text', () => copyText(tasks.map(line).join('\n'), anchor, 'Copied'), 'primary').dataset.first = '';
    button(actions, 'Show in Finder', () => { closePops(); api('/dashboard/local/reveal', {}).catch(error); }, 'ghost');
    place(box, anchor);
  }
  function chaserActions(row, anchor) {
    if (!liveTask(row) || !chaser.valid || chaserPending) return [];
    const options = row.acknowledged ? ['Complete'] : ['Acknowledge', 'Complete'];
    return options.map(label => ({label, run: () => chaserUpdate(label.toLowerCase(), row, undefined, anchor)}));
  }
  /* One deliberate action, one request. Every Chaser update (Home, My tasks, Calendar's detail, menus, the check,
     Enter on any of them, a submitted date) comes through here. No confirmation step: the click is the decision.
     While one is unanswered nothing else is sent (the bridge does one at a time), so a double click or Enter plus
     click sends once. The answer names its request (action and key): "saved" shows a quiet note; "unconfirmed"
     is Swift's failure line with Try again; no answer, or one that changed nothing (a stale row, a refused date),
     leaves a line with Refresh until the next good read. Never retried by itself. */
  const CHASER_DONE = {acknowledge: 'Acknowledged in Chaser', complete: 'Completed in Chaser', reschedule: 'Due date changed in Chaser'};
  function chaserUpdate(action, row, due, anchor) {
    if (!window.webkit?.messageHandlers?.chaser || chaserPending || !chaser.valid || !CHASER_DONE[action]) return false;
    if (action === 'reschedule' && !/^\d{4}-\d{2}-\d{2}$/.test(due || '')) return false;
    // Shown from an older read: gone, or its date or state moved since. Never sent; said, with Refresh.
    const now = W.mine(chaser.rows, state?.remote).find(r => r.key === row.key);
    if (!liveTask(row) || !now || now.due !== row.due || now.acknowledged !== row.acknowledged || now.done !== row.done) {
      chaserChanged(anchor);
      return false;
    }
    chaserNotice = '';
    const pending = chaserPending = {action, key: row.key, anchor};
    paintChaserControls();
    pending.timer = setTimeout(() => {
      if (chaserPending === pending) settleChaser(null, 'No answer from Chaser yet. Refresh before trying again.');
    }, chaserTimeout.ms);
    try { sendChaser(action, row.key, due); }
    catch { settleChaser(null, 'Couldn’t reach Chaser. Refresh before trying again.'); }
    return true;
  }
  function chaserChanged(anchor) {
    toast(anchor, 'This task changed in Chaser. Refresh.');
    chaserNotice = 'This task changed in Chaser.';
    if (!state || page !== 'home' || saving) return;
    if (dialog.open || pops.length) pendingRender = true; else render();
  }
  // The result that answers the pending update. Swift names its request; one without a name (an old bridge, the
  // restore timeout) counts once it is final.
  const answersPending = result => !!chaserPending && (!result?.action ||
    (result.action === chaserPending.action && result.key === chaserPending.key));
  function settleChaser(update, problem) {
    const done = chaserPending;
    if (!done) return;
    clearTimeout(done.timer);
    chaserPending = null;
    if (update === 'saved') toast(done.anchor, CHASER_DONE[done.action]);
    // "unconfirmed": Swift's own failure line (with Try again) says it.
    else if (update !== 'unconfirmed') {
      chaserNotice = problem || 'Chaser didn’t change this task. It may have changed already: refresh and try again.';
      toast(done.anchor, chaserNotice);
    }
    if (!state || page !== 'home' || saving) return;
    if (problem) { if (dialog.open || pops.length) pendingRender = true; else render(); }
  }
  function paintChaserControls() {
    const off = String(!chaser.valid || !!chaserPending);
    for (const b of grid.querySelectorAll('[data-chaser]')) {
      b.setAttribute('aria-disabled', off);
      if (chaserPending && b.closest('[data-key]')?.dataset.key === chaserPending.key) b.setAttribute('aria-busy', 'true');
      else b.removeAttribute('aria-busy');
    }
  }
  function actionsFor(row, anchor) {
    if (!row.readOnly) return [
      {label: row.done ? 'Reopen' : 'Complete', run: () => complete(row)},
      {label: 'Edit…', run: () => edit('tasks', row.task)},
    ];
    const list = chaserActions(row, anchor);
    if (row.link && slackLink(row.link)) list.push({label: 'Open in Slack', run: () => window.open(row.link, '_blank', 'noopener')});
    if (liveTask(row)) return list;
    if (row.link) list.push({label: 'Copy link', run: () => copyText(row.link, anchor)});
    if (row.origin !== 'calendar') list.push({label: stars().includes(row.key) ? 'Remove star' : 'Star', run: () => toggleStar(row)});
    return list;
  }
  function detail(row, anchor) {
    if (!opening(anchor)) return;
    const box = pop(anchor, 'taskPop', 'Task: ' + row.title);
    el('h3', box, row.title, 'hubPopTitle');
    const facts = el('dl', box, null, 'hubFacts');
    const fact = (name, value) => { if (!value) return; el('dt', facts, name); el('dd', facts, value); };
    const b = row.due ? W.bucket(row, today) : 'none';
    fact('Due', row.due ? W.fullDate(row.due) + (row.done ? '' : ' (' + W.dueLabel(row.due, today) + ')') : 'No date');
    const src = W.sourceLabel(row);
    fact('Source', src.source + (src.channel ? ' · ' + src.channel : ''));
    fact('Project', row.project);
    fact('Status', (row.done ? 'Completed' : b === 'overdue' ? 'Open, overdue' : 'Open')
      + (row.acknowledged === true ? ' · Acknowledged' : row.acknowledged === false ? ' · Not acknowledged' : ''));
    if (row.readOnly) el('p', box, liveTask(row) ? 'Actions update your own assignment in Chaser. For approvals, open the original task in Slack.'
      : `This deadline comes from ${row.source ? src.source : 'another app'}${row.origin === 'calendar' ? ' through your church calendar' : ''}. Media Tools only reads it: complete, acknowledge or reschedule it in ${row.source ? src.source : 'that app'}.`, 'hubMuted hubOwner');
    if (!row.readOnly && !row.done) {
      // Reschedule (or give an undated task a day) right here.
      // WebKit's date field reports every typed segment as a change (year "2" is 0002), so nothing is saved
      // until Save date (or Enter); No date is its own button.
      const due = el('div', box, null, 'hubPopDue');
      const label = el('label', due, 'Due date');
      const line = el('div', due, null, 'hubPopDueLine');
      const input = el('input', line);
      input.type = 'date';
      input.id = 'hubPopDate';
      label.htmlFor = input.id;
      input.value = row.due || '';
      const problem = el('small', due, '', 'hubPopProblem');
      problem.setAttribute('role', 'alert');
      const commit = () => {
        const v = input.value, year = +v.slice(0, 4);
        if (!v || year < 2000 || year > 2100) { problem.textContent = 'Enter a full date (year 2000–2100), or choose No date.'; return; }
        if (v === row.due) { closePops(); return; }
        closePops();
        setDue(row, v);
      };
      button(line, 'Save date', commit, 'ghost');
      if (row.due) button(line, 'No date', () => { closePops(); setDue(row, ''); }, 'ghost');
      input.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); commit(); } };
      input.oninput = () => { problem.textContent = ''; };
    }
    const actions = el('div', box, null, 'hubPopActions');
    actionsFor(row, anchor).forEach((a, i) => {
      const b = button(actions, a.label, () => { closePops(); a.run(); }, i ? 'ghost' : 'primary');
      if (!i) b.dataset.first = '';
    });
    place(box, anchor);
  }
  function serviceDetail(s, anchor) {
    if (!opening(anchor)) return;
    const box = pop(anchor, 'taskPop', 'Service: ' + s.title);
    el('h3', box, s.title, 'hubPopTitle');
    el('p', box, `${day(date(s))} · ${hour(s)}`, 'hubMuted');
    el('p', box, s.checks.filter(Boolean).length + ' of 5 ready', 'hubMuted');
    const actions = el('div', box, null, 'hubPopActions');
    button(actions, 'Edit…', () => edit('services', s), 'primary').dataset.first = '';
    button(actions, 'Services', () => { closePops(false); open('Services'); }, 'ghost');
    place(box, anchor);
  }
  function addMenu(anchor, key) {
    if (!opening(anchor)) return;
    menu(anchor, 'Add for ' + W.fullDate(key), [
      {label: 'New task', run: () => newTask(key)},
      {label: 'Add service', run: () => newService(key)},
    ]);
  }

  // ---- The row of destinations below ----
  // Keep button hit areas stationary. Only the inner artwork responds to proximity.
  const canvas = $('hubContent');
  const destinations = ['My tasks', 'Projects', 'Services', 'Calendar'];
  const dock = destinations.map(name => {
    const control = button(nav, '', () => open(view === name ? 'Home' : name), 'hubNavItem');
    control.dataset.view = name;
    const face = el('span', control, name, 'hubFace');
    icon(face, ICONS[name]);
    return control;
  });
  // One mark slides under the open destination, like the pill under the tabs above.
  const dockMark = el('span', nav, null, 'hubDockMark');
  dockMark.setAttribute('aria-hidden', 'true');
  function placeMark() {
    const current = dock.find(item => item.dataset.view === view);
    if (!current) { dockMark.classList.remove('on'); return; }
    if (!nav.offsetWidth) return;   // Home is hidden: nothing to measure yet
    const x = current.offsetLeft + current.offsetWidth / 2;
    // Appearing from fully faded: jump there. Still visible (a quick Home and back): slide from where it is.
    if (!dockMark.classList.contains('on') && +getComputedStyle(dockMark).opacity < .05) {
      // Appearing: no slide in from where it last was, only a fade.
      dockMark.style.transition = 'none';
      dockMark.style.transform = `translateX(${x}px)`;
      void dockMark.offsetWidth;
      dockMark.style.transition = '';
      dockMark.classList.add('on');
    } else {
      dockMark.classList.add('on');
      dockMark.style.transform = `translateX(${x}px)`;
    }
  }
  $('hubReturn').onclick = () => {
    const previous = dock.find(item => item.dataset.view === view);
    open('Home');
    previous?.focus({preventScroll: true});
  };
  const tools = $('hubTools');
  // On the Mac a folder picker opens at the download folder and Finder opens the folder you choose.
  const pickFolder = window.webkit?.messageHandlers?.openFolder;
  const folderButton = button(tools, '', () => pickFolder
    ? pickFolder.postMessage({start: $('destination')?.title || ''})
    : api('/dashboard/destination', {}).catch(error), 'ghost');
  folderButton.title = 'Open a folder';
  folderButton.setAttribute('aria-label', folderButton.title);
  icon(folderButton, ICONS.folder);
  const profileButton = button(tools, '', () => { if (state) edit('displayName'); }, 'ghost hubProfile');
  icon(profileButton, ICONS.profile);
  // Home's direct route to this week, even when the list is empty or compact.
  const weekButton = button($('hubTools').parentElement, 'View the week', () => open('Calendar', {day: todayNow(), mode: 'week'}), 'ghost hubWeekButton');
  $('hubTools').after(weekButton);
  // The time clock (timeclock.js, clockview.js): local only, in the app's chrome on every page (the top bar, or its
  // own row under it). Drawn once and never by render(); its reminders' settings are a section of Settings.
  const TC = window.VFTimeclock, timeLog = TC?.create({store: TC.serverStore(api)});
  const timeClock = timeLog && window.VFClockView?.mount($('clockSlot'), {clock: timeLog, row: $('clockRow')});
  if (timeClock) window.VFClockView.settings($('updatesTab'), {clock: timeLog});
  timeLog?.load();
  window.vf.timeClock = timeClock;
  // Home's greeting and summary, in the heading beside "Today": "Welcome, [first name]" from the display name saved
  // on this Mac (plain "Welcome" without one), then the overdue and due-today counts, each opening My tasks on it.
  const heading = $('hubTitle').parentElement;
  const welcome = el('span', heading, '', 'hubWelcome');
  welcome.id = 'hubWelcome';
  heading.prepend(welcome);
  const summary = el('span', heading, null, 'hubSummary');
  summary.id = 'hubSummary';
  function paintSummary(isHome) {
    welcome.hidden = summary.hidden = !isHome || !state;
    summary.replaceChildren();
    if (welcome.hidden) return;
    const first = W.firstName(state.displayName);
    welcome.textContent = first ? 'Welcome, ' + first : 'Welcome';
    if (waitingForTasks() && !allRows.length) return;
    const c = W.counts(lastQueue);
    const stat = (n, text, due, cls) => {
      const b = focusKey(button(summary, n + ' ' + text, () => open('My tasks', {filter: {due}}), 'hubStat ' + cls), 'stat:' + due);
      b.setAttribute('aria-label', `${n} ${text}: show in My tasks`);
    };
    if (c.overdue) stat(c.overdue, 'overdue', 'overdue', 'overdue');
    if (c.today) stat(c.today, 'due today', 'today', 'today');
    if (!c.overdue && !c.today) el('span', summary, allRows.length ? 'Nothing due today' : '', 'hubStatNone');
  }

  // Keep the anchor stationary. Sample once per frame and move only the icon,
  // without restarting the label's hover transition on every mouse event.
  let hoverFrame = 0, hovered = null, pointerX = 0;
  function clearHover() {
    cancelAnimationFrame(hoverFrame);
    hoverFrame = 0;
    hovered?.style.removeProperty('--drift');
    hovered = null;
  }
  for (const item of dock) {
    item.addEventListener('pointermove', event => {
      if (still() || event.pointerType === 'touch') return;
      if (item !== hovered) clearHover();
      hovered = item;
      pointerX = event.clientX;
      if (!hoverFrame) hoverFrame = requestAnimationFrame(() => {
        hoverFrame = 0;
        const rect = item.getBoundingClientRect();
        if (!rect.width) return;
        const offset = 2 * (pointerX - rect.left) / rect.width - 1;
        item.style.setProperty('--drift', String(Math.max(-1, Math.min(1, offset))));
      });
    });
    item.addEventListener('pointerleave', clearHover);
    item.addEventListener('pointercancel', clearHover);
  }
  window.addEventListener('blur', clearHover);
  window.vf.leaveHome = () => { clearHover(); closePops(false); };

  const ORDER = ['Home', ...destinations];
  /* Opens a view. target: a project name (Projects), {day, mode} (Calendar: that day in Month or Week), or
     {filter} (My tasks with that filter). A fresh Calendar visit opens this month; a fresh My tasks visit
     starts with Open. */
  function open(name, target) {
    calendarVisit(name);
    const fromView = view, wasHome = page === 'home', fromProject = selectedProject;
    closePops(false);
    selectedProject = name === 'Projects' && typeof target === 'string' ? target : '';
    // Within Home, one gesture (interface.js enter()): from Today the view rises a few px as Today lifts away, back
    // to Today the reverse, and between views (or into and out of a project) it sways sideways in the dock's order.
    // The view being left is taken now, before anything redraws. From another page tab() sweeps Home in instead.
    const kind = !wasHome ? '' : fromView === name ? (name === 'Projects' && fromProject !== selectedProject ? 'sway' : '')
      : fromView === 'Home' ? 'rise' : name === 'Home' ? 'back' : 'sway';
    const direction = fromView === name ? (selectedProject ? 1 : -1) : ORDER.indexOf(name) > ORDER.indexOf(fromView) ? 1 : -1;
    if (kind) window.vf.leaveView?.();
    if (name === 'Calendar') {
      if (target?.day) { choose(target.day); calMode = target.mode || 'month'; }
      else if (fromView !== 'Calendar') { choose(todayNow()); calMode = 'month'; }
      if (fromView !== 'Calendar') loadReview();
    }
    if (name === 'My tasks' && (target?.filter || fromView !== 'My tasks')) {
      filter = {...W.FILTER, ...(target?.filter || {})};
      groupBy = 'due'; hideAction = false;
    }
    view = name;
    canvas.scrollTop = 0;
    // tab calls renderHome even when already inside the planner.
    tab('home');
    // Buttons farther apart along the dock take a little longer (span); into or out of a project is one step.
    const span = Math.abs(ORDER.indexOf(name) - ORDER.indexOf(fromView)) || 1;
    if (kind) window.vf.enterView?.({kind, direction, span});
  }
  $('brandHome').onclick = $('homeNav').onclick = () => open('Home');

  document.addEventListener('keydown', e => {
    if (page !== 'home' || dialog.open || e.defaultPrevented) return;
    if (e.key === 'Escape') {
      // The innermost thing closes first: a popover, a field's text (search clears itself), then the view.
      if (pops.length) { e.preventDefault(); closeTop(); return; }
      if (e.target.matches?.('input, select, textarea') && e.target.value) return;
      if (view !== 'Home') { open('Home'); $('homeNav').focus(); }
    }
    const i = dock.indexOf(document.activeElement);
    if (i >= 0 && ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
      e.preventDefault();
      dock[(i + (e.key === 'ArrowLeft' ? -1 : 1) + dock.length) % dock.length].focus();
    }
  });

  // ---- Rows ----
  // A task's own words, whole. Chaser summaries can include the full brief and a Slack URL after the headline
  // line: those stay in the detail.
  const headline = row => liveTask(row) ? row.title.trim().split(/\r?\n/, 1)[0] : row.title;
  function taskRow(parent, row, table = false) {
    /* One row per task, the same parts everywhere: [completion] [title over source · channel · project] [due]
       [primary action] [more]. One completion control (a round check), never a checkbox plus a Complete button;
       Acknowledge stays a visible button; date changes and the rest live in the row's menu. table: My tasks' dense
       table, where Source and Status get their own aligned columns (the source still shows under the title when
       the window is too narrow for that column). */
    const live = liveTask(row), src = W.sourceLabel(row);
    const item = el('div', parent, null, 'hubRow' + (row.readOnly ? ' synced' : '') + (live ? ' chaserRow' : '') + (table ? ' tableRow' : ''));
    item.setAttribute('role', 'listitem');
    item.dataset.key = row.key;
    if (row.bucket) item.dataset.bucket = row.bucket;
    // A click (or Enter) sends the update itself, once: chaserUpdate refuses while one is unanswered.
    const chaserControl = (node, action) => {
      node.dataset.chaser = '';
      node.setAttribute('aria-disabled', String(!chaser.valid || !!chaserPending));
      if (chaserPending?.key === row.key) node.setAttribute('aria-busy', 'true');
      node.onclick = e => { chaserUpdate(action, row, undefined, e.currentTarget); };
      return node;
    };
    if (!row.readOnly) {
      const box = focusKey(el('input', item, null, 'hubCheck'), 'done:' + row.key);
      box.type = 'checkbox';
      box.checked = row.done;
      box.disabled = saving;
      box.setAttribute('aria-label', (row.done ? 'Reopen: ' : 'Complete: ') + row.title);
      box.onchange = () => complete(row);
    } else if (live) {
      // Completing goes through Chaser: the check is a button, and the row only changes once Chaser confirms.
      const check = focusKey(icon(button(item, '', null, 'hubCheck hubCheckButton'), ICONS.check), 'Complete:' + row.key);
      check.setAttribute('aria-label', 'Complete in Chaser: ' + headline(row));
      check.title = 'Complete in Chaser';
      chaserControl(check, 'complete');
    } else {
      // No disabled checkbox: a quiet mark says this one is synced. Its detail says where to change it.
      const mark = icon(el('span', item, null, 'hubSyncMark'), ICONS.synced);
      mark.title = 'From ' + src.source;
    }
    const text = el('div', item, null, 'hubText');
    const title = focusKey(button(text, headline(row), e => detail(row, e.currentTarget), 'hubTitle'), 'task:' + row.key);
    title.title = row.title;
    title.setAttribute('aria-haspopup', 'dialog');
    if (row.done) title.classList.add('hubDone');
    // The source by name (never a raw Slack ID), kept apart from the project or category.
    const starred = !live && stars().includes(row.key);
    const line = el('div', text, null, 'hubMeta');
    if (table) {
      // The table's own Source column; under the title only when that column is folded away (narrow windows).
      if (row.project) el('span', line, row.project, 'hubProject');
      el('span', line, src.source + (src.channel ? ' · ' + src.channel : ''), 'hubSrcName inline');
      const cell = el('span', item, null, 'hubSrc');
      el('span', cell, src.source, 'hubSrcName');
      if (src.channel) el('span', cell, src.channel, 'hubChannel');
    } else {
      // Acknowledged is the usual state: only the exception (Acknowledge) shows on Home; the table has a Status column.
      el('span', line, src.source, 'hubSrcName');
      for (const part of [src.channel, row.project]) if (part) el('span', line, part, part === row.project ? 'hubProject' : 'hubChannel');
    }
    if (starred) { const s = icon(el('span', line, null, 'hubStar'), ICONS.star); s.title = 'Starred'; line.prepend(s); }
    if (row.due && !row.done) {
      const b = W.bucket(row, today);
      const due = el('span', item, W.dueLabel(row.due, today), 'hubDue' + (b === 'overdue' ? ' overdue' : b === 'today' ? ' today' : ''));
      due.title = 'Due ' + W.fullDate(row.due);
      title.setAttribute('aria-description', 'Due ' + W.fullDate(row.due) + (b === 'overdue' ? ', overdue' : ''));
    } else el('span', item, table && !row.due ? 'No date' : '', 'hubDue none');
    // The primary action, visible without hovering: Acknowledge, or Open in Slack for a Slack deadline. In the
    // table a row without one shows its status in the same column.
    const act = el('div', item, null, 'hubAct');
    if (live) {
      const bar = el('div', act, null, 'chaserActions');
      bar.setAttribute('role', 'group');
      bar.setAttribute('aria-label', 'Actions for ' + headline(row));
      if (!row.acknowledged && !row.done) {
        const ack = focusKey(button(bar, 'Acknowledge', null, 'primary'), 'Acknowledge:' + row.key);
        chaserControl(ack, 'acknowledge');
      } else if (table) el('span', bar, row.done ? 'Completed' : 'Acknowledged', 'hubStatusText');
    } else if (row.readOnly && row.link && slackLink(row.link) && !row.done) {
      const open = focusKey(button(act, 'Open in Slack', () => window.open(row.link, '_blank', 'noopener'), 'ghost slackOpen'), 'slack:' + row.key);
      open.setAttribute('aria-label', 'Open in Slack: ' + headline(row));
    } else if (table) {
      el('span', act, row.done ? 'Completed' : row.readOnly ? (row.acknowledged === false ? 'Not acknowledged' : row.acknowledged ? 'Acknowledged' : 'Synced') : 'Open', 'hubStatusText');
    }
    const more = iconButton(item, ICONS.more, 'More for ' + headline(row), e => {
      if (opening(e.currentTarget)) menu(e.currentTarget, 'Actions for ' + headline(row), rowMenu(row, e.currentTarget));
    }, 'ghost hubRowMore');
    focusKey(more, 'more:' + row.key);
    more.setAttribute('aria-haspopup', 'menu');
    return item;
  }
  // A row's menu: what isn't on the row itself. Chaser rows get Acknowledge (when waiting), the quick due dates and
  // any date (all greyed while Chaser is refreshing or an update is unanswered), then Slack and the detail. Never a
  // second Complete. A due-date shortcut commits on its click; Pick a date only opens the form.
  // A quick due date, from today as it is when chosen (a menu opened before midnight means the new day after it).
  const QUICK_DUE = [['today', () => 0], ['tomorrow', () => 1], ['Friday', t => (5 - W.weekday(t) + 7) % 7 || 7]];
  const quickDue = (n, t = todayNow()) => W.addDays(t, n(t));
  function rowMenu(row, anchor) {
    const items = [];
    if (liveTask(row)) {
      const off = !chaser.valid || !!chaserPending;
      if (!row.acknowledged) items.push({label: 'Acknowledge', disabled: off, run: () => chaserUpdate('acknowledge', row, undefined, anchor)});
      for (const [label, n] of QUICK_DUE) {
        items.push({label: 'Due ' + label, title: 'Set due date to ' + W.fullDate(quickDue(n)), disabled: off,
          run: () => chaserUpdate('reschedule', row, quickDue(n), anchor)});
      }
      items.push({label: 'Pick a date…', disabled: off, run: () => pickDate(currentRow(row), anchor)});
      if (row.link && slackLink(row.link)) items.push({label: 'Open in Slack', run: () => window.open(row.link, '_blank', 'noopener')});
    } else if (!row.readOnly) {
      items.push({label: 'Edit…', run: () => edit('tasks', row.task)});
    } else items.push(...actionsFor(row, anchor).filter(a => a.label !== 'Open in Slack' || !row.link || !slackLink(row.link)));
    items.push({label: row.readOnly || row.done ? 'Details' : 'Details and date', run: () => detail(currentRow(row), anchor)});
    return items;
  }
  // A Chaser row as the latest read has it (a menu or detail drawn before a refresh holds an older copy).
  const currentRow = row => (row?.source === 'Chaser' && W.mine(chaser.rows, state?.remote).find(r => r.key === row.key)) || row;
  // Any date for a Chaser assignment: one small form, sent once on Set date (or Enter). The same date sends nothing.
  function pickDate(row, anchor) {
    if (!anchor?.isConnected || !opening(anchor)) return;
    const box = pop(anchor, 'taskPop', 'Change due date');
    el('h3', box, headline(row), 'hubPopTitle');
    const form = el('form', box, null, 'hubPopDueLine');
    const input = el('input', form);
    input.type = 'date';
    input.required = true;
    input.min = '2000-01-01';
    input.max = '2100-12-31';
    input.value = row.due || todayNow();
    input.dataset.first = '';
    input.setAttribute('aria-label', 'Due date');
    button(form, 'Set date', null, 'primary').type = 'submit';
    form.onsubmit = e => {
      e.preventDefault();
      const due = input.value;
      closePops();
      if (due !== row.due) chaserUpdate('reschedule', row, due, anchor);
    };
    place(box, anchor);
  }
  // Open rows under short headings with counts (only when there is more than one kind), in queue order.
  // countFrom: the rows the heading counts describe (Home counts the featured "To acknowledge" task it moved out).
  function groupedRows(parent, list, groupOf = r => r.bucket, names = GROUPS, force = false, countFrom = list, table = false) {
    const holder = el('div', parent, null, 'hubList');
    holder.setAttribute('role', 'list');
    const counts = countFrom.reduce((m, r) => (m[groupOf(r)] = (m[groupOf(r)] || 0) + 1, m), {});
    const several = force || Object.keys(counts).length > 1;
    let last = null;
    for (const row of list) {
      let head = null;
      const g = groupOf(row);
      if (several && g !== last) {
        head = el('h2', holder, names[g] || g, 'hubGroup' + (g === 'overdue' ? ' overdue' : g === 'today' ? ' today' : ''));
        el('span', head, String(counts[g]), 'hubCount');
        head.setAttribute('aria-label', `${names[g] || g}, ${counts[g] === 1 ? '1 task' : counts[g] + ' tasks'}`);
      }
      last = g;
      const node = taskRow(holder, row, table);
      node.hubHead = head;
    }
    return holder;
  }
  // An empty, waiting or failed state always says what to do next: one button (and optionally a quieter second).
  function emptyNote(parent, title, hint, action, label, second) {
    const block = el('div', parent, null, 'hubEmpty');
    el('strong', block, title);
    if (hint) el('p', block, hint);
    if (action || second) {
      const row = el('div', block, null, 'hubEmptyActions');
      if (action) button(row, label, action, 'primary');
      if (second) button(row, second.label, second.run, 'ghost');
    }
    return block;
  }

  // ---- Services (a local schedule with a five-step checklist) ----
  const date = s => new Date(s.when);
  const day = d => d.toLocaleDateString(undefined, {weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'});
  const hour = s => date(s).toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'});
  const clock = hhmm => new Date(`2000-01-01T${hhmm}`).toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'});
  function panel(title, label, action) {
    const card = el('article', grid, null, 'card hubPanel');
    const head = el('header', card);
    el('h2', head, title);
    if (label) button(head, label, action, 'ghost');
    return card;
  }
  function serviceCard(s) {
    const card = panel(day(date(s)), 'Edit', () => edit('services', s));
    el('h3', card, s.title);
    el('div', card, hour(s), 'hubMuted');
    const meter = el('div', card, null, 'hubMeter');
    for (const ready of s.checks) el('i', meter, '', ready ? 'ready' : '');
    el('small', card, `${s.checks.filter(Boolean).length} of ${steps.length} ready`, 'hubMuted');
    steps.forEach((step, i) => {
      const row = el('label', card, null, 'hubCheck');
      const box = el('input', row);
      box.type = 'checkbox';
      box.checked = s.checks[i];
      box.onchange = () => save(next => {
        const at = serviceAt(next, s.id);
        if (at < 0) throw gone(SERVICE_GONE);
        next.services[at].checks[i] = box.checked;
      });
      el('span', row, step);
    });
  }
  const upcomingServices = now => [...(state?.services || [])].sort((a, b) => date(a) - date(b)).filter(s => date(s) >= now);

  // ---- Render ----
  // lastQueue: everything overdue and due today (what View all counts); lastShown: the rows Today's list draws.
  let lastShown = [];
  let lastQueue = [], listNode = null, footNode = null, moreButton = null, asideNode = null;
  let allRows = [], items = [], itemsByDay = {}, lastView = '';
  /* Never a blank view: if drawing fails (unexpected data, a bug), the view says so with the exact error and a
     way to try again, instead of leaving the cleared grid empty. The error is kept for reports. */
  function render() {
    try { draw(); }
    catch (e) {
      console.error('Media Tools: drawing ' + view + ' failed', e);
      window.vf.lastRenderError = {view, message: String(e?.message || e), stack: String(e?.stack || '').slice(0, 2000)};
      pendingRender = false;
      grid.replaceChildren();
      grid.className = 'hub-' + view.toLowerCase().replace(/\s+/g, '-');
      listNode = footNode = moreButton = asideNode = null;
      const note = emptyNote(grid, view === 'Home' ? 'Today couldn’t be shown' : view + ' couldn’t be shown',
        'Something in your tasks couldn’t be drawn. Try again, or reopen Media Tools.', () => render(), 'Try again');
      el('code', note, String(e?.message || e), 'hubMuted hubRenderError');
      note.classList.add('hubFailed');
    }
  }
  function draw() {
    // A refresh never pulls the page out from under an open detail: it waits until that closes.
    if (pops.length) { pendingRender = true; return; }
    pendingRender = false;
    const now = new Date();
    today = W.localKey(now);
    const isHome = view === 'Home', isCalendar = view === 'Calendar';
    // Keep what had focus (and where a search caret was) across the rebuild.
    const active = document.activeElement, keep = home.contains(active) ? active.dataset?.focus : '';
    const caret = keep && active.selectionStart != null ? [active.selectionStart, active.selectionEnd] : null;
    const fromAck = !!(keep && active.closest?.('.hubAck .chaserActions'));
    // Where in the list focus was, so a row that leaves (completed in Chaser) hands focus to the one in its place.
    const sameView = lastView === view;
    const rowAt = keep && !fromAck ? [...grid.querySelectorAll('.hubRow:not([hidden])')].findIndex(r => r.contains(active)) : -1;
    const scroll = lastView === view ? canvas.scrollTop : 0;
    $('hubDate').textContent = now.toLocaleDateString(undefined, {weekday: 'long', month: 'long', day: 'numeric'});
    $('hubTitle').textContent = isHome ? 'Today' : view === 'Projects' && selectedProject ? selectedProject : view;
    home.classList.toggle('calView', isCalendar);
    home.classList.toggle('homeView', isHome);
    paintSummary(false);
    profileButton.title = state?.displayName || 'Set your name';
    profileButton.setAttribute('aria-label', 'Profile: ' + profileButton.title);
    profileButton.disabled = !state || saving;
    weekButton.hidden = !isHome || !state;
    $('hubReturn').hidden = isHome;
    for (const node of dock) {
      const current = !isHome && node.dataset.view === view;
      node.title = current ? 'Click again to return Home' : node.dataset.view;
      node.setAttribute('aria-label', current ? view + ', click again to return Home' : node.dataset.view);
      if (current) node.setAttribute('aria-current', 'page'); else node.removeAttribute('aria-current');
    }
    placeMark();
    const service = view === 'Services';
    const create = $('hubNew');
    create.textContent = service ? '+ Add service' : '+ New task';
    create.onclick = e => service ? newService() : newTask('', e.currentTarget);
    create.disabled = !state || saving;
    grid.replaceChildren();
    listNode = footNode = moreButton = asideNode = null;
    grid.className = 'hub-' + view.toLowerCase().replace(/\s+/g, '-');
    if (!state) {
      create.hidden = false;
      if (loadError) emptyNote(grid, 'Your work couldn’t be loaded', loadError, () => { loadError = ''; render(); load(); }, 'Try again');
      else el('p', grid, 'Loading your work…', 'hubMuted hubLoading');
      lastView = view;
      return;
    }
    // The My tasks scope (VFWork.mine), before counts, filters, previews, search and completion history: only
    // Chaser (or Slack) work an integration checked as assigned to this member, mirrors collapsed by linked ID,
    // Chaser first. Tasks kept from this Mac (keptTasks) and church calendar deadlines never enter it.
    allRows = W.mine(chaser.rows, state.remote);
    const queue = W.queue(allRows, today);
    allOpen = queue;
    if (isCalendar) calendarModel();
    lastQueue = isHome ? queue.filter(t => t.bucket === 'overdue' || t.bucket === 'today') : [];
    paintSummary(isHome);
    create.hidden = (isHome && !allRows.length) || isCalendar || (view === 'My tasks' && !allRows.length && needsConnect());
    if (isHome) renderHome(allRows, lastQueue, now);
    else if (view === 'My tasks') renderMine();
    else if (view === 'Projects') renderProjects(allRows);
    else if (isCalendar) renderCalendar();
    else renderServices(now);
    canvas.scrollTop = scroll;
    lastView = view;
    // WebKit can suspend animation frames for an inactive window. Fit the new
    // content on first layout too, so it is already usable when the window appears.
    // Done before focus comes back: month titles only exist once the month is filled.
    if (isHome) fitNow();
    if (isCalendar && calMode === 'month') fillMonth(true);
    if (keep) {
      // An acknowledged task leaves "To acknowledge": focus the next one waiting, else that task where it now is.
      const acked = fromAck && !home.querySelector(`[data-focus="${CSS.escape(keep)}"]`);
      const visible = node => node && !node.closest('[hidden]') ? node : null;
      const target = acked
        ? visible(grid.querySelector('.hubAck .chaserActions button')) || visible(home.querySelector(`[data-focus="${CSS.escape('task:' + keep.slice(keep.indexOf(':') + 1))}"]`))
        : home.querySelector(`[data-focus="${CSS.escape(keep)}"]`);
      if (target) {
        target.focus({preventScroll: true});
        if (caret) try { target.setSelectionRange(...caret); } catch {}
      } else if (rowAt >= 0 && sameView) {
        const rows = [...grid.querySelectorAll('.hubRow:not([hidden])')];
        rows[Math.min(rowAt, rows.length - 1)]?.querySelector('.hubTitle')?.focus({preventScroll: true});
      }
    }
    restoreFocus();
    // A refresh replaces rows that may be mid-slide: settle them instead of mixing faded and solid rows.
    // open() starts a fresh slide right after this when the view changes.
    window.vf.enterView?.(0);
  }

  // ---- Where synced deadlines come from, and how current they are ----
  function sourceLine(parent) {
    chaserLine(parent, true);
    for (const s of state.sources || []) {
      if (s.state === 'not-connected') continue;
      const line = el('p', parent, null, 'hubSource' + (s.state === 'error' ? ' failed' : ''));
      el('span', line, s.state === 'error' ? `${s.name} couldn’t refresh. Showing what it had before.`
        : s.state === 'stale' ? `${s.name}: last updated ${s.updated || 'a while ago'} (not current).`
        : `${s.name}: updated ${s.updated || ''}`);
      if (s.state !== 'connected') button(line, 'Retry', load, 'ghost');
    }
  }
  const readTime = () => calendarRead ? calendarRead.toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'}) : '';
  const calendarName = () => calendarInfo ? `${calendarInfo.title} (${calendarInfo.account})` : 'the calendar you chose';
  const CALENDAR_BUSY = {
    working: 'Connecting to the church calendar…',
    asking: 'Allow Calendar access in the macOS prompt to continue.',
    choose: 'Choose the church calendar in the window that opened.',
  };
  const CALENDAR_EMPTY = 'No VF deadlines in it right now. Only all-day events tagged “VF • ” appear here, and new ones arrive with the hourly sync.';
  // What to do when the calendar isn't connected (or a request is open), in the Calendar toolbar.
  // A request in progress shows what it is waiting for and no buttons, so nothing can be asked twice.
  function calendarControls(box, prefix) {
    const text = (t, cls = 'hubMuted') => el('span', box, t, cls);
    const act = (label, action, key) => focusKey(button(box, label, () => calendarRequest(action), 'ghost'), prefix + ':' + key);
    if (calendarBusy) { text(CALENDAR_BUSY[calendarBusy] || CALENDAR_BUSY.working); return; }
    switch (calendarStatus) {
      case 'denied':
        text(calendarMessage, 'calProblem');
        act('Open Privacy Settings', 'settings', 'settings');
        act('Try again', 'retry', 'retry');
        return;
      case 'restricted': case 'noGoogle': case 'unavailable': case 'error':
        text(calendarMessage || 'The church calendar couldn’t be read.', 'calProblem');
        act('Try again', 'retry', 'retry');
        if (calendarStatus === 'unavailable' || calendarStatus === 'error') act('Choose calendar', 'change', 'change');
        return;
      case 'needsAccess':
        text(calendarMessage, 'calProblem');
        act('Connect calendar', 'connect', 'connect');
        return;
      default:
        // Not connected, disconnected, or the chooser was dismissed: a visible, quiet way to connect.
        text(calendarFlags.disconnected ? 'Church calendar disconnected.' : 'Church calendar not connected.');
        act('Connect calendar', 'connect', 'connect');
    }
  }
  /* Home answers "What needs me today?". A broad priority column (To acknowledge, then overdue and due today, with
     View all) and, when the window is wide enough, a narrower column for Upcoming, the next service and Recent
     media. Narrower windows keep one column: Upcoming follows Today, and the extras step aside before urgent work
     does. Every state has a next step: loading, offline and empty never leave a blank Home. */
  const wideHome = () => canvas.clientWidth >= 880;
  function renderHome(all, queue, now) {
    const work = el('div', grid, null, 'hubWork');
    work.classList.toggle('withAside', wideHome());
    const main = el('section', work, null, 'hubMain');
    main.setAttribute('aria-label', 'Today');
    asideNode = el('aside', work, null, 'hubAside');
    asideNode.setAttribute('aria-label', 'Coming up and recent media');
    if (!all.length) {
      if (waitingForTasks()) el('p', main, 'Loading your tasks…', 'hubMuted hubLoading').setAttribute('role', 'status');
      else if (needsConnect()) connectNote(main);
      else if (taskProblem()) {
        emptyNote(main, unavailableTitle(), '');
        sourceLine(main);
      } else {
        emptyNote(main, 'Nothing on your list yet', 'Assignments for you from Chaser appear here with their due dates.', e => newTask('', e.currentTarget), 'New task');
        sourceLine(main);
      }
      asideBlocks(now, null);
      return;
    }
    // The newest assignment waiting for acknowledgment leads, whatever its date; Today's list skips it but its
    // headings and View all still count it.
    const featured = acknowledgeSection(main);
    const shown = featured ? queue.filter(r => r.key !== featured.key) : queue;
    lastShown = shown;
    if (!shown.length && allOpen.length) {
      // The featured task may be the only thing due (or open): never say "nothing due" over it.
      const others = allOpen.length - (featured ? 1 : 0);
      if (!featured) emptyNote(main, 'Nothing due today', 'Upcoming and undated work is in My tasks.', () => open('My tasks'), 'View my tasks');
      else if (others) emptyNote(main, 'Nothing else due today', 'Upcoming and undated work is in My tasks.', () => open('My tasks'), 'View my tasks').classList.add('hubQuiet');
      else el('p', main, 'Nothing else is open.', 'hubMuted hubQuiet');
    } else if (!shown.length) {
      const done = W.completed(all).length;
      emptyNote(main, 'All done', 'You can reopen completed tasks in My tasks.',
        () => open('My tasks', {filter: {status: 'done'}}), `View completed (${done})`);
    } else {
      listNode = groupedRows(main, shown, undefined, GROUPS, false, queue);
      listNode.querySelector('.hubRow').classList.add('lead');
      footNode = el('div', main, null, 'hubFooter');
      moreButton = button(footNode, '', () => open('My tasks', {filter: {due: 'attention'}}), 'hubMore');
    }
    sourceLine(main);
    // Dates and actions line up across To acknowledge and the list: the action column only exists when used.
    main.classList.toggle('withActs', !!main.querySelector('.hubAct > *'));
    asideBlocks(now, featured?.key);
  }
  function asideBlocks(now, skip) {
    upcomingLine(asideNode, skip);
    const next = upcomingServices(now)[0];
    if (next) {
      const line = button(asideNode, '', () => open('Services'), 'hubService');
      el('span', line, 'Next service', 'hubLabel');
      el('strong', line, next.title);
      el('span', line, `${date(next).toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'})} · ${hour(next)} · ${next.checks.filter(Boolean).length} of ${steps.length} ready`, 'hubMuted');
    }
    recentMedia(asideNode);
  }

  /* Recent media: the two newest saved files from download History, which the page already holds (no request,
     nothing for Home to wait on), each with a type icon. A press shows the file in Finder; History lists the rest. */
  const AUDIO = /^(mp3|m4a|aac|wav|aiff?|flac|ogg|opus)$/, VIDEO = /^(mp4|m4v|mov|webm|mkv|avi)$/;
  function mediaKind(record) {
    const ext = String(record.file || '').split('.').pop().toLowerCase();
    const kind = String(record.request?.kind || '').toLowerCase();
    return AUDIO.test(ext) || AUDIO.test(kind) ? 'audio' : VIDEO.test(ext) || VIDEO.test(kind) ? 'video' : 'file';
  }
  const savedOn = text => {
    const m = /^(\d{4}-\d{2}-\d{2})/.exec(text || '');
    if (!m || W.dayNumber(m[1]) === null) return '';
    const ago = W.dayNumber(today) - W.dayNumber(m[1]);
    return ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : dateOf(m[1]).toLocaleDateString(undefined,
      m[1].slice(0, 4) === today.slice(0, 4) ? {month: 'short', day: 'numeric'} : {month: 'short', day: 'numeric', year: 'numeric'});
  };
  function recentMedia(parent) {
    // historyRows belongs to interface.js (the same page); read, never changed here.
    const saved = typeof historyRows !== 'undefined' && Array.isArray(historyRows) ? historyRows : [];
    const list = saved.filter(r => r && typeof r.file === 'string').slice(0, 2);
    const box = el('section', parent, null, 'hubRecent');
    box.setAttribute('aria-label', 'Recent media');
    const head = el('div', box, null, 'hubRecentHead');
    el('h2', head, 'Recent media', 'hubLabel');
    if (!list.length) {
      el('p', box, 'Files you download appear here.', 'hubMuted');
      focusKey(button(box, 'Download a video', () => tab('download'), 'ghost hubRecentGo'), 'recent:download');
      return;
    }
    focusKey(button(head, 'History', () => tab('history'), 'ghost hubRecentAll'), 'recent:all').setAttribute('aria-label', 'Download history');
    for (const record of list) {
      const kind = mediaKind(record), name = record.title || String(record.file).split('/').pop() || 'Download';
      const item = focusKey(button(box, '', e => {
        if (record.missing || typeof window.reveal !== 'function') return;
        const anchor = e.currentTarget;
        Promise.resolve(window.reveal(record.file)).catch(err => toast(anchor, err?.message || 'Couldn’t show it in Finder'));
      }, 'hubMedia'), 'media:' + record.file);
      icon(el('span', item, null, 'hubMediaIcon ' + kind), ICONS[kind]);
      const text = el('span', item, null, 'hubMediaText');
      el('strong', text, name);
      el('span', text, record.missing ? 'Moved or deleted' : [kind === 'audio' ? 'Audio' : kind === 'video' ? 'Video' : 'File', savedOn(record.date)].filter(Boolean).join(' · '), 'hubMuted');
      item.setAttribute('aria-label', record.missing ? name + ': moved or deleted' : 'Show in Finder: ' + name);
      item.title = record.missing ? 'This file has been moved or deleted' : 'Show in Finder';
      if (record.missing) item.setAttribute('aria-disabled', 'true');
    }
  }

  /* To acknowledge: a quiet, bounded section above Today's list when assignments from Chaser wait for this
     person's acknowledgment (only theirs, open, from the live projection; never calendar or local work). One task,
     the newest, as a normal Chaser row (same one-click Acknowledge, actions and detail), plus the count; with
     more than one, View all opens My tasks on every one still waiting, future and undated included. Cached rows
     stay read-only until Chaser is read again, like every Chaser row. Nothing waiting: no section. */
  function acknowledgeSection(parent) {
    const waiting = W.toAcknowledge(allRows.filter(liveTask), today);
    if (!waiting.length) return null;
    const featured = waiting[0], n = waiting.length;
    const box = el('section', parent, null, 'hubAck');
    box.setAttribute('aria-label', 'To acknowledge');
    const head = el('div', box, null, 'hubAckHead');
    el('h2', head, 'To acknowledge', 'hubAckTitle');
    el('span', head, String(n), 'hubCount').setAttribute('aria-label', n === 1 ? '1 assignment' : n + ' assignments');
    if (n > 1) {
      const all = focusKey(button(head, 'View all ' + n, () => open('My tasks', {filter: {...W.ACK_FILTER}}), 'ghost hubAckAll'), 'ack:all');
      all.setAttribute('aria-label', `View all ${n} assignments to acknowledge`);
    }
    const holder = el('div', box, null, 'hubList');
    holder.setAttribute('role', 'list');
    taskRow(holder, featured).classList.add('featured');
    return featured;
  }

  /* Upcoming: the nearest date after today with open work, from the whole future queue (never just what didn't
     fit), with every task that day in its own words, wrapping in full under a plain date. Nothing else: no
     counts or badges. The featured "To acknowledge" task (skip) is already on Home, so it is left out before the
     date is picked: it never shows twice. The whole block is one control that opens My tasks on Upcoming (every
     open future task, earliest first, the featured one included). Nothing ahead: no section at all. */
  function upcomingLine(parent, skip) {
    const next = W.nextUpcoming(allOpen, today, skip);
    if (!next) return;
    const box = el('section', parent, null, 'hubUpcoming');
    box.setAttribute('aria-label', 'Upcoming');
    const link = focusKey(button(box, '', () => open('My tasks', {filter: {...W.UPCOMING_FILTER}}), 'hubUpcomingOpen'), 'up:all');
    el('span', link, 'Upcoming', 'hubLabel');
    el('span', link, W.dueLabel(next.due, today), 'hubUpcomingDate').title = W.fullDate(next.due);
    const titles = next.rows.map(headline);
    for (const t of titles) el('span', link, t, 'hubUpcomingTitle');
    link.setAttribute('aria-label', `Upcoming, ${W.fullDate(next.due)}: ${titles.join('; ')}. Show all upcoming tasks`);
  }

  // ---- My tasks: the complete working list. Quick due filters and search in one bar, the rest in Filter ----
  const SOURCE_LOCAL = 'On this Mac';
  const DUE_NAMES = {any: 'Any date', attention: 'Overdue and today', overdue: 'Overdue', today: 'Today', week: 'This week', upcoming: 'Upcoming', none: 'No date'};
  const STATUS_NAMES = {open: 'Open', done: 'Completed', all: 'Open and completed'};
  const SEGMENT_KEYS = W.SEGMENTS.map(([k]) => k);
  let mineResults = null, mineChips = null, mineFilterButton = null, mineReset = null, mineSegs = [];
  function renderMine() {
    const main = el('section', grid, null, 'hubMain hubMine');
    main.setAttribute('aria-label', 'My tasks');
    const bar = el('div', main, null, 'mineBar');
    // All / Overdue / Today / Upcoming: one choice at a time, each with its count under the other filters.
    const segs = el('div', bar, null, 'mineSegs');
    segs.setAttribute('role', 'group');
    segs.setAttribute('aria-label', 'Show');
    mineSegs = W.SEGMENTS.map(([value, label]) => {
      const b = focusKey(button(segs, '', () => {
        const changed = filter.due !== value || filter.day;
        filter.due = value; filter.day = ''; hideAction = false;
        mineUpdate();
        if (changed) window.vf?.settleIn?.(mineResults);
        b.focus({preventScroll: true});
      }, 'mineSeg'), 'mine:seg:' + value);
      el('span', b, label, 'mineSegName');
      el('span', b, '', 'mineSegCount');
      b.dataset.due = value;
      return b;
    });
    const tools = el('div', bar, null, 'mineTools');
    const search = focusKey(el('input', tools), 'mine:search');
    search.type = 'search';
    search.placeholder = 'Search my tasks';
    search.setAttribute('aria-label', 'Search my tasks');
    search.value = filter.text;
    search.oninput = () => { filter.text = search.value; hideAction = false; mineUpdate(); };
    mineFilterButton = focusKey(button(tools, 'Filter', e => { if (opening(e.currentTarget)) filterMenu(e.currentTarget); }, 'ghost'), 'mine:filter');
    mineFilterButton.setAttribute('aria-haspopup', 'dialog');
    const group = focusKey(el('select', tools), 'mine:group');
    group.setAttribute('aria-label', 'Group by');
    const groupings = [['due', 'Group by due date'], ['project', 'Group by project']];
    if (chaser.rows?.length || groupBy === 'ack') groupings.push(['ack', 'Group by status']);
    for (const [value, label] of groupings) group.append(new Option(label, value));
    if (!groupings.some(([v]) => v === groupBy)) groupBy = 'due';
    group.value = groupBy;
    group.onchange = () => { groupBy = group.value; mineUpdate(); window.vf?.settleIn?.(mineResults); };
    mineReset = focusKey(button(tools, 'Reset', () => {
      filter = {...W.FILTER};
      groupBy = 'due'; hideAction = false;
      render();
      home.querySelector('[data-focus="mine:search"]')?.focus();
    }, 'ghost'), 'mine:reset');
    if (window.webkit?.messageHandlers?.chaser) {
      const menuButton = focusKey(button(tools, 'Chaser', e => { if (opening(e.currentTarget)) chaserMenu(e.currentTarget); }, 'ghost mineChaser'), 'mine:chaser');
      menuButton.setAttribute('aria-haspopup', 'menu');
      if (chaser.connected && !chaser.valid && !chaserBusy()) menuButton.classList.add('failed');
    }
    chaserLine(main);
    mineChips = el('div', main, null, 'mineChips');
    mineResults = el('div', main, null, 'mineResults');
    mineUpdate();
  }
  function mineUpdate() {
    if (!mineResults?.isConnected) return;
    const list = W.filterRows(allRows, filter, today, stars());
    const active = Object.keys(W.FILTER).filter(k => k !== 'text' && k !== 'due' && filter[k] !== W.FILTER[k]);
    if (!SEGMENT_KEYS.includes(filter.due)) active.push('due');
    mineFilterButton.textContent = active.length ? `Filter · ${active.length}` : 'Filter';
    mineReset.hidden = W.isDefault(filter) && groupBy === 'due';
    for (const b of mineSegs) {
      const on = b.dataset.due === filter.due;
      b.setAttribute('aria-pressed', String(on));
      const n = W.filterRows(allRows, {...filter, due: b.dataset.due, day: ''}, today, stars()).length;
      b.querySelector('.mineSegCount').textContent = String(n);
      b.setAttribute('aria-label', `${b.querySelector('.mineSegName').textContent}, ${n === 1 ? '1 task' : n + ' tasks'}`);
    }
    // Every other active filter shows, and each can be taken off on its own.
    mineChips.replaceChildren();
    const chip = (text, key) => {
      const b = button(mineChips, text + ' ×', () => { filter[key] = W.FILTER[key]; mineUpdate(); mineFilterButton.focus(); }, 'ghost mineChip');
      b.setAttribute('aria-label', 'Remove filter: ' + text);
    };
    if (filter.ack !== 'any') chip(filter.ack === 'yes' ? 'Acknowledged' : 'Needs acknowledgment', 'ack');
    if (filter.status !== 'open') chip(STATUS_NAMES[filter.status], 'status');
    if (!SEGMENT_KEYS.includes(filter.due)) chip(DUE_NAMES[filter.due], 'due');
    if (filter.day) chip('Due ' + dateOf(filter.day).toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'}), 'day');
    if (filter.source !== 'any') chip(filter.source === 'local' ? SOURCE_LOCAL : filter.source, 'source');
    if (filter.project) chip('Project: ' + filter.project, 'project');
    if (filter.starred) chip('Starred', 'starred');
    mineResults.replaceChildren();
    if (!allRows.length && needsConnect()) { connectNote(mineResults); return; }
    if (!allRows.length && (waitingForTasks() || taskProblem())) {
      if (waitingForTasks()) el('p', mineResults, 'Loading your tasks…', 'hubMuted mineCount hubLoading').setAttribute('role', 'status');
      else {
        el('p', mineResults, unavailableTitle(), 'hubMuted mineCount');
        const fix = chaserFix();
        emptyNote(mineResults, chaserWaits() ? 'Your assignments come back after unlock' : 'Your assignments couldn’t be read',
          chaser.message || '', fix.run, fix.label);
      }
      return;
    }
    el('p', mineResults, list.length === 1 ? '1 task' : list.length + ' tasks', 'hubMuted mineCount');
    if (!list.length) {
      const plain = W.isDefault(filter);
      emptyNote(mineResults, plain ? 'Nothing assigned to you' : 'No tasks match', plain ? 'New assignments appear here as they arrive.' : 'Change or reset the filters.',
        plain ? e => newTask('', e.currentTarget) : () => mineReset.click(), plain ? 'New task' : 'Reset filters');
      return;
    }
    // The table's column names, for the eye (each row's cells carry their own words for VoiceOver).
    const head = el('div', mineResults, null, 'mineHead');
    head.setAttribute('aria-hidden', 'true');
    for (const name of ['', 'Task', 'Source', 'Due', 'Status', '']) el('span', head, name);
    const table = (rowsIn, ...rest) => groupedRows(mineResults, rowsIn, rest[0], rest[1] || GROUPS, rest[2] || false, rowsIn, true);
    const openRows = W.queue(list, today), done = W.completed(list);
    if (groupBy === 'due') {
      const attention = r => r.bucket === 'overdue' || r.bucket === 'today' || (liveTask(r) && !r.acknowledged);
      const urgent = openRows.filter(attention);
      // Upcoming is one list by date, earliest first: nothing in it is lifted out as action needed.
      if (urgent.length && chaser.rows.length && filter.due !== 'upcoming') {
        const toggle = focusKey(button(mineResults, '', () => {
          hideAction = !hideAction;
          mineUpdate();
          mineResults.querySelector('.actionToggle')?.focus();
        }, 'ghost actionToggle'), 'mine:attention');
        toggle.setAttribute('aria-expanded', String(!hideAction));
        el('span', toggle, 'Action needed');
        el('span', toggle, String(urgent.length), 'hubCount');
        el('span', toggle, hideAction ? 'Show' : 'Hide', 'actionHint');
        // Later work in it is there only to acknowledge: headed so, never a second "Upcoming" right above the
        // list's own.
        if (!hideAction) table(urgent, r => r.bucket === 'overdue' || r.bucket === 'today' ? r.bucket : 'ack', {...GROUPS, ack: 'To acknowledge'});
        const later = openRows.filter(r => !attention(r));
        if (later.length) table(later, undefined, GROUPS, true);
      } else if (openRows.length) table(openRows);
      if (done.length) table(done, () => 'done', {done: 'Completed'}, true).classList.add('hubSection');
    } else {
      // A fixed order for status; projects by name with "No project" and Completed last. Stable within a group.
      const ACK = ['Needs acknowledgment', 'Acknowledged', 'Open', 'Completed'];
      const of = groupBy === 'ack' ? r => r.done ? 'Completed' : !liveTask(r) ? 'Open' : r.acknowledged ? 'Acknowledged' : 'Needs acknowledgment'
        : r => r.done ? 'Completed' : r.project || 'No project';
      const rank = g => groupBy === 'ack' ? ACK.indexOf(g) : g === 'Completed' ? 2 : g === 'No project' ? 1 : 0;
      const sorted = [...openRows, ...done].map((r, i) => ({r, i, g: of(r)}))
        .sort((a, b) => rank(a.g) - rank(b.g) || a.g.localeCompare(b.g) || a.i - b.i).map(x => x.r);
      table(sorted, of, {});
    }
  }
  function filterMenu(anchor) {
    const box = pop(anchor, 'hubMenu filterPop', 'Filter my tasks');
    const radios = (legend, key, options) => {
      const set = el('fieldset', box);
      el('legend', set, legend);
      for (const [value, label] of options) {
        const line = el('label', set);
        const input = el('input', line);
        input.type = 'radio';
        input.name = 'filter-' + key;
        input.checked = filter[key] === value;
        input.onchange = () => { filter[key] = value; hideAction = false; mineUpdate(); };
        el('span', line, label);
      }
      return set;
    };
    radios('Show', 'status', Object.entries(STATUS_NAMES)).querySelector('input').dataset.first = '';
    if (chaser.rows.length || filter.ack !== 'any') radios('Chaser status', 'ack', [['any','Any status'],['no','Needs acknowledgment'],['yes','Acknowledged']]);
    radios('Due', 'due', Object.entries(DUE_NAMES));
    const sources = [...new Set(allRows.filter(r => r.readOnly).map(r => r.source).filter(Boolean))];
    if (sources.length) radios('Source', 'source', [['any', 'Any source'], ...sources.map(s => [s, s])]);
    const names = [...new Set(allRows.map(r => r.project).filter(Boolean))];
    if (names.length) radios('Project', 'project', [['', 'Any project'], ...names.map(n => [n, n])]);
    const line = el('label', el('fieldset', box));
    const star = el('input', line);
    star.type = 'checkbox';
    star.checked = filter.starred;
    star.onchange = () => { filter.starred = star.checked; mineUpdate(); };
    el('span', line, 'Starred');
    place(box, anchor);
  }

  function renderProjects(all) {
    const names = projects(all);
    const main = el('section', grid, null, 'hubMain');
    main.setAttribute('aria-label', 'Projects');
    if (!names.length) {
      emptyNote(main, 'No projects yet', 'Give a task a project name to group your work here.');
      return;
    }
    if (selectedProject && names.includes(selectedProject)) {
      focusKey(button(main, '‹ All projects', () => {
        const from = selectedProject;
        open('Projects');   // back out: the list sways in from the left
        home.querySelector(`[data-focus="${CSS.escape('proj:' + from)}"]`)?.focus({preventScroll: true});
      }, 'ghost hubBack'), 'proj:back');
      const rows = all.filter(r => r.project === selectedProject);
      const openRows = W.queue(rows, today);
      if (openRows.length) groupedRows(main, openRows); else el('p', main, 'Nothing open in this project.', 'hubMuted');
      const done = W.completed(rows);
      if (done.length) groupedRows(main, done, () => 'done', {done: 'Completed'}, true).classList.add('hubSection');
      return;
    }
    const holder = el('div', main, null, 'hubList');
    for (const name of names) {
      const list = all.filter(r => r.project === name);
      const row = focusKey(button(holder, '', () => {
        open('Projects', name);   // into a project: it sways in from the right
        home.querySelector('[data-focus="proj:back"]')?.focus({preventScroll: true});
      }, 'hubRow hubProjectRow'), 'proj:' + name);
      el('strong', row, name);
      el('span', row, `${list.filter(t => t.done).length} of ${list.length} done`, 'hubDue');
    }
  }

  // ---- Calendar: one toolbar above one continuous grid. Month by default, Week as a closer look ----
  /* Asks the Mac app. "refresh" is the silent background read: no request number, never while a request or a
     native sheet is open. Every other action gets a number; answers to older numbers are dropped. "settings"
     shows no spinner: its answer comes only when the user returns from System Settings. */
  function calendarRequest(action) {
    const native = bridge();
    if (!native) return;
    if (action === 'refresh') {
      if (!calendarBusy) native.postMessage({action});
      return;
    }
    const request = ++calendarSeq;
    calendarLatest = request;
    clearTimeout(calendarTimer);
    if (action !== 'settings' && action !== 'disconnect') {
      calendarBusy = 'working';
      // The app always answers; if it somehow doesn't, never leave a spinner behind.
      calendarTimer = setTimeout(() => {
        if (calendarLatest !== request || calendarBusy !== 'working') return;
        window.vfCalendarResult({status: 'error', request, rows: [], calendar: calendarInfo, message: 'Media Tools didn’t answer. Try again.'});
      }, 20000);
      calendarPaint();
    }
    native.postMessage({action, request});
  }
  // The first intentional visit to Calendar starts the connection flow, once per session.
  // Passing through (rapid switching) doesn't: the view has to stay open for a moment. Launch, Home, timers and
  // background refreshes never get here.
  function calendarVisit(name) {
    clearTimeout(calendarVisitTimer);
    if (calendarVisited || !bridge() || name !== 'Calendar') return;
    calendarVisitTimer = setTimeout(() => {
      if (calendarVisited || page !== 'home' || view !== 'Calendar') return;
      calendarVisited = true;
      if (calendarBusy || calendarStatus === 'connected' || calendarFlags.disconnected || calendarFlags.dismissed) return;
      calendarRequest('ensure');
    }, 400);
  }
  let calendarSig = '';
  function calendarPaint() {
    const sig = JSON.stringify([calendarStatus, calendarMessage, calendarBusy, calendarInfo, calendarFlags, calendarStale, calendarRows]);
    if (sig === calendarSig) return;
    calendarSig = sig;
    if (page !== 'home' || saving) return;
    if (dialog.open) { pendingRender = true; return; }
    render();
  }
  const CALENDAR_STATES = ['connected', '', 'cancelled', 'denied', 'restricted', 'needsAccess', 'noGoogle', 'unavailable', 'error'];
  window.vfCalendarResult = (payload = {}) => {
    let {status = '', rows, request, message = '', calendar = null} = payload;
    if (request != null && request !== calendarLatest) return;   // an answer to an older request
    if (request == null && calendarBusy) return;                 // a background read never overrides an open request
    if (status === 'asking' || status === 'choose') {
      // A native sheet is open: wait for it, however long it takes.
      clearTimeout(calendarTimer);
      calendarBusy = status;
      calendarPaint();
      return;
    }
    if (request != null) { clearTimeout(calendarTimer); calendarBusy = ''; }
    // Older app builds sent the problem itself as the status.
    if (!CALENDAR_STATES.includes(status)) { message = status; status = 'error'; }
    // The same calendar unless the answer names a different one (older app builds name none).
    const same = !calendar || !calendarInfo || (calendar.title === calendarInfo.title && calendar.account === calendarInfo.account);
    if (status === 'connected') {
      calendarRows = rows || [];
      calendarRead = new Date();
      calendarStale = '';
    } else if (calendarRows.length && same && ['unavailable', 'error', 'cancelled'].includes(status)) {
      // A failed read of the same calendar keeps its last good deadlines, marked as not current.
      calendarStale = message || 'Not current.';
    } else {
      // Not connected, another calendar, or no access: nothing old stays.
      calendarRows = [];
      calendarRead = null;
      calendarStale = '';
    }
    calendarInfo = status === '' ? null : calendar || (calendarRows.length ? calendarInfo : null);
    calendarStatus = status;
    calendarMessage = message;
    calendarFlags = {disconnected: !!payload.disconnected, dismissed: !!payload.dismissed || status === 'cancelled'};
    calendarPaint();
  };
  /* ---- What Calendar shows: church events, the person's own task deadlines and private "For review" mentions ----
     Deadlines come straight from the live task rows Home uses (allRows: local tasks, Chaser and other task
     sources, already scoped to this person), so a due date shows here as soon as it shows in My tasks, overdue
     included, whatever the calendar sync is doing. A tagged church-calendar event that mirrors one of those tasks
     (the same stable id after its prefix, or the same original link, never a similar title) is the same deadline:
     the current assignment wins, so a moved date or a completion hides the stale mirror. Unrelated events keep
     their place even with the same name. Nothing here ever writes to Google Calendar, Chaser or Slack. */
  function linkedIds(row) {
    const ids = [];
    const m = /^(?:chaser|slack|VF-MEDIA-TASK):(.+)$/i.exec(row.key || '');
    if (m) ids.push('id:' + m[1]);
    try {
      const u = new URL(row.link || '');
      if (u.protocol === 'https:') ids.push('link:' + u.hostname.toLowerCase() + u.pathname.replace(/\/+$/, ''));
    } catch {}
    return ids;
  }
  function calendarProjection(tasks, events, live = () => false, retired = new Set()) {
    const all = [...(tasks || []).map(row => ({row, task: true})), ...(events || []).map(row => ({row, task: false}))];
    const parent = all.map((_, i) => i), seen = new Map();
    const find = i => parent[i] === i ? i : (parent[i] = find(parent[i]));
    all.forEach((x, i) => {
      for (const id of linkedIds(x.row)) {
        if (seen.has(id)) parent[find(i)] = find(seen.get(id)); else seen.set(id, i);
      }
    });
    const groups = new Map();
    all.forEach((x, i) => { const g = find(i); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(x); });
    const out = [];
    for (const members of groups.values()) {
      const tasksIn = members.filter(x => x.task).map(x => x.row);
      if (!tasksIn.length) {
        // A mirror of a task seen live earlier that is gone now (completed or reassigned) stays hidden.
        if (members.some(x => linkedIds(x.row).some(id => retired.has(id)))) continue;
        // Church calendar copies of one event (the same id or link) show once.
        const first = members.find(x => !x.row.done && x.row.due);
        if (first) out.push({row: first.row, kind: 'event'});
        continue;
      }
      // The current assignment: every live Chaser row (distinct tasks can share one Slack message), else the first
      // other synced copy, else the local task. Its own date and state decide; mirrors never add a second deadline.
      const current = tasksIn.filter(live);
      const chosen = current.length ? current : [tasksIn.find(r => r.readOnly) || tasksIn[0]];
      for (const row of chosen) if (!row.done && row.due) out.push({row, kind: 'task'});
    }
    return out;
  }
  const KIND_RANK = {task: 0, event: 1, review: 2, service: 3};
  function calendarModel() {
    const events = W.rows([], calendarRows).map(r => Object.assign(r, {origin: 'calendar'}));
    const projected = calendarProjection(allRows, events, liveTask, liveSeen);
    const kinds = new Map(projected.map(p => [p.row, p.kind]));
    const open = W.queue(projected.map(p => p.row), today);
    items = W.calendarItems(open, state.services).map(i => i.row && kinds.get(i.row) === 'event' ? {...i, kind: 'event'} : i);
    for (const m of reviewItems()) items.push({id: 'review:' + m.id, day: m.day, time: '', title: m.text, kind: 'review', mention: m});
    items.sort((a, b) => a.day.localeCompare(b.day) || KIND_RANK[a.kind] - KIND_RANK[b.kind]
      || a.time.localeCompare(b.time) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    itemsByDay = W.byDay(items);
  }

  /* ---- For review: dated Slack mentions outside formal tasks, private to this Mac ----
     The server reads them (none connected in this build: it says so, and the coverage gap shows) and keeps only
     what was dismissed, by message id, so an edited mention updates in place and a dismissed one never comes back.
     Never a task, never counted, never sent or published anywhere. */
  let review = {connected: false, source: 'Slack', items: [], read: false, error: ''};
  function reviewItems() {
    const byId = new Map();
    for (const m of review.items || []) {
      if (!m || typeof m.id !== 'string' || W.dayNumber(m.day) === null || !m.text) continue;   // undated: not on the calendar
      byId.delete(m.id);   // an edit replaces the earlier revision, never adds a second item
      byId.set(m.id, m);
    }
    return [...byId.values()];
  }
  function applyReview(reply) {
    review = {connected: !!reply?.connected, source: reply?.source || 'Slack',
      items: Array.isArray(reply?.items) ? reply.items : [], read: true, error: ''};
  }
  // What Calendar shows of the mentions (never the read bookkeeping): the first reply, empty as before, changes
  // nothing on screen and so redraws nothing.
  const reviewShown = () => JSON.stringify([review.connected, review.source, review.error, reviewItems()]);
  let reviewSeq = 0;
  async function loadReview() {
    const ask = ++reviewSeq;
    let reply = null, problem = '';
    try { reply = await api('/calendar/review', {}); }
    catch (e) { problem = e.message || 'Couldn’t read mentions.'; }
    if (ask !== reviewSeq) return;
    const before = reviewShown();
    if (reply) applyReview(reply); else review = {...review, read: true, error: problem};
    if (reviewShown() === before) return;
    if (page === 'home' && view === 'Calendar' && !saving) { if (pops.length || dialog.open) pendingRender = true; else updateCalendar(); }
  }
  /* New data for the month on screen: only what changed is redrawn (the dates' counts, the day cells whose items
     changed, the agenda and its source lines). The bar, the grid and .calBody stay the same nodes, so selection,
     focus and any motion carry on. The week view, or a month not on screen, draws in full. */
  function updateCalendar() {
    if (calMode !== 'month' || !monthBody?.isConnected || !grid.contains(monthBody)) { render(); return; }
    calendarModel();
    for (const num of monthBody.querySelectorAll('.calCell .calNum')) {
      num.setAttribute('aria-label', dayLabel(num.parentElement.dataset.day));
    }
    fillMonth(true);
    paintAgenda();
  }
  async function dismissReview(m, anchor) {
    const before = review.items;
    ++reviewSeq;   // an older read answering now never brings it back
    review = {...review, items: before.filter(x => x.id !== m.id)};
    // Focus moves to the entry that takes its place in the agenda (else the one before it, else the date).
    const keys = [...grid.querySelectorAll('.calAgenda .calEntry > .calItem')].map(b => b.dataset.focus);
    const at = keys.indexOf('item:review:' + m.id);
    const next = at < 0 ? '' : keys[at + 1] || keys[at - 1] || '';
    render();
    (next && home.querySelector(`[data-focus="${CSS.escape(next)}"]`) || home.querySelector(`[data-focus="day:${selectedDay}"]`))?.focus({preventScroll: true});
    try { applyReview(await api('/calendar/review', {dismiss: {id: m.id, revision: m.revision || ''}})); }
    catch (e) {
      review = {...review, items: before};
      toast(anchor?.isConnected ? anchor : grid.querySelector('.calBar'), 'Couldn’t dismiss it. Try again.');
    }
    if (view === 'Calendar' && !pops.length) render();
  }
  function reviewDetail(m, anchor) {
    if (!opening(anchor)) return;
    const box = pop(anchor, 'taskPop reviewPop', 'For review: ' + m.text);
    el('p', box, 'For review · tentative', 'calReviewTag');
    el('h3', box, m.text, 'hubPopTitle');
    const facts = el('dl', box, null, 'hubFacts');
    const fact = (name, value) => { if (!value) return; el('dt', facts, name); el('dd', facts, value); };
    fact('Date', W.fullDate(m.day) + ' (date only)');
    fact('Source', (review.source || 'Slack') + ' mention' + (m.channel ? ' in ' + m.channel : ''));
    el('p', box, 'Private to you. Not a task or a calendar event: nothing is created, shared or sent. Dismiss it once you’ve dealt with it.', 'hubMuted hubOwner');
    const actions = el('div', box, null, 'hubPopActions');
    if (m.link && slackLink(m.link)) button(actions, 'Open in Slack', () => { closePops(); window.open(m.link, '_blank', 'noopener'); }, 'primary').dataset.first = '';
    const dismiss = button(actions, 'Dismiss', () => { closePops(false); dismissReview(m, anchor); }, actions.children.length ? 'ghost' : 'primary');
    if (!actions.querySelector('[data-first]')) dismiss.dataset.first = '';
    place(box, anchor);
  }

  // ---- Where Calendar's items come from and how current each source is ----
  const clockTime = d => d ? new Date(d).toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'}) : '';
  function scopeLines() {
    const lines = [];
    const native = !!window.webkit?.messageHandlers?.chaser;
    if (native && chaser.connected) {
      if (taskProblem()) lines.push({text: chaser.rows.length ? `Chaser couldn’t refresh: showing your deadlines from the last read${chaserClock.lastGood ? ' at ' + clockTime(chaserClock.lastGood) : ''}.` : 'Chaser couldn’t be read: your Chaser deadlines are missing.', bad: true});
      else if (chaserBusy() && !chaser.rows.length) lines.push({text: 'Reading your Chaser tasks…'});
      else lines.push({text: `Your tasks: live from Chaser${chaserClock.lastGood ? ', read ' + clockTime(chaserClock.lastGood) : ''}.`});
    } else if (native) lines.push({text: 'Chaser not connected: only tasks on this Mac show.', bad: true});
    if (calendarStatus === 'connected' || calendarRows.length) {
      lines.push(calendarStale ? {text: `Church calendar not current${calendarRead ? ': last read ' + readTime() : ''}.`, bad: true}
        : {text: `Church calendar: read ${readTime()}.`});
    } else if (bridge()) lines.push({text: 'Church calendar not connected.'});
    if (!review.connected) lines.push({text: `${review.source || 'Slack'} mentions aren’t connected.`, gap: true});
    else if (review.error) lines.push({text: 'Mentions couldn’t be read just now.', bad: true});
    return lines;
  }
  function scopeBox(parent) {
    const box = el('div', parent, null, 'calScope');
    box.setAttribute('role', 'status');
    el('p', box, 'Your own task deadlines, church calendar events and services. Mentions for review are private to you.', 'calScopeLead');
    for (const line of scopeLines()) el('p', box, line.text, 'calScopeLine' + (line.bad ? ' bad' : '') + (line.gap ? ' gap' : ''));
    return box;
  }
  // A status change without new rows: only the source lines change.
  function paintScope() {
    const old = grid.querySelector('.calScope');
    if (!old) return;
    const holder = document.createDocumentFragment();
    old.replaceWith(scopeBox(holder));
  }
  const periodText = () => {
    if (calMode === 'month') return dateOf(selectedDay).toLocaleDateString(undefined, {month: 'long', year: 'numeric'});
    const days = W.weekDays(selectedDay);
    return new Intl.DateTimeFormat(undefined, {month: 'short', day: 'numeric', year: 'numeric'}).formatRange(dateOf(days[0]), dateOf(days[6]));
  };
  // WebKit doesn't focus a clicked button, so a redraw names the control that keeps focus.
  function redrawFocusing(key) {
    render();
    home.querySelector(`[data-focus="${key}"]`)?.focus({preventScroll: true});
  }
  /* Month arrows move exactly one calendar month and keep the day the person last chose: Jan 31 → Feb 28 (29 in a
     leap year) → back to Jan 31. Choosing a date (click, arrow keys, a fresh visit) makes that day the new
     preference; month moves (the arrows, Page Up/Down) never do. */
  let preferredDay = +selectedDay.slice(8);
  const choose = key => { selectedDay = key; preferredDay = +key.slice(8); };
  const pad2 = n => String(n).padStart(2, '0');
  const monthStep = (key, delta, prefer) => W.addMonths(key.slice(0, 8) + pad2(prefer || +key.slice(8)), delta);
  function step(delta) {
    if (calMode === 'month') selectedDay = monthStep(selectedDay, delta, preferredDay);
    else choose(W.addDays(selectedDay, 7 * delta));
    redrawFocusing(delta < 0 ? 'cal:prev' : 'cal:next');
    window.vf.slideMonth?.(grid.querySelector(calMode === 'month' ? '.calMonth' : '.calWeekView'), delta < 0 ? -1 : 1);
  }
  function renderCalendar() {
    const bar = el('div', grid, null, 'calBar');
    // The arrows flank the month and year; the title keeps a steady width so they don't jump between months.
    const stepBox = el('div', bar, null, 'calSteps');
    const unit = calMode === 'month' ? 'month' : 'week';
    focusKey(iconButton(stepBox, ICONS.back, 'Previous ' + unit, () => step(-1), 'ghost calArrow'), 'cal:prev');
    const period = el('h1', stepBox, periodText(), 'calPeriod' + (calMode === 'week' ? ' week' : ''));
    period.setAttribute('aria-live', 'polite');
    focusKey(iconButton(stepBox, ICONS.next, 'Next ' + unit, () => step(1), 'ghost calArrow'), 'cal:next');
    const end = el('div', bar, null, 'calEnd');
    if (bridge() || calendarStatus === 'connected' || calendarRows.length) {
      if ((calendarStatus === 'connected' || calendarRows.length) && !calendarBusy) {
        const status = focusKey(button(end, calendarStale ? 'Not current' : 'Church calendar', e => { if (opening(e.currentTarget)) statusMenu(e.currentTarget); },
          'ghost calStatus' + (calendarStale ? ' stale' : '')), 'cal:status');
        icon(status, ICONS.status);
        status.setAttribute('aria-haspopup', 'dialog');
        status.title = calendarStale ? 'The church calendar couldn’t be read just now' : 'Church calendar: ' + calendarName();
      } else calendarControls(end, 'cal');
    }
    // Tasks not current: Chaser couldn't refresh, so Calendar shows the last good read. Says so in the toolbar.
    if (window.webkit?.messageHandlers?.chaser && chaser.connected && taskProblem()) {
      const stale = focusKey(button(end, 'Tasks not current', e => { if (opening(e.currentTarget)) sourcesMenu(e.currentTarget); },
        'ghost calStatus stale'), 'cal:tasks');
      icon(stale, ICONS.status);
      stale.setAttribute('aria-haspopup', 'dialog');
      stale.title = 'Chaser couldn’t refresh: Calendar shows your deadlines from the last read';
    }
    focusKey(button(end, calMode === 'month' ? 'View the week' : 'Back to month', () => {
      calMode = calMode === 'month' ? 'week' : 'month';
      redrawFocusing('cal:mode');
    }, 'ghost calMode'), 'cal:mode');
    const add = focusKey(iconButton(end, ICONS.plus, 'Add for ' + W.fullDate(selectedDay), e => addMenu(e.currentTarget, selectedDay), 'primary'), 'cal:add');
    add.setAttribute('aria-haspopup', 'menu');
    if (calMode === 'month') renderMonth(); else renderWeek();
  }
  function sourcesMenu(anchor) {
    const box = pop(anchor, 'hubMenu calStatusPop', 'Calendar sources');
    el('h3', box, 'Calendar sources', 'hubPopTitle');
    scopeBox(box);
    const actions = el('div', box, null, 'hubPopActions');
    const fix = chaserFix();
    button(actions, fix.label, () => { closePops(); fix.run(); }, 'primary').dataset.first = '';
    place(box, anchor);
  }
  function statusMenu(anchor) {
    const box = pop(anchor, 'hubMenu calStatusPop', 'Church calendar');
    el('h3', box, 'Church calendar', 'hubPopTitle');
    el('p', box, `Connected to ${calendarName()}.`);
    el('p', box, calendarRows.length ? `Reads tagged VF deadlines from it: ${calendarRows.length} right now.` : CALENDAR_EMPTY);
    if (calendarRead) el('p', box, (calendarStale ? 'Last good read at ' : 'Last read at ') + readTime() + '.', 'hubMuted');
    if (calendarStale) el('p', box, 'Couldn’t read it just now: ' + calendarStale, 'hubSource failed');
    el('p', box, 'Media Tools only reads this calendar. It never adds, changes or removes events.', 'hubMuted');
    scopeBox(box);
    const actions = el('div', box, null, 'hubPopActions');
    const act = (label, run, cls = 'ghost') => button(actions, label, () => { closePops(); run(); }, cls);
    act('Read again', () => calendarRequest('retry'), 'primary').dataset.first = '';
    if (bridge()) {
      act('Change calendar', () => calendarRequest('change'));
      act('Disconnect', () => calendarRequest('disconnect'));
    }
    place(box, anchor);
  }
  // What an item is and where it comes from, in words (the agenda and day lists). Date-only items never get a time.
  const KIND_NAME = {task: 'your task', event: 'church calendar', review: 'for review, tentative', service: 'service'};
  const itemName = item => item.row && (item.kind === 'task' || item.kind === 'event') ? headline(item.row) : item.title;
  function itemContext(item) {
    if (item.kind === 'review') return `For review · ${review.source || 'Slack'} mention${item.mention.channel ? ' in ' + item.mention.channel : ''} · tentative`;
    if (item.kind === 'service') return 'Service · ' + clock(item.time);
    const r = item.row;
    if (item.kind === 'event') return 'Church calendar' + (r.source ? ' · from ' + r.source : '');
    const due = W.dueLabel(item.day, today);
    const from = W.sourceLabel ? W.sourceLabel(r) : {source: r.readOnly ? r.source || 'Synced' : 'On this Mac', channel: ''};
    return ['Your task', from.source, from.channel, r.project,
      item.day < today ? due : 'Due ' + due.replace(/^(Today|Tomorrow)$/, m => m.toLowerCase())].filter(Boolean).join(' · ');
  }
  function itemButton(parent, item, cls, context = false) {
    const overdue = item.kind === 'task' && item.day < today;
    const b = button(parent, '', e => {
      e.stopPropagation();
      if (item.kind === 'service') serviceDetail(item.service, e.currentTarget);
      else if (item.kind === 'review') reviewDetail(item.mention, e.currentTarget);
      else detail(item.row, e.currentTarget);
    }, cls + ' ' + item.kind + (overdue ? ' overdue' : '') + (item.time ? ' timed' : ''));
    focusKey(b, 'item:' + item.id);
    // A deadline gets a short leading stroke (coral and "!" when overdue), a church event a hollow one, a mention
    // for review a dashed outline and "?", a service its real time.
    if (overdue) el('span', b, '!', 'calFlag');
    if (item.kind === 'review') el('span', b, '?', 'calFlag tentative');
    if (item.time) el('span', b, clock(item.time), 'calTime');
    const name = itemName(item);
    const text = context ? el('span', b, null, 'calText') : b;
    el('span', text, name, 'calTitle');
    if (context) el('span', text, itemContext(item), 'calContext');
    const from = item.kind === 'review' ? (review.source || 'Slack') + ' mention' : item.row?.source;
    b.setAttribute('aria-label', `${name}, ${KIND_NAME[item.kind]}${item.time ? ', ' + clock(item.time) : ', all day'}${overdue ? ', overdue' : ''}${from ? ', from ' + from : ''}`);
    b.title = (item.time ? clock(item.time) + ' ' : '') + name;
    b.setAttribute('aria-haspopup', 'dialog');
    return b;
  }
  function openDay(key, anchor) {
    if (!opening(anchor)) return;
    const box = pop(anchor, 'dayPop', W.fullDate(key));
    el('h3', box, W.fullDate(key), 'hubPopTitle');
    const list = el('div', box, null, 'dayPopList');
    const here = itemsByDay[key] || [];
    if (!here.length) el('p', list, 'Nothing scheduled.', 'hubMuted');
    here.forEach((item, i) => { const b = itemButton(list, item, 'calItem wide', true); if (!i) b.dataset.first = ''; });
    // Compact windows have no agenda beside the grid: the gaps and sync problems are said here instead.
    for (const line of scopeLines().filter(l => l.gap || l.bad)) el('p', box, line.text, 'calScopeLine' + (line.bad ? ' bad' : ' gap'));
    const actions = el('div', box, null, 'hubPopActions');
    button(actions, 'View the week', () => { closePops(false); choose(key); calMode = 'week'; redrawFocusing('cal:mode'); }, 'ghost');
    const add = button(actions, 'Add…', e => addMenu(e.currentTarget, key), 'ghost');
    add.setAttribute('aria-haspopup', 'menu');
    if (!here.length) add.dataset.first = '';
    place(box, anchor);
  }

  /* Month: complete weeks. Where the window allows, square days (sized from the width and the height, the weekday
     row, the gaps and this month's real number of weeks) with the selected day's agenda beside them; smaller
     windows fill the space and open a day list instead. Titles inside the dates where they fit, markers where
     they don't, "+N more" counted from the room each cell really has. */
  let monthBody = null, monthRoom = -1, monthSize = '';
  const dayLabel = key => { const n = (itemsByDay[key] || []).length;
    return W.fullDate(key) + (n ? `, ${n} scheduled` : ', nothing scheduled') + (key === today ? ', today' : ''); };
  // The month's own space is watched too, so a resize re-sizes the days before the next paint (no frame wait).
  const monthWatch = new ResizeObserver(() => { if (page === 'home' && view === 'Calendar' && calMode === 'month') fillMonth(false); });
  function renderMonth() {
    const weeks = W.monthWeeks(selectedDay);
    const body = el('div', grid, null, 'calBody');
    monthWatch.disconnect();
    monthWatch.observe(body);
    const box = el('div', body, null, 'calMonth');
    box.setAttribute('role', 'grid');
    box.setAttribute('aria-label', periodText());
    const head = el('div', box, null, 'calWeekdays');
    head.setAttribute('role', 'row');
    for (const key of weeks[0]) {
      const name = el('span', head, dateOf(key).toLocaleDateString(undefined, {weekday: 'short'}));
      name.setAttribute('role', 'columnheader');
      name.title = dateOf(key).toLocaleDateString(undefined, {weekday: 'long'});
    }
    monthBody = el('div', box, null, 'calWeeks rows' + weeks.length);
    monthBody.style.gridTemplateRows = `repeat(${weeks.length}, minmax(var(--cal-row-min), 1fr))`;
    for (const week of weeks) {
      const row = el('div', monthBody, null, 'calWeek');
      row.setAttribute('role', 'row');
      for (const key of week) {
        const cell = el('div', row, null, 'calCell');
        cell.setAttribute('role', 'gridcell');
        cell.dataset.day = key;
        if (!W.sameMonth(key, selectedDay)) cell.classList.add('outside');
        if (key === today) cell.classList.add('today');
        const num = focusKey(button(cell, String(+key.slice(8)), e => { e.stopPropagation(); showDay(key, e.currentTarget); }, 'calNum'), 'day:' + key);
        num.setAttribute('aria-label', dayLabel(key));
        num.setAttribute('aria-haspopup', 'dialog');
        if (key === today) num.setAttribute('aria-current', 'date');
        num.onkeydown = e => dayKeys(e, key);
        el('div', cell, null, 'calItems');
        // Empty space selects the date. It never creates anything.
        cell.onclick = () => select(key);
      }
    }
    const agenda = el('section', body, null, 'calAgenda');
    agenda.setAttribute('aria-label', 'Selected day');
    monthSize = '';
    markSelected();
    monthRoom = -1;
  }
  // The selected day in full beside the grid: every title whole, what it is and where it comes from, review
  // controls for mentions, then where everything comes from and how current it is.
  function paintAgenda() {
    const box = grid.querySelector('.calAgenda');
    if (!box) return;
    const had = box.contains(document.activeElement) ? document.activeElement.dataset.focus : '';
    box.replaceChildren();
    const head = el('div', box, null, 'calAgendaHead');
    el('h2', head, W.fullDate(selectedDay), 'calAgendaDate');
    if (selectedDay === today) el('span', head, 'Today', 'calTodayTag');
    const here = itemsByDay[selectedDay] || [];
    const list = el('div', box, null, 'calAgendaList');
    list.setAttribute('role', 'list');
    if (!here.length) el('p', list, 'Nothing scheduled.', 'hubMuted calAgendaEmpty');
    for (const item of here) {
      const entry = el('div', list, null, 'calEntry ' + item.kind);
      entry.setAttribute('role', 'listitem');
      itemButton(entry, item, 'calItem wide', true);
      if (item.kind !== 'review') continue;
      const acts = el('div', entry, null, 'calEntryActions');
      const m = item.mention;
      if (m.link && slackLink(m.link)) {
        focusKey(button(acts, 'Open in Slack', () => window.open(m.link, '_blank', 'noopener'), 'ghost calOpen'), 'open:' + item.id)
          .setAttribute('aria-label', 'Open the original message in Slack: ' + item.title);
      }
      focusKey(button(acts, 'Dismiss', e => dismissReview(m, e.currentTarget), 'ghost calDismiss'), 'dismiss:' + item.id)
        .setAttribute('aria-label', 'Dismiss for review: ' + item.title);
    }
    scopeBox(box);
    if (had) box.querySelector(`[data-focus="${CSS.escape(had)}"]`)?.focus({preventScroll: true});
  }
  const agendaShown = () => !!grid.querySelector('.calBody.square .calAgenda');
  function markSelected() {
    for (const cell of grid.querySelectorAll('.calCell')) {
      const on = cell.dataset.day === selectedDay;
      cell.classList.toggle('selected', on);
      cell.setAttribute('aria-selected', String(on));
      cell.querySelector('.calNum').tabIndex = on ? 0 : -1;
    }
    const add = grid.querySelector('[data-focus="cal:add"]');
    if (add) { add.title = 'Add for ' + W.fullDate(selectedDay); add.setAttribute('aria-label', add.title); }
    paintAgenda();
  }
  // keepPreferred: a month move (Page Up/Down) that keeps the remembered day; anything else is a choice.
  function select(key, keepPreferred = false) {
    if (!keepPreferred) preferredDay = +key.slice(8);
    if (key === selectedDay) return;
    const moved = !W.sameMonth(key, selectedDay), direction = key > selectedDay ? 1 : -1;
    selectedDay = key;
    if (moved && calMode === 'month') {   // an adjacent month's date opens that month
      render();
      window.vf.slideMonth?.(grid.querySelector('.calMonth'), direction);
    } else markSelected();
  }
  // With the agenda beside the grid a date only needs selecting ("+N more" moves to its list); otherwise it opens.
  function showDay(key, anchor) {
    if (!opening(anchor)) return;
    const moved = calMode === 'month' && !W.sameMonth(key, selectedDay);
    select(key);
    if (calMode === 'month' && agendaShown()) {
      if (anchor?.classList.contains('calMore')) grid.querySelector('.calAgenda .calItem')?.focus({preventScroll: true});
      else if (moved) grid.querySelector(`[data-focus="day:${key}"]`)?.focus({preventScroll: true});
      return;
    }
    openDay(key, moved ? grid.querySelector(`[data-focus="day:${key}"]`) : anchor);
  }
  // Arrows move a day or a week, Home/End to the week's ends, Page Up/Down a month; Enter opens the day.
  function dayKeys(e, key) {
    const moves = {ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7};
    let next = '', month = false;
    if (e.key in moves) next = W.addDays(key, moves[e.key]);
    else if (e.key === 'Home') next = W.weekStart(key);
    else if (e.key === 'End') next = W.addDays(W.weekStart(key), 6);
    else if (e.key === 'PageUp' || e.key === 'PageDown') { next = monthStep(key, e.key === 'PageUp' ? -1 : 1, preferredDay); month = true; }
    if (!next) return;
    e.preventDefault();
    select(next, month);
    grid.querySelector(`[data-focus="day:${next}"]`)?.focus({preventScroll: true});
  }
  /* Square days: the largest whole-pixel size where the weekday row, the gaps and this month's weeks fit the height
     and seven days plus the agenda's narrowest width fit the width. Below the smallest useful square the month
     fills the space instead. Returns whether anything changed. Reads the layout once, then only writes. */
  const CAL_GAP = 4, SIDE_GAP = 24, AGENDA_MIN = 260, SQUARE_MIN = 64;
  let monthBox = '';
  function sizeMonth() {
    const body = monthBody?.closest('.calBody'), month = body?.querySelector('.calMonth');
    if (!body || !body.clientWidth || !body.clientHeight) { monthBox = ''; return false; }
    const weeks = monthBody.children.length;
    const width = body.clientWidth, height = body.clientHeight;
    const head = month.querySelector('.calWeekdays').offsetHeight + CAL_GAP;
    monthBox = width + 'x' + height + ':' + head;
    // The agenda gets a fair share of a wide window (about 28%, 260 to 420 px) before the days grow further.
    const agenda = Math.min(420, Math.max(AGENDA_MIN, width * .28));
    const s = Math.floor(Math.min((height - head - CAL_GAP * (weeks - 1)) / weeks, (width - agenda - SIDE_GAP - CAL_GAP * 6) / 7));
    const square = s >= SQUARE_MIN;
    const sig = (square ? s : 'fill') + ':' + weeks;
    if (sig === monthSize) return false;
    monthSize = sig;
    body.classList.toggle('square', square);
    body.style.setProperty('--cal-gap', CAL_GAP + 'px');
    body.style.setProperty('--cal-side', SIDE_GAP + 'px');
    if (square) body.style.setProperty('--cal-cell', s + 'px'); else body.style.removeProperty('--cal-cell');
    monthBody.style.gridTemplateRows = square ? `repeat(${weeks}, ${s}px)` : `repeat(${weeks}, minmax(var(--cal-row-min), 1fr))`;
    return true;
  }
  /* How many titles fit, measured from the real cell and line heights. The answer is kept for the size, the zoom
     and the type it was measured at, so drawing the same month again (or another one the same size) measures
     nothing more after sizeMonth()'s one read. Only cells whose items or room changed are rebuilt. */
  const roomCache = new Map();
  // Everything a cell's buttons show or act on (whole rows, so a click never acts on an older copy of a task).
  const cellSig = (key, here, fits) => JSON.stringify([fits, today, review.source, here]);
  function fillMonth(force) {
    if (!monthBody?.isConnected) return;
    if (sizeMonth()) force = true;
    const cell = monthBody.querySelector('.calCell'), list = cell?.querySelector('.calItems');
    if (!cell || !monthBox) return;
    const type = getComputedStyle(list);
    const where = [monthSize, monthBox, devicePixelRatio, type.fontSize, type.fontFamily, type.rowGap].join('|');
    let fits = roomCache.get(where);
    if (fits === undefined) {
      if (!cell.clientHeight) return;
      const gap = parseFloat(type.rowGap || 0), space = list.clientHeight, narrow = cell.clientWidth < 72;
      const probe = el('button', list, 'Ag', 'calItem');
      const line = probe.offsetHeight + gap;
      probe.remove();
      const room = Math.max(0, Math.floor((space + gap) / Math.max(1, line)));
      // Too narrow for a readable name, or no line at all: compact markers, one per item up to three, and the count.
      fits = room < 1 || narrow ? -1 : room;
      if (roomCache.size > 40) roomCache.clear();
      roomCache.set(where, fits);
    }
    const room = fits;
    if (!force && fits === monthRoom) return;
    monthRoom = fits;
    const had = monthBody.contains(document.activeElement) ? document.activeElement.dataset.focus : '';
    for (const c of monthBody.querySelectorAll('.calCell')) {
      const box = c.querySelector('.calItems'), key = c.dataset.day, here = itemsByDay[key] || [];
      const sig = cellSig(key, here, fits);
      if (box.vfSig === sig) continue;
      box.vfSig = sig;
      box.replaceChildren();
      // Room for one line (the smallest windows): a lone item keeps its name, a busier day gets markers.
      if (fits < 0 || (room === 1 && here.length > 1)) { if (here.length) markers(box, key, here); continue; }
      const fit = W.cellFit(here.length, room);
      // A roomy day with few items: names may take two lines each, so they read whole more often.
      const cls = here.length * 2 <= room ? 'calItem two' : 'calItem';
      here.slice(0, fit.show).forEach(item => itemButton(box, item, cls));
      if (fit.more) {
        const more = focusKey(button(box, fit.show ? `+${fit.more} more` : (fit.more === 1 ? '1 item' : fit.more + ' items'),
          e => { e.stopPropagation(); showDay(key, e.currentTarget); }, 'calMore'), 'more-day:' + key);
        more.setAttribute('aria-label', `${fit.more} more on ${W.fullDate(key)}`);
        more.setAttribute('aria-haspopup', 'dialog');
      }
    }
    if (had) monthBody.querySelector(`[data-focus="${CSS.escape(had)}"]`)?.focus({preventScroll: true});
  }
  function markers(box, key, here) {
    const b = focusKey(button(box, '', e => { e.stopPropagation(); showDay(key, e.currentTarget); }, 'calMore calMarks'), 'more-day:' + key);
    for (const item of here.slice(0, 3)) el('span', b, null, 'calMark ' + item.kind + (item.kind === 'task' && item.day < today ? ' overdue' : ''));
    if (here.length > 1) el('span', b, String(here.length), 'calMarkCount');
    const kinds = [...new Set(here.map(i => KIND_NAME[i.kind]))].join(', ');
    b.setAttribute('aria-label', `${here.length} ${here.length === 1 ? 'item' : 'items'} on ${W.fullDate(key)}: ${kinds}`);
    b.title = here.map(itemName).join('\n');
    b.setAttribute('aria-haspopup', 'dialog');
  }

  // Week: seven aligned days, all-day deadlines above one rule and timed services below. Narrow windows keep
  // all seven dates in one strip with counts, and the selected day's list below it.
  let weekNarrow = false;
  const isNarrow = () => canvas.clientWidth < 700;
  function renderWeek() {
    const days = W.weekDays(selectedDay);
    weekNarrow = isNarrow();
    const box = el('div', grid, null, 'calWeekView' + (weekNarrow ? ' narrow' : ''));
    box.setAttribute('aria-label', periodText());
    const columns = el('div', box, null, 'calWeekCols');
    for (const key of days) {
      const here = itemsByDay[key] || [];
      const col = el('section', columns, null, 'calDay' + (key === today ? ' today' : '') + (key === selectedDay ? ' selected' : ''));
      col.dataset.day = key;
      const head = focusKey(button(col, '', () => { choose(key); weekNarrow ? render() : markWeek(); }, 'calDayHead'), 'wday:' + key);
      el('span', head, dateOf(key).toLocaleDateString(undefined, {weekday: 'short'}), 'calDayName');
      el('span', head, String(+key.slice(8)), 'calDayNum');
      if (weekNarrow) el('span', head, here.length ? String(here.length) : '', 'calDayCount');
      head.setAttribute('aria-label', W.fullDate(key) + (here.length ? `, ${here.length} scheduled` : ', nothing scheduled') + (key === today ? ', today' : ''));
      head.setAttribute('aria-pressed', String(key === selectedDay));
      if (key === today) head.setAttribute('aria-current', 'date');
      if (weekNarrow) continue;
      dayLists(col, here);
    }
    if (weekNarrow) {
      const list = el('section', box, null, 'calDayList');
      el('h2', list, W.fullDate(selectedDay), 'hubGroup');
      const here = itemsByDay[selectedDay] || [];
      if (!here.length) el('p', list, 'Nothing scheduled.', 'hubMuted');
      dayLists(list, here);
    }
  }
  function dayLists(parent, here) {
    const allDay = here.filter(i => !i.time), timed = here.filter(i => i.time);
    if (allDay.length) { const l = el('div', parent, null, 'calAllDay'); allDay.forEach(i => itemButton(l, i, 'calItem wrap')); }
    if (allDay.length && timed.length) el('hr', parent, null, 'calRule');
    if (timed.length) { const l = el('div', parent, null, 'calTimed'); timed.forEach(i => itemButton(l, i, 'calItem wrap')); }
  }
  function markWeek() {
    for (const col of grid.querySelectorAll('.calDay')) {
      const on = col.dataset.day === selectedDay;
      col.classList.toggle('selected', on);
      col.querySelector('.calDayHead').setAttribute('aria-pressed', String(on));
    }
    markSelected();
  }
  // For calendar.test.html: the pure rules, and a way to open a given date (as Home's View the week does).
  window.vf.calendar = {projection: calendarProjection, monthStep, reloadReview: loadReview,
    show: (day, mode = 'month') => open('Calendar', {day, mode}), state: () => ({selectedDay, preferredDay, calMode})};

  function renderServices(now) {
    const services = [...state.services].sort((a, b) => date(a) - date(b));
    const upcoming = services.filter(s => date(s) >= now);
    if (!services.length) {
      emptyNote(grid, 'No services scheduled', 'Add a service to plan its checklist.');
      return;
    }
    for (const s of [...upcoming, ...services.filter(s => date(s) < now).reverse()]) serviceCard(s);
  }

  // After completing a task, focus goes to the task that took its place (or New task when none is left).
  function restoreFocus() {
    if (!focusAfter) return;
    const want = focusAfter;
    focusAfter = null;
    const rows = [...grid.querySelectorAll('.hubRow:not([hidden])')];
    const row = rows[Math.min(want.index, rows.length - 1)];
    const target = row?.querySelector('input[type=checkbox]:not(:disabled):not(:checked)') || row?.querySelector('.hubTitle');
    (target || $('hubNew')).focus({preventScroll: true});
  }

  // ---- Fitting the list to the window ----
  // The rows that fit the visible workspace show; the rest wait behind View all. Measured from the real layout
  // (the bar, page padding, headings, a running job's bar), redone when any of those change size.
  let fitFrame = 0;
  function scheduleFit() {
    if (!fitFrame) fitFrame = requestAnimationFrame(fit);
  }
  function fit() {
    fitFrame = 0;
    if (page !== 'home') return;
    if (view === 'Calendar') {
      // Resizing only refills titles when the room per cell changes, and a week only redraws when it
      // crosses between columns and the narrow strip.
      if (calMode === 'month') fillMonth(false);
      else if (isNarrow() !== weekNarrow && !pops.length) render();
      return;
    }
    fitNow();
  }
  function fitNow() {
    if (view !== 'Home' || page !== 'home' || !canvas.clientHeight) return;
    const work = grid.querySelector('.hubWork');
    if (!work) return;
    // The second column only when the list keeps a comfortable width; on short windows Recent media steps aside
    // first, so urgent work keeps the room. Set before measuring: reflowed titles change every height below.
    const wide = wideHome();
    work.classList.toggle('withAside', wide);
    work.classList.toggle('short', canvas.clientHeight < 430);
    if (!listNode || !footNode) return;
    const rows = [...listNode.querySelectorAll('.hubRow')];
    for (const node of listNode.children) node.hidden = false;
    footNode.hidden = false;
    moreButton.textContent = 'View all ' + lastQueue.length;
    const visible = (() => {
      const top = listNode.getBoundingClientRect().top;
      let prev = top;
      const entries = rows.map(r => {
        const b = r.getBoundingClientRect().bottom;
        const entry = {head: 0, row: b - prev};
        prev = b;
        return entry;
      });
      const footer = footNode.getBoundingClientRect().bottom - prev;
      // What follows the list in its own column keeps its room: its source lines. In one column Upcoming gets
      // none (it scrolls below): overdue and today come first, and the first overdue row always shows.
      const reserve = [...work.querySelectorAll('.hubMain .hubSource')].reduce((s, n) => s + n.offsetHeight + 10, 0);
      return W.fitVisible(entries, canvas.clientHeight - (top - canvas.getBoundingClientRect().top + canvas.scrollTop) - reserve - 3,
        footer, rows.map(r => r.dataset.bucket), wide ? 0 : 1);
    })();
    const show = new Set(visible);
    const focused = rows.findIndex(r => r.contains(document.activeElement));
    if (focused >= 0 && !show.has(focused)) rows[visible[visible.length - 1]]?.querySelector('button, input')?.focus({preventScroll: true});
    rows.forEach((r, i) => {
      r.hidden = !show.has(i);
      if (r.hubHead) r.hubHead.hidden = r.hidden;
    });
    // The featured "To acknowledge" task is on screen above the list: View all counts it, "more" doesn't.
    const rest = lastShown.length - visible.length;
    const hiddenToday = rows.filter(r => r.hidden && r.dataset.bucket === 'today').length;
    footNode.hidden = rest <= 0;
    // One link: how many more, and whether any of them are due today.
    moreButton.textContent = `View all ${lastQueue.length} · ${rest} more` + (hiddenToday ? `, ${hiddenToday} today` : '');
    moreButton.setAttribute('aria-label', `View all ${lastQueue.length} overdue and due today, ${rest} not shown here` + (hiddenToday ? `, ${hiddenToday} of them due today` : ''));
  }
  // Only geometry outside the rows is observed, never the list being resized.
  const watch = new ResizeObserver(scheduleFit);
  watch.observe(canvas);
  watch.observe($('hubHead'));
  watch.observe($('hubError'));
  document.fonts?.ready.then(fitNow);
  window.addEventListener('focus', scheduleFit);
  window.addEventListener('resize', () => {
    if (pops.length) closePops(false);
    if (page === 'home') placeMark();
    // Also from the window's own event, so the month never depends on ResizeObserver delivery alone (issue #6).
    if (page === 'home' && view === 'Calendar' && calMode === 'month') fillMonth(false);
  });
  // Popovers are fixed to the window: when the page scrolls under them they'd drift from what opened them.
  canvas.addEventListener('scroll', () => { if (pops.length) closePops(false); }, {passive: true});

  window.vf.renderHome = render;
  window.vf.reloadHome = load;   // the tests' pretend server changes synced work, then reads it again
  window.vf.fitHome = () => { if (page === 'home' && view !== 'Calendar') fitNow(); };   // tests: a resize's fit, now
  // Never watch Home's class to tidy up on leaving: 1.26.0 did, and the cleanup's own class write woke that
  // watcher again, forever, freezing the app. interface.js tab() calls vf.leaveHome if anything needs it.

  /* A new day (after sleep or at midnight) redraws the labels and order, but never under an edit. Focus in the
     list doesn't stop it (a closed menu always leaves it there): the redraw puts focus back on the same control.
     An open popover holds the redraw until it closes. */
  function newDay() {
    if (todayNow() === today || page !== 'home' || dialog.open || saving) return false;
    render();
    return true;
  }
  setInterval(newDay, 30000);
  window.vf.newDay = newDay;   // tests: the 30-second check, now
  document.addEventListener('visibilitychange', () => { if (!document.hidden && page === 'home') scheduleFit(); });
  view = 'Home';
  tab('home'); // tab already renders Home
  load();
  sendChaser('restore');
  setTimeout(() => {
    if (restoring) window.vfChaserResult({message: 'Chaser did not respond. Check your connection.'});
  }, 20000);
  /* Chaser in the background: every 5 minutes in the foreground, and on coming back to the app when the last good
     read is over 2 minutes old; after failures 5, 10, then 20 minutes apart. One read at a time (Swift also refuses
     a second), never under an open editor or save. An open popover doesn't stop it: the answer's redraw waits
     until it closes. New assignments show on the next good read. */
  function chaserPoll(returning = false, now = Date.now()) {
    if (!chaser.connected || restoring || chaserBusy() || chaserPending || document.hidden || dialog.open || saving) return false;
    if (!W.chaserRefreshDue({now, ...chaserClock, returning})) return false;
    chaserClock.lastTry = now;
    sendChaser('refresh');
    return true;
  }
  window.vf.chaserPoll = chaserPoll;
  window.vf.chaserClock = chaserClock;
  window.vf.chaserTimeout = chaserTimeout;
  setInterval(() => chaserPoll(false), 30000);
  window.addEventListener('focus', () => chaserPoll(true));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) chaserPoll(true); });
  const refreshCalendar = () => calendarRequest('refresh');
  refreshCalendar();
  window.addEventListener('focus', refreshCalendar);
  setInterval(refreshCalendar, 300000);
})();
