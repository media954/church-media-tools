const TOKEN = new URLSearchParams(location.search).get('token');
const $ = id => document.getElementById(id);
let info = null, a = 0, b = 0, v0 = 0, v1 = 1, current = 0, section = false;
let job = null, busy = false, player = null, lastFile = null, playReady = false;
let historyRows = [], pending = false, isLocked = false;
let configuration = Promise.resolve(), metrics = {}, tickKey = '';
const show = (id, visible) => $(id).classList.toggle('hidden', !visible);
// Shared with tools.js (Captions and Updates pages); hooks are filled in there.
window.vf = {};

async function api(path, data, signal) {
  const response = await fetch(path, {
    method: data ? 'POST' : 'GET',
    headers: { 'X-Token': TOKEN, 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
    signal
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Request failed.');
  return result;
}

function fail(error) {
  $('message').textContent = error.message;
  $('detailSummary').textContent = error.message;
  $('log').textContent += '\n' + error.message;
  show('detailsTab', true);
  show('jobFooter', true);
}

const TABS = ['download', 'home', 'lyrics', 'history', 'updates'];
let page = 'download';
let backgroundJob = null;
const PAGE_LABELS = {download: 'Download', lyrics: 'Captions', updates: 'Update'};

function renderBackgroundJob() {
  const visible = backgroundJob && backgroundJob.owner !== page;
  show('backgroundJob', visible);
  if (!visible) return;
  $('backgroundKind').textContent = PAGE_LABELS[backgroundJob.owner];
  $('backgroundCancel').textContent = 'Cancel ' + PAGE_LABELS[backgroundJob.owner].toLowerCase();
  $('backgroundStatus').textContent = backgroundJob.message;
  const progress = $('backgroundProgress');
  if (Number.isFinite(backgroundJob.percent)) progress.value = backgroundJob.percent;
  else progress.removeAttribute('value');
}

$('backgroundView').onclick = () => {
  if (backgroundJob) {
    // To the job's own progress, on its page.
    go({download: 'jobFooter', lyrics: 'lyricHeadline', updates: 'updateHeadline'}[backgroundJob.owner]);
  }
};
$('backgroundCancel').onclick = async () => {
  if (!backgroundJob) return;
  const active = backgroundJob;
  $('backgroundCancel').disabled = true;
  try {
    await api('/cancel', {job: active.id});
  } catch (error) {
    if (backgroundJob === active) {
      active.message = error.message;
      renderBackgroundJob();
    }
  } finally {
    $('backgroundCancel').disabled = false;
  }
};

/* The highlight and underline glide from tab to tab. Settings is apart, by the gear: going there they
   squish where they are and vanish; coming back they grow out of the tab that was picked. */
const glider = document.querySelector('.tab-glider');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
let gliderOn = null;
let gliderMotion;
function gliderBox(button) {
  const bar = glider.parentElement.getBoundingClientRect();
  const box = button.getBoundingClientRect();
  return {left: (box.left - bar.left) + 'px', right: (bar.right - box.right) + 'px'};
}
const SQUISHED = {opacity: 0, transform: 'scale(.25, .55)'};
const WHOLE = {opacity: 1, transform: 'none'};
function placeGlider(animate = true) {
  const active = document.querySelector('.topbar [data-tab].active');
  if (!active) return;
  // The pill belongs to the centre tabs. History and Settings (the utilities on the right) have their own cue.
  const centre = button => !!button?.closest('.topbar > nav.tabs');
  const settings = !centre(active);
  const moved = active !== gliderOn;
  const shouldAnimate = animate && moved && gliderOn && !reduceMotion.matches;
  const fromSettings = gliderOn && !centre(gliderOn);
  gliderMotion?.cancel();
  gliderOn = active;
  if (settings) {   // a utility: the pill stays where it was, squished away
    glider.style.opacity = '0';
    // From History to Settings (or back) it's already away: don't flash it in to squish it again.
    if (shouldAnimate && !fromSettings) gliderMotion = glider.animate([WHOLE, SQUISHED], {duration: 220, easing: 'cubic-bezier(.5, 0, .75, 0)'});
    return;
  }
  const to = gliderBox(active);
  const resized = to.left !== glider.style.left || to.right !== glider.style.right;
  if (!moved && !resized && !reduceMotion.matches && glider.style.opacity !== '0') return;
  const current = getComputedStyle(glider);
  const from = {left: current.left, right: current.right};
  glider.style.left = to.left;
  glider.style.right = to.right;
  glider.style.opacity = '1';
  if (!shouldAnimate) return;
  gliderMotion = fromSettings
    ? glider.animate([{...to, ...SQUISHED}, {...to, ...WHOLE}], {duration: 340, easing: 'cubic-bezier(.34, 1.4, .64, 1)'})
    : glider.animate([{...from, ...WHOLE}, {...to, ...WHOLE}], {duration: 260, easing: 'cubic-bezier(.25, .7, .25, 1)'});
}
placeGlider(false);
document.fonts?.ready.then(() => placeGlider(false));
reduceMotion.addEventListener('change', () => placeGlider(false));
// The header changes width with the window and when its fonts arrive: keep the highlight in place.
new ResizeObserver(() => placeGlider(false)).observe(document.querySelector('.topbar'));
new ResizeObserver(() => placeGlider(false)).observe(document.querySelector('.tabs'));

// A new page slides in the way the highlight travels: going to a tab on the left, the content moves
// right to left; going right, left to right. It cascades from the top down, each block a little behind
// the one above and easing out on its own, so the page flows in rather than moving as one slab.
// Only transform and opacity change (layout and scroll stay put) and everything stays clickable.
const HOME_VIEW = ['#hubHead', '#hubGrid .hubGroup', '#hubGrid .hubRow', '#hubGrid .hubMore', '#hubGrid .hubSource',
                   '#hubGrid .hubAside > *', '#hubGrid > :not(.hubWork)'];
const ENTRANCE = {
  // Home: the heading, then each task row, group label and side note in turn, then the row of destinations.
  home: () => [...HOME_VIEW, '#hubNav'],
  download: () => $('mediaWorkspace').classList.contains('hidden')
    ? ['#emptyState h1', '#emptyState p', '#linkForm', '#clipOffer', '#batchPanel', '#downloadRecent .section-head',
       '#recentList > *', '#exportOptions', '#jobFooter']
    : ['#linkForm', '#clipOffer', '#mediaWorkspace .source-text', '#mediaWorkspace .toggle', '#screen', '#trimTools',
       '#batchPanel', '#exportOptions', '#jobFooter'],
  lyrics: () => ['#lyricsTab .page-head h1', '#lyricsTab .page-head p', '.lyric-workflow > .field',
                 '#lyricRecentOptions', '.lyric-timing', '#lyricsTab .job-footer'],
  // The list card itself moves (its rows are redrawn when History refreshes, which would cut their motion short).
  history: () => ['#historyTab .page-head h1', '#historySearch', '#historyList'],
  updates: () => ['#updatesTab .page-head', '#updatesTab > :not(.page-head)'],
};
// The page's main heading also closes up its letter spacing as it arrives, like an After Effects
// tracking animation. The anchor is always the first letter, beside the page's icon: it rides with the
// heading, and the others start spread out to its right, the farthest most, and each slides back into its
// own place. Anchored there, no letter ever runs over the icon, and every page does it the same way.
// It lasts as long as the page's own entrance.
// Only during the animation are the letters separate (hidden from screen readers, which read the heading
// as one name); afterwards the plain text is back, with its natural kerning.
const HEADINGS = {home: 'hubTitle', download: 'downloadHeading', lyrics: 'lyricsHeading', history: 'historyHeading', updates: 'settingsHeading'};
const TRACKING = {duration: 360, spread: .09, easing: 'cubic-bezier(.22, 1, .36, 1)'};   // spread: em per letter
let tracking = null;
function settleHeading() {
  if (!tracking) return;
  for (const animation of tracking.animations) animation.cancel();
  // If the page rewrote its heading meanwhile (Home renaming a view), keep the new text.
  if (tracking.visual.isConnected) tracking.heading.replaceChildren(...tracking.original);
  tracking = null;
}
function trackHeading(name, direction) {
  settleHeading();
  const heading = $(HEADINGS[name]);
  const text = heading && [...heading.childNodes].find(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
  if (!text || !heading.getClientRects().length) return;
  const original = [...heading.childNodes];
  const letters = [...text.textContent];
  const visual = document.createElement('span');
  visual.className = 'tracking-word';
  visual.setAttribute('aria-hidden', 'true');
  const spoken = document.createElement('span');
  spoken.className = 'sr-only';
  spoken.textContent = text.textContent;
  const spans = letters.map(letter => {
    const span = document.createElement('span');
    span.textContent = letter;
    visual.append(span);
    return span;
  });
  heading.replaceChildren(...original.filter(node => node !== text), visual, spoken);
  const far = Math.max(1, letters.length - 1);
  const animations = spans.map((span, index) => span.animate([
    {transform: `translateX(${index * TRACKING.spread}em)`, opacity: 1 - .5 * index / far},
    {transform: 'translateX(0)', opacity: 1},
  ], {duration: TRACKING.duration, easing: TRACKING.easing}));
  tracking = {heading, original, animations, visual};
  Promise.all(animations.map(animation => animation.finished)).then(() => {
    if (tracking?.heading === heading) settleHeading();
  }, () => {});
}

const CASCADE_STEP = 30;   // ms between one block and the next one down
const CASCADE_STEPS = 8;   // long pages: everything past this joins the last step, so they arrive as quickly
let entrance = [];
function enterPage(name, from) {
  if (!from) return enter(name, [], 0);
  enter(name, ENTRANCE[name](), TABS.indexOf(name) < TABS.indexOf(from) ? 1 : -1);  // 1: starts right, moves left
}
// Home's own views (All tasks, Projects…) arrive the same way, without the row of destinations moving.
window.vf.enterView = direction => { if (page === 'home') enter('home', HOME_VIEW, direction); };
function enter(name, selectors, direction) {
  for (const animation of entrance) animation.cancel();
  entrance = [];
  settleHeading();   // a quick switch: the last heading lands at once, the new one starts fresh
  if (reduceMotion.matches || !direction) return;
  trackHeading(name, direction);
  const view = $('workspace').getBoundingClientRect();
  const blocks = selectors.flatMap(selector => [...document.querySelectorAll(selector)])
    .map(element => ({element, box: element.getBoundingClientRect()}))
    .filter(({element, box}) => element.getClientRects().length && box.top < view.bottom && box.bottom > view.top)
    .sort((a, b) => Math.abs(a.box.top - b.box.top) < 16 ? a.box.left - b.box.left : a.box.top - b.box.top);  // rows top-down, each row left to right
  blocks.forEach(({element}, index) => {
    const step = Math.min(index, CASCADE_STEPS);
    const distance = Math.max(16, 34 - step * 2) * direction;
    entrance.push(element.animate([
      {opacity: 0, transform: `translateX(${distance}px)`},
      {opacity: 1, transform: 'translateX(0)'},
    ], {
      duration: 320 + step * 12, delay: step * CASCADE_STEP,
      easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'backwards',
    }));
  });
}

/* Takes the editor to something: opens its tab (with the usual highlight, heading and entrance motion),
   opens any closed section around it, waits for the layout, then scrolls the content pane just enough to
   show it and moves keyboard focus there, once, without a second jump. Already on screen: focus only.
   Only for something the editor just asked for; background jobs and refreshes never call this. A newer
   go(), or picking a tab, cancels one still waiting, so two quick switches don't jump back. */
let goTicket = 0;
function go(target, {block = 'nearest'} = {}) {
  const element = typeof target === 'string' ? $(target) : target;
  if (!element) return;
  const home = element.closest('.page');
  const name = home && home.id.endsWith('Tab') ? home.id.slice(0, -3) : null;
  if (name && name !== page) tab(name);
  for (let open = element.closest('details'); open; open = open.parentElement?.closest('details')) {
    if (open !== element) open.open = true;
  }
  const ticket = ++goTicket;
  // After the next layout: two frames, or a short timer when frames are paused (a window in the background).
  let done = false;
  const afterLayout = fn => {
    const run = () => { if (!done) { done = true; fn(); } };
    requestAnimationFrame(() => requestAnimationFrame(run));
    setTimeout(run, 80);
  };
  afterLayout(() => {
    if (ticket !== goTicket || !element.getClientRects().length) return;
    const pane = $('workspace');
    const view = pane.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    const margin = 16;
    if (box.top < view.top + margin || box.bottom > view.bottom - margin) {
      const above = box.top - view.top - margin;
      const below = box.bottom - view.bottom + margin;
      const move = block === 'start' || box.height > view.height - 2 * margin || above < 0 ? above : below;
      pane.scrollTo({top: Math.max(0, pane.scrollTop + move), behavior: reduceMotion.matches ? 'auto' : 'smooth'});
    }
    if (element.tabIndex < 0 && !element.hasAttribute('tabindex')) element.setAttribute('tabindex', '-1');
    element.focus({preventScroll: true});
  });
}

function tab(name) {
  goTicket++;   // picking a tab cancels a go() still on its way
  const changed = page !== name;
  const from = page;
  page = name;
  if (from === 'home' && changed) window.vf.leaveHome?.();
  for (const id of TABS) show(id + 'Tab', id === name);
  for (const button of document.querySelectorAll('[data-tab]')) {
    const selected = button.dataset.tab === name;
    button.classList.toggle('active', selected);
    if (selected) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  placeGlider();
  if (name === 'home') window.vf.renderHome?.();
  if (changed) {
    $('workspace').scrollTop = 0;
    enterPage(name, from);
  }
  renderBackgroundJob();
  pagers[name]?.render();
  if (name === 'history') refreshHistory();
  if (name === 'updates') loadEngine();
  if (name === 'download' && changed) offerClipboard();
  window.vf.onTab?.(name);
}

$('newDownload').onclick = () => {
  if (isLocked) { tab('download'); return; }
  resetVideo();
  $('url').value = '';
  refreshLinkMode();
  go('url');
};
$('downloadNav').onclick = () => tab('download');
$('historyNav').onclick = () => tab('history');
$('recentHistory').onclick = () => go('historySearch');

function time(seconds, exact = true) {
  const units = Math.round(Math.max(0, seconds || 0) * (exact ? 100 : 1));
  const total = exact ? Math.floor(units / 100) : units;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const ss = String(total % 60).padStart(2, '0');
  if (!exact) return hours ? `${hours}:${String(minutes).padStart(2,'0')}:${ss}` : `${minutes}:${ss}`;
  return `${String(hours).padStart(2,'0')}:${String(minutes).padStart(2,'0')}:${ss}.${String(units%100).padStart(2,'0')}`;
}
// A progress bar with its percentage, time elapsed and an estimate of the time left.
// The estimate uses the pace over the last 20 seconds, so it follows the job as it speeds
// up or slows down, and it is smoothed so it doesn't jump around from one second to the next.
function duration(seconds) {
  seconds = Math.max(0, Math.round(seconds));
  if (seconds < 60) return seconds + ' s';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + ' min ' + String(seconds % 60).padStart(2, '0') + ' s';
  return Math.floor(minutes / 60) + ' h ' + String(minutes % 60).padStart(2, '0') + ' min';
}
function roughly(seconds) {
  if (seconds < 60) return Math.ceil(seconds / 5) * 5 + ' s';
  if (seconds < 600) {
    const minutes = Math.floor(seconds / 60), rest = Math.round((seconds % 60) / 15) * 15;
    return rest === 60 ? (minutes + 1) + ' min' : rest ? `${minutes} min ${rest} s` : minutes + ' min';
  }
  return Math.round(seconds / 60) + ' min';
}
class Meter {
  constructor(prefix) {
    this.ids = { box: prefix+'Metrics', bar: prefix+'Progress', percent: prefix+'Percent', elapsed: prefix+'Elapsed', eta: prefix+'Eta' };
    this.reset();
  }
  reset() {
    this.samples = [];
    this.eta = null;
    $(this.ids.bar).value = 0;
    $(this.ids.percent).textContent = '0%';
    $(this.ids.elapsed).textContent = '';
    $(this.ids.eta).textContent = '';
  }
  update(state) {
    const now = Date.now() / 1000;
    const elapsed = Math.max(0, now - (state.started || now));
    const percent = Math.min(100, Math.max(0, Number(state.percent) || 0));
    $(this.ids.bar).value = percent;
    $(this.ids.percent).textContent = (percent > 0 && percent < 10 ? percent.toFixed(1) : Math.floor(percent)) + '%';
    $(this.ids.elapsed).textContent = duration(elapsed) + ' elapsed';
    this.samples.push([now, percent]);
    while (this.samples.length > 2 && now - this.samples[0][0] > 20) this.samples.shift();
    const [t0, p0] = this.samples[0];
    let rate = now - t0 >= 3 && percent > p0 ? (percent - p0) / (now - t0) : 0;
    if (!rate && elapsed > 0 && percent > 0) rate = percent / elapsed;
    let text = 'Estimating time left…';
    if (percent >= 100) text = 'Done';
    else if (rate > 0 && elapsed >= 2 && percent >= 1) {
      const left = (100 - percent) / rate;
      // Smooth towards the new figure; the remaining time also runs down on its own between polls.
      const carried = this.eta == null ? left : Math.max(0, this.eta.left - (now - this.eta.at));
      const next = this.eta == null ? left : carried + (left - carried) * 0.25;
      this.eta = { left: next, at: now };
      text = next < 10 ? 'A few seconds left' : 'About ' + roughly(next) + ' left';
    }
    $(this.ids.eta).textContent = text;
  }
}
const jobMeter = new Meter('job');

// Each workflow has its own pager so its position survives navigation.
class Pager {
  constructor(list, controls) {
    this.list = $(list);
    this.controls = $(controls);
    this.count = this.controls.querySelector('.page-count');
    this.previous = this.controls.querySelector('[data-step="-1"]');
    this.next = this.controls.querySelector('[data-step="1"]');
    this.page = 0;
    this.previous.onclick = () => this.turn(-1);
    this.next.onclick = () => this.turn(1);
    new ResizeObserver(() => this.render()).observe(this.list);
  }

  turn(step) {
    this.page += step;
    this.render();
  }

  render() {
    if (!this.list.clientWidth) return;
    const items = Array.from(this.list.querySelectorAll('.recent'));
    const per = Math.max(1, Math.floor((this.list.clientWidth + 8) / 195));
    const pages = Math.max(1, Math.ceil(items.length / per));
    this.page = Math.min(Math.max(0, this.page), pages - 1);
    this.list.style.setProperty('--per', per);
    items.forEach((item, i) => item.classList.toggle('hidden', Math.floor(i / per) !== this.page));
    const first = this.page * per;
    this.count.textContent = items.length ? `${first + 1}–${Math.min(items.length, first + per)} of ${items.length}` : '';
    this.previous.disabled = this.page === 0;
    this.next.disabled = this.page >= pages - 1;
    this.controls.classList.toggle('hidden', pages === 1);
  }
}
const pagers = {download: new Pager('recentList', 'downloadPager'), lyrics: new Pager('lyricRecent', 'lyricsPager')};
function parse(value) {
  const parts = value.trim().split(':');
  if (!parts.length || parts.length > 3 || parts.some((part, i) =>
    !(i === parts.length - 1 ? /^\d+(?:\.\d+)?$/ : /^\d+$/).test(part))) return NaN;
  return parts.reduce((total, part) => total * 60 + Number(part), 0);
}
function sourceName(site) {
  const names = { youtube: 'YouTube', tiktok: 'TikTok', instagram: 'Instagram', facebook: 'Facebook' };
  return names[(site || '').toLowerCase()] || site || 'Video';
}
// Export cards: each shows its menu's chosen value in its own line (the menu itself is invisible over the card).
function syncTiles() {
  for (const select of document.querySelectorAll('.option-tile select')) {
    let value = select.parentElement.querySelector('.tile-value');
    if (!value) {
      value = document.createElement('span');
      value.className = 'tile-value';
      select.before(value);
    }
    value.textContent = select.selectedOptions[0]?.textContent || '';
  }
}
document.addEventListener('change', event => { if (event.target.closest?.('.option-tile')) syncTiles(); });
function printSummary() {
  syncTiles();
  $('download').textContent = section ? 'Download section' : 'Download video';
  const format = {mp4:'MP4',mov:'MOV',mkv:'MKV',mp3:'MP3',m4a:'M4A',wav:'WAV',original:'Original audio'};
  const quality = $('quality').selectedOptions[0]?.textContent;
  const formatLabel = format[$('kind').value];
  const destination = $('destination').value.split('/').filter(Boolean).pop() || 'Downloads';
  $('optionsSummary').textContent = [formatLabel, quality, destination].filter(Boolean).join(' · ');
  $('exportSummary').textContent = info
    ? [formatLabel, time(section ? b-a : info.duration, false)].filter(Boolean).join(' · ')
    : '';
}
function mode(value) {
  if (!info) return;
  section = value;
  for (const [id, selected] of [['full', !value], ['section', value]]) {
    $(id).classList.toggle('active', selected);
    $(id).setAttribute('aria-pressed', String(selected));
  }
  show('trimTools', value);
  show('preciseOption', value && ['mp4','mov','mkv'].includes($('kind').value));
  show('loopOption', value);
  draw();
}
$('full').onclick = () => mode(false);
$('section').onclick = () => mode(true);
function draw() {
  const pos = t => Math.max(0, Math.min(100, (t-v0) / (v1-v0) * 100));
  for (const [id,t] of [['startHandle',a],['endHandle',b],['playhead',current]]) $(id).style.left = pos(t)+'%';
  $('selection').style.left = pos(a)+'%';
  $('selection').style.width = (pos(b)-pos(a))+'%';
  $('start').value = time(a);
  $('end').value = time(b);
  $('rangeLabel').textContent = time(b-a, false)+' selected';
  $('playheadLabel').textContent = 'Playhead '+time(current);
  $('playhead').setAttribute('aria-valuenow', String(current));
  $('playhead').setAttribute('aria-valuemax', String(info?.duration || 0));
  $('playhead').setAttribute('aria-valuetext', time(current));
  const key = `${v0}:${v1}`;
  if (key !== tickKey) {
    tickKey = key;
    const labels = Array.from({length: 6}, (_, index) => {
      const label = document.createElement('span');
      label.textContent = time(v0+(v1-v0)*index/5, false);
      return label;
    });
    $('ticks').replaceChildren(...labels);
  }
  printSummary();
}
function setFrame(src) {
  $('frameImage').src = src;
  show('frameImage', true);
  show('previewPlaceholder', false);
  show('frameStatus', true);
}
$('frameImage').onerror = () => {
  show('frameImage',false);
  show('previewPlaceholder',true);
  show('frameStatus',false);
};
// The preview shows the video's thumbnail only; moving the playhead just moves the timeline.
function seek(t) {
  if (!info) return;
  current = Math.max(0, Math.min(Math.max(0,info.duration-.01),t));
  draw();
}
function railTime(event) {
  const rect = $('rail').getBoundingClientRect();
  return Math.max(v0, Math.min(v1,v0+(event.clientX-rect.left)/rect.width*(v1-v0)));
}
function setBoundary(id, value) {
  const gap = Math.min(.1, info.duration);
  if (id === 'start') a = Math.max(0,Math.min(b-gap,value));
  else b = Math.min(info.duration, Math.max(a+gap,value));
  draw();
}
for (const id of ['startHandle','endHandle','playhead','rail']) {
  const element = $(id);
  const boundary = { startHandle:'start', endHandle:'end' }[id];
  function update(t) {
    if (boundary) setBoundary(boundary,t);
    seek(t);
  }
  element.onpointerdown = event => {
    if (!info || isLocked || (id === 'rail' && event.target.closest('button'))) return;
    element.setPointerCapture(event.pointerId);
    update(railTime(event));
  };
  element.onpointermove = event => {
    if (element.hasPointerCapture(event.pointerId)) update(railTime(event));
  };
  element.onpointerup = event => {
    if (!element.hasPointerCapture(event.pointerId)) return;
    update(railTime(event));
    element.releasePointerCapture(event.pointerId);
  };
  element.onkeydown = event => {
    if (!info || isLocked || !['ArrowLeft','ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const step = (event.key === 'ArrowRight' ? 1 : -1) * (event.shiftKey ? 1 : 1/30);
    update((boundary === 'start' ? a : boundary === 'end' ? b : current)+step);
  };
}
for (const id of ['start','end']) {
  $(id).onchange = () => {
    const value = parse($(id).value);
    if (info && !isLocked && Number.isFinite(value)) {
      setBoundary(id,value);
      seek(id === 'start' ? a : b);
    }
    draw();
  };
}
$('setStart').onclick = () => setBoundary('start',current);
$('setEnd').onclick = () => setBoundary('end',current);
$('zoom').onclick = () => { v0 = a; v1 = b; draw(); };
$('resetZoom').onclick = () => { v0 = 0; v1 = info.duration; draw(); };

function makePlayer(){if(!window.YT?.Player){$('playbackNote').textContent='Loading playback…';return}if(player)player.destroy();$('playerHost').innerHTML='<div id="yt"></div>';playReady=false;player=new YT.Player('yt',{videoId:info.id,playerVars:{playsinline:1,origin:location.origin,start:Math.floor(section?a:0)},events:{onReady:()=>{playReady=true;if(!$('playback').open){player.mute();player.pauseVideo();return}player.unMute();player.seekTo(section?a:0,true);player.playVideo();$('playbackNote').textContent='Playback is separate from silent frame scrubbing.'},onError:()=>{$('playbackNote').textContent='Embedded playback unavailable. Use Open original.'}}})}
window.onYouTubeIframeAPIReady=()=>{if($('playback').open)makePlayer()};let playerScript;
function loadPlayback() {
  if (window.YT?.Player) { makePlayer(); return; }
  if (playerScript) return;
  $('playbackNote').textContent = 'Loading playback…';
  playerScript = document.createElement('script');
  playerScript.src = 'https://www.youtube.com/iframe_api';
  playerScript.onerror = () => {
    playerScript.remove();
    playerScript = null;
    $('playbackNote').textContent = 'Playback unavailable. Use Open original.';
  };
  document.head.appendChild(playerScript);
}
$('play').onclick=()=>{if(!info)return;if(!/youtube/i.test(info.site)){fail(Error('Use Open original for playback on this website.'));return}$('playback').showModal();loadPlayback()};
function stopPlayback(){player?.mute?.();player?.pauseVideo?.();$('playback').close()}
$('closePlayback').onclick=stopPlayback;$('playback').addEventListener('cancel',()=>{player?.mute?.();player?.pauseVideo?.()});$('playback').addEventListener('close',()=>{player?.mute?.();player?.pauseVideo?.()});
$('cc').onchange=()=>{if($('cc').checked)player?.loadModule?.('captions');else player?.unloadModule?.('captions')};setInterval(()=>{if(!playReady||!$('playback').open||!section)return;if(player.getCurrentTime()>=b&&player.getPlayerState()===1){if($('loop').checked)player.seekTo(a,true);else player.pauseVideo()}},100);
// Before a video is loaded (several links at once) the usual heights are offered; each video
// then gets the highest it has up to that height.
const COMMON_HEIGHTS = [2160, 1440, 1080, 720, 480, 360];
function qualities() {
  const kind = $('kind').value;
  const previous = $('quality').value;
  const options = kind === 'mp3' ? ['320','256','192','160','128','96','64']
    : ['mp4','mov','mkv'].includes(kind) ? ['best',...(info?.heights || COMMON_HEIGHTS)] : ['best'];
  $('quality').replaceChildren(...options.map(value => new Option(value === 'best' ? 'Highest available' : value+(kind === 'mp3' ? ' kbps' : 'p'),value)));
  const note = kind === 'mov' ? 'ProRes HQ creates larger files for editing.'
    : kind === 'mp3' ? '320 kbps is the maximum export setting. Audio quality depends on the source.' : '';
  $('qualityNote').title = note;
  $('qualityNote').setAttribute('aria-label', note);
  show('qualityNote', !!note);
  if (options.includes(previous)) $('quality').value = previous;
  // "Original audio" keeps the source stream untouched, so it can't be levelled.
  show('levelOption', kind !== 'original');
  if (info) mode(section);
  printSummary();
}
$('level').onchange = () => {
  const level = $('level').checked;
  configuration = configuration.then(() => api('/preferences',{level})).catch(fail);
};
$('kind').onchange = () => {
  qualities();
  const kind = $('kind').value;
  configuration = configuration.then(() => api('/preferences',{kind})).catch(fail);
};
$('quality').onchange = printSummary;
function setDestination(path) {
  $('destination').value = path.split('/').filter(Boolean).pop() || path;
  $('destination').title = path;
}
window.folderChosen = path => {
  if (!path) return;
  configuration = configuration.then(async () => {
    const data = await api('/preferences',{destination:path});
    setDestination(data.destination);
    printSummary();
  }).catch(fail);
};
$('chooseFolder').onclick = () => {
  if (window.webkit?.messageHandlers?.chooseFolder) window.webkit.messageHandlers.chooseFolder.postMessage({});
  else {
    const path = prompt('Download folder (full path):', $('destination').title);
    if (path) window.folderChosen(path);
  }
};

function updateTiming() {
  const lines = [];
  for (const [key, label] of [
    ['inspectionMs','Source inspection'],['readyMs','Controls ready'],['thumbnailMs','Thumbnail visible'],
    ['transferMs','Time to first transfer progress']
  ]) {
    if (Number.isFinite(metrics[key])) lines.push(label+': '+(metrics[key]/1000).toFixed(2)+' s');
  }
  $('detailSummary').textContent = lines.join(' · ');
}
function showDownloadStart(visible) {
  show('emptyState', visible);
  show('downloadRecent', visible);
}

function resetVideo() {
  info = null;
  section = false;
  lastFile = null;
  $('frameImage').onload = null;
  $('frameImage').removeAttribute('src');
  show('frameImage',false);
  show('previewPlaceholder',true);
  show('frameStatus',false);
  $('exportOptions').open = true;
  $('log').textContent = '';
  $('detailSummary').textContent = '';
  $('detailsTab').open = false;
  for (const id of ['detailsTab','jobFooter','mediaWorkspace','exportOptions','download','finder','toLyrics','jobMetrics','batchPanel','clipOffer']) show(id,false);
  $('batchList').replaceChildren();
  showDownloadStart(true);
  printSummary();
}
function lock(on) {
  isLocked = on;
  window.vf.downloadLocked = on;
  window.downloadActive = on || window.vf.toolsActive === true;
  document.body.classList.toggle('download-running', on);   // the Download tab's icon pulses (highlight plan)
  for (const element of document.querySelectorAll('#mediaWorkspace button,#mediaWorkspace input,#mediaWorkspace select,#exportPane button,#exportPane select,#exportPane input,#recentList button,#url,#load,#newDownload,#clipUse')) element.disabled = on;
  $('download').disabled = on || !info;
  show('cancel',on && !!job);
}
// One tracker for every job (download, lyrics, setup, update). A failed status check means the
// page lost contact for a moment, not that the job stopped: the job keeps its ID, its last known
// progress and its Cancel button while the tracker reconnects. Only the server saying the job has
// ended (or no longer exists) ends tracking.
async function track(id, owner, onState, onLost, every = 400) {
  const active = {id, owner, message: 'Starting…', percent: null};
  backgroundJob = active;
  renderBackgroundJob();
  let lostSince = null;
  try {
    while (true) {
      let state;
      try {
        state = await api('/job?id='+encodeURIComponent(id));
      } catch (error) {
        lostSince ??= Date.now();
        const elapsed = Date.now() - lostSince;
        onLost?.(elapsed);
        active.message = reconnecting(elapsed);
        renderBackgroundJob();
        await new Promise(resolve => setTimeout(resolve, Math.min(3000, 500 + elapsed / 4)));
        continue;
      }
      lostSince = null;
      if (!state.state) throw new Error('The app no longer knows about this job. Check your folder or History.');
      onState(state);
      if (state.state !== 'running') return state;
      active.message = state.detail ? `${state.stage} · ${state.detail}` : state.stage || 'Working…';
      active.percent = state.percent;
      renderBackgroundJob();
      await new Promise(resolve => setTimeout(resolve, every));
    }
  } finally {
    if (backgroundJob === active) {
      backgroundJob = null;
      renderBackgroundJob();
    }
  }
}
// The stage in plain text, with what is happening right now beside it in grey ("Downloading · Video track · 12 of 80 MB").
function showStage(element, state) {
  element.replaceChildren(state.stage || 'Working…');
  if (!state.detail) return;
  const detail = document.createElement('span');
  detail.className = 'stage-detail';
  detail.textContent = ' · ' + state.detail;
  element.append(detail);
}
function reconnecting(ms) {
  return 'Reconnecting to the app’s background service…' +
    (ms > 20000 ? ' If this doesn’t clear, quit and reopen Media Tools; your job may still finish.' : '');
}
async function watch(id, operation) {
  job = id;
  show('cancel',true);
  const state = await track(id, 'download', state => {
    if (state.state === 'running') showStage($('message'), state);
    else $('message').textContent = state.message;
    jobMeter.update(state);
    if (operation === 'inspect') showLoader(state);
    $('log').textContent = state.log || '';
    if (Array.isArray(state.items)) renderBatch(state.items);
    if (Number.isFinite(state.transfer_ms)) metrics.transferMs = state.transfer_ms + (metrics.downloadRequestMs || 0);
    if (Number.isFinite(state.inspection_ms)) metrics.inspectionMs = state.inspection_ms;
    updateTiming();
  }, ms => {
    $('message').textContent = reconnecting(ms);
    if (operation === 'inspect') $('loaderDetail').textContent = reconnecting(ms);
  }, operation === 'inspect' ? 220 : 350);
  if (state.file) {
    lastFile = state.file;
    show('finder',true);
    spotlightFinder();
    refreshHistory();
  }
  if (state.state === 'error') throw new Error(state.message);
  return state.state === 'cancelled' ? null : state.result;
}
/* Reading a link: the page gives way to one big ring. Its arc fills with the job's progress, two
   orbits keep turning while it works, and the stage reads underneath. */
function loading(on) {
  show('loadingStage', on);
  $('downloadTab').classList.toggle('is-loading', on);
  if (on) {
    $('loaderArc').style.strokeDashoffset = '100';
    $('loaderPercent').textContent = '';
    $('loaderTitle').textContent = 'Reading video information';
    $('loaderDetail').textContent = '';
  }
}
function showLoader(state) {
  const percent = Number.isFinite(state.percent) ? Math.max(0, Math.min(100, state.percent)) : null;
  $('loaderArc').style.strokeDashoffset = String(100 - (percent ?? 0));
  $('loaderPercent').textContent = percent === null ? '' : Math.round(percent) + '%';
  if (state.state === 'running' && state.stage) $('loaderTitle').textContent = state.stage;
  $('loaderDetail').textContent = state.detail || '';
}
$('loaderCancel').onclick = () => $('cancel').onclick();
function finishJob() {
  job = null;
  busy = false;
  lock(false);
  show('jobMetrics',false);
}
async function loadVideo(url, saved) {
  if (busy || pending) return;
  resetVideo();
  $('url').value = url;
  metrics = {loadAt:performance.now()};
  busy = true;
  lock(true);
  $('message').textContent = 'Reading video information…';
  showDownloadStart(false);
  loading(true);
  jobMeter.reset();
  try {
    const response = await api('/inspect',{url});
    const result = await watch(response.job,'inspect');
    loading(false);
    if (!result) { showDownloadStart(true); return; }
    show('jobFooter',true);
    info = result;
    a = 0; b = info.duration; v0 = 0; v1 = b; current = 0;
    $('title').textContent = info.title;
    $('sourceMeta').textContent = sourceName(info.site)+' · '+time(info.duration,false);
    $('external').href = info.url;
    $('subtitle').replaceChildren(new Option(info.subtitles.length ? 'Off' : 'No captions available',''),
      ...info.subtitles.map(track => new Option(track.label,track.value)));
    if (saved && Array.from($('kind').options).some(option => option.value === saved.kind)) $('kind').value = saved.kind;
    qualities();
    if (saved) {
      if (Array.from($('quality').options).some(option => option.value === saved.quality)) $('quality').value = saved.quality;
      if (Array.from($('subtitle').options).some(option => option.value === saved.subtitle)) $('subtitle').value = saved.subtitle;
      if (typeof saved.precise === 'boolean') $('precise').checked = saved.precise;
      if (saved.end > saved.start && saved.end <= info.duration) { a = saved.start; b = saved.end; }
    }
    show('mediaWorkspace',true);
    show('exportOptions', true);
    show('download',true);
    show('detailsTab',true);
    mode(a > 0 || b < info.duration-.01);
    $('message').textContent = 'Ready to download';
    metrics.readyMs = Math.round(performance.now()-metrics.loadAt);
    if (typeof info.thumbnail === 'string' && info.thumbnail.startsWith('https://')) {
      $('frameImage').onload = () => {
        metrics.thumbnailMs = Math.round(performance.now()-metrics.loadAt);
        $('frameImage').onload = null;
        updateTiming();
      };
      setFrame(info.thumbnail);
    }
    updateTiming();
    seek(section ? a : 0);
  } catch (error) {
    loading(false);
    showDownloadStart(true);
    fail(error);
  } finally {
    finishJob();
  }
}
// Several links at once: paste them together (spaces, commas or one per line) and they download
// one after another, each as a whole video with the current export options.
const SITES = /^https:\/\/(?:[^/?#]*\.)?(?:youtube\.com|youtu\.be|tiktok\.com|instagram\.com|facebook\.com|fb\.watch)(?:[/?#:]|$)/i;
function linksIn(text) {
  const found = [];
  // A paste into a one-line field can lose its line breaks, so links may arrive joined together.
  for (const match of String(text).matchAll(/https:\/\/.*?(?=https:\/\/|[\s<>"',]|$)/g)) {
    const url = match[0].replace(/[.;:)\]}]+$/, '');
    if (SITES.test(url) && !found.includes(url)) found.push(url);
  }
  return found.slice(0, 20);
}
function shortLink(url) {
  try {
    const parsed = new URL(url);
    const text = parsed.hostname.replace(/^www\./, '') + parsed.pathname + parsed.search;
    return text.length > 42 ? text.slice(0, 41) + '…' : text;
  } catch { return url; }
}
const MEDIA_FILE = /\.(mp4|mov|mkv|mp3|m4a|wav|aac|flac|ogg|opus|webm)$/i;
const BATCH_STATES = {waiting: 'Waiting', running: 'Downloading…', done: 'Saved', failed: 'Couldn’t download', cancelled: 'Cancelled'};
function renderBatch(items) {
  $('batchList').replaceChildren(...items.map(item => {
    const row = document.createElement('li');
    row.className = 'batch-item ' + item.state;
    const text = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = item.title || shortLink(item.url);
    const state = document.createElement('small');
    state.textContent = BATCH_STATES[item.state] + (item.error ? ' · ' + item.error : '') +
      (item.warnings?.length ? ' · ' + item.warnings.join(' ') : '');
    text.append(title, state);
    row.append(text);
    if (item.state === 'done' && item.file) {
      const finder = document.createElement('button');
      finder.className = 'ghost';
      finder.textContent = 'Show in Finder';
      finder.onclick = () => reveal(item.file).catch(error => { state.textContent = error.message; });
      row.append(finder);
      // Any saved item in a list can go to Captions, not only the last one.
      if (window.vf.useForCaptions && MEDIA_FILE.test(item.file)) {
        const captions = document.createElement('button');
        captions.className = 'ghost';
        captions.textContent = 'Use for captions';
        captions.onclick = () => window.vf.useForCaptions(item.file);
        row.append(captions);
      }
    }
    return row;
  }));
  // In a long list, keep the link being downloaded in view.
  const running = $('batchList').querySelector('.running');
  if (running) $('batchList').scrollTop = running.offsetTop - $('batchList').offsetTop - 8;
}
function refreshLinkMode() {
  const links = linksIn($('url').value);
  const many = links.length > 1;
  $('load').textContent = many ? `Download ${links.length} videos` : 'Load video';
  if ($('url').value.trim()) show('clipOffer', false);
  if (busy || pending || info) return;
  showDownloadStart(!many);
  show('batchPanel', many);
  show('exportOptions', many);
  show('preciseOption', false);
  if (many) renderBatch(links.map(url => ({url, state: 'waiting'})));
  else $('batchList').replaceChildren();
}
$('url').addEventListener('input', refreshLinkMode);
$('url').addEventListener('paste', event => {
  const text = event.clipboardData?.getData('text') || '';
  if (!/\s/.test(text.trim())) return;
  event.preventDefault();
  const field = $('url');
  field.setRangeText(text.trim().split(/\s+/).join(' '), field.selectionStart, field.selectionEnd, 'end');
  refreshLinkMode();
});
async function startBatch(urls) {
  if (busy || pending) return;
  resetVideo();
  $('url').value = urls.join(' ');
  pending = true;
  lock(true);
  showDownloadStart(false);
  for (const id of ['batchPanel','exportOptions','jobFooter','jobMetrics','detailsTab']) show(id, true);
  show('preciseOption', false);
  jobMeter.reset();
  renderBatch(urls.map(url => ({url, state: 'waiting'})));
  $('message').textContent = 'Preparing downloads…';
  try {
    await configuration;
    const kind = $('kind').value;
    $('exportSummary').textContent = `${urls.length} videos · ${$('kind').selectedOptions[0].textContent}`;
    const response = await api('/download-batch', {
      urls, kind, quality: $('quality').value, level: $('level').checked && kind !== 'original'
    });
    await watch(response.job, 'download');
  } catch (error) {
    fail(error);
  } finally {
    pending = false;
    finishJob();
    refreshHistory();
  }
}
$('linkForm').onsubmit = event => {
  event.preventDefault();
  const value = $('url').value.trim();
  const links = linksIn(value);
  if (links.length > 1) startBatch(links);
  else if (value) loadVideo(links[0] || value);
};

// A video link already copied when you come back to the app is offered, so it takes one click.
// The app only ever receives supported video links from the clipboard, never other text.
let clipOffered = [], clipSeen = '';
async function offerClipboard() {
  if (page !== 'download' || busy || pending || info || $('url').value.trim()) { show('clipOffer', false); return; }
  let links = [];
  try { ({links} = await api('/clipboard')); } catch { return; }
  if (!Array.isArray(links) || !links.length || links.join(' ') === clipSeen || $('url').value.trim()) {
    show('clipOffer', false);
    return;
  }
  clipOffered = links;
  $('clipUse').textContent = links.length > 1 ? `Use ${links.length} copied links` : 'Use copied link · ' + shortLink(links[0]);
  show('clipOffer', true);
}
$('clipUse').onclick = () => {
  clipSeen = clipOffered.join(' ');
  show('clipOffer', false);
  $('url').value = clipOffered.join(' ');
  if (clipOffered.length === 1) loadVideo(clipOffered[0]);
  else { refreshLinkMode(); $('load').focus(); }
};
$('clipDismiss').onclick = () => {
  clipSeen = clipOffered.join(' ');
  show('clipOffer', false);
  $('url').focus();
};
addEventListener('focus', offerClipboard);
document.addEventListener('visibilitychange', () => { if (!document.hidden) offerClipboard(); });
$('download').onclick = async () => {
  if (!info || busy || pending) return;
  pending = true;
  lock(true);
  const pressed = performance.now();
  delete metrics.transferMs;
  lastFile = null;
  spotlightFinder(false);
  show('finder',false);
  show('toLyrics',false);
  show('jobMetrics',true);
  jobMeter.reset();
  $('message').textContent = 'Preparing download…';
  try {
    await configuration;
    const request = {
      url: info.url, duration: info.duration, site: info.site,
      start: section ? a : 0, end: section ? b : info.duration, kind: $('kind').value,
      quality: $('quality').value, subtitle: $('subtitle').value, precise: $('precise').checked,
      level: $('level').checked && $('kind').value !== 'original'
    };
    const response = await api('/download',request);
    metrics.downloadRequestMs = Math.round(performance.now()-pressed);
    const result = await watch(response.job,'download');
    if (result?.warnings?.length) $('message').textContent = 'Saved with warnings: '+result.warnings.join(' ');
    if (result && lastFile) window.vf.onDownloaded?.(lastFile);
  } catch (error) {
    fail(error);
  } finally {
    pending = false;
    finishJob();
  }
};
$('cancel').onclick = async () => {
  if (!job) return;
  $('cancel').disabled = true;
  try { await api('/cancel',{job}); }
  catch (error) { fail(error); }
  finally { $('cancel').disabled = false; }
};
function reveal(path) { return api('/folder',{file:path}); }
$('finder').onclick = () => reveal(lastFile).catch(fail);
function reloadRecord(record) {
  if (isLocked || typeof record.request?.url !== 'string') return;
  go('url', {block: 'start'});
  loadVideo(record.request.url,record.request);
}
function historyLabel(record, recent = false) {
  const request = record.request || {};
  const duration = request.end-request.start;
  const context = [request.site && sourceName(request.site), Number.isFinite(duration) && duration > 0 && time(duration,false)].filter(Boolean);
  if ((!recent || !context.length) && record.date) context.push(record.date);
  return context.join(' · ');
}
// When a download finishes, Show in Finder is the next thing to do: it's the one solid button for 10 seconds
// while Download steps back, then both return to normal.
let finderTimer = 0;
function spotlightFinder(on = true) {
  clearTimeout(finderTimer);
  $('finder').classList.toggle('primary', on);
  $('download').classList.toggle('primary', !on);
  if (on) finderTimer = setTimeout(() => spotlightFinder(false), 10000);
}
// History search: the matching words get an accent underline.
function marked(node, text, query) {
  const at = query ? text.toLowerCase().indexOf(query) : -1;
  if (at < 0) { node.textContent = text; return; }
  const hit = document.createElement('mark');
  hit.textContent = text.slice(at, at + query.length);
  node.replaceChildren(text.slice(0, at), hit, text.slice(at + query.length));
}
function renderHistory() {
  $('recentList').replaceChildren();
  $('historyList').replaceChildren();
  const query = $('historySearch').value.trim().toLowerCase();
  if (!historyRows.length) {
    for (const id of ['recentList','historyList']) {
      const text = document.createElement('p');
      text.className = id === 'recentList' ? 'muted recent-empty' : 'muted';
      text.textContent = 'Completed downloads appear here.';
      $(id).append(text);
    }
  }
  historyRows.forEach((record,index) => {
    const label = document.createElement('span');
    const title = document.createElement('strong');
    const detail = document.createElement('small');
    marked(title, record.title || 'Download', query);
    detail.textContent = historyLabel(record);
    label.append(title,detail);
    if (index < 20) {
      const recent = document.createElement('button');
      recent.className = 'recent';
      const icon = document.createElement('img');
      icon.src = '/assets/link.png';
      icon.alt = '';
      const recentLabel = label.cloneNode(true);
      recentLabel.lastElementChild.textContent = historyLabel(record,true);
      recent.append(icon,recentLabel);
      recent.onclick = () => reloadRecord(record);
      $('recentList').append(recent);
    }
    const fields = [record.title, record.date, record.request?.kind, historyLabel(record)];
    if (query && !fields.some(field => typeof field === 'string' && field.toLowerCase().includes(query))) return;
    const row = document.createElement('div');
    row.className = 'history-item';
    const text = document.createElement('div');
    text.append(label);
    const again = document.createElement('button');
    again.textContent = 'Load again';
    again.onclick = () => reloadRecord(record);
    const finder = document.createElement('button');
    finder.textContent = 'Show in Finder';
    // Problems are explained on the row itself; History stays open.
    const note = document.createElement('small');
    note.className = 'row-note';
    if (record.missing) {
      note.textContent = 'This file has been moved or deleted.';
      finder.disabled = true;
    }
    finder.onclick = () => reveal(record.file).catch(error => { note.textContent = error.message; });
    text.append(note);
    row.append(text,again,finder);
    $('historyList').append(row);
  });
  if (query && historyRows.length && !$('historyList').children.length) {
    const empty = document.createElement('p');
    empty.className = 'muted search-empty';
    empty.textContent = 'No downloads match your search.';
    $('historyList').append(empty);
  }
  pagers.download.render();
  $('historyList').scrollTop = 0;
  historyPlace();
}
$('historySearch').addEventListener('input', renderHistory);
// Where you are in the list, beside the search: "1–9 of 40" (the rows in view), kept up while scrolling.
let placeFrame = 0;
function historyPlace() {
  placeFrame = 0;
  const list = $('historyList');
  const rows = [...list.querySelectorAll('.history-item')];
  if (!rows.length) { $('historyCount').textContent = ''; return; }
  const box = list.getBoundingClientRect();
  // Rows wholly in view; when none is (a very short window), the ones partly in view.
  const boxes = rows.map((row, i) => [i + 1, row.getBoundingClientRect()]);
  let seen = boxes.filter(([, r]) => r.top >= box.top - 1 && r.bottom <= box.bottom + 1).map(([i]) => i);
  if (!seen.length) seen = boxes.filter(([, r]) => r.bottom > box.top && r.top < box.bottom).map(([i]) => i);
  $('historyCount').textContent = !seen.length || seen.length === rows.length
    ? `${rows.length} download${rows.length === 1 ? '' : 's'}`
    : `${seen[0]}–${seen[seen.length - 1]} of ${rows.length}`;
}
$('historyList').addEventListener('scroll', () => { if (!placeFrame) placeFrame = requestAnimationFrame(historyPlace); }, {passive: true});
new ResizeObserver(() => historyPlace()).observe($('historyList'));
async function refreshHistory() {
  try { historyRows = await api('/history'); renderHistory(); }
  catch (error) { $('historyList').textContent = error.message || 'Could not read download history.'; }
}
// After the page reloads (or the web view restarts) while a job runs, pick that job up again.
async function reattachDownload(active) {
  if (busy || pending) return;
  busy = true;
  tab('download');
  showDownloadStart(false);
  show('jobFooter', true);
  show('jobMetrics', true);
  jobMeter.reset();
  const several = active.kind === 'download-batch';
  $('exportSummary').textContent = several ? `${active.request?.links || 'Several'} videos` : active.request?.title || 'Download in progress';
  show('batchPanel', several);
  lock(true);
  try {
    const result = await watch(active.job, 'download');
    if (result?.warnings?.length) $('message').textContent = 'Saved with warnings: ' + result.warnings.join(' ');
  } catch (error) {
    fail(error);
  } finally {
    finishJob();
    refreshHistory();
    if (!info && !several) showDownloadStart(true);
  }
}
addEventListener('DOMContentLoaded', async () => {
  let active = {};
  try { active = await api('/active'); } catch { return; }
  if (active.kind === 'download' || active.kind === 'download-batch') reattachDownload(active);
  else if (active.kind === 'engine') watchEngine(active.job);
  else if (active.job) window.vf.onActive?.(active);
  else offerClipboard();
});

// Settings › Downloading: the download engine (yt-dlp) and signing in through a browser.
const engineMeter = new Meter('engine');
function newer(a, b) {
  const parts = v => String(v || '').match(/\d+/g)?.map(Number) || [0];
  const x = parts(a), y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}
function renderEngine(status, note = '') {
  $('engineLine').textContent = (status.version ? status.version : 'Version unknown') + ' · updates itself weekly';
  const lines = [];
  if (note) lines.push(note);
  else if (status.latest && newer(status.latest, status.version)) lines.push(`Version ${status.latest} is available.`);
  if (status.checked) lines.push('Last checked ' + new Date(status.checked * 1000).toLocaleString([], {dateStyle: 'medium', timeStyle: 'short'}) + '. Checks weekly on its own.');
  if (status.error) lines.push('The last update didn’t install: ' + status.error);
  $('engineDetail').textContent = lines.join(' ');
  $('engineBack').textContent = `Use previous version (${status.previous})`;
  show('engineBack', !!status.previous);
  // Only something to act on opens it: a failed update or a newer version it hasn't picked up yet.
  if (status.error || (status.latest && newer(status.latest, status.version))) $('engineBox').open = true;
}
async function loadEngine() {
  try { renderEngine(await api('/engine')); } catch (error) { $('engineDetail').textContent = error.message; }
}
async function watchEngine(id) {
  $('engineUpdate').disabled = true;
  $('engineBack').disabled = true;
  $('engineBox').open = true;
  show('engineMetrics', true);
  engineMeter.reset();
  try {
    const state = await track(id, 'updates', state => {
      engineMeter.update(state);
      if (state.state === 'running') $('engineDetail').textContent = state.stage || 'Working…';
    }, ms => { $('engineDetail').textContent = reconnecting(ms); }, 400);
    if (state.state === 'error') throw new Error(state.message);
    renderEngine(await api('/engine'), state.message);
  } catch (error) {
    $('engineDetail').textContent = error.message;
  } finally {
    $('engineUpdate').disabled = false;
    $('engineBack').disabled = false;
    show('engineMetrics', false);
  }
}
$('engineUpdate').onclick = async () => {
  $('engineUpdate').disabled = true;
  $('engineDetail').textContent = 'Checking for a newer download engine…';
  try { watchEngine((await api('/engine/update', {})).job); }
  catch (error) { $('engineDetail').textContent = error.message; $('engineUpdate').disabled = false; }
};
$('engineBack').onclick = async () => {
  try { renderEngine(await api('/engine/rollback', {}), 'Using the previous version again.'); }
  catch (error) { $('engineDetail').textContent = error.message; }
};
const COOKIE_NOTES = {
  safari: 'Safari keeps its sign-ins private: allow Media Tools in System Settings › Privacy & Security › Full Disk Access, or choose Chrome instead.',
  chrome: 'The first time, your Mac asks to allow access to “Chrome Safe Storage”. Choose Always Allow.',
  edge: 'The first time, your Mac asks to allow access to “Microsoft Edge Safe Storage”. Choose Always Allow.',
  brave: 'The first time, your Mac asks to allow access to “Brave Safe Storage”. Choose Always Allow.',
  firefox: 'Uses the Firefox profile you use most.'
};
// With a browser chosen, its one-time setup step takes the place of the general description.
function noteCookies() {
  const note = COOKIE_NOTES[$('cookies').value] || '';
  $('cookiesNote').textContent = note;
  show('cookiesAbout', !note);
}
$('cookies').onchange = () => {
  const cookies = $('cookies').value;
  noteCookies();
  configuration = configuration.then(() => api('/preferences', {cookies}))
    .catch(error => { $('cookiesNote').textContent = error.message; });
};
// Settings previews are immediate. Persist only committed slider changes and serialize writes.
function saveAppearance(preference) {
  configuration = configuration.then(async () => {
    await api('/preferences', preference);
    $('appearanceStatus').textContent = '';
  }).catch(() => {
    $('appearanceStatus').textContent = 'Couldn’t save this appearance setting.';
  });
}

// Accent colour and grey tone: one hue each (0–359), previewed while dragging, saved when let go.
const HUE_NAMES = [[15, 'red'], [45, 'orange'], [75, 'amber'], [105, 'yellow green'], [150, 'green'], [190, 'teal'],
                   [230, 'sky blue'], [265, 'blue'], [300, 'violet'], [335, 'magenta'], [360, 'red']];
const hueName = value => HUE_NAMES.find(([top]) => value < top)[1];
function hueSlider(id, property, key, fallback, reset) {
  const input = $(id);
  const preview = () => {
    document.documentElement.style.setProperty(property, String(input.valueAsNumber));
    input.setAttribute('aria-valuetext', `${hueName(input.valueAsNumber)} (${input.value}°)` +
      (input.valueAsNumber === fallback ? ', the original' : ''));
    $(reset).disabled = input.valueAsNumber === fallback;
  };
  const commit = value => { input.value = value; preview(); saveAppearance({[key]: input.valueAsNumber}); };
  input.oninput = preview;
  input.onchange = () => commit(input.valueAsNumber);
  $(reset).onclick = () => { commit(fallback); input.focus(); };
  return value => { input.value = Number.isInteger(value) ? value : fallback; preview(); };
}
const setAccentHue = hueSlider('accentHue', '--accent-hue', 'accent_hue', 274, 'accentReset');
const setGreyHue = hueSlider('greyHue', '--grey-hue', 'grey_hue', 286, 'greyReset');
// Lightness: darker or lighter greys, keeping their tint. 0 is the original look.
const lightness = $('lightness');
function previewLightness() {
  const value = lightness.valueAsNumber || 0;
  document.documentElement.style.setProperty('--lightness', String(value));
  lightness.setAttribute('aria-valuetext', value === 0 ? 'Default' : `${Math.abs(value)}% ${value < 0 ? 'darker' : 'lighter'}`);
  $('lightnessReset').disabled = value === 0;
}
lightness.oninput = previewLightness;
lightness.onchange = () => {
  previewLightness();
  saveAppearance({lightness: lightness.valueAsNumber});
};
$('lightnessReset').onclick = () => {
  lightness.value = 0;
  previewLightness();
  saveAppearance({lightness: 0});
  lightness.focus();
};
Object.assign(window.vf, { api, show, tab, go, time, reveal, refreshHistory, Meter, pagers, track, reconnecting });
const initialState = JSON.parse($('initialState').textContent);
const saved = initialState.preferences;
if (Array.from($('kind').options).some(option => option.value === saved.kind)) $('kind').value = saved.kind;
setDestination(saved.destination || 'Downloads');
$('level').checked = saved.level === true;
if (Array.from($('cookies').options).some(option => option.value === saved.cookies)) $('cookies').value = saved.cookies;
noteCookies();
setAccentHue(saved.accent_hue);
setGreyHue(saved.grey_hue);
lightness.value = saved.lightness ?? 0;
previewLightness();
qualities();
draw();
historyRows = Array.isArray(initialState.history) ? initialState.history : [];
renderHistory();
$('url').focus();
