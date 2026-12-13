// Local planner. The server owns persistence because the web view's port changes on launch.
(() => {
  const sections = {
    Home: 'M3 10 12 3l9 7v11h-7v-7h-4v7H3Z',
    'My Tasks': 'M3 3h18v18H3Z M7 12l3 3 7-7',
    Projects: 'M2 5h8l2 3h10v12H2Z',
    Services: 'M2 7l10-5 10 5-10 5Z M2 12l10 5 10-5 M2 17l10 5 10-5',
    Calendar: 'M3 5h18v16H3Z M3 10h18 M8 3v4 M16 3v4'
  };
  const steps = ['Confirm the service order', 'Check slides and lyrics', 'Test audio', 'Check cameras and stream', 'Confirm recording is ready'];
  let selectedProject = '', view = 'Home', state, saving = false;
  const grid = $('hubGrid'), dialog = $('hubDialog');
  const el = (tag, parent, text, cls) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    parent.append(node);
    return node;
  };
  function button(parent, label, action, cls) {
    const node = el('button', parent, label, cls);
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
  const error = e => $('hubError').textContent = e.message;
  async function load() {
    try {
      state = await api('/dashboard', {});
      $('hubError').textContent = '';
      render();
    } catch (e) { error(e); }
  }
  async function save(change) {
    if (saving) return;
    saving = true;
    grid.inert = true;
    profileButton.disabled = true;
    const next = structuredClone(state);
    change(next);
    try {
      state = await api('/dashboard', next);
      $('hubError').textContent = '';
      dialog.close();
    } catch (e) {
      if (dialog.open) $('hubFormError').textContent = e.message;
      else error(e);
    } finally {
      saving = false;
      grid.inert = false;
      render();
    }
  }
  function edit(key, item, project = '') {
    const profile = key === 'displayName', service = key === 'services';
    const index = profile ? -1 : state[key].indexOf(item);
    $('hubFormError').textContent = '';
    $('hubNameLabel').textContent = profile ? 'Display name on this Mac' : 'Title';
    $('hubName').maxLength = profile ? 40 : 100;
    $('hubPrompt').textContent = (item ? 'Edit ' : 'New ') + (service ? 'service' : 'task');
    if (profile) $('hubPrompt').textContent = 'Your profile';
    $('hubName').value = profile ? state.displayName || '' : item?.title || '';
    $('hubWhen').hidden = !service;
    $('hubTime').required = service;
    $('hubTime').value = item?.when || '';
    $('hubGroup').hidden = service || profile;
    $('hubProject').value = item?.project || project;
    $('hubSuggestions').replaceChildren(...projects().map(name => new Option(name)));
    $('hubDelete').hidden = !item;
    $('hubDelete').onclick = () => {
      // WKWebView has no native confirm handler. Confirm inside this dialog.
      $('hubDelete').textContent = 'Confirm delete';
      $('hubDelete').onclick = () => save(next => next[key].splice(index, 1));
    };
    $('hubDelete').textContent = 'Delete';
    $('hubCancel').onclick = () => dialog.close();
    $('hubForm').onsubmit = event => {
      event.preventDefault();
      const title = $('hubName').value.trim();
      if (!title) return;
      if (profile) return save(next => next.displayName = title);
      const record = service
        ? {title, when: $('hubTime').value, checks: item?.checks || steps.map(() => false)}
        : {title, project: $('hubProject').value.trim(), done: item?.done || false};
      save(next => {
        if (item) next[key][index] = record;
        else next[key].unshift(record);
      });
    };
    dialog.showModal();
    $('hubName').focus();
  }
  function open(name) {
    selectedProject = '';
    view = name;
    tab('home');
    $('workspace').scrollTop = 0;
  }
  $('brandHome').onclick = $('homeNav').onclick = () => open('Home');
  for (const [name, path] of Object.entries(sections)) {
    icon(button($('hubNav'), name, () => open(name)), path);
  }
  const profileButton = button($('hubNav'), '', () => edit('displayName'), 'hubProfile');
  icon(profileButton, 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21v-2a8 6 0 0 1 16 0v2Z');
  const profileName = el('span', profileButton, '');
  function panel(title, label, action) {
    const card = el('article', grid, null, 'card');
    const head = el('header', card);
    el('h2', head, title);
    if (label) button(head, label, action, 'ghost');
    return card;
  }
  function check(parent, label, done, toggle) {
    const box = el('input', parent);
    box.type = 'checkbox';
    box.checked = done;
    box.setAttribute('aria-label', label);
    box.onchange = () => save(toggle);
  }
  const projects = () => [...new Set(state.tasks.map(t => t.project).filter(Boolean))];
  function empty(card, section, title, hint) {
    const block = el('div', card, null, 'hubEmpty');
    icon(block, sections[section]);
    el('strong', block, title);
    el('p', block, hint);
  }
  function tasks(card, list) {
    if (!list.length) empty(card, 'My Tasks', 'No tasks yet', 'Use New task to add something to your list.');
    for (const task of list) {
      const row = el('div', card, null, 'hubRow');
      const i = state.tasks.indexOf(task);
      check(row, task.title, task.done, next => next.tasks[i].done = !task.done);
      button(row, task.title, () => edit('tasks', task), task.done ? 'hubDone' : '');
      if (task.project) el('small', row, task.project);
    }
  }
  function projectCards(home) {
    const names = projects();
    const card = panel(home ? 'Recent projects' : 'Projects', home && names.length ? 'View all' : '+ New task',
      () => home && names.length ? open('Projects') : edit('tasks'));
    if (!names.length) {
      empty(card, 'Projects', 'No projects yet', 'Add a project name to a task to group your work here.');
      return;
    }
    const tiles = el('div', card, null, 'hubTiles');
    for (const name of home ? names.slice(0, 2) : names) {
      const list = state.tasks.filter(t => t.project === name);
      const tile = button(tiles, '', () => {
        selectedProject = name;
        view = 'Projects';
        render();
        grid.lastChild.scrollIntoView({block: 'nearest'});
      });
      icon(tile, sections.Projects);
      el('strong', tile, name);
      el('small', tile, list.filter(t => t.done).length + ' of ' + list.length + ' done');
    }
  }
  const date = s => new Date(s.when);
  const day = d => d.toLocaleDateString(undefined, {weekday:'long', month:'long', day:'numeric', year:'numeric'});
  const hour = s => date(s).toLocaleTimeString(undefined, {hour:'numeric', minute:'2-digit'});
  function serviceCard(s, home) {
    const card = panel(home ? 'Next service' : day(date(s)), s ? 'Edit' : '', () => edit('services', s));
    if (!s) {
      empty(card, 'Calendar', 'No upcoming service', 'Schedule a service to start its checklist.');
      button(card, 'Add service', () => edit('services'), 'primary hubPrimary');
      return;
    }
    el('h3', card, s.title);
    el('div', card, (home ? day(date(s)) + ' · ' : '') + hour(s));
    const meter = el('div', card, null, 'hubMeter');
    for (const ready of s.checks) el('i', meter, '', ready ? 'ready' : '');
    el('small', card, s.checks.filter(Boolean).length + ' of 5 ready');
    if (home) button(card, 'Prepare workspace', () => open('Services'), 'primary hubPrimary');
    else steps.forEach((step, i) => {
      const row = el('label', card, null, 'hubRow');
      check(row, step, s.checks[i], next => next.services[state.services.indexOf(s)].checks[i] = !s.checks[i]);
      el('span', row, step);
    });
  }
  function render() {
    const now = new Date(), home = view === 'Home';
    $('hubDate').textContent = now.toLocaleDateString(undefined, {weekday:'long', month:'long', day:'numeric'});
    const greeting = now.getHours() < 12 ? 'morning' : now.getHours() < 18 ? 'afternoon' : 'evening';
    const name = state?.displayName;
    profileName.textContent = name || 'Set name';
    profileButton.disabled = !state || saving;
    $('hubTitle').textContent = home ? 'Good ' + greeting + (name ? ', ' + name : '') + '.' : view;
    for (const node of $('hubNav').children) node.setAttribute('aria-current', node !== profileButton && node.textContent === view ? 'page' : 'false');
    grid.replaceChildren();
    grid.classList.toggle('hubOverview', home);
    grid.classList.toggle('hubServices', view === 'Services');
    if (!state) {
      button(grid, 'Load planner', load);
      return;
    }
    const services = [...state.services].sort((a,b) => date(a) - date(b));
    const upcoming = services.filter(s => date(s) >= now);
    if (home || view === 'My Tasks') {
      const list = [...state.tasks].sort((a,b) => Number(a.done) - Number(b.done));
      const card = panel(home ? 'Today’s focus' : 'All tasks', '+ New task', () => edit('tasks'));
      tasks(card, home ? list.slice(0, 3) : list);
      if (home && list.length > 3) button(card, 'View all tasks', () => open('My Tasks'));
    }
    if (home) serviceCard(upcoming[0], true);
    if (home || view === 'Projects') projectCards(home);
    if (view === 'Projects' && projects().includes(selectedProject)) {
      const group = panel(selectedProject, '+ New task', () => edit('tasks', null, selectedProject));
      tasks(group, state.tasks.filter(t => t.project === selectedProject));
    }
    if (home) {
      const card = panel('Quick actions');
      for (const [name, id, action] of [
        ['Download video','download', () => tab('download')],
        ['Generate captions','captions', () => tab('lyrics')],
        ['Open download folder','folder', () => api('/dashboard/destination', {}).catch(error)]
      ]) {
        const link = button(card, name, action, 'hubRow');
        icon(link, id === 'folder' ? sections.Projects : $('icon-' + id).querySelector('path').getAttribute('d'));
        if (id !== 'folder') link.firstChild.innerHTML = '<use href="#icon-' + id + '"/>';
      }
    }
    if (view === 'Services' || view === 'Calendar') {
      const card = panel(view === 'Services' ? 'Service preparation' : 'Service schedule', '+ Add service', () => edit('services'));
      if (!services.length) el('p', card, 'Add a service to plan your first checklist.');
      if (view === 'Services') {
        for (const s of [...upcoming, ...services.filter(s => date(s) < now).reverse()]) serviceCard(s, false);
      } else {
        for (const s of services) button(card, day(date(s)) + ' · ' + hour(s) + ' · ' + s.title, () => edit('services', s), 'hubRow');
      }
    }
  }
  window.vf.renderHome = render;
  // Refresh date and readiness after sleep or a service start without disturbing an edit.
  let lastMinute = Math.floor(Date.now() / 60000);
  setInterval(() => {
    const minute = Math.floor(Date.now() / 60000);
    if (minute === lastMinute || view !== 'Home' || page !== 'home' || dialog.open || saving) return;
    if (grid.contains(document.activeElement)) return;
    lastMinute = minute;
    render();
  }, 15000);
  open('Home');
  load();
})();
