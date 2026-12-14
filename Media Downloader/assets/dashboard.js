// Home: "Today", one ordered list of this person's tasks, plus Projects, Services and Calendar. The server owns
// persistence because the web view's port changes on launch; the ordering rules are in work.js (VFWork).
(() => {
  const W = window.VFWork;
  const ICONS = {
    'All tasks': 'M3 3h18v18H3Z M7 12l3 3 7-7',
    Projects: 'M4 6h16 M4 12h16 M4 18h10',
    Services: 'M2 7l10-5 10 5-10 5Z M2 12l10 5 10-5 M2 17l10 5 10-5',
    Calendar: 'M3 5h18v16H3Z M3 10h18 M8 3v4 M16 3v4',
    // A folder with an arrow just above its top-right corner. The folder's corner is left out around the
    // arrow, so a gap separates them (asks which folder to open, starting in the download folder).
    folder: 'M14 8h-4l-2-3H2v15h18v-9 M16 10l6-6 M17 4h5v5',
    profile: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21v-2a8 6 0 0 1 16 0v2Z',
  };
  const GROUPS = {overdue: 'Overdue', today: 'Today', upcoming: 'Upcoming', none: 'No date'};
  const steps = ['Confirm the service order', 'Check slides and lyrics', 'Test audio', 'Check cameras and stream', 'Confirm recording is ready'];
  let selectedProject = '', view = 'Home', state = null, loadError = '', saving = false, fullScreen = false;
  let today = W.localKey(new Date()), focusAfter = null;
  const home = $('homeTab'), grid = $('hubGrid'), dialog = $('hubDialog'), nav = $('hubNav');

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
  }

  // ---- Errors: a failed save keeps what was there, says so, and offers a reload ----
  function error(e) {
    const box = $('hubError');
    box.replaceChildren();
    if (!e) return;
    el('span', box, e.message || String(e));
    button(box, 'Reload', () => { box.replaceChildren(); load(); }, 'ghost');
  }
  async function load() {
    try {
      state = await api('/dashboard', {});
      loadError = '';
      error(null);
    } catch (e) { loadError = e.message || 'The planner couldn’t be read.'; }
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
      if (dialog.open) $('hubFormError').textContent = e.message + ' Nothing was changed.';
      else error(new Error(e.message + ' Nothing was changed.'));
      focusAfter = null;
    } finally {
      saving = false;
      grid.inert = false;
      render();
    }
    return ok;
  }

  // ---- The task and service dialog ----
  const projects = () => [...new Set((state?.tasks || []).map(t => t.project).filter(Boolean))];
  function edit(key, item, project = '') {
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
      if (profile) return save(next => next.displayName = title);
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

  // Keep button hit areas stationary. Only the inner artwork responds to proximity.
  const canvas = $('hubContent');
  const destinations = ['All tasks', 'Projects', 'Services', 'Calendar'];
  const dock = destinations.map(name => {
    const control = button(nav, '', () => open(view === name ? 'Home' : name), 'hubNavItem');
    control.dataset.view = name;
    const face = el('span', control, name, 'hubFace');
    icon(face, ICONS[name]);
    return control;
  });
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
  window.vf.leaveHome = clearHover;
  let month = new Date(), selectedDay = '';
  const ORDER = ['Home', ...destinations];
  function open(name, target) {
    const fromView = view, wasHome = page === 'home';
    selectedProject = name === 'Projects' && target ? target : '';
    if (name === 'Calendar' && target) {
      weekMode = false;
      selectedDay = target;
      month = new Date(target + 'T12:00');
    } else if (name === 'Calendar' && (view !== name || !selectedDay)) {
      weekMode = true;
      month = new Date();
      selectedDay = W.localKey(month);
    }
    view = name;
    canvas.scrollTop = 0;
    // tab calls renderHome even when already inside the planner.
    tab('home');
    // Within Home, the new view cascades in like a page does, from the side it sits on in the row below.
    // Coming from another page, tab() already did that.
    if (wasHome && fromView !== name) window.vf.enterView?.(ORDER.indexOf(name) < ORDER.indexOf(fromView) ? 1 : -1);
  }
  $('brandHome').onclick = $('homeNav').onclick = () => open('Home');

  document.addEventListener('keydown', e => {
    if (page !== 'home' || dialog.open || e.defaultPrevented) return;
    if (e.key === 'Escape') {
      if (view !== 'Home') { open('Home'); $('homeNav').focus(); }
    }
    const i = dock.indexOf(document.activeElement);
    if (i >= 0 && ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
      e.preventDefault();
      dock[(i + (e.key === 'ArrowLeft' ? -1 : 1) + dock.length) % dock.length].focus();
    }
  });

  // ---- Rows ----
  function taskRow(parent, row, list) {
    const item = el('div', parent, null, 'hubRow');
    item.setAttribute('role', 'listitem');
    const box = el('input', item);
    box.type = 'checkbox';
    box.checked = row.done;
    box.disabled = row.readOnly || saving;
    box.setAttribute('aria-label', (row.done ? 'Reopen: ' : 'Complete: ') + row.title);
    box.onchange = () => {
      const at = list.indexOf(row);
      focusAfter = row.done ? null : {list: list === lastQueue ? 'queue' : 'other', index: at};
      save(next => { const t = next.tasks.find(t => t.id === row.id); if (t) t.done = !row.done; });
    };
    const text = el('div', item, null, 'hubText');
    const title = button(text, row.title, () => row.readOnly ? (row.link && window.open(row.link, '_blank', 'noopener')) : edit('tasks', row.task), 'hubTitle');
    title.title = row.title;
    if (row.done) title.classList.add('hubDone');
    const meta = [row.project, row.source && row.source + (row.readOnly ? ' · read only' : '')].filter(Boolean);
    if (meta.length) el('div', text, meta.join(' · '), 'hubMeta');
    if (row.due && !row.done) {
      const due = el('span', item, W.dueLabel(row.due, today), 'hubDue' + (row.bucket === 'overdue' ? ' overdue' : row.bucket === 'today' ? ' today' : ''));
      due.title = 'Due ' + W.fullDate(row.due);
      title.setAttribute('aria-description', 'Due ' + W.fullDate(row.due) + (row.bucket === 'overdue' ? ', overdue' : ''));
    }
    return item;
  }
  // Open rows under date headings (only when there is more than one kind), in queue order.
  function groupedRows(parent, list) {
    const holder = el('div', parent, null, 'hubList');
    holder.setAttribute('role', 'list');
    const kinds = new Set(list.map(r => r.bucket));
    let last = '';
    for (const row of list) {
      let head = null;
      if (kinds.size > 1 && row.bucket !== last) head = el('h2', holder, GROUPS[row.bucket], 'hubGroup' + (row.bucket === 'overdue' ? ' overdue' : ''));
      last = row.bucket;
      const node = taskRow(holder, row, list);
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

  // ---- Services (unchanged in substance: a local schedule with a five-step checklist) ----
  const date = s => new Date(s.when);
  const day = d => d.toLocaleDateString(undefined, {weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'});
  const hour = s => date(s).toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'});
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
    el('small', card, s.checks.filter(Boolean).length + ' of 5 ready', 'hubMuted');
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
  let lastQueue = [], listNode = null, moreButton = null, asideNode = null;
  function render() {
    const now = new Date();
    today = W.localKey(now);
    const isHome = view === 'Home';
    $('hubDate').textContent = now.toLocaleDateString(undefined, {weekday: 'long', month: 'long', day: 'numeric'});
    $('hubTitle').textContent = isHome ? 'Today' : view === 'Projects' && selectedProject ? selectedProject : view;
    profileButton.title = state?.displayName || 'Set your name';
    profileButton.setAttribute('aria-label', 'Profile: ' + profileButton.title);
    profileButton.disabled = !state || saving;
    $('hubReturn').hidden = isHome;
    for (const node of dock) {
      const current = !isHome && node.dataset.view === view;
      node.title = current ? 'Click again to return Home' : node.dataset.view;
      node.setAttribute('aria-label', current ? view + ', click again to return Home' : node.dataset.view);
      if (current) node.setAttribute('aria-current', 'page'); else node.removeAttribute('aria-current');
    }
    const service = view === 'Services' || view === 'Calendar';
    const create = $('hubNew');
    create.textContent = service ? '+ Add service' : '+ New task';
    create.onclick = () => {
      if (!service) return edit('tasks', null, view === 'Projects' ? selectedProject : '');
      edit('services');
      if (view === 'Calendar' && selectedDay) $('hubTime').value = selectedDay + 'T09:00';
    };
    create.disabled = !state || saving;
    grid.replaceChildren();
    listNode = moreButton = asideNode = null;
    grid.className = 'hub-' + view.toLowerCase().replace(/\s+/g, '-');
    if (!state) {
      create.hidden = false;
      if (loadError) emptyNote(grid, 'Your work couldn’t be loaded', loadError, () => { loadError = ''; render(); load(); }, 'Try again');
      else el('p', grid, 'Loading your work…', 'hubMuted hubLoading');
      return;
    }
    const all = W.rows(state.tasks, [...(state.remote || []), ...calendarRows]);
    const queue = W.queue(all, today);
    allOpen = queue;
    lastQueue = isHome ? queue.filter(t => t.bucket === 'overdue' || t.bucket === 'today') : queue;
    create.hidden = isHome && !all.length;
    if (isHome) renderHome(all, lastQueue, now);
    else if (view === 'All tasks') renderAll(all, queue);
    else if (view === 'Projects') renderProjects(all);
    else if (view === 'Calendar') renderCalendar();
    else renderServices(now);
    restoreFocus();
    // WebKit can suspend animation frames for an inactive window. Fit the new
    // content on first layout too, so it is already usable when the window appears.
    if (isHome) fitNow();
  }

  function sourceLine(parent) {

    for (const s of state.sources || []) {
      if (s.state === 'not-connected') continue;
      const line = el('p', parent, null, 'hubSource' + (s.state === 'error' ? ' failed' : ''));
      el('span', line, s.state === 'error' ? `${s.name} couldn’t refresh. Showing what it had before.`
        : s.state === 'stale' ? `${s.name}: last updated ${s.updated || 'a while ago'} (not current).`
        : `${s.name}: updated ${s.updated || ''}`);
      if (s.state !== 'connected') button(line, 'Retry', load, 'ghost');
    }
  }

  function renderHome(all, queue, now) {
    if (!all.length && !fullScreen) {
      emptyNote(grid, 'Nothing on your list yet', 'Add a task with a due date to see what’s next.',
        () => edit('tasks'), 'Add your first task');
      sourceLine(grid);
      return;
    }
    const work = el('div', grid, null, 'hubWork');
    const main = el('section', work, null, 'hubMain');
    main.setAttribute('aria-label', 'Today');
    if (!all.length) {
      emptyNote(main, 'No tasks yet', 'Add a task to get started.', () => edit('tasks'), 'Add a task');
     } else if (!queue.length && allOpen.length) {
      emptyNote(main, 'Nothing due today', 'Upcoming and undated work is in All tasks.', () => open('All tasks'), 'View all tasks');
    } else if (!queue.length) {
      const done = W.completed(all).length;
      emptyNote(main, 'All done', 'You can reopen completed tasks in All tasks.',
        () => open('All tasks'), `View completed (${done})`).classList.add('hubCalm');
    } else {
      listNode = groupedRows(main, queue);
      listNode.querySelector('.hubRow').classList.add('lead');
      moreButton = button(main, '', () => open('All tasks'), 'hubMore');
    }
    sourceLine(main);
    asideNode = el('aside', work, null, 'hubAside');
    asideNode.setAttribute('aria-label', 'Coming up');
    if (fullScreen) return overview(work, all, now);
    const next = upcomingServices(now)[0];
    if (next) {
      work.classList.add('withAside');
      const line = button(asideNode, '', () => open('Services'), 'hubService');
      el('span', line, 'Next service', 'hubLabel');
      el('strong', line, next.title);
      el('span', line, `${date(next).toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'})} · ${hour(next)} · ${next.checks.filter(Boolean).length} of 5 ready`, 'hubMuted');
    }
  }

  // ---- Full screen: every panel at once ----
  function overviewPanel(work, name) {
    const box = el('section', work, null, 'hubOverview');
    box.setAttribute('aria-label', name);
    const head = button(box, '', () => open(name), 'hubOverviewHead');
    icon(head, ICONS[name]);
    el('span', head, name);
    el('span', head, '›', 'hubChevron');
    return box;
  }
  function overview(work, all, now) {
    work.classList.add('overview');
    asideNode.hidden = true;
    // Projects: each with how many tasks are open; a click opens it.
    const projectBox = overviewPanel(work, 'Projects');
    const names = projects();
    if (!names.length) el('p', projectBox, 'No projects yet. Give a task a project name to group it.', 'hubMuted');
    for (const name of names.slice(0, 8)) {
      const openCount = all.filter(r => r.project === name && !r.done).length;
      const row = button(projectBox, '', () => open('Projects', name), 'hubOverviewRow');
      el('span', row, name);
      el('small', row, openCount ? openCount + ' open' : 'all done', 'hubMuted');
    }
    if (names.length > 8) button(projectBox, `All ${names.length} projects`, () => open('Projects'), 'hubMore');
    // Services: the next one, with its checklist to tick off right here.
    const serviceBox = overviewPanel(work, 'Services');
    const next = upcomingServices(now)[0];
    if (!next) el('p', serviceBox, 'No services coming up.', 'hubMuted');
    else {
      el('strong', serviceBox, next.title, 'hubOverviewTitle');
      el('span', serviceBox, `${date(next).toLocaleDateString(undefined, {weekday: 'long', month: 'short', day: 'numeric'})} · ${hour(next)}`, 'hubMuted');
      const meter = el('div', serviceBox, null, 'hubMeter');
      for (const ready of next.checks) el('i', meter, '', ready ? 'ready' : '');
      steps.forEach((step, i) => {
        const row = el('label', serviceBox, null, 'hubCheck');
        const box = el('input', row);
        box.type = 'checkbox';
        box.checked = next.checks[i];
        box.onchange = () => save(n => n.services[state.services.indexOf(next)].checks[i] = !next.checks[i]);
        el('span', row, step);
      });
    }
    // Calendar: this month, with today and the days that have something; then the next few things.
    const calendarBox = overviewPanel(work, 'Calendar');
    const events = agenda();
    const days = el('div', calendarBox, null, 'hubMiniMonth');
    const first = new Date(now.getFullYear(), now.getMonth(), 1, 12);
    el('span', days, now.toLocaleDateString(undefined, {month: 'long', year: 'numeric'}), 'hubMiniTitle');
    for (let d = 0; d < 7; d++) el('small', days, new Date(2023, 0, 1 + d).toLocaleDateString(undefined, {weekday: 'narrow'}));
    for (let d = new Date(first); d.getMonth() === first.getMonth(); d.setDate(d.getDate() + 1)) {
      const key = W.localKey(d);
      const count = events.filter(e => e.key === key).length;
      const cell = button(days, String(d.getDate()), () => open('Calendar', key), 'hubMiniDay');
      if (d.getDate() === 1) cell.style.gridColumnStart = String(d.getDay() + 1);
      if (key === today) cell.setAttribute('aria-current', 'date');
      if (count) cell.classList.add('hasEvents');
      cell.setAttribute('aria-label', W.fullDate(key) + (count ? ', ' + count + ' scheduled' : ''));
    }
    const soon = events.filter(e => e.key >= today).slice(0, 5);
    if (!soon.length) el('p', calendarBox, 'No upcoming deadlines or services.', 'hubMuted');
    for (const e of soon) {
      const row = button(calendarBox, '', () => open('Calendar', e.key), 'hubOverviewRow');
      el('span', row, e.title);
      el('small', row, W.dueLabel(e.key, today), 'hubMuted');
    }
  }


  function renderAll(all, queue) {
    const main = el('section', grid, null, 'hubMain');
    main.setAttribute('aria-label', 'All tasks');
    if (!all.length) emptyNote(main, 'No tasks yet', 'Use New task to add one.');
    else if (!queue.length) el('p', main, 'Nothing open.', 'hubMuted');
    else groupedRows(main, queue);
    const done = W.completed(all);
    if (done.length) {
      el('h2', main, `Completed (${done.length})`, 'hubGroup hubSection');
      const holder = el('div', main, null, 'hubList');
      holder.setAttribute('role', 'list');
      for (const row of done) taskRow(holder, row, done);
    }
    el('p', main, 'Local tasks stay on this Mac. Open synced deadlines in Slack to update them.', 'hubMuted hubFootnote');
  }

  function renderProjects(all) {
    const names = projects();
    const main = el('section', grid, null, 'hubMain');
    main.setAttribute('aria-label', 'Projects');
    if (!names.length) {
      emptyNote(main, 'No projects yet', 'Give a task a project name to group your work here.');
      return;
    }
    if (selectedProject && names.includes(selectedProject)) {
      button(main, '‹ All projects', () => { open('Projects'); window.vf.enterView?.(1); }, 'ghost hubBack');
      const rows = all.filter(r => r.project === selectedProject);
      const open = W.queue(rows, today);
      if (open.length) groupedRows(main, open); else el('p', main, 'Nothing open in this project.', 'hubMuted');
      const done = W.completed(rows);
      if (done.length) {
        el('h2', main, `Completed (${done.length})`, 'hubGroup hubSection');
        const holder = el('div', main, null, 'hubList');
        for (const row of done) taskRow(holder, row, done);
      }
      return;
    }
    const holder = el('div', main, null, 'hubList');
    for (const name of names) {
      const list = all.filter(r => r.project === name);
      const row = button(holder, '', () => { open('Projects', name); window.vf.enterView?.(-1); }, 'hubRow hubProjectRow');
      el('strong', row, name);
      el('span', row, `${list.filter(t => t.done).length} of ${list.length} done`, 'hubDue');
    }
  }

  // A single calendar drawing from dated work and the existing local schedule.
  function agenda() {
    const items = allOpen.filter(t => t.due).map(t => ({key: t.due, title: t.title, task: t}));
    for (const s of state.services) items.push({key: s.when.slice(0, 10), title: s.title, service: s});
    return items.sort((a, b) => (a.service?.when || a.key).localeCompare(b.service?.when || b.key));
  }
  function agendaRow(agendaBox, e) {
    const row = button(agendaBox, '', () => {
      if (e.service) edit('services', e.service);
      else if (!e.task.readOnly) edit('tasks', e.task.task);
      else if (e.task.link) window.open(e.task.link, '_blank', 'noopener');
    }, 'agendaItem');
    row.disabled = !!e.task?.readOnly && !e.task.link;
    el('strong', row, e.title);
    el('small', row, e.service ? hour(e.service) + ' · Service' : e.task.source || e.task.project || 'Task');
  }
  let calendarRows = [], calendarStatus = '', weekMode = true, allOpen = [];
  function calendarRequest(action) {
    window.webkit?.messageHandlers?.churchCalendar?.postMessage(action);
  }
  window.vfCalendarResult = ({status, rows}) => {
    if (calendarStatus === status && JSON.stringify(calendarRows) === JSON.stringify(rows)) return;
    calendarStatus = status;
    calendarRows = rows;
    if (page !== 'home' || saving) return;
    if (dialog.open) dialog.addEventListener('close', render, {once:true});
    else render();
  };
  function renderWeek(events) {
    const box = el('section', grid, null, 'weekBox monthBox');
    const head = el('header', box);
    const start = new Date(selectedDay + 'T12:00');
    start.setDate(start.getDate() - (start.getDay() + 6) % 7);
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    el('h2', head, new Intl.DateTimeFormat(undefined, {month:'short',day:'numeric',year:'numeric'}).formatRange(start,end));
    for (const [delta, label, title] of [[-1,'‹','Previous week'],[0,'Today','Today'],[1,'›','Next week']]) {
      const b = button(head, label, () => {
        month = delta ? new Date(selectedDay + 'T12:00') : new Date();
        month.setDate(month.getDate() + delta * 7);
        selectedDay = W.localKey(month);
        render();
        $('weekStep' + delta).focus({preventScroll:true});
      }, 'ghost');
      b.id = 'weekStep' + delta;
      b.setAttribute('aria-label', title);
    }
    for (let d = new Date(start); d <= end; d.setDate(d.getDate()+1)) {
      const key = W.localKey(d);
      const line = el('section', box, null, 'weekDay');
      const label = el('strong', line, d.toLocaleDateString(undefined,{weekday:'short',day:'numeric',month:'short'}));
      if (key === today) label.setAttribute('aria-current','date');
      const list = el('div', line, null, 'dayAgenda');
      for (const e of events) if (e.key === key) agendaRow(list, e);
      if (!list.childElementCount) el('span', list, '—', 'hubMuted');
      const add = button(line, '+', () => { edit('tasks'); $('hubDue').value = key; }, 'ghost');
      add.title = 'Add task for ' + W.fullDate(key);
      add.setAttribute('aria-label', add.title);
    }
  }
  function renderCalendar() {
    const events = agenda();
    const bar = el('div', grid, null, 'calBar');
    for (const mode of ['Week', 'Month']) {
      button(bar, mode, () => {
        weekMode = mode === 'Week';
        month = new Date(selectedDay + 'T12:00');
        render();
      }, 'ghost').setAttribute('aria-pressed', weekMode === (mode === 'Week'));
    }
    if (window.webkit?.messageHandlers?.churchCalendar) {
      const linked = calendarStatus === 'connected';
      el('small', bar, linked ? calendarRows.length + ' VF deadlines' : calendarStatus, 'hubMuted');
      button(bar, linked ? 'Disconnect' : 'Connect calendar', () => calendarRequest(linked ? 'disconnect' : 'connect'), 'ghost');
    }
    if (weekMode) return renderWeek(events);
    const monthBox = el('section', grid, null, 'monthBox');
    const head = el('header', monthBox);
    el('h2', head, month.toLocaleDateString(undefined, {month:'long', year:'numeric'}));
    function move(delta) {
      month = delta ? new Date(month.getFullYear(), month.getMonth() + delta, 1, 12) : new Date();
      selectedDay = W.localKey(month);
      render();
      document.getElementById('monthStep' + delta)?.focus({preventScroll:true});
    }
    for (const [step, label, title] of [[-1,'‹','Previous month'], [0,'Today','Today'], [1,'›','Next month']]) {
      const b = button(head, label, () => move(step), 'ghost');
      b.id = 'monthStep' + step;
      b.setAttribute('aria-label', title);
    }
    const days = el('div', monthBox, null, 'monthDays');
    const first = new Date(month.getFullYear(), month.getMonth(), 1, 12);
    for (let d = 0; d < 7; d++) el('small', days, new Date(2023,0,1+d).toLocaleDateString(undefined,{weekday:'short'}));
    const agendaBox = el('section', grid, null, 'dayAgenda');
    function select(key) {
      selectedDay = key;
      for (const b of days.querySelectorAll('button')) b.setAttribute('aria-pressed', b.dataset.key === key);
      agendaBox.replaceChildren();
      el('h2', agendaBox, W.fullDate(key));
      const matches = events.filter(e => e.key === key);
      if (!matches.length) el('p', agendaBox, 'Nothing scheduled', 'muted');
      for (const e of matches) {
        agendaRow(agendaBox, e);
      }
      button(agendaBox, '+ New task', () => { edit('tasks'); $('hubDue').value = key; }, 'ghost');
    }
    for (let d = new Date(first); d.getMonth() === month.getMonth(); d.setDate(d.getDate()+1)) {
      const key = W.localKey(d);
      const count = events.filter(e => e.key === key).length;
      const cell = button(days, String(d.getDate()), () => select(key), 'dayButton');
      cell.dataset.key = key;
      if (d.getDate() === 1) cell.style.gridColumnStart = String(d.getDay()+1);
      if (key === today) cell.setAttribute('aria-current', 'date');
      if (count) cell.classList.add('hasEvents');
      cell.setAttribute('aria-label', W.fullDate(key) + (count ? ', ' + count + ' scheduled' : ''));
    }
    select(selectedDay || today);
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
    const boxes = [...grid.querySelectorAll('.hubRow input[type=checkbox]:not(:disabled)')];
    const target = boxes[Math.min(want.index, boxes.length - 1)];
    (target && !target.checked ? target : $('hubNew')).focus({preventScroll: true});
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
    fitNow();
  }
  function fitNow() {
    if (view !== 'Home' || page !== 'home' || !listNode || !moreButton || !canvas.clientHeight) return;
    const rows = [...listNode.querySelectorAll('.hubRow')];
    const work = listNode.closest('.hubWork');
    asideNode.querySelector('.hubComing')?.remove();
    const service = !!asideNode.querySelector('.hubService');
    for (const node of listNode.children) node.hidden = false;
    moreButton.hidden = false;
    moreButton.textContent = 'View all ' + lastQueue.length + ' open tasks';
    // Measure once without optional context, and again at the actual final width when
    // a day summary appears. Reflowed titles must never push the footer under the dock.
    function measure(hasAside) {
      work.classList.toggle('withAside', hasAside);
      asideNode.hidden = !hasAside;
      const top = listNode.getBoundingClientRect().top;
      let prev = top;
      const entries = rows.map(r => {
        const b = r.getBoundingClientRect().bottom;
        const entry = {head: 0, row: b - prev};
        prev = b;
        return entry;
      });
      const footer = moreButton.getBoundingClientRect().bottom - prev;
      const reserve = [...work.querySelectorAll('.hubSource')].reduce((s, n) => s + n.offsetHeight + 10, 0);
      return W.fitCount(entries, canvas.clientHeight - (top - canvas.getBoundingClientRect().top + canvas.scrollTop) - reserve - 3, footer);
    }
    const wide = !fullScreen && canvas.clientWidth >= 880 && canvas.clientHeight >= 385;
    let count = measure(wide && service);
    if (wide && !service && lastQueue[count]?.due) count = measure(true);
    const focused = rows.findIndex(r => r.contains(document.activeElement));
    if (focused >= count) rows[count - 1]?.querySelector('button')?.focus({preventScroll:true});
    rows.forEach((r, i) => {
      r.hidden = i >= count;
      if (r.hubHead) r.hubHead.hidden = i >= count;
    });
    const rest = lastQueue.length - count;
    moreButton.hidden = rest <= 0;
    moreButton.setAttribute('aria-label', 'View all ' + lastQueue.length + ' open tasks, ' + rest + ' not shown here');
    if (wide) {
      const days = W.comingUp(lastQueue.slice(count), today, 4);
      if (days.length) {
        const box = el('div', asideNode, null, 'hubComing');
        el('span', box, 'Coming up', 'hubLabel');
        for (const d of days) {
          const link = button(box, '', () => open('All tasks'), 'hubComingDay');
          el('span', link, d.label);
          el('span', link, d.count === 1 ? '1 task' : d.count + ' tasks', 'hubMuted');
          link.title = W.fullDate(d.due);
        }
      }
    }
  }
  // Only geometry outside the rows is observed, never the list being resized.
  const watch = new ResizeObserver(scheduleFit);
  watch.observe(canvas);
  watch.observe($('hubHead'));
  watch.observe($('hubError'));
  document.fonts?.ready.then(fitNow);
  window.addEventListener('focus', scheduleFit);

  window.vf.renderHome = render;
  // Never watch Home's class to tidy up on leaving: 1.26.0 did, and the cleanup's own class write woke that
  // watcher again, forever, freezing the app. interface.js tab() calls vf.leaveHome if anything needs it.

  // Full screen: Home shows every panel at once. The Mac app says when it enters or leaves full screen
  // (App.swift); elsewhere (the Windows preview) a window as big as the screen counts.
  let toldFullScreen = false;
  window.vf.setFullScreen = on => {
    toldFullScreen = true;
    setFull(!!on);
  };
  function setFull(on) {
    if (on === fullScreen) return;
    fullScreen = on;
    home.classList.toggle('hubFull', on);
    if (page === 'home' && view === 'Home') render();
  }
  window.addEventListener('resize', () => {
    if (!toldFullScreen) setFull(innerWidth >= screen.width - 1 && innerHeight >= screen.height - 1);
  });
  // A new day (after sleep or at midnight) redraws the labels and order, but never under an edit.
  setInterval(() => {
    if (W.localKey(new Date()) === today || page !== 'home' || dialog.open || saving) return;
    if (grid.contains(document.activeElement)) return;
    render();
  }, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && page === 'home') scheduleFit(); });
  view = 'Home';
  tab('home');
  render();
  load();
  const refreshCalendar = () => calendarRequest('refresh');
  refreshCalendar();
  window.addEventListener('focus', refreshCalendar);
  setInterval(refreshCalendar, 300000);
})();
