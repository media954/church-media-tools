// Home: "My work", one ordered list of this person's tasks, plus Projects, Services and Calendar. The server owns
// persistence because the web view's port changes on launch; the ordering rules are in work.js (VFWork).
(() => {
  const W = window.VFWork;
  const ICONS = {
    'All tasks': 'M3 3h18v18H3Z M7 12l3 3 7-7',
    Projects: 'M4 6h16 M4 12h16 M4 18h10',
    Services: 'M2 7l10-5 10 5-10 5Z M2 12l10 5 10-5 M2 17l10 5 10-5',
    Calendar: 'M3 5h18v16H3Z M3 10h18 M8 3v4 M16 3v4',
    folder: 'M2 5h8l2 3h10v12H2Z',
    profile: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21v-2a8 6 0 0 1 16 0v2Z',
  };
  const GROUPS = {overdue: 'Overdue', today: 'Today', upcoming: 'Upcoming', none: 'No date'};
  const steps = ['Confirm the service order', 'Check slides and lyrics', 'Test audio', 'Check cameras and stream', 'Confirm recording is ready'];
  let selectedProject = '', view = 'Home', state = null, loadError = '', saving = false;
  let today = W.localKey(new Date()), focusAfter = null, menuOpen = false;
  const home = $('homeTab'), grid = $('hubGrid'), dialog = $('hubDialog'), nav = $('hubNav'), menuButton = $('hubMenuButton');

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

  // ---- Navigation: a slim column on wide windows, a Workspace menu on small ones ----
  function open(name) {
    selectedProject = '';
    view = name;
    closeMenu(false);
    tab('home');
    $('workspace').scrollTop = 0;
    render();
  }
  $('brandHome').onclick = $('homeNav').onclick = () => open('Home');
  for (const name of ['All tasks', 'Projects', 'Services', 'Calendar']) {
    icon(button(nav, name, () => open(name), 'hubNavItem'), ICONS[name]);
  }
  el('hr', nav);
  const folderButton = button(nav, 'Open download folder', () => { closeMenu(false); api('/dashboard/destination', {}).catch(error); }, 'hubNavItem');
  icon(folderButton, ICONS.folder);
  const profileButton = button(nav, '', () => { closeMenu(false); if (state) edit('displayName'); }, 'hubNavItem hubProfile');
  icon(profileButton, ICONS.profile);
  const profileName = el('span', profileButton, '');

  function closeMenu(focus) {
    if (!menuOpen) return;
    menuOpen = false;
    nav.classList.remove('open');
    menuButton.setAttribute('aria-expanded', 'false');
    if (focus) menuButton.focus();
  }
  menuButton.onclick = () => {
    if (menuOpen) return closeMenu(true);
    menuOpen = true;
    nav.classList.add('open');
    menuButton.setAttribute('aria-expanded', 'true');
    (nav.querySelector('[aria-current=page]') || nav.querySelector('button')).focus();
  };
  nav.addEventListener('keydown', event => {
    if (!menuOpen) return;
    const items = [...nav.querySelectorAll('button:not(:disabled)')];
    const at = items.indexOf(document.activeElement);
    if (event.key === 'Escape') { event.preventDefault(); closeMenu(true); }
    else if (event.key === 'ArrowDown') { event.preventDefault(); items[(at + 1) % items.length].focus(); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); items[(at - 1 + items.length) % items.length].focus(); }
  });
  document.addEventListener('pointerdown', event => {
    if (menuOpen && !nav.contains(event.target) && !menuButton.contains(event.target)) closeMenu(false);
  });
  nav.addEventListener('focusout', event => {
    if (menuOpen && !nav.contains(event.relatedTarget) && event.relatedTarget !== menuButton && event.relatedTarget) closeMenu(false);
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
    $('hubTitle').textContent = isHome ? 'My work' : view === 'Projects' && selectedProject ? selectedProject : view;
    profileName.textContent = state?.displayName || 'Set your name';
    profileButton.disabled = !state || saving;
    for (const node of nav.querySelectorAll('.hubNavItem')) {
      const current = !isHome && node.textContent === view;
      if (current) node.setAttribute('aria-current', 'page'); else node.removeAttribute('aria-current');
    }
    menuButton.textContent = isHome ? 'Workspace' : 'Workspace: ' + view;
    const service = view === 'Services' || view === 'Calendar';
    const create = $('hubNew');
    create.textContent = service ? '+ Add service' : '+ New task';
    create.onclick = () => service ? edit('services') : edit('tasks', null, view === 'Projects' ? selectedProject : '');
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
    const all = W.rows(state.tasks, state.remote);
    const queue = W.queue(all, today);
    lastQueue = queue;
    create.hidden = isHome && !all.length;
    if (isHome) renderHome(all, queue, now);
    else if (view === 'All tasks') renderAll(all, queue);
    else if (view === 'Projects') renderProjects(all);
    else renderServices(now);
    restoreFocus();
    scheduleFit();
  }

  function sourceLine(parent) {
    // Only sources that are actually set up get a line; none is connected in this version.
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
    if (!all.length) {
      emptyNote(grid, 'Nothing on your list yet', 'Add the first thing you need to do. Give it a due date and it’s put in order for you.',
        () => edit('tasks'), 'Add your first task');
      sourceLine(grid);
      return;
    }
    const work = el('div', grid, null, 'hubWork');
    const main = el('section', work, null, 'hubMain');
    main.setAttribute('aria-label', 'My work');
    if (!queue.length) {
      const done = W.completed(all).length;
      emptyNote(main, 'All done', 'Nothing is open. Completed tasks stay in All tasks, where you can reopen them.',
        () => open('All tasks'), `View completed (${done})`).classList.add('hubCalm');
    } else {
      listNode = groupedRows(main, queue);
      listNode.querySelector('.hubRow').classList.add('lead');
      moreButton = button(main, '', () => open('All tasks'), 'hubMore');
    }
    sourceLine(main);
    asideNode = el('aside', work, null, 'hubAside');
    asideNode.setAttribute('aria-label', 'Coming up');
    const next = upcomingServices(now)[0];
    if (next) {
      const line = button(asideNode, '', () => open('Services'), 'hubService');
      el('span', line, 'Next service', 'hubLabel');
      el('strong', line, next.title);
      el('span', line, `${date(next).toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'})} · ${hour(next)} · ${next.checks.filter(Boolean).length} of 5 ready`, 'hubMuted');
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
    el('p', main, 'Tasks here are kept on this Mac. Chaser and Slack aren’t connected to Media Tools yet.', 'hubMuted hubFootnote');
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
      button(main, '‹ All projects', () => { selectedProject = ''; render(); }, 'ghost hubBack');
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
    holder.setAttribute('role', 'list');
    for (const name of names) {
      const list = all.filter(r => r.project === name);
      const row = button(holder, '', () => { selectedProject = name; render(); }, 'hubRow hubProjectRow');
      row.setAttribute('role', 'listitem');
      el('strong', row, name);
      el('span', row, `${list.filter(t => t.done).length} of ${list.length} done`, 'hubDue');
    }
  }

  function renderServices(now) {
    const services = [...state.services].sort((a, b) => date(a) - date(b));
    const upcoming = services.filter(s => date(s) >= now);
    if (!services.length) {
      emptyNote(grid, 'No services scheduled', 'Add a service to plan its checklist.');
      return;
    }
    if (view === 'Services') for (const s of [...upcoming, ...services.filter(s => date(s) < now).reverse()]) serviceCard(s);
    else {
      const card = panel('Service schedule');
      for (const s of services) button(card, day(date(s)) + ' · ' + hour(s) + ' · ' + s.title, () => edit('services', s), 'hubRow hubProjectRow');
    }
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
    const width = home.clientWidth;
    home.classList.toggle('hubCompact', width > 0 && width < 940);
    if (!home.classList.contains('hubCompact')) closeMenu(false);
    // The heading and New task line up with the list, not the whole width.
    const main = grid.querySelector('.hubMain');
    $('hubHead').style.maxWidth = main && !home.classList.contains('hubCompact') ? main.offsetWidth + 'px' : '';
    if (view !== 'Home' || page !== 'home' || !listNode || !moreButton) return;
    const workspace = $('workspace');
    if (!workspace.clientHeight) return;   // hidden: laid out again when shown
    const rows = [...listNode.querySelectorAll('.hubRow')];
    for (const node of listNode.children) node.hidden = false;
    moreButton.hidden = false;
    moreButton.textContent = `View all ${lastQueue.length} open tasks`;
    const pad = parseFloat(getComputedStyle(home).paddingBottom) || 0;
    const bottom = workspace.getBoundingClientRect().bottom - pad;
    const top = listNode.getBoundingClientRect().top;
    let prev = top;
    const entries = rows.map(r => {
      const b = r.getBoundingClientRect().bottom;
      const e = {head: 0, row: b - prev};
      prev = b;
      return e;
    });
    const footer = moreButton.getBoundingClientRect().bottom - prev;
    let count = W.fitCount(entries, bottom - top, footer);
    const focused = rows.findIndex(r => r.contains(document.activeElement));
    if (focused >= count) count = focused + 1;   // never hide what has keyboard focus
    rows.forEach((r, i) => {
      r.hidden = i >= count;
      if (r.hubHead) r.hubHead.hidden = i >= count;
    });
    const rest = lastQueue.length - count;
    moreButton.hidden = rest <= 0;
    moreButton.setAttribute('aria-label', `View all ${lastQueue.length} open tasks, ${rest} not shown here`);
    // Coming up: the dated work beyond what's shown, by day, linking to All tasks. Gone when there's none.
    if (asideNode) {
      asideNode.querySelector('.hubComing')?.remove();
      const days = W.comingUp(lastQueue.slice(count), today, 5);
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
      asideNode.hidden = !asideNode.children.length;
      grid.querySelector('.hubWork')?.classList.toggle('withAside', !asideNode.hidden);
    }
  }
  let size = '';
  const watch = new ResizeObserver(() => {
    const key = [$('workspace').clientWidth, $('workspace').clientHeight, home.clientWidth].join('x');
    if (key === size) return;
    size = key;
    scheduleFit();
  });
  watch.observe($('workspace'));
  watch.observe(home);
  document.fonts?.ready.then(scheduleFit);

  window.vf.renderHome = render;
  // A new day (after sleep or at midnight) redraws the labels and order, but never under an edit.
  setInterval(() => {
    if (W.localKey(new Date()) === today || page !== 'home' || dialog.open || saving || menuOpen) return;
    if (grid.contains(document.activeElement)) return;
    render();
  }, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && page === 'home') scheduleFit(); });
  view = 'Home';
  tab('home');
  render();
  load();
})();
