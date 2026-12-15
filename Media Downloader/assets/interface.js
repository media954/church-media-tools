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
  // A reply that isn't JSON (a crash page, a cut-off reply) would otherwise surface as WebKit's
  // "The string did not match the expected pattern."
  let result;
  try { result = await response.json(); }
  catch { throw new Error(response.ok ? 'The app sent an unreadable reply. Try again.' : `The app couldn’t do that (error ${response.status}).`); }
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
// Every job being tracked, oldest first. The bar shows the newest one that isn't on the current page,
// so when one of two jobs ends, the other one still running comes back into the bar.
const backgroundJobs = [];
let backgroundJob = null;   // the one the bar shows
const PAGE_LABELS = {download: 'Download', lyrics: 'Captions', updates: 'Update'};

function renderBackgroundJob() {
  backgroundJob = backgroundJobs.findLast(active => active.owner !== page) || null;
  const visible = !!backgroundJob;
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
    if (backgroundJobs.includes(active)) {
      active.message = error.message;
      renderBackgroundJob();
    }
  } finally {
    $('backgroundCancel').disabled = false;
  }
};

// The destination is always the resting layout. Animate from the visible rectangle,
// including an interrupted stretch, without moving hit targets or reflowing the bar.
const glider = document.querySelector('.tab-glider');
const underline = glider.firstElementChild;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const motion = {speed: 100, stretch: 65, distance: 18, reduced: false};
const still = () => reduceMotion.matches || motion.reduced;
const ms = time => time * 100 / motion.speed;
let gliderOn, destination, entrance = [], layers = [], retiring = [], leaving = null;
function placeGlider(animate = true) {
  const active = document.querySelector('.topbar [data-tab].active');
  if (!active) return;
  const centre = el => !!el?.closest('.topbar > nav.tabs');
  const bar = glider.parentElement.getBoundingClientRect();
  const box = active.getBoundingClientRect();
  const left = box.left - bar.left;
  const target = [left, box.width].join('/');
  if (active === gliderOn && target === destination && !still()) return;
  const moving = animate && gliderOn && !still();
  const returning = !centre(gliderOn);
  const visible = glider.getBoundingClientRect();
  const alpha = Number(getComputedStyle(glider).opacity);
  const line = underline.getBoundingClientRect();
  gliderOn = active;
  destination = target;
  for (const node of [glider, underline]) node.getAnimations().forEach(a => a.cancel());
  const pose = (dx, scale, opacity = 1) => ({transform: 'translateX(' + dx + 'px) scaleX(' + scale + ')', opacity});
  const ease = 'cubic-bezier(.22,.85,.28,1)';
  if (!centre(active)) {
    glider.style.opacity = '0';
    if (moving && !returning && visible.width) {
      const base = glider.getBoundingClientRect();
      glider.animate([pose(visible.left - base.left, visible.width / base.width, alpha),
                      pose(base.width * .32, .36, 0)], {duration: ms(150), easing: ease});
    }
    return;
  }
  Object.assign(glider.style, {left: left + 'px', width: box.width + 'px', opacity: '1'});
  if (!moving || !box.width || !visible.width) return;
  const amount = motion.stretch / 100;
  if (returning && alpha < .05) {
    glider.animate([pose(box.width * .28, .44, 0), pose(0, 1)],
      {duration: ms(210), easing: 'cubic-bezier(.2,.8,.3,1)'});
    return;
  }
  const dx = visible.left - box.left;
  const ratio = visible.width / box.width;
  const travel = box.width / 2 - dx - visible.width / 2;
  const extra = Math.min(42, Math.abs(travel) * .42) * amount;
  // Keep the centre on a single easing curve. Stretch and release symmetrically
  // along that path so the highlight never accelerates abruptly at peak width.
  const frames = Array.from({length: 9}, (_, i) => {
    const t = i / 8;
    const width = visible.width + (box.width - visible.width) * t + extra * 4 * t * (1 - t);
    return pose(dx + (visible.width - width) / 2 + travel * t, width / box.width, alpha + (1 - alpha) * t);
  });
  glider.animate(frames, {duration: ms(220), easing: 'cubic-bezier(.22,.65,.26,1)'});
  // Undo the parent's initial stretch on the line, then let its trailing edge catch up.
  const width = box.width - 24;
  if (width > 0 && ratio > 0) underline.animate([
    pose((line.left - visible.left) / ratio - 12, line.width / ratio / width),
    {...pose(-Math.sign(travel) * extra * .12, 1), offset: .42},
    pose(0, 1)
  ], {duration: ms(210), easing: 'cubic-bezier(.22,.65,.26,1)'});
}
placeGlider(false);
document.fonts?.ready.then(() => placeGlider(false));
function syncMotion() {
  document.documentElement.classList.toggle('quietMotion', still());
  if (still()) {
    settleMotion();
    placeGlider(false);
  }
}
reduceMotion.addEventListener('change', syncMotion);
const watchHeader = new ResizeObserver(() => placeGlider(false));
watchHeader.observe(document.querySelector('.topbar'));
watchHeader.observe(document.querySelector('.tabs'));

// Home's moving groups: the heading (its tools and New task stay anchored), each task row, group label and side
// note, and Calendar by its bar, weekday line and weeks (never single dates).
const HOME_VIEW = ['#hubHead .hubHeading', '#hubGrid .hubGroup', '#hubGrid .hubRow', '#hubGrid .hubMore', '#hubGrid .hubSource',
                   '#hubGrid .hubMain > .hubEmpty', '#hubGrid .hubAside > *', '#hubGrid > :not(.hubWork, .calMonth)',
                   '#hubGrid .calWeekdays', '#hubGrid .calWeek'];
const ENTRANCE = {
  // Home: the heading, then each task row, group label and side note in turn, then the row of destinations.
  home: () => HOME_VIEW,
  download: () => $('mediaWorkspace').classList.contains('hidden')
    ? ['#emptyState h1', '#emptyState p', '#linkForm', '#clipOffer', '#batchPanel', '#downloadRecent .section-head',
       '#recentList', '#exportOptions', '#jobFooter']
    : ['#linkForm', '#clipOffer', '#mediaWorkspace .source-text', '#mediaWorkspace .toggle', '#screen', '#trimTools',
       '#batchPanel', '#exportOptions', '#jobFooter'],
  lyrics: () => ['#lyricsTab .page-head h1', '#lyricsTab .page-head p', '.lyric-workflow > .field',
                 '#lyricRecentOptions', '.lyric-timing', '#lyricsTab .job-footer'],
  // The list card itself moves (its rows are redrawn when History refreshes, which would cut their motion short).
  history: () => ['#historyTab .page-head', '#historyList'],
  updates: () => ['#updatesTab .page-head', '#updatesTab > :not(.page-head)'],
};
/* One coordinator, four gestures. Selection and content are already committed when it runs; it only moves a few
   visible groups (opacity and transform) and never holds up a click.
   - sweep: a top tab. Content starts on the selected tab's side (direction 1 = right) and settles; the heading
     leads, then each row of groups ripples in, while the underline (placeGlider) leads them all.
   - rise: Today to a bottom button. Today lifts away while the destination rises from below, in one gesture.
   - back: a bottom button to Today (the selected button again, Home, Back, Escape). The reverse, with the same
     weight: the view sinks away and Today comes down from above.
   - sway: bottom button to bottom button, and into or out of a project. The view yields to one side as the next
     comes in from the other (direction 1 = from the right, in the buttons' order), on a shallow arc that levels
     out at rest. Never through Today, never a vertical launch.
   Home's three carry the view being left: leaveView() copies it before the redraw, and enter() moves the copy out
   (inert and hidden from assistive tech, like every layer here) on the same curve the new view comes in on. The
   heading leads the body. Times are at Speed 100 and scale with it; travel is per px of Slide distance (default
   18): sweep 26 px; rise and back 45 px in, 36 px out; sway 36 px across, 29 px out, on a 6 px arc. 0 px leaves
   only the fade. A newer gesture starts from what is on screen; resize, reduced motion or a redraw settle all. */
const VIEW_EASE = 'cubic-bezier(.3,.1,.12,1)';   // a gentle start, a long deceleration
const GESTURE = {
  sweep: {time: 320, gap: 30, cap: 120, lead: 30, x: 1.45, y: 0, fade: .4, ease: 'cubic-bezier(.22,.8,.26,1)'},
  rise:  {time: 440, gap: 28, cap: 112, lead: 0, x: 0, y: 2.5, arc: 0, out: .8, fade: 0, ease: VIEW_EASE},
  back:  {time: 440, gap: 28, cap: 112, lead: 0, x: 0, y: -2.5, arc: 0, out: .8, fade: 0, ease: VIEW_EASE},
  sway:  {time: 420, gap: 26, cap: 104, lead: 0, x: 2, y: 0, arc: -.35, out: .8, fade: 0, ease: VIEW_EASE},
};
/* Display titles move letter by letter: one per page and view (Download a video, Make captions, Download history,
   Settings; on Home: Today, My tasks, Projects or the open project, Services, and Calendar's month or week title).
   Arriving, the trailing letter of the trailing word goes first and the ripple runs back through each word, then
   the word before (Download a video: o, e, d, i, v, a, then d, a, o, l, n, w, o, D); leaving, the reverse.
   Punctuation settles with the letter beside it. Each letter keeps its own final slot: it only travels the way
   the view does. The real heading never changes (text, icon, width, accessible name); it is only see-through
   while an aria-hidden copy of its letters, measured against it, moves. 15 ms between letters, 80 ms between
   words, the whole ripple bounded so a long title still lands with the view. Other text never splits. */
const TITLES = {download: '#emptyState:not(.hidden) #downloadHeading', home: '#hubTitle, #hubGrid .calPeriod',
                lyrics: '#lyricsHeading', history: '#historyHeading', updates: '#settingsHeading'};
const LETTERS = {char: 15, word: 80, share: .62, most: 90};
function enterPage(name, from) {
  const direction = TABS.indexOf(name) > TABS.indexOf(from) ? 1 : -1;
  enter(ENTRANCE[name](), from ? {kind: 'sweep', direction} : null, name);
}
// Within Home only the view's own content moves: the header's tools and New task stay put.
// enterView(0) settles (render() calls it after every redraw: a refresh, a filter edit or new data never
// replays an entrance); a number is a sideways sweep; {kind, direction} is one of Home's gestures, right after
// leaveView() took the view being left (dashboard.js open()).
const HOME_SWITCH = HOME_VIEW;
window.vf.enterView = how => {
  if (page !== 'home') return;
  if (typeof how !== 'object') how = how ? {kind: 'sweep', direction: Math.sign(how)} : null;
  enter(HOME_SWITCH, how, 'home');
};
window.vf.leaveView = () => {
  leaving = null;
  if (page !== 'home' || still()) return;
  leaving = capture();
  // What is still on its way out fades from where it is (anything older goes: never a pile of copies). A title
  // still arriving hands its letters to the copy.
  for (const layer of retiring) { clearTimeout(layer.vfTimer); layer.remove(); }
  retiring = [];
  for (const layer of [...layers]) (layer.dataset.role === 'in' ? drop : retire)(layer);
  layers = [];
  // The gesture right after the redraw takes the copy; nothing else may.
  queueMicrotask(() => { leaving = null; });
};
// Stop every entrance where it is headed and take away every layer: on interruption, resize and reduced motion.
function settleMotion() {
  const running = entrance;
  entrance = [];
  running.forEach(a => a.cancel());
  for (const layer of [...layers]) drop(layer);
  layers = [];
  // The redraw between leaveView() and its gesture settles too: what is fading out then keeps fading.
  if (!leaving) {
    for (const layer of retiring) { clearTimeout(layer.vfTimer); layer.remove(); }
    retiring = [];
  }
}
window.vf.settleMotion = () => settleMotion();
addEventListener('resize', () => settleMotion());
// Letters are pinned to the window: scrolling by hand while they move lands them at once.
const landLetters = () => { if (layers.length) layers.filter(l => l.classList.contains('vfLetters')).forEach(drop); };
addEventListener('wheel', landLetters, {passive: true});
addEventListener('touchmove', landLetters, {passive: true});
function drop(layer) {
  clearTimeout(layer.vfTimer);
  layer.remove();
  layer.vfTitle?.classList.remove('vfLettering');
  layers = layers.filter(l => l !== layer);
}
// Quickly out from wherever it is now (a newer gesture took over), then gone.
function retire(layer) {
  clearTimeout(layer.vfTimer);
  retiring.push(layer);
  const gone = () => { clearTimeout(layer.vfTimer); layer.remove(); retiring = retiring.filter(l => l !== layer); };
  layer.animate([{opacity: 1}, {opacity: 0}], {duration: ms(120), easing: 'ease-out', fill: 'forwards'}).onfinish = gone;
  layer.vfTimer = setTimeout(gone, ms(120) + 80);
}
// A layer stays until its last part lands (or a timer: WebKit can pause frames, and so animation events, for a
// window in the background), and goes at once when anything settles the motion.
function hold(layer, anims, time) {
  layers.push(layer);
  const done = () => { if (layers.includes(layer)) drop(layer); };
  Promise.all(anims.map(a => a.finished)).then(done, () => {});
  layer.vfTimer = setTimeout(done, time + 150);
}

function enter(selectors, how, name) {
  // Read first: where anything still moving is now, so a new sweep continues from there instead of jumping.
  const visible = new Map();
  for (const a of entrance) {
    const target = a.effect?.target;
    if (!target?.isConnected || visible.has(target)) continue;
    if (a.playState === 'finished' || a.playState === 'idle') continue;
    const style = getComputedStyle(target);
    if (style.transform !== 'none') visible.set(target, {transform: style.transform, opacity: style.opacity});
  }
  settleMotion();
  const g = how && GESTURE[how.kind];
  const out = g ? leaving : null;
  if (g) leaving = null;
  if (still() || !g) return;
  const view = $('workspace').getBoundingClientRect();
  const candidates = new Set(document.querySelectorAll(selectors.join(',')));
  const blocks = [];
  for (const element of candidates) {
    // A row inside a section must never inherit two slides.
    let parent = element.parentElement;
    while (parent && !candidates.has(parent)) parent = parent.parentElement;
    if (parent) continue;
    if (element.hidden) continue;
    const box = element.getBoundingClientRect();
    if (box.height && box.top < view.bottom && box.bottom > view.top) blocks.push({element, box});
  }
  const title = readTitle(name);
  // Groups whose tops are within 12 px start together, from the top: the heading leads.
  blocks.sort((a, b) => a.box.top - b.box.top);
  const rows = [];
  for (const block of blocks) {
    const last = rows[rows.length - 1];
    if (last && block.box.top - last.top <= 12) last.blocks.push(block);
    else rows.push({top: block.box.top, blocks: [block]});
  }
  // Then write.
  const d = motion.distance, x = d * g.x * (how.direction || 0), y = d * g.y, arc = d * (g.arc || 0);
  const rest = {opacity: 1, transform: 'translate(0px, 0px)'};
  const arrive = how.kind === 'sweep' ? [{opacity: g.fade, transform: `translate(${x}px, ${y}px)`}, rest]
    : arcPath(x, y, 0, 0, arc, g.fade, 1, true);
  rows.forEach((row, i) => {
    const delay = ms(g.lead + Math.min(g.cap, i * g.gap));
    for (const {element} of row.blocks) {
      const from = visible.get(element);
      entrance.push(element.animate(from ? [from, rest] : arrive,
        {duration: ms(g.time), delay: from ? 0 : delay, easing: g.ease, fill: 'backwards'}));
    }
  });
  if (out) leave(out, g, -x * g.out, -y * g.out, arc);
  if (title) letters(title, 'in', g, {x, y, arc, o: g.fade}, ms(g.lead));
}
// Keyframes from one pose to another in seven steps: a straight line plus `arc` px that is gone at the resting end
// (arriving: the end; leaving: the start), so the path levels out into place. Opacity is done by about half way.
function arcPath(x0, y0, x1, y1, arc, o0, o1, arriving) {
  return Array.from({length: 7}, (_, i) => {
    const p = i / 6, lift = arc * (arriving ? (1 - p) ** 2 : p ** 2), fade = Math.min(1, p / (arriving ? .5 : .6));
    return {offset: p, opacity: +(o0 + (o1 - o0) * fade).toFixed(3),
            transform: `translate(${(x0 + (x1 - x0) * p).toFixed(2)}px, ${(y0 + (y1 - y0) * p + lift).toFixed(2)}px)`};
  });
}

/* Read, before Home redraws: its content as it looks now (anything mid-gesture where it is on screen) and its
   title's letters (still arriving: where they are). Then a copy, not yet in the page. It will live in a shadow
   tree under the same ids and classes as Home, so it looks the same, while the page, its scripts and
   getElementById or querySelector never find it (and no radio group or label reaches into it). */
function capture() {
  const content = $('hubContent');
  if (!content.offsetWidth) return null;
  const poses = new Map();
  for (const a of entrance) {
    const target = a.effect?.target;
    if (!target || poses.has(target) || !content.contains(target)) continue;
    const style = getComputedStyle(target);
    poses.set(target, [style.transform, style.opacity]);
  }
  const flying = layers.find(l => l.dataset.role === 'in' && content.contains(l.vfTitle) && l.vfTitle.textContent === l.vfText);
  const title = flying ? {...flying.vfRead, chars: flying.vfRead.chars.map((c, i) => {
    const style = getComputedStyle(flying.children[i]);
    return {...c, pose: {transform: style.transform, opacity: +style.opacity}};
  })} : readTitle('home');
  const style = getComputedStyle(content);
  const box = {top: content.offsetTop, left: content.offsetLeft, width: content.offsetWidth, height: content.offsetHeight,
               scroll: content.scrollTop, pad: (parseFloat(style.paddingRight) || 0) + content.offsetWidth - content.clientWidth};
  const clone = content.cloneNode(true);
  const all = content.getElementsByTagName('*'), copies = clone.getElementsByTagName('*');
  let titleCopy = null;
  for (let i = 0; i < all.length; i++) {
    const pose = poses.get(all[i]);
    if (pose) Object.assign(copies[i].style, {transform: pose[0], opacity: pose[1]});
    if (title && all[i] === title.title) titleCopy = copies[i];
  }
  if (!titleCopy) for (const node of clone.querySelectorAll('.vfLettering')) node.classList.remove('vfLettering');
  copyStyles();
  return {clone, box, title: titleCopy && title, titleCopy,
          home: $('homeTab').className, workspace: $('workspace').className};
}
// The page's own rules for the copy's shadow tree: built once, again only when a stylesheet changes. In the copy
// the scroll bar is hidden (its width goes to the padding instead) and the tools are hidden (the real ones stay).
let copySheet = null, copyText = '', copyKey = '';
function copyStyles() {
  const sheets = [...document.styleSheets];
  const rules = sheet => { try { return sheet.cssRules; } catch { return []; } };
  const key = sheets.map(s => rules(s).length).join();
  if (key === copyKey) return;
  copyKey = key;
  // Fonts are the document's already (and a copied @font-face would look for its file in the wrong folder).
  const kept = r => !(r instanceof CSSFontFaceRule) && !(r instanceof CSSImportRule);
  copyText = sheets.map(s => Array.from(rules(s)).filter(kept).map(r => r.cssText).join('\n')).join('\n') +
    '\n#hubContent { scrollbar-width: none; } #hubContent::-webkit-scrollbar { display: none; } .hubActions { visibility: hidden; }';
  copySheet = null;
  try { copySheet = new CSSStyleSheet(); copySheet.replaceSync(copyText); } catch { copySheet = null; }
}
// The view being left: its copy, in its old place and scroll, goes the opposite way to where the new view came
// from, on the same curve, a little quicker. Inert, hidden from assistive tech, never in the way of a click.
function leave(out, g, ex, ey, arc) {
  const {clone, box} = out;
  const host = document.createElement('div');
  host.className = 'vfOutgoing';
  host.dataset.role = 'ghost';
  host.setAttribute('aria-hidden', 'true');
  host.setAttribute('inert', '');
  Object.assign(host.style, {top: box.top + 'px', left: box.left + 'px', width: box.width + 'px', height: box.height + 'px'});
  const root = host.attachShadow({mode: 'open'});
  if (copySheet && 'adoptedStyleSheets' in root) root.adoptedStyleSheets = [copySheet];
  else root.append(Object.assign(document.createElement('style'), {textContent: copyText}));
  // The same ancestors as the real content, so every selector matches, but laid out as if they weren't there.
  const workspace = document.createElement('main'), home = document.createElement('section');
  Object.assign(workspace, {id: 'workspace', className: out.workspace});
  Object.assign(home, {id: 'homeTab', className: out.home});
  workspace.style.display = home.style.display = 'contents';
  Object.assign(clone.style, {width: '100%', height: '100%', paddingRight: box.pad + 'px'});
  home.append(clone);
  workspace.append(home);
  root.append(workspace);
  $('hubContent').after(host);
  clone.scrollTop = box.scroll;
  const head = clone.querySelector('#hubHead');
  const time = ms(g.time * .85), frames = arcPath(0, 0, ex, ey, arc, 1, 0, false);
  const parts = [[head?.querySelector('.hubHeading'), 0],
                 ...[...clone.children].filter(c => c !== head).map(c => [c, ms(g.gap * .6)])];
  const anims = parts.filter(([part]) => part).map(([part, delay]) =>
    part.animate(frames, {duration: time, delay, easing: g.ease, fill: 'both'}));
  hold(host, anims, time + ms(g.gap));
  if (out.title) letters(out.title, 'out', g, {x: ex, y: ey, arc, o: 1}, 0, out.titleCopy);
}

const segmenter = window.Intl?.Segmenter ? new Intl.Segmenter(undefined, {granularity: 'grapheme'}) : null;
const graphemes = text => segmenter ? Array.from(segmenter.segment(text), s => s.segment) : Array.from(text);
const LOOK = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontStretch', 'fontVariant', 'fontFeatureSettings',
              'fontVariationSettings', 'letterSpacing', 'color', 'textShadow', 'webkitFontSmoothing'];
// Read: the page's display title, each visible grapheme's box and word, and how the title is drawn.
function readTitle(name) {
  const title = [...document.querySelectorAll(TITLES[name] || ':not(*)')]
    .find(t => t.getClientRects().length);
  if (!title) return null;
  const chars = [], range = document.createRange();
  const walk = document.createTreeWalker(title, NodeFilter.SHOW_TEXT);
  let word = -1, apart = true;
  for (let node; (node = walk.nextNode());) {
    let at = 0;
    for (const g of graphemes(node.data)) {
      const start = at;
      at += g.length;
      if (!g.trim()) { apart = true; continue; }
      if (apart) word++;
      apart = false;
      range.setStart(node, start);
      range.setEnd(node, at);
      const box = range.getBoundingClientRect();
      if (box.width || box.height) chars.push({g, word, letter: /[\p{L}\p{N}]/u.test(g), box});
      if (chars.length > LETTERS.most) return null;   // a very long title moves whole, with its group
    }
  }
  if (!chars.length) return null;
  const style = getComputedStyle(title), look = {};
  for (const key of LOOK) if (style[key]) look[key] = style[key];
  return {title, chars, look, clip: $('workspace').getBoundingClientRect()};
}
// When each letter starts (ms at Speed 100): whole words in turn, each letter in turn within its word, from the
// trailing end (or the leading end); punctuation with the letter beside it; scaled down to fit in `room`.
function ripple(chars, leading, room) {
  const words = [];
  for (const c of chars) (words[c.word] ||= []).push(c);
  const order = words.filter(Boolean);
  if (!leading) order.reverse();
  order.forEach((list, w) => {
    const marks = list.filter(c => c.letter);
    if (!leading) marks.reverse();
    marks.forEach((c, i) => { c.at = w * LETTERS.word + i * LETTERS.char; });
    list.forEach((c, i) => {
      if (c.letter) return;
      let near;
      for (let step = 1; !near && step < list.length; step++) near = [list[i - step], list[i + step]].find(n => n?.letter);
      c.at = near ? near.at : w * LETTERS.word;
    });
  });
  const most = Math.max(...chars.map(c => c.at));
  if (most > room) for (const c of chars) c.at *= room / most;
}
// A title's letters on their own aria-hidden layer, each over its slot in the real heading (which goes
// see-through meanwhile), moving the way the view does: arriving from the gesture's start to rest, leaving
// (`owner` is the copy's heading) from rest, or from where an arriving letter was, to the way out.
function letters(read, role, g, {x, y, arc, o}, base, owner = read.title) {
  const arriving = role === 'in';
  const time = g.time * (arriving ? LETTERS.share : .5);
  const chars = read.chars.map(c => ({...c}));
  ripple(chars, !arriving, arriving ? g.time + g.cap - time : g.time * .85 - time);
  const layer = document.createElement('div');
  layer.className = 'vfLetters';
  layer.dataset.role = role;
  layer.setAttribute('aria-hidden', 'true');
  const {clip} = read;
  Object.assign(layer.style, read.look, {left: clip.left + 'px', top: clip.top + 'px', width: clip.width + 'px', height: clip.height + 'px'});
  document.body.append(layer);
  const frames = arriving ? arcPath(x, y, 0, 0, arc, o, 1, true) : arcPath(0, 0, x, y, arc, o, 0, false);
  let last = 0;
  const anims = chars.map(c => {
    const span = document.createElement('span');
    span.textContent = c.g;
    Object.assign(span.style, {left: c.box.left - clip.left + 'px', top: c.box.top - clip.top + 'px', lineHeight: c.box.height + 'px'});
    layer.append(span);
    const delay = base + ms(c.at);
    last = Math.max(last, delay);
    return span.animate(c.pose ? [{...c.pose, offset: 0}, ...frames.slice(1)] : frames,
      {duration: ms(time), delay, easing: g.ease, fill: 'both'});
  });
  layer.vfTitle = owner;
  layer.vfRead = read;
  layer.vfText = owner.textContent;
  owner.classList.add('vfLettering');
  hold(layer, anims, last + ms(time));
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
      pane.scrollTo({top: Math.max(0, pane.scrollTop + move), behavior: still() ? 'auto' : 'smooth'});
    }
    // The Video link field only gets a caret when the editor clicks it or tabs to it: going there
    // focuses its form instead, so the next Tab lands in the field and stray typing goes nowhere.
    if (element === $('url')) { restLinkFocus(); return; }
    if (element.tabIndex < 0 && !element.hasAttribute('tabindex')) element.setAttribute('tabindex', '-1');
    element.focus({preventScroll: true});
  });
}
// Keyboard focus that rests on the link form (not a text field): no caret, nothing typed lands anywhere,
// Tab moves into the Video link field and Cmd+V still pastes there (see the paste handler below).
function restLinkFocus() {
  const form = $('linkForm');
  if (!form.hasAttribute('tabindex')) form.setAttribute('tabindex', '-1');
  form.focus({preventScroll: true});
}

function tab(name) {
  goTicket++;   // picking a tab cancels a go() still on its way
  const changed = page !== name;
  const from = page;
  page = name;
  if (from === 'home' && changed) window.vf.leaveHome?.();
  // Planner destinations share one tab. Leave its chrome untouched on
  // those switches instead of forcing a layout of the outgoing task list.
  if (changed || !gliderOn) {
    for (const id of TABS) show(id + 'Tab', id === name);
    for (const button of document.querySelectorAll('[data-tab]')) {
      const selected = button.dataset.tab === name;
      button.classList.toggle('active', selected);
      if (selected) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    renderBackgroundJob();
    $('workspace').scrollTop = 0;
    placeGlider();
  }
  // Measure entrance positions only after the new content has settled.
  if (name === 'home') window.vf.renderHome?.();
  pagers[name]?.render();
  if (changed) enterPage(name, from);
  if (changed && name === 'history') refreshHistory();
  if (name === 'updates') loadEngine();
  if (name === 'download' && changed) offerClipboard();
  window.vf.onTab?.(name);
}

$('newDownload').onclick = () => {
  if (isLocked) { tab('download'); return; }
  resetVideo();
  $('url').value = '';
  refreshLinkMode();
  go('linkForm');   // shows the empty field; the caret waits for a click or Tab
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
    const per = this.list.id === 'recentList' ? 4 : Math.max(1, Math.floor((this.list.clientWidth + 8) / 195));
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
$('play').onclick=()=>{if(!info)return;if(!/youtube/i.test(info.site)){fail(Error('Use Open original for playback on this website.'));return}$('playback').showModal();watchLoop(true);loadPlayback()};
function stopPlayback(){player?.mute?.();player?.pauseVideo?.();$('playback').close()}
$('closePlayback').onclick=stopPlayback;$('playback').addEventListener('close',()=>{watchLoop(false);player?.mute?.();player?.pauseVideo?.()});
$('cc').onchange=()=>{if($('cc').checked)player?.loadModule?.('captions');else player?.unloadModule?.('captions')};
// While the playback dialog is open, stop (or loop) at the end of the section. The timer runs only then.
let loopTimer=0;
function watchLoop(on){clearInterval(loopTimer);loopTimer=on?setInterval(()=>{if(!playReady||!$('playback').open||!section)return;if(player.getCurrentTime()>=b&&player.getPlayerState()===1){if($('loop').checked)player.seekTo(a,true);else player.pauseVideo()}},100):0}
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
  if (info) mode(section);   // redraws, summary included
  else printSummary();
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
// The last part of a path: a file's or folder's own name. Shared with tools.js.
const fileName = path => String(path).split(/[\\/]/).filter(Boolean).pop() || String(path);
function setDestination(path) {
  $('destination').value = fileName(path);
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
  $('log').textContent = '';
  $('detailSummary').textContent = '';
  $('detailsTab').open = false;
  for (const id of ['detailsTab','jobFooter','mediaWorkspace','exportOptions','download','finder','toLyrics','jobMetrics','batchPanel','clipOffer']) show(id,false);
  $('batchList').replaceChildren();
  showDownloadStart(true);
  printSummary();
}
// Disabling the focused control drops keyboard focus to the page; finishJob() brings it back.
let lockedFocus = null;
function lock(on) {
  if (on && !isLocked) lockedFocus = document.activeElement;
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
  backgroundJobs.push(active);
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
    const at = backgroundJobs.indexOf(active);
    if (at >= 0) backgroundJobs.splice(at, 1);
    renderBackgroundJob();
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
// Cancel while the link is still being sent (no job yet): remembered, and sent once the job's ID arrives.
let cancelSoon = false;
$('loaderCancel').onclick = () => {
  if (job) { $('cancel').onclick(); return; }
  if (!busy) return;
  cancelSoon = true;
  $('loaderDetail').textContent = 'Cancelling…';
};
// Focus goes back where it was when the job locked the page, or to the next sensible control,
// unless the editor has moved it somewhere else meanwhile.
function refocusAfterJob() {
  const was = lockedFocus;
  lockedFocus = null;
  if (page !== 'download' || (document.activeElement && document.activeElement !== document.body)) return;
  const usable = element => element && element.isConnected && !element.disabled && element.getClientRects().length;
  // A loaded video: Download is the next step. Otherwise the control that had focus, or the link form.
  if (info && usable($('download'))) $('download').focus({preventScroll: true});
  else if (usable(was) && was !== document.body && was !== $('url')) was.focus({preventScroll: true});
  else if ($('linkForm').getClientRects().length) restLinkFocus();
}
function finishJob() {
  job = null;
  busy = false;
  cancelSoon = false;
  lock(false);
  show('jobMetrics',false);
  refocusAfterJob();
}
async function loadVideo(url, saved) {
  if (busy || pending) return;
  resetVideo();
  $('url').value = url;
  metrics = {loadAt:performance.now()};
  busy = true;
  cancelSoon = false;
  lock(true);
  $('message').textContent = 'Reading video information…';
  showDownloadStart(false);
  loading(true);
  jobMeter.reset();
  try {
    const response = await api('/inspect',{url});
    if (cancelSoon) {
      // Cancelled before the job had an ID: stop it now and go back to the start.
      api('/cancel',{job: response.job}).catch(() => {});
      loading(false);
      showDownloadStart(true);
      return;
    }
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
// Cmd+V anywhere on Download (focus not in a text field) puts the link in the Video link field, as it did
// when the field had focus from the start. Focus goes to Load, so Return loads it, and no caret appears.
document.addEventListener('paste', event => {
  const target = event.target instanceof Element ? event.target : null;
  if (page !== 'download' || target?.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"])')) return;
  const field = $('url');
  const text = (event.clipboardData?.getData('text') || '').trim();
  if (!text || field.disabled) return;
  event.preventDefault();
  field.value = text.split(/\s+/).join(' ');
  refreshLinkMode();
  $('load').focus({preventScroll: true});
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
  const unwanted = () => page !== 'download' || busy || pending || info || $('url').value.trim();
  if (unwanted()) { show('clipOffer', false); return; }
  let links = [];
  try { ({links} = await api('/clipboard')); } catch { return; }
  // The editor may have started a job, typed a link or left Download while the clipboard was read.
  if (unwanted() || !Array.isArray(links) || !links.length || links.join(' ') === clipSeen) {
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
  restLinkFocus();   // the dismissed button is gone; focus stays nearby without a caret in the field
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
  if (!job || $('cancel').disabled) return;
  $('cancel').disabled = true;
  try { await api('/cancel',{job}); }
  catch (error) { fail(error); }
  finally { $('cancel').disabled = false; }
};
function reveal(path) { return api('/folder',{file:path}); }
$('finder').onclick = () => reveal(lastFile).catch(fail);
function reloadRecord(record) {
  if (typeof record.request?.url !== 'string') return;
  if (isLocked) { tab('download'); return; }   // a download is running: show it rather than do nothing
  go('linkForm', {block: 'start'});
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
function historyText(record, query) {
  const label = document.createElement('span');
  const title = document.createElement('strong');
  const detail = document.createElement('small');
  marked(title, record.title || 'Download', query);
  detail.textContent = historyLabel(record);
  label.append(title,detail);
  return label;
}
const emptyHistory = className => {
  const text = document.createElement('p');
  text.className = className;
  text.textContent = 'Completed downloads appear here.';
  return text;
};
// Download's Recent buttons: the 20 newest, never filtered by History's search. While a download
// runs they are made disabled, as lock() leaves them.
function renderRecentDownloads() {
  const buttons = historyRows.slice(0, 20).map(record => {
    const recent = document.createElement('button');
    recent.className = 'recent';
    recent.disabled = isLocked;
    const icon = document.createElement('img');
    icon.src = '/assets/link.png';
    icon.alt = '';
    const recentLabel = historyText(record, '');
    recentLabel.lastElementChild.textContent = historyLabel(record,true);
    recent.title = 'Load again: ' + (record.title || 'Download');
    recent.append(icon,recentLabel);
    recent.onclick = () => reloadRecord(record);
    return recent;
  });
  $('recentList').replaceChildren(...(buttons.length ? buttons : [emptyHistory('muted recent-empty')]));
  pagers.download.render();
}
// History's list, filtered by its search. Typing in the search redraws only this.
function renderHistoryList(scroll = 0) {
  $('historyList').replaceChildren();
  const query = $('historySearch').value.trim().toLowerCase();
  if (!historyRows.length) $('historyList').append(emptyHistory('muted'));
  for (const record of historyRows) {
    const fields = [record.title, record.date, record.request?.kind, historyLabel(record)];
    if (query && !fields.some(field => typeof field === 'string' && field.toLowerCase().includes(query))) continue;
    const row = document.createElement('div');
    row.className = 'history-item';
    const text = document.createElement('div');
    text.append(historyText(record, query));
    const again = document.createElement('button');
    again.textContent = 'Load again';
    again.onclick = () => reloadRecord(record);
    const finder = document.createElement('button');
    finder.textContent = 'Show in Finder';
    // Every row has the same two buttons, so VoiceOver needs the title in each name.
    again.setAttribute('aria-label', 'Load again: ' + (record.title || 'Download'));
    finder.setAttribute('aria-label', 'Show in Finder: ' + (record.title || 'Download'));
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
  }
  if (query && historyRows.length && !$('historyList').children.length) {
    const empty = document.createElement('p');
    empty.className = 'muted search-empty';
    empty.textContent = 'No downloads match your search.';
    $('historyList').append(empty);
  }
  $('historyList').scrollTop = scroll;
  historyPlace();
}
function renderHistory(scroll = 0) {
  renderRecentDownloads();
  renderHistoryList(scroll);
}
$('historySearch').addEventListener('input', () => renderHistoryList());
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
let historyRequest = 0;
async function refreshHistory() {
  const request = ++historyRequest;
  try {
    const rows = await api('/history');
    if (request !== historyRequest) return;
    historyRows = rows;
    renderHistory($('historyList').scrollTop);   // keeps the place in the list
  } catch (error) {
    if (request !== historyRequest) return;
    $('historyList').textContent = error.message || 'Could not read download history.';
    $('historyCount').textContent = '';
  }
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
  else if (active.kind === 'inspect') { api('/cancel', {job: active.job}).catch(() => {}); offerClipboard(); }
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
  // Once per new state, so a box the editor closed stays closed on the next visit to Settings.
  const attention = status.error || (status.latest && newer(status.latest, status.version)) ? [status.error, status.latest].join('|') : '';
  if (attention && attention !== engineAttention) $('engineBox').open = true;
  engineAttention = attention;
}
// Each Settings visit reads the engine's state; only the newest reply counts, and none while an
// engine update runs (its own progress is on screen then).
let engineAttention = '', engineTicket = 0, engineRunning = false;
async function loadEngine() {
  if (engineRunning) return;
  const ticket = ++engineTicket;
  try {
    const status = await api('/engine');
    if (ticket === engineTicket && !engineRunning) renderEngine(status);
  } catch (error) {
    if (ticket === engineTicket && !engineRunning) $('engineDetail').textContent = error.message;
  }
}
async function watchEngine(id) {
  engineRunning = true;
  engineTicket++;   // a read already on its way is out of date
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
    engineRunning = false;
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

// Presets affect colours only. Keep the last custom palette when auditioning another.
function setupAppearance(saved) {
  const root = document.documentElement;
  const defaults = {accent_hue:274, grey_hue:286, lightness:0, hex:'', saturation:100,
    brightness:100, tint:100, contrast:100, highlight:100, glow:100};
  const palettes = {
    Original: defaults,
    Graphite: {...defaults, tint:0, saturation:10, glow:0, contrast:110},
    Midnight: {...defaults, accent_hue:262, grey_hue:260, lightness:-60, tint:180},
    Frost: {...defaults, accent_hue:208, grey_hue:230, lightness:40, tint:145, saturation:85}
  };
  const controls = [];
  const options = saved.visual || {};
  const current = {...defaults, ...options, accent_hue:saved.accent_hue ?? 274,
    grey_hue:saved.grey_hue ?? 286, lightness:saved.lightness ?? 0};
  let custom = saved.custom_palette || null;
  const palette = () => Object.fromEntries(Object.keys(defaults).map(k => [k,current[k]]));
  // The three sections share one fixed area. Inactive controls leave the
  // focus order immediately, even while the closing animation is visible.
  const sections = document.querySelectorAll('.appearance-card .lookToggle');
  for (const button of sections) {
    button.addEventListener('click', () => {
      if (button.getAttribute('aria-expanded') === 'true') return;
      for (const header of sections) {
        const active = header === button;
        const panel = $(header.getAttribute('aria-controls'));
        header.setAttribute('aria-expanded', String(active));
        header.setAttribute('aria-disabled', String(active));
        panel.inert = !active;
        if (active) panel.scrollTop = 0;
      }
    });
  }
  const picker = $('palette');
  function persist() {
    const {accent_hue,grey_hue,lightness,...visual} = current;
    saveAppearance({accent_hue,grey_hue,lightness,visual,custom_palette:custom});
  }
  function update(key, value, commit) {
    current[key] = value;
    if (key === 'accent_hue') current.hex = '';
    if (Object.hasOwn(defaults,key)) custom = palette();
    // Dragging a slider repaints once a frame; a committed change paints at once.
    if (commit) { cancelAnimationFrame(previewFrame); previewFrame = 0; preview(); persist(); }
    else if (!previewFrame) previewFrame = requestAnimationFrame(() => { previewFrame = 0; preview(); });
  }
  let previewFrame = 0;
  function slider(key, label, min, max, initial, section, unit = '%') {
    let input, reset;
    if (section) {
      const row = document.createElement('div');
      row.className = 'appearance-row';
      row.innerHTML = '<label for="look-' + key + '">' + label + '</label><div class="hue-control">' +
        '<input type="range" id="look-' + key + '"><button class="ghost" type="button">Reset</button></div>';
      $(section).append(row);
      input = row.querySelector('input');
      reset = row.querySelector('button');
      Object.assign(input,{min,max,step:unit === '%' ? 5 : 1});
    } else {
      input = $(label);
      reset = $(label.replace('Hue','') + 'Reset');
    }
    const value = document.createElement('output');
    value.htmlFor.add(input.id);
    input.closest('.hue-control,.lightness-control').insertBefore(value,reset);
    reset.setAttribute('aria-label', 'Reset ' + input.labels[0].textContent.toLowerCase());
    current[key] ??= initial;
    input.oninput = () => update(key,input.valueAsNumber,false);
    input.onchange = () => update(key,input.valueAsNumber,true);
    reset.onclick = () => { update(key,initial,true); input.focus(); };
    controls.push(() => {
      input.value = current[key];
      value.textContent = current[key] + unit;
      input.setAttribute('aria-valuetext', value.textContent);
      reset.disabled = current[key] === initial && !(key === 'accent_hue' && current.hex);
    });
  }
  slider('accent_hue','accentHue',0,359,274,null,'°');
  slider('grey_hue','greyHue',0,359,286,null,'°');
  slider('lightness','lightness',-100,100,0);
  slider('saturation','Saturation',0,175,100,'colourDetails');
  slider('brightness','Brightness',75,120,100,'colourDetails');
  slider('tint','Grey tint',0,200,100,'colourDetails');
  slider('contrast','Text contrast',90,120,100,'colourDetails');
  slider('highlight','Tab fill',0,100,100,'colourDetails');
  slider('glow','Glow',0,200,100,'colourDetails');
  slider('speed','Speed',50,175,100,'motionDetails');
  slider('stretch','Tab stretch',0,100,65,'motionDetails');
  slider('distance','Slide distance',0,32,18,'motionDetails',' px');
  slider('lift','Hover zoom',0,25,14,'motionDetails');
  slider('drift','Parallax',0,10,3,'motionDetails',' px');
  current.reduced ??= false;
  const field = $('accentHex');
  const canvas = document.createElement('canvas').getContext('2d', {willReadFrequently:true});
  // Convert the app's OKLCH hue to an sRGB value for the native colour well.
  function hexForHue(hue) {
    canvas.fillStyle = '#aebcf7';
    canvas.fillStyle = 'oklch(.805 .086 ' + hue + ')';
    canvas.fillRect(0,0,1,1);
    return '#' + Array.from(canvas.getImageData(0,0,1,1).data.slice(0,3), n => n.toString(16).padStart(2,'0')).join('');
  }
  function preview() {
    const c = current;
    const css = (key,v) => root.style.setProperty('--' + key,String(v));
    css('accent-hue',c.accent_hue);
    css('grey-hue',c.grey_hue);
    css('lightness',c.lightness);
    const hex = c.hex || hexForHue(c.accent_hue);
    $('accentWell').value = hex;
    field.value = hex.toUpperCase();
    field.removeAttribute('aria-invalid');
    $('hexError').hidden = true;
    css('base-accent', c.hex || 'oklch(.805 .086 var(--accent-hue))');
    for (const key of ['brightness','saturation','tint','highlight']) css(key,c[key]/100);
    css('ink-adjust',(c.contrast-100)*.002);
    css('glow-alpha',c.glow*.11+'%');
    css('text-glow',c.glow*.08+'%');
    css('lift',1+c.lift/100);
    css('rise',-Math.min(7,c.lift*.36)+'px');
    css('drift-range',c.drift+'px');
    css('hover-time',19000 / c.speed + 'ms');
    css('view-time',GESTURE.sway.time * 100 / c.speed + 'ms');   // the dock mark keeps pace with a sway
    Object.assign(motion,{speed:c.speed,stretch:c.stretch,distance:c.distance,reduced:c.reduced});
    $('lessMotion').checked = c.reduced;
    syncMotion();
    picker.value = Object.keys(palettes).find(name =>
      Object.keys(defaults).every(k => c[k] === palettes[name][k])) || 'Custom';
    // Preserve a pre-1.28 colour combination before the first preset change.
    if (!custom && picker.value === 'Custom') custom = palette();
    picker.querySelector('[value="Custom"]').disabled = !custom;
    controls.forEach(paint => paint());
  }
  picker.onchange = () => {
    Object.assign(current, palettes[picker.value] || custom);
    preview();
    persist();
  };
  $('resetLook').onclick = () => {
    Object.assign(current,defaults,{speed:100,stretch:65,distance:18,lift:14,drift:3,reduced:false});
    preview();
    persist();
  };
  $('lessMotion').onchange = e => update('reduced',e.target.checked,true);
  $('accentWell').oninput = e => update('hex',e.target.value,false);
  $('accentWell').onchange = e => update('hex',e.target.value,true);
  field.onchange = () => {
    const hex = field.value.trim().replace(/^#?/,'#');
    if (/^#[a-f0-9]{6}$/i.test(hex)) update('hex',hex.toLowerCase(),true);
    else {
      field.setAttribute('aria-invalid','true');
      $('hexError').hidden = false;
    }
  };
  field.onkeydown = e => {
    if (e.key === 'Enter') field.blur();
    if (e.key === 'Escape') { preview(); field.blur(); }
  };
  preview();
}
Object.assign(window.vf, { api, show, tab, go, time, reveal, refreshHistory, Meter, pagers, track, reconnecting, fileName, MEDIA_FILE });
const initialState = JSON.parse($('initialState').textContent);
const saved = initialState.preferences;
if (Array.from($('kind').options).some(option => option.value === saved.kind)) $('kind').value = saved.kind;
setDestination(saved.destination || 'Downloads');
$('level').checked = saved.level === true;
if (Array.from($('cookies').options).some(option => option.value === saved.cookies)) $('cookies').value = saved.cookies;
noteCookies();
setupAppearance(saved);
qualities();
draw();
historyRows = Array.isArray(initialState.history) ? initialState.history : [];
renderHistory();
// Nothing is focused at startup: the Video link field shows its placeholder without a blinking caret
// until the editor clicks it or tabs to it. Cmd+V on Download still pastes a link into it.
