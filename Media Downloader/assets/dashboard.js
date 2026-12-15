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
      state = incoming;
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
    const next = structuredClone(state);
    change(next);
    let ok = false;
    try {
      state = await api('/dashboard', next);
      error(null);
      ok = true;
      dialog.close();
    } catch (e) {
      // The dialog stays open with what was typed, so Save is the retry.
      if (dialog.open) $('hubFormError').textContent = e.message + ' Nothing was changed. Try Save again.';
      else error(new Error(e.message + ' Nothing was changed.'));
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
    closePops(false);
    const profile = key === 'displayName', service = key === 'services';
    const id = item?.id, index = service && item ? state.services.indexOf(item) : -1;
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
        if (service) next.services.splice(index, 1);
        else next.tasks = next.tasks.filter(t => t.id !== id);
      });
    };
    $('hubCancel').onclick = () => dialog.close();
    $('hubForm').onsubmit = event => {
      event.preventDefault();
      const title = $('hubName').value.trim();
      if (!title) return;
      if (profile) return save(next => { next.displayName = title; });
      if (service) {
        const record = {title, when: $('hubTime').value, checks: item?.checks || steps.map(() => false)};
        return save(next => { if (item) next.services[index] = record; else next.services.push(record); });
      }
      const fields = {title, project: $('hubProject').value.trim(), due: $('hubDue').value || ''};
      save(next => {
        // Edits find the task by its id and keep everything else it holds.
        const task = id && next.tasks.find(t => t.id === id);
        if (task) Object.assign(task, fields);
        else next.tasks.unshift(Object.assign({done: false}, fields));
      });
    };
    dialog.showModal();
    $('hubName').focus();
  }
  $('hubDueClear').onclick = () => { $('hubDue').value = ''; $('hubDue').focus(); };
  dialog.addEventListener('close', () => { if (pendingRender) render(); });
  function newTask(day = '') {
    edit('tasks', null, view === 'Projects' ? selectedProject : '');
    $('hubDue').value = day;
  }
  function newService(day) {
    edit('services');
    $('hubTime').value = (day || today) + 'T09:00';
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
      const b = button(box, item.label, () => { closeTop(); item.run(); }, 'hubMenuItem');
      b.setAttribute('role', 'menuitem');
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
  async function copyText(text, anchor) {
    try { await navigator.clipboard.writeText(text); }
    catch {
      const area = el('textarea', document.body, text);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    toast(anchor, 'Link copied');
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
  let chaserKeys = new Set();
  const liveTask = row => row.source === 'Chaser' && chaserKeys.has(row.key);
  const chaserBusy = () => (chaser.message || '').endsWith('…');
  let restoring = !!window.webkit?.messageHandlers?.chaser;
  const waitingForTasks = () => restoring || (chaserBusy() && !chaser.rows.length);
  const taskProblem = () => !chaser.valid && !!chaser.message && !chaserBusy();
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
  const featuredKey = rows => W.toAcknowledge(W.rows([], rows), today)[0]?.key || '';
  window.vfChaserResult = result => {
    const waiting = waitingForTasks(), failed = taskProblem(), wasBusy = chaserBusy();
    restoring = false;
    const sig = signature(result?.rows || []);
    const sameRows = sig === chaserRowsSig && featuredKey(result?.rows || []) === featuredKey(chaser.rows);
    chaser = {rows: [], connected: false, valid: false, message: '', ...result};
    chaserRowsSig = sig;
    chaserKeys = new Set(chaser.rows.map(r => r.key));
    // A finished read: a good one resets the backoff; a failed one (after "Refreshing…") lengthens it.
    if (chaser.valid && !chaserBusy()) { chaserClock.lastGood = Date.now(); chaserClock.fails = 0; }
    else if (wasBusy && chaser.connected && !chaserBusy()) chaserClock.fails++;
    if (!state || view === 'Calendar' || page !== 'home' || saving) return;
    if (dialog.open) { pendingRender = true; return; }
    // "Refreshing…" and an unchanged result only change the status: update that in place instead of rebuilding
    // every row (which cost a full layout twice per refresh and moved focus and scroll).
    if (sameRows && !pops.length && waiting === waitingForTasks() &&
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
    for (const b of grid.querySelectorAll('.chaserActions button:not(.slackOpen)')) b.setAttribute('aria-disabled', String(!chaser.valid));
    grid.querySelector('.mineChaser')?.classList.toggle('failed', chaser.connected && !chaser.valid && !chaserBusy());
    if (view === 'Home') scheduleFit();
    return true;
  }
  // Home only hears about Chaser when something is wrong; connecting and the rest live in My tasks' Chaser menu.
  function chaserLine(parent, problemsOnly) {
    if (!window.webkit?.messageHandlers?.chaser || !chaser.message) return;
    const problem = taskProblem();
    if (problemsOnly && !problem) return;
    const line = el('p', parent, null, 'hubSource chaserLine' + (problem ? ' failed' : ''));
    line.setAttribute('role', 'status');
    el('span', line, chaser.message);
    if (problem) button(line, chaser.connected ? 'Try again' : 'Connect Chaser',
      () => sendChaser(chaser.connected ? 'refresh' : 'connect'), 'ghost');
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
    menu(anchor, 'Chaser', items);
  }
  function chaserActions(row) {
    if (!liveTask(row) || !chaser.valid) return [];
    const options = row.acknowledged ? ['Complete'] : ['Acknowledge', 'Complete'];
    return options.map(label => ({label, run: () => sendChaser(label.toLowerCase(), row.key)}));
  }
  function actionsFor(row, anchor) {
    if (!row.readOnly) return [
      {label: row.done ? 'Reopen' : 'Complete', run: () => complete(row)},
      {label: 'Edit…', run: () => edit('tasks', row.task)},
    ];
    const list = chaserActions(row);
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
    fact('Project', row.project);
    fact('Source', row.readOnly ? row.source || 'Synced' : 'On this Mac');
    fact('Status', (row.done ? 'Completed' : b === 'overdue' ? 'Open, overdue' : 'Open')
      + (row.acknowledged === true ? ' · Acknowledged' : row.acknowledged === false ? ' · Not acknowledged' : ''));
    if (row.readOnly) el('p', box, liveTask(row) ? 'Actions update your own assignment in Chaser. For approvals, open the original task in Slack.'
      : `This deadline comes from ${row.source || 'another app'}${row.origin === 'calendar' ? ' through your church calendar' : ''}. Media Tools only reads it: complete, acknowledge or reschedule it in ${row.source || 'that app'}.`, 'hubMuted hubOwner');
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
  const weekButton = button($('hubTools').parentElement, 'View the week', () => open('Calendar', {day: today, mode: 'week'}), 'ghost hubWeekButton');
  $('hubTools').after(weekButton);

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
    // Within Home, one gesture (interface.js enter()): from Today the view rises as Today lifts away, back to
    // Today the reverse, and between views (or into and out of a project) it sways sideways in the dock's order.
    // The view being left is taken now, before anything redraws. From another page tab() sweeps Home in instead.
    const kind = !wasHome ? '' : fromView === name ? (name === 'Projects' && fromProject !== selectedProject ? 'sway' : '')
      : fromView === 'Home' ? 'rise' : name === 'Home' ? 'back' : 'sway';
    const direction = fromView === name ? (selectedProject ? 1 : -1) : ORDER.indexOf(name) > ORDER.indexOf(fromView) ? 1 : -1;
    if (kind) window.vf.leaveView?.();
    if (name === 'Calendar') {
      if (target?.day) { selectedDay = target.day; calMode = target.mode || 'month'; }
      else if (fromView !== 'Calendar') { selectedDay = today; calMode = 'month'; }
    }
    if (name === 'My tasks' && (target?.filter || fromView !== 'My tasks')) {
      filter = {...W.FILTER, ...(target?.filter || {})};
      groupBy = 'due'; hideAction = false;
    }
    view = name;
    canvas.scrollTop = 0;
    // tab calls renderHome even when already inside the planner.
    tab('home');
    if (kind) window.vf.enterView?.({kind, direction});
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
  function taskRow(parent, row) {
    const item = el('div', parent, null, 'hubRow' + (row.readOnly ? ' synced' : ''));
    item.setAttribute('role', 'listitem');
    item.dataset.key = row.key;
    if (!row.readOnly) {
      const box = focusKey(el('input', item), 'done:' + row.key);
      box.type = 'checkbox';
      box.checked = row.done;
      box.disabled = saving;
      box.setAttribute('aria-label', (row.done ? 'Reopen: ' : 'Complete: ') + row.title);
      box.onchange = () => complete(row);
    } else if (!liveTask(row)) {
      // No disabled checkbox: a quiet mark says this one is synced. Its detail says where to change it.
      const mark = icon(el('span', item, null, 'hubSyncMark'), ICONS.synced);
      mark.title = 'From ' + (row.source || 'another app');
    }
    const text = el('div', item, null, 'hubText');
    const title = focusKey(button(text, headline(row), e => detail(row, e.currentTarget), 'hubTitle'), 'task:' + row.key);
    title.title = row.title;
    title.setAttribute('aria-haspopup', 'dialog');
    if (row.done) title.classList.add('hubDone');
    const meta = [row.project, row.readOnly && row.source, row.channel && '#' + row.channel].filter(Boolean);
    const starred = !liveTask(row) && stars().includes(row.key);
    if (liveTask(row) && row.acknowledged) meta.unshift('Acknowledged');
    if (meta.length || starred) {
      const line = el('div', text, meta.join(' · '), 'hubMeta');
      if (starred) { const s = icon(el('span', line, null, 'hubStar'), ICONS.star); s.title = 'Starred'; line.prepend(s); }
    }
    if (row.due && !row.done) {
      const b = W.bucket(row, today);
      const due = el('span', item, W.dueLabel(row.due, today), 'hubDue' + (b === 'overdue' ? ' overdue' : b === 'today' ? ' today' : ''));
      due.title = 'Due ' + W.fullDate(row.due);
      title.setAttribute('aria-description', 'Due ' + W.fullDate(row.due) + (b === 'overdue' ? ', overdue' : ''));
    } else el('span', item, '', 'hubDue');
    if (liveTask(row)) {
      item.classList.add('chaserRow');
      const bar = el('div', item, null, 'chaserActions');
      bar.setAttribute('role', 'group');
      bar.setAttribute('aria-label', 'Actions for ' + row.title);
      const action = (label, run, cls = 'ghost') => {
        const control = focusKey(button(bar, label, e => {
          if (chaser.valid && liveTask(row)) run(e.currentTarget);
        }, cls), label + ':' + row.key);
        control.setAttribute('aria-disabled', String(!chaser.valid));
        return control;
      };
      if (!row.acknowledged) action('Acknowledge', () => sendChaser('acknowledge', row.key), 'primary');
      action('Complete', () => sendChaser('complete', row.key), row.acknowledged ? 'primary' : 'ghost');
      for (const [label, offset] of [['Today', 0], ['Tomorrow', 1], ['Friday', (5 - W.weekday(today) + 7) % 7 || 7]]) {
        const due = W.addDays(today, offset);
        const quick = action(label, () => sendChaser('reschedule', row.key, due));
        quick.title = 'Set due date to ' + W.fullDate(due);
        quick.setAttribute('aria-label', quick.title);
      }
      action('Pick date', anchor => {
        if (!opening(anchor)) return;
        const box = pop(anchor, 'taskPop', 'Change due date');
        el('h3', box, row.title, 'hubPopTitle');
        const form = el('form', box, null, 'hubPopDueLine');
        const input = el('input', form);
        input.type = 'date';
        input.required = true;
        input.min = '2000-01-01';
        input.max = '2100-12-31';
        input.value = row.due || today;
        input.dataset.first = '';
        input.setAttribute('aria-label', 'Due date');
        button(form, 'Set date', null, 'primary').type = 'submit';
        form.onsubmit = e => {
          e.preventDefault();
          closePops();
          if (chaser.valid && liveTask(row)) sendChaser('reschedule', row.key, input.value);
        };
        place(box, anchor);
      }).setAttribute('aria-haspopup', 'dialog');
      if (row.link && slackLink(row.link)) button(bar, 'Open in Slack', () => window.open(row.link, '_blank', 'noopener'), 'ghost slackOpen');
      return item;
    }
    const more = iconButton(item, ICONS.more, 'More for ' + row.title, e => {
      if (opening(e.currentTarget)) menu(e.currentTarget, 'Actions for ' + row.title, actionsFor(row, e.currentTarget));
    }, 'ghost hubRowMore');
    focusKey(more, 'more:' + row.key);
    more.setAttribute('aria-haspopup', 'menu');
    return item;
  }
  // Open rows under short headings with counts (only when there is more than one kind), in queue order.
  // countFrom: the rows the heading counts describe (Home counts the featured "To acknowledge" task it moved out).
  function groupedRows(parent, list, groupOf = r => r.bucket, names = GROUPS, force = false, countFrom = list) {
    const holder = el('div', parent, null, 'hubList');
    holder.setAttribute('role', 'list');
    const counts = countFrom.reduce((m, r) => (m[groupOf(r)] = (m[groupOf(r)] || 0) + 1, m), {});
    const several = force || Object.keys(counts).length > 1;
    let last = null;
    for (const row of list) {
      let head = null;
      const g = groupOf(row);
      if (several && g !== last) {
        head = el('h2', holder, names[g] || g, 'hubGroup' + (g === 'overdue' ? ' overdue' : ''));
        el('span', head, String(counts[g]), 'hubCount');
        head.setAttribute('aria-label', `${names[g] || g}, ${counts[g] === 1 ? '1 task' : counts[g] + ' tasks'}`);
      }
      last = g;
      const node = taskRow(holder, row);
      node.hubHead = head;
    }
    return holder;
  }
  function emptyNote(parent, title, hint, action, label) {
    const block = el('div', parent, null, 'hubEmpty');
    el('strong', block, title);
    if (hint) el('p', block, hint);
    if (action) button(block, label, action, 'primary');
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
      box.onchange = () => save(next => next.services[state.services.indexOf(s)].checks[i] = !s.checks[i]);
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
    const scroll = lastView === view ? canvas.scrollTop : 0;
    $('hubDate').textContent = now.toLocaleDateString(undefined, {weekday: 'long', month: 'long', day: 'numeric'});
    $('hubTitle').textContent = isHome ? 'Today' : view === 'Projects' && selectedProject ? selectedProject : view;
    home.classList.toggle('calView', isCalendar);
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
    create.onclick = () => service ? newService(today) : newTask();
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
    // Church calendar deadlines belong to Calendar alone, by where they came from (never by title or source
    // label): Home, Upcoming, My tasks, search and Projects only see local tasks and other task sources.
    allRows = W.rows(state.tasks, [...chaser.rows, ...(state.remote || [])]);
    const queue = W.queue(allRows, today);
    allOpen = queue;
    if (isCalendar) {
      const scheduled = allRows.filter(r => !liveTask(r));
      const taken = new Set(scheduled.map(r => r.key));
      const fromCalendar = W.rows([], calendarRows).filter(r => !taken.has(r.key)).map(r => Object.assign(r, {origin: 'calendar'}));
      items = W.calendarItems(W.queue([...scheduled, ...fromCalendar], today), state.services);
      itemsByDay = W.byDay(items);
    }
    lastQueue = isHome ? queue.filter(t => t.bucket === 'overdue' || t.bucket === 'today') : [];
    create.hidden = (isHome && !allRows.length) || isCalendar;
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
  function renderHome(all, queue, now) {
    if (!all.length) {
      if (waitingForTasks()) {
        el('p', grid, 'Loading your tasks…', 'hubMuted hubLoading').setAttribute('role', 'status');
        return;
      }
      if (taskProblem()) {
        emptyNote(grid, 'Chaser tasks unavailable', '');
        sourceLine(grid);
        return;
      }
      emptyNote(grid, 'Nothing on your list yet', 'Add a task with a due date to see what’s next.',
        () => edit('tasks'), 'Add your first task');
      sourceLine(grid);
      return;
    }
    const work = el('div', grid, null, 'hubWork');
    const main = el('section', work, null, 'hubMain');
    main.setAttribute('aria-label', 'Today');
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
    upcomingLine(main);
    sourceLine(main);
    asideNode = el('aside', work, null, 'hubAside');
    asideNode.setAttribute('aria-label', 'Next service');
    const next = upcomingServices(now)[0];
    if (next) {
      work.classList.add('withAside');
      const line = button(asideNode, '', () => open('Services'), 'hubService');
      el('span', line, 'Next service', 'hubLabel');
      el('strong', line, next.title);
      el('span', line, `${date(next).toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'})} · ${hour(next)} · ${next.checks.filter(Boolean).length} of ${steps.length} ready`, 'hubMuted');
    }
  }

  /* To acknowledge: a quiet, bounded section above Today's list when assignments from Chaser wait for this
     person's acknowledgment (only theirs, open, from the live projection; never calendar or local work). One task,
     the newest, as a normal Chaser row (same Acknowledge confirmation, actions and detail), plus the count; with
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
     counts or badges. The whole block is one control that opens My tasks on Upcoming (every open future task,
     earliest first). Nothing ahead: no section at all. */
  function upcomingLine(parent) {
    const [next] = W.upcoming(allOpen, today, 1);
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

  // ---- My tasks: search, one Filter menu, grouping, and Reset ----
  const SOURCE_LOCAL = 'On this Mac';
  const DUE_NAMES = {any: 'Any date', attention: 'Overdue and today', overdue: 'Overdue', today: 'Today', week: 'This week', upcoming: 'Upcoming', none: 'No date'};
  const STATUS_NAMES = {open: 'Open', done: 'Completed', all: 'Open and completed'};
  let mineResults = null, mineChips = null, mineFilterButton = null, mineReset = null;
  function renderMine() {
    const main = el('section', grid, null, 'hubMain hubMine');
    main.setAttribute('aria-label', 'My tasks');
    const bar = el('div', main, null, 'mineBar');
    const search = focusKey(el('input', bar), 'mine:search');
    search.type = 'search';
    search.placeholder = 'Search my tasks';
    search.setAttribute('aria-label', 'Search my tasks');
    search.value = filter.text;
    search.oninput = () => { filter.text = search.value; hideAction = false; mineUpdate(); };
    mineFilterButton = focusKey(button(bar, 'Filter', e => { if (opening(e.currentTarget)) filterMenu(e.currentTarget); }, 'ghost'), 'mine:filter');
    mineFilterButton.setAttribute('aria-haspopup', 'dialog');
    const group = focusKey(el('select', bar), 'mine:group');
    group.setAttribute('aria-label', 'Group by');
    const groupings = [['due', 'Group by due date'], ['project', 'Group by project']];
    if (chaser.rows?.length || groupBy === 'ack') groupings.push(['ack', 'Group by status']);
    for (const [value, label] of groupings) group.append(new Option(label, value));
    if (!groupings.some(([v]) => v === groupBy)) groupBy = 'due';
    group.value = groupBy;
    group.onchange = () => { groupBy = group.value; mineUpdate(); };
    mineReset = focusKey(button(bar, 'Reset', () => {
      filter = {...W.FILTER};
      groupBy = 'due'; hideAction = false;
      render();
      home.querySelector('[data-focus="mine:search"]')?.focus();
    }, 'ghost'), 'mine:reset');
    if (window.webkit?.messageHandlers?.chaser) {
      const menuButton = focusKey(button(bar, 'Chaser', e => { if (opening(e.currentTarget)) chaserMenu(e.currentTarget); }, 'ghost mineChaser'), 'mine:chaser');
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
    const active = Object.keys(W.FILTER).filter(k => k !== 'text' && filter[k] !== W.FILTER[k]);
    mineFilterButton.textContent = active.length ? `Filter · ${active.length}` : 'Filter';
    mineReset.hidden = W.isDefault(filter) && groupBy === 'due';
    // Every active filter shows, and each can be taken off on its own.
    mineChips.replaceChildren();
    const chip = (text, key) => {
      const b = button(mineChips, text + ' ×', () => { filter[key] = W.FILTER[key]; mineUpdate(); mineFilterButton.focus(); }, 'ghost mineChip');
      b.setAttribute('aria-label', 'Remove filter: ' + text);
    };
    if (filter.ack !== 'any') chip(filter.ack === 'yes' ? 'Acknowledged' : 'Needs acknowledgment', 'ack');
    if (filter.status !== 'open') chip(STATUS_NAMES[filter.status], 'status');
    if (filter.due !== 'any') chip(DUE_NAMES[filter.due], 'due');
    if (filter.day) chip('Due ' + dateOf(filter.day).toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'}), 'day');
    if (filter.source !== 'any') chip(filter.source === 'local' ? SOURCE_LOCAL : filter.source, 'source');
    if (filter.project) chip('Project: ' + filter.project, 'project');
    if (filter.starred) chip('Starred', 'starred');
    mineResults.replaceChildren();
    if (!allRows.length && (waitingForTasks() || taskProblem())) {
      el('p', mineResults, waitingForTasks() ? 'Loading your tasks…' : 'Chaser tasks unavailable', 'hubMuted mineCount');
      return;
    }
    el('p', mineResults, list.length === 1 ? '1 task' : list.length + ' tasks', 'hubMuted mineCount');
    if (!list.length) {
      emptyNote(mineResults, 'No tasks match', W.isDefault(filter) ? 'Use New task to add one.' : 'Change or reset the filters.',
        W.isDefault(filter) ? null : () => mineReset.click(), 'Reset filters');
      return;
    }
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
        if (!hideAction) groupedRows(mineResults, urgent);
        const later = openRows.filter(r => !attention(r));
        if (later.length) groupedRows(mineResults, later, undefined, GROUPS, true);
      } else if (openRows.length) groupedRows(mineResults, openRows);
      if (done.length) groupedRows(mineResults, done, () => 'done', {done: 'Completed'}, true).classList.add('hubSection');
    } else {
      // A fixed order for status; projects by name with "No project" and Completed last. Stable within a group.
      const ACK = ['Needs acknowledgment', 'Acknowledged', 'Open', 'Completed'];
      const of = groupBy === 'ack' ? r => r.done ? 'Completed' : !liveTask(r) ? 'Open' : r.acknowledged ? 'Acknowledged' : 'Needs acknowledgment'
        : r => r.done ? 'Completed' : r.project || 'No project';
      const rank = g => groupBy === 'ack' ? ACK.indexOf(g) : g === 'Completed' ? 2 : g === 'No project' ? 1 : 0;
      const sorted = [...openRows, ...done].map((r, i) => ({r, i, g: of(r)}))
        .sort((a, b) => rank(a.g) - rank(b.g) || a.g.localeCompare(b.g) || a.i - b.i).map(x => x.r);
      groupedRows(mineResults, sorted, of, {});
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
    if (sources.length) radios('Source', 'source', [['any', 'Any source'], ['local', SOURCE_LOCAL], ...sources.map(s => [s, s])]);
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
  function step(delta) {
    selectedDay = delta === 0 ? W.localKey(new Date()) : calMode === 'month' ? W.addMonths(selectedDay, delta) : W.addDays(selectedDay, 7 * delta);
    redrawFocusing(delta < 0 ? 'cal:prev' : delta > 0 ? 'cal:next' : 'cal:today');
  }
  function renderCalendar() {
    const bar = el('div', grid, null, 'calBar');
    const period = el('h1', bar, periodText(), 'calPeriod');
    period.setAttribute('aria-live', 'polite');
    const stepBox = el('div', bar, null, 'calSteps');
    const unit = calMode === 'month' ? 'month' : 'week';
    focusKey(iconButton(stepBox, ICONS.back, 'Previous ' + unit, () => step(-1)), 'cal:prev');
    focusKey(button(stepBox, 'Today', () => step(0), 'ghost calToday'), 'cal:today').title = 'Go to today';
    focusKey(iconButton(stepBox, ICONS.next, 'Next ' + unit, () => step(1)), 'cal:next');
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
    focusKey(button(end, calMode === 'month' ? 'View the week' : 'Back to month', () => {
      calMode = calMode === 'month' ? 'week' : 'month';
      redrawFocusing('cal:mode');
    }, 'ghost calMode'), 'cal:mode');
    const add = focusKey(iconButton(end, ICONS.plus, 'Add for ' + W.fullDate(selectedDay), e => addMenu(e.currentTarget, selectedDay), 'primary'), 'cal:add');
    add.setAttribute('aria-haspopup', 'menu');
    if (calMode === 'month') renderMonth(); else renderWeek();
  }
  function statusMenu(anchor) {
    const box = pop(anchor, 'hubMenu calStatusPop', 'Church calendar');
    el('h3', box, 'Church calendar', 'hubPopTitle');
    el('p', box, `Connected to ${calendarName()}.`);
    el('p', box, calendarRows.length ? `Reads tagged VF deadlines from it: ${calendarRows.length} right now.` : CALENDAR_EMPTY);
    if (calendarRead) el('p', box, (calendarStale ? 'Last good read at ' : 'Last read at ') + readTime() + '.', 'hubMuted');
    if (calendarStale) el('p', box, 'Couldn’t read it just now: ' + calendarStale, 'hubSource failed');
    const actions = el('div', box, null, 'hubPopActions');
    const act = (label, run, cls = 'ghost') => button(actions, label, () => { closePops(); run(); }, cls);
    act('Read again', () => calendarRequest('retry'), 'primary').dataset.first = '';
    if (bridge()) {
      act('Change calendar', () => calendarRequest('change'));
      act('Disconnect', () => calendarRequest('disconnect'));
    }
    place(box, anchor);
  }
  function itemButton(parent, item, cls) {
    const overdue = item.kind === 'task' && item.day < today;
    const b = button(parent, '', e => {
      e.stopPropagation();
      if (item.kind === 'service') serviceDetail(item.service, e.currentTarget);
      else detail(item.row, e.currentTarget);
    }, cls + ' ' + item.kind + (overdue ? ' overdue' : ''));
    focusKey(b, 'item:' + item.id);
    // An all-day deadline gets a short leading stroke; a service its real time. Overdue says so in text too.
    if (overdue) el('span', b, '!', 'calFlag');
    if (item.time) el('span', b, clock(item.time), 'calTime');
    el('span', b, item.title, 'calTitle');
    const label = `${item.title}${item.time ? ', ' + clock(item.time) : ', all day'}${overdue ? ', overdue' : ''}${item.row?.source ? ', from ' + item.row.source : ''}`;
    b.setAttribute('aria-label', label);
    b.title = (item.time ? clock(item.time) + ' ' : '') + item.title;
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
    here.forEach((item, i) => { const b = itemButton(list, item, 'calItem wide'); if (!i) b.dataset.first = ''; });
    const actions = el('div', box, null, 'hubPopActions');
    button(actions, 'View the week', () => { closePops(false); selectedDay = key; calMode = 'week'; redrawFocusing('cal:mode'); }, 'ghost');
    const add = button(actions, 'Add…', e => addMenu(e.currentTarget, key), 'ghost');
    add.setAttribute('aria-haspopup', 'menu');
    if (!here.length) add.dataset.first = '';
    place(box, anchor);
  }

  // Month: complete weeks, titles inside the dates, "+N more" counted from the room each cell really has.
  let monthBody = null, monthRoom = -1;
  function renderMonth() {
    const weeks = W.monthWeeks(selectedDay);
    const box = el('div', grid, null, 'calMonth');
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
        const n = (itemsByDay[key] || []).length;
        const num = focusKey(button(cell, String(+key.slice(8)), e => { e.stopPropagation(); showDay(key, e.currentTarget); }, 'calNum'), 'day:' + key);
        num.setAttribute('aria-label', W.fullDate(key) + (n ? `, ${n} scheduled` : ', nothing scheduled') + (key === today ? ', today' : ''));
        num.setAttribute('aria-haspopup', 'dialog');
        if (key === today) num.setAttribute('aria-current', 'date');
        num.onkeydown = e => dayKeys(e, key);
        el('div', cell, null, 'calItems');
        // Empty space selects the date. It never creates anything.
        cell.onclick = () => select(key);
      }
    }
    markSelected();
    monthRoom = -1;
  }
  function markSelected() {
    for (const cell of grid.querySelectorAll('.calCell')) {
      const on = cell.dataset.day === selectedDay;
      cell.classList.toggle('selected', on);
      cell.setAttribute('aria-selected', String(on));
      cell.querySelector('.calNum').tabIndex = on ? 0 : -1;
    }
    const add = grid.querySelector('[data-focus="cal:add"]');
    if (add) { add.title = 'Add for ' + W.fullDate(selectedDay); add.setAttribute('aria-label', add.title); }
  }
  function select(key) {
    if (key === selectedDay) return;
    const moved = !W.sameMonth(key, selectedDay);
    selectedDay = key;
    if (moved && calMode === 'month') render();   // an adjacent month's date opens that month
    else markSelected();
  }
  function showDay(key, anchor) {
    if (!opening(anchor)) return;
    const moved = calMode === 'month' && !W.sameMonth(key, selectedDay);
    select(key);
    openDay(key, moved ? grid.querySelector(`[data-focus="day:${key}"]`) : anchor);
  }
  // Arrows move a day or a week, Home/End to the week's ends, Page Up/Down a month; Enter opens the day.
  function dayKeys(e, key) {
    const moves = {ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7};
    let next = '';
    if (e.key in moves) next = W.addDays(key, moves[e.key]);
    else if (e.key === 'Home') next = W.weekStart(key);
    else if (e.key === 'End') next = W.addDays(W.weekStart(key), 6);
    else if (e.key === 'PageUp' || e.key === 'PageDown') next = W.addMonths(key, e.key === 'PageUp' ? -1 : 1);
    if (!next) return;
    e.preventDefault();
    select(next);
    grid.querySelector(`[data-focus="day:${next}"]`)?.focus({preventScroll: true});
  }
  // How many titles fit, measured from the real cell and line heights. Only redone when that number changes.
  function fillMonth(force) {
    if (!monthBody?.isConnected) return;
    const cell = monthBody.querySelector('.calCell'), list = cell?.querySelector('.calItems');
    if (!cell || !cell.clientHeight) return;
    const probe = el('button', list, 'Ag', 'calItem');
    const line = probe.offsetHeight + parseFloat(getComputedStyle(list).rowGap || 0);
    probe.remove();
    const room = Math.max(0, Math.floor((list.clientHeight + parseFloat(getComputedStyle(list).rowGap || 0)) / Math.max(1, line)));
    if (!force && room === monthRoom) return;
    monthRoom = room;
    const had = monthBody.contains(document.activeElement) ? document.activeElement.dataset.focus : '';
    for (const c of monthBody.querySelectorAll('.calCell')) {
      const box = c.querySelector('.calItems'), key = c.dataset.day, here = itemsByDay[key] || [];
      const fit = W.cellFit(here.length, room);
      box.replaceChildren();
      here.slice(0, fit.show).forEach(item => itemButton(box, item, 'calItem'));
      if (fit.more) {
        const more = focusKey(button(box, fit.show ? `+${fit.more} more` : (fit.more === 1 ? '1 item' : fit.more + ' items'),
          e => { e.stopPropagation(); showDay(key, e.currentTarget); }, 'calMore'), 'more-day:' + key);
        more.setAttribute('aria-label', `${fit.more} more on ${W.fullDate(key)}`);
        more.setAttribute('aria-haspopup', 'dialog');
      }
    }
    if (had) monthBody.querySelector(`[data-focus="${CSS.escape(had)}"]`)?.focus({preventScroll: true});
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
      const head = focusKey(button(col, '', () => { selectedDay = key; weekNarrow ? render() : markWeek(); }, 'calDayHead'), 'wday:' + key);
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
    if (view !== 'Home' || page !== 'home' || !listNode || !footNode || !canvas.clientHeight) return;
    const rows = [...listNode.querySelectorAll('.hubRow')];
    const work = listNode.closest('.hubWork');
    const service = !!asideNode.querySelector('.hubService');
    for (const node of listNode.children) node.hidden = false;
    footNode.hidden = false;
    moreButton.textContent = 'View all ' + lastQueue.length;
    // Measured at the final width (with the next service beside it when there's room). Reflowed titles must
    // never push the footer under the dock.
    const wide = canvas.clientWidth >= 880 && canvas.clientHeight >= 385;
    work.classList.toggle('withAside', wide && service);
    asideNode.hidden = !(wide && service);
    const count = (() => {
      const top = listNode.getBoundingClientRect().top;
      let prev = top;
      const entries = rows.map(r => {
        const b = r.getBoundingClientRect().bottom;
        const entry = {head: 0, row: b - prev};
        prev = b;
        return entry;
      });
      const footer = footNode.getBoundingClientRect().bottom - prev;
      // Upcoming's full titles get up to 40% of the height; any more scrolls below rather than hiding Today.
      const reserve = [...work.querySelectorAll('.hubSource, .hubUpcoming')].reduce((s, n) =>
        s + (n.matches('.hubUpcoming') ? Math.min(n.offsetHeight, canvas.clientHeight * .4) : n.offsetHeight) + 10, 0);
      return W.fitCount(entries, canvas.clientHeight - (top - canvas.getBoundingClientRect().top + canvas.scrollTop) - reserve - 3, footer);
    })();
    const focused = rows.findIndex(r => r.contains(document.activeElement));
    if (focused >= count) rows[count - 1]?.querySelector('button')?.focus({preventScroll: true});
    rows.forEach((r, i) => {
      r.hidden = i >= count;
      if (r.hubHead) r.hubHead.hidden = i >= count;
    });
    // The featured "To acknowledge" task is on screen above the list: View all counts it, "more" doesn't.
    const rest = lastShown.length - count;
    const hiddenToday = lastShown.slice(count).filter(r => r.bucket === 'today').length;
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
  window.addEventListener('resize', () => { if (pops.length) closePops(false); if (page === 'home') placeMark(); });
  // Popovers are fixed to the window: when the page scrolls under them they'd drift from what opened them.
  canvas.addEventListener('scroll', () => { if (pops.length) closePops(false); }, {passive: true});

  window.vf.renderHome = render;
  window.vf.reloadHome = load;   // the tests' pretend server changes synced work, then reads it again
  // Never watch Home's class to tidy up on leaving: 1.26.0 did, and the cleanup's own class write woke that
  // watcher again, forever, freezing the app. interface.js tab() calls vf.leaveHome if anything needs it.

  // A new day (after sleep or at midnight) redraws the labels and order, but never under an edit.
  setInterval(() => {
    if (W.localKey(new Date()) === today || page !== 'home' || dialog.open || saving || pops.length) return;
    if (grid.contains(document.activeElement)) return;
    render();
  }, 30000);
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
     a second), never under an open detail, editor or save. New assignments show on the next good read. */
  function chaserPoll(returning = false, now = Date.now()) {
    if (!chaser.connected || restoring || chaserBusy() || document.hidden || pops.length || dialog.open || saving) return false;
    if (!W.chaserRefreshDue({now, ...chaserClock, returning})) return false;
    chaserClock.lastTry = now;
    sendChaser('refresh');
    return true;
  }
  window.vf.chaserPoll = chaserPoll;
  window.vf.chaserClock = chaserClock;
  setInterval(() => chaserPoll(false), 30000);
  window.addEventListener('focus', () => chaserPoll(true));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) chaserPoll(true); });
  const refreshCalendar = () => calendarRequest('refresh');
  refreshCalendar();
  window.addEventListener('focus', refreshCalendar);
  setInterval(refreshCalendar, 300000);
})();
