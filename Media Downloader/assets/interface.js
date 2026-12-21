const TOKEN = new URLSearchParams(location.search).get('token');
const $ = id => document.getElementById(id);
let info = null, a = 0, b = 0, v0 = 0, v1 = 1, current = 0, section = false;
let job = null, busy = false, lastFile = null;
let historyRows = [], pending = false, isLocked = false;
let configuration = Promise.resolve(), metrics = {}, tickKey = '';
const show = (id, visible) => $(id).classList.toggle('hidden', !visible);
// Shared with tools.js (Captions and Updates pages); hooks are filled in there.
window.vf = {};
// Text that only changes now and then (a live region, mostly): written only when it differs, so a status read out
// by VoiceOver isn't read again on every poll.
function say(target, text) {
  const element = typeof target === 'string' ? $(target) : target;
  if (element && element.textContent !== text) element.textContent = text;
}
// A control that can take keyboard focus right now: on screen, enabled and not in an inert part.
const usable = element => !!element?.isConnected && !element.disabled && !element.closest('[inert]') &&
  element.getClientRects().length > 0;
// Focus that is nowhere useful: on the page itself, or on a control just hidden, disabled or removed (WebKit and
// Chromium both keep it on a hidden control until the next frame, then drop it to the page).
const focusLost = () => {
  const active = document.activeElement;
  return !active || active === document.body || active === document.documentElement || !usable(active);
};
/* Call right after hiding or disabling `from`: if keyboard focus was on it, it moves to the first of `next` (elements
   or ids) that can take it. Focus anywhere else is not this call's to move: a job ending places its own.
   With `from` undefined, it moves off any hidden or disabled control; with null, off the page itself too. */
function passFocus(from, ...next) {
  const active = document.activeElement;
  const onIt = from === null ? focusLost()
    : !!from && from !== document.body && !!active && (active === from || from.contains(active));
  if (!onIt && !(from === undefined && active && active !== document.body && !usable(active))) return false;
  for (const candidate of next) {
    const element = typeof candidate === 'string' ? $(candidate) : candidate;
    if (!usable(element)) continue;
    if (element.tabIndex < 0 && !element.hasAttribute('tabindex')) element.setAttribute('tabindex', '-1');
    element.focus({preventScroll: true});
    return true;
  }
  return false;
}
// A button whose own work is under way: it reads as unavailable and ignores presses, but keeps keyboard focus
// (a disabled one would drop it to the page). Its click handler checks isWorking too.
function working(button, on) {
  if (on) { button.dataset.busy = ''; button.setAttribute('aria-disabled', 'true'); }
  else { delete button.dataset.busy; button.removeAttribute('aria-disabled'); }
}
const isWorking = button => 'busy' in button.dataset;
// The open page's visible main heading: where focus goes when what it was on goes away.
const pageHeading = () => [...document.querySelectorAll('.page:not(.hidden) h1')].find(h => h.getClientRects().length) || null;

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

// The Download page's status line: the stage (announced) and, beside it in grey, what is happening right now
// (bytes, parts; not announced).
function setStatus(text, detail = '') {
  say('message', text);
  say('messageDetail', detail ? ' · ' + detail : '');
}
function fail(error) {
  setStatus(error.message);
  $('detailSummary').textContent = error.message;
  $('log').textContent += '\n' + error.message;
  show('detailsTab', true);
  show('jobFooter', true);
}

const TABS = ['download', 'home', 'lyrics', 'history', 'updates'];
let page = 'download';
// Every job being tracked, oldest first. The bar shows the newest one that isn't on the current page,
// so when one of two jobs ends, the other one still running comes back into the bar.
// A job that failed (or was stopped by something else) while its page wasn't open stays in the bar as a notice,
// "Download · Failed. The site refused…" (announced), until that page is visited or the notice is dismissed.
const backgroundJobs = [];
let backgroundJob = null;   // the one the bar shows
const PAGE_LABELS = {download: 'Download', lyrics: 'Captions', updates: 'Update', engine: 'Download engine'};
// The download engine's update runs on Settings, beside the app's own.
const pageOf = owner => owner === 'engine' ? 'updates' : owner;
// Where View job goes: the job's own progress, on its page (while a link is read, the loader stands in for it).
const jobTarget = owner => owner === 'download' && !$('loadingStage').classList.contains('hidden') ? 'loaderTitle'
  : {download: 'jobFooter', lyrics: 'lyricHeadline', updates: 'updateHeadline', engine: 'engineBox'}[owner];

let going = false;   // a go() is on its way: it places focus itself
function renderBackgroundJob() {
  backgroundJob = backgroundJobs.findLast(active => pageOf(active.owner) !== page) || null;
  const visible = !!backgroundJob;
  show('backgroundJob', visible);
  if (!visible) {
    // The bar went away under keyboard focus (its job ended, or View job): to the page's heading.
    if (!going) passFocus($('backgroundJob'), pageHeading());
    return;
  }
  working($('backgroundCancel'), !!backgroundJob.cancelling);
  const label = PAGE_LABELS[backgroundJob.owner];
  const ended = backgroundJob.ended;
  $('backgroundJob').classList.toggle('ended', !!ended);
  say('backgroundKind', label);
  say('backgroundCancel', ended ? 'Dismiss' : 'Cancel ' + label.toLowerCase());
  $('backgroundCancel').classList.toggle('danger', !ended);
  say('backgroundStatus', ended ? `${ended === 'failed' ? 'Failed' : 'Cancelled'}. ${backgroundJob.message}` : backgroundJob.message);
  say('backgroundDetail', backgroundJob.detail ? ' · ' + backgroundJob.detail : '');
  show('backgroundProgress', !ended);
  const progress = $('backgroundProgress');
  if (Number.isFinite(backgroundJob.percent)) progress.value = backgroundJob.percent;
  else progress.removeAttribute('value');
}
function dropNotice(notice) {
  const at = backgroundJobs.indexOf(notice);
  if (at >= 0) backgroundJobs.splice(at, 1);
}

$('backgroundView').onclick = () => {
  if (!backgroundJob) return;
  const owner = backgroundJob.owner;
  if (backgroundJob.ended) dropNotice(backgroundJob);
  go(jobTarget(owner));
};
$('backgroundCancel').onclick = async () => {
  if (!backgroundJob) return;
  const active = backgroundJob;
  if (active.ended) {
    dropNotice(active);
    renderBackgroundJob();
    passFocus($('backgroundCancel'), 'backgroundView', pageHeading());
    return;
  }
  if (active.cancelling) return;
  active.cancelling = true;   // stopped from here: no "cancelled" notice afterwards
  renderBackgroundJob();
  try {
    await api('/cancel', {job: active.id});
  } catch (error) {
    active.cancelling = false;
    active.message = error.message;
    active.detail = '';
  } finally {
    if (backgroundJobs.includes(active)) renderBackgroundJob();
  }
};

// The destination is always the resting layout. Animate from the visible rectangle,
// including an interrupted stretch, without moving hit targets or reflowing the bar.
const glider = document.querySelector('.tab-glider');
const underline = glider.firstElementChild;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
// Motion has fixed, tuned timing (there is no Speed setting). Only Reduce Motion (the app's checkbox, kept in the
// saved appearance as `reduced`, or the system's) changes it: then everything lands at once.
const motion = {reduced: false};
const still = () => reduceMotion.matches || motion.reduced;
const GLIDE = {stretch: .5, move: 170, hide: 120, back: 170};   // the top underline: 150–180 ms, ahead of the page
let gliderOn, destination, entrance = [], layers = [], retiring = [], leaving = null, carried = null;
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
                      pose(base.width * .32, .36, 0)], {duration: GLIDE.hide, easing: ease});
    }
    return;
  }
  Object.assign(glider.style, {left: left + 'px', width: box.width + 'px', opacity: '1'});
  if (!moving || !box.width || !visible.width) return;
  const amount = GLIDE.stretch;
  if (returning && alpha < .05) {
    glider.animate([pose(box.width * .28, .44, 0), pose(0, 1)],
      {duration: GLIDE.back, easing: 'cubic-bezier(.2,.8,.3,1)'});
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
  glider.animate(frames, {duration: GLIDE.move, easing: 'cubic-bezier(.22,.65,.26,1)'});
  // Undo the parent's initial stretch on the line, then let its trailing edge catch up.
  const width = box.width - 24;
  if (width > 0 && ratio > 0) underline.animate([
    pose((line.left - visible.left) / ratio - 12, line.width / ratio / width),
    {...pose(-Math.sign(travel) * extra * .12, 1), offset: .42},
    pose(0, 1)
  ], {duration: GLIDE.move, easing: 'cubic-bezier(.22,.65,.26,1)'});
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
// note, and Calendar as two stable pieces: its bar and its body (.calBody: the month with its agenda, or the week),
// one transform each. Nothing inside the body is measured or moved on its own.
const HOME_VIEW = ['#hubHead .hubHeading', '#hubGrid .hubGroup', '#hubGrid .hubRow', '#hubGrid .hubMore', '#hubGrid .hubSource',
                   '#hubGrid .hubMain > .hubEmpty', '#hubGrid .hubAside > *', '#hubGrid > :not(.hubWork)'];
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
/* One coordinator, four gestures. Selection and content are already committed when it runs (the first frame shows
   them); it only moves a few visible groups (opacity and transform) and never holds up or queues a click.
   - sweep: a top tab. Content starts on the selected tab's side (direction 1 = right) and settles; the heading
     leads, then each row of groups follows within 30 ms, while the underline (placeGlider) is already on its way.
   - rise: Today to a bottom button. Today lifts away while the destination rises a few px from below, in one gesture.
   - back: a bottom button to Today (the selected button again, Home, Back, Escape). The reverse, with the same
     weight: the view sinks away and Today settles down from just above.
   - sway: bottom button to bottom button, and into or out of a project. The view yields to one side as the next
     comes in from the other (direction 1 = from the right, in the buttons' order), on a shallow arc that levels
     out at rest. Never through Today, never a vertical launch.
   Short and quiet: top switches 200–230 ms, Home's 220–260 ms, no start delay, a 30 ms ripple at most, and the
   whole gesture (distance, ripple and title included) lands within CAP. Content is half visible on the first
   frame, moves at once and decelerates: no bounce, no overshoot. Headings slide intact with their groups,
   12 px sideways or 4 px vertically. On a deliberate switch Home's three gestures carry
   the view being left (a fast repeat doesn't): leaveView() copies what is on screen before the redraw, and
   enter() moves the copy out (inert and hidden from assistive tech, like every layer here) on the same curve. A
   newer gesture starts from what is on screen; resize, reduced motion or a redraw settle all. Times are in ms and travel in px; nothing depends on a speed setting. */
const VIEW_EASE = 'cubic-bezier(.2,.65,.25,1)';   // moving at once, then a smooth deceleration
const CAP = 290;   // ms: everything a gesture moves has landed by then
const GESTURE = {
  sweep: {time: 210, gap: 10, cap: 30, lead: 0, x: 12, y: 0, fade: .4, ease: VIEW_EASE},
  rise:  {time: 240, gap: 10, cap: 30, lead: 0, x: 0, y: 4, arc: 0, out: .75, fade: .4, ease: VIEW_EASE},
  back:  {time: 240, gap: 10, cap: 30, lead: 0, x: 0, y: -4, arc: 0, out: .75, fade: .4, ease: VIEW_EASE},
  sway:  {time: 240, gap: 10, cap: 30, lead: 0, x: 12, y: 0, arc: -3, out: .75, fade: .4, ease: VIEW_EASE},
};
// Farther apart, a touch longer: 4% for each step past the neighbour, at most 8% (still inside CAP).
const reach = span => 1 + Math.min(2, Math.max(0, (span || 1) - 1)) * .04;
// On fast repeats Home skips the outgoing copy.
const REPEAT = 400;
let lastGesture = -Infinity;
const fastRepeat = () => performance.now() - lastGesture < REPEAT;
function enterPage(name, from) {
  const span = TABS.indexOf(name) - TABS.indexOf(from);
  enter(ENTRANCE[name](), from ? {kind: 'sweep', direction: span > 0 ? 1 : -1, span: Math.abs(span)} : null);
}
// Within Home only the view's own content moves: the header's tools and New task stay put.
// enterView(0) settles (render() calls it after every redraw: a refresh, a filter edit or new data never
// replays an entrance); a number is a sideways
// sweep; {kind, direction, span} is one of Home's gestures, right after leaveView() took the view being left
// (dashboard.js open()).
const HOME_SWITCH = HOME_VIEW;
window.vf.enterView = how => {
  if (page !== 'home') return;
  if (!how) { settleMotion(); return; }
  if (typeof how !== 'object') how = {kind: 'sweep', direction: Math.sign(how)};
  enter(HOME_SWITCH, how);
};
window.vf.leaveView = () => {
  leaving = null;
  if (page !== 'home' || still()) return;
  carried = poses();
  // A fast repeat carries no copy (it would cost the next frame 10–30 ms of style and layout for a view that is
  // already on its way out): the view left simply goes, as a top tab's does.
  leaving = fastRepeat() ? null : capture();
  // Fade the outgoing view from its current position and remove older copies.
  for (const layer of retiring) { clearTimeout(layer.vfTimer); layer.remove(); }
  retiring = [];
  layers.forEach(retire);
  layers = [];
  // The gesture right after the redraw takes the copy; nothing else may.
  queueMicrotask(() => { leaving = null; carried = null; });
};
// Stop every entrance where it is headed and take away every layer: on interruption, resize and reduced motion.
function settleMotion() {
  const running = entrance;
  entrance = [];
  running.forEach(a => a.cancel());
  layers.forEach(drop);
  // The redraw between leaveView() and its gesture settles too: what is fading out then keeps fading.
  if (!leaving) {
    for (const layer of retiring) { clearTimeout(layer.vfTimer); layer.remove(); }
    retiring = [];
  }
}
window.vf.settleMotion = () => settleMotion();
addEventListener('resize', () => settleMotion());
function drop(layer) {
  clearTimeout(layer.vfTimer);
  layer.remove();
  layers = layers.filter(l => l !== layer);
}
// Quickly out from wherever it is now (a newer gesture took over), then gone.
function retire(layer) {
  clearTimeout(layer.vfTimer);
  retiring.push(layer);
  const gone = () => { clearTimeout(layer.vfTimer); layer.remove(); retiring = retiring.filter(l => l !== layer); };
  layer.animate([{opacity: 1}, {opacity: 0}], {duration: 90, easing: 'ease-out', fill: 'forwards'}).onfinish = gone;
  layer.vfTimer = setTimeout(gone, 140);
}
// A layer stays until its last part lands (or a timer: WebKit can pause frames, and so animation events, for a
// window in the background), and goes at once when anything settles the motion.
function hold(layer, anims, time) {
  layers.push(layer);
  const done = () => { if (layers.includes(layer)) drop(layer); };
  Promise.all(anims.map(a => a.finished)).then(done, () => {});
  layer.vfTimer = setTimeout(done, time + 150);
}

// Where everything still moving is now (read before anything settles it), so a newer gesture continues from there.
function poses() {
  const visible = new Map();
  for (const a of entrance) {
    const target = a.effect?.target;
    if (!target?.isConnected || visible.has(target)) continue;
    if (a.playState === 'finished' || a.playState === 'idle') continue;
    const style = getComputedStyle(target);
    if (style.transform !== 'none') visible.set(target, {transform: style.transform, opacity: style.opacity});
  }
  return visible;
}
function enter(selectors, how) {
  // Read first: on Home leaveView() read them before the redraw (which settles everything); a part still on screen
  // (Home's heading) carries on from there instead of jumping back to its start.
  const visible = poses();
  if (how && carried) for (const [target, pose] of carried) if (target.isConnected && !visible.has(target)) visible.set(target, pose);
  carried = null;
  settleMotion();
  const g = how && GESTURE[how.kind];
  const out = g ? leaving : null;
  if (g) leaving = null;
  if (still() || !g) return;
  lastGesture = performance.now();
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
  // Groups whose tops are within 12 px start together, from the top: the heading leads.
  blocks.sort((a, b) => a.box.top - b.box.top);
  const rows = [];
  for (const block of blocks) {
    const last = rows[rows.length - 1];
    if (last && block.box.top - last.top <= 12) last.blocks.push(block);
    else rows.push({top: block.box.top, blocks: [block]});
  }
  // Then write. The ripple and the distance share one budget: whatever starts later is shorter, so the last group
  // still lands by CAP.
  const time = Math.min(CAP, Math.round(g.time * reach(how.span)));
  const x = g.x * (how.direction || 0), y = g.y, arc = g.arc || 0;
  const rest = {opacity: 1, transform: 'translate(0px, 0px)'};
  const arrive = how.kind === 'sweep' ? [{opacity: g.fade, transform: `translate(${x}px, ${y}px)`}, rest]
    : arcPath(x, y, 0, 0, arc, g.fade, 1, true);
  rows.forEach((row, i) => {
    const delay = g.lead + Math.min(g.cap, i * g.gap);
    for (const {element} of row.blocks) {
      const from = visible.get(element);
      entrance.push(element.animate(from ? [from, rest] : arrive,
        {duration: Math.min(time, CAP - (from ? 0 : delay)), delay: from ? 0 : delay, easing: g.ease, fill: 'backwards'}));
    }
  });
  if (out) leave(out, g, time, -x * g.out, -y * g.out, arc);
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

/* Before Home redraws, copy the visible content in its current pose. The copy will live in a shadow
   tree under the same ids and classes as Home, so it looks the same, while the page, its scripts and
   getElementById or querySelector never find it (and no radio group or label reaches into it). Only what is on
   screen is copied whole: rows above or below the visible part stay as empty boxes of the same size, so a long
   list costs no more to carry out than a short one. */
const FAR_ROWS = '[role=listitem], [role=row], .hubRow, .hubService, .calWeek, .hubGroup';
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
  const style = getComputedStyle(content);
  const box = {top: content.offsetTop, left: content.offsetLeft, width: content.offsetWidth, height: content.offsetHeight,
               scroll: content.scrollTop, pad: (parseFloat(style.paddingRight) || 0) + content.offsetWidth - content.clientWidth};
  const seen = content.getBoundingClientRect(), far = new Map();
  let last = null;
  for (const row of content.querySelectorAll(FAR_ROWS)) {
    if (last?.contains(row)) continue;
    const r = row.getBoundingClientRect();
    if (r.height && (r.bottom < seen.top - 60 || r.top > seen.bottom + 60)) { far.set(row, r.height); last = row; }
  }
  // One walk: each node copied on its own, a far row as an empty stand-in (its contents are never cloned).
  const copy = node => {
    const twin = node.cloneNode(false);
    if (node.nodeType !== 1) return twin;
    const height = far.get(node);
    if (height) {
      twin.removeAttribute('id');
      Object.assign(twin.style, {height: height + 'px', minHeight: height + 'px', maxHeight: height + 'px', visibility: 'hidden'});
      return twin;
    }
    const pose = poses.get(node);
    if (pose) Object.assign(twin.style, {transform: pose[0], opacity: pose[1]});
    for (let child = node.firstChild; child; child = child.nextSibling) twin.appendChild(copy(child));
    return twin;
  };
  const clone = copy(content);
  copyStyles();
  return {clone, box,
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
// Built ahead, while nothing moves: the first gesture on Home would otherwise pay for it (about 15 ms).
(window.requestIdleCallback || (fn => setTimeout(fn, 300)))(() => copyStyles(), {timeout: 1500});
// The view being left: its copy, in its old place and scroll, goes the opposite way to where the new view came
// from, on the same curve, a little quicker. Inert, hidden from assistive tech, never in the way of a click.
function leave(out, g, time, ex, ey, arc) {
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
  // Its scroll is set as the frame is drawn, never in between writes here (that forced a layout of the copy).
  // A copy not laid out yet clamps the scroll to 0 (a slow first frame): try again for a few frames until it takes.
  if (box.scroll) {
    let tries = 0;
    const keep = () => {
      if (!clone.isConnected) return;
      clone.scrollTop = box.scroll;
      if (Math.abs(clone.scrollTop - box.scroll) > 1 && ++tries < 4) requestAnimationFrame(keep);
    };
    requestAnimationFrame(keep);
  }
  const head = clone.querySelector('#hubHead');
  const span = time * .8, frames = arcPath(0, 0, ex, ey, arc, 1, 0, false);
  const parts = [[head?.querySelector('.hubHeading'), 0],
                 ...[...clone.children].filter(c => c !== head).map(c => [c, g.gap * .6])];
  const anims = parts.filter(([part]) => part).map(([part, delay]) =>
    part.animate(frames, {duration: span, delay, easing: g.ease, fill: 'both'}));
  hold(host, anims, span + g.gap);
}

/* Small moves for everyday controls, on the same curve and shorter. Both start once the current redraw is over
   (which settles motion), and the next input settles them.
   - vf.slideMonth(element, direction): Calendar calls it right after drawing another month or week (1 = later,
     coming from the right; -1 = earlier). The element (its grid or weeks) glides 12 px into place and the period
     title slides as one, landing with the grid.
   - vf.settleIn(elements): inner content swapped in place (a filter's results, a section that opened): a 3 px
     lift and fade. */
const NUDGE = {month: {x: 12, time: 200, title: 10}, inner: {y: 3, time: 180}};
window.vf.slideMonth = (element, direction = 1) => queueMicrotask(() => {
  if (still() || page !== 'home' || !element?.isConnected) return;
  const side = Math.sign(direction) || 1;
  // Read the visible pose before cancelling (a computed style is live).
  const style = element.getAnimations().length ? getComputedStyle(element) : null;
  const now = style && {transform: style.transform, opacity: style.opacity};
  element.getAnimations().forEach(a => a.cancel());
  const start = now && now.transform !== 'none' ? {transform: now.transform, opacity: now.opacity}
    : {transform: `translate(${NUDGE.month.x * side}px, 0px)`, opacity: .4};
  const rest = {transform: 'translate(0px, 0px)', opacity: 1};
  entrance.push(element.animate([start, rest], {duration: NUDGE.month.time, easing: VIEW_EASE, fill: 'backwards'}));
  lastGesture = performance.now();
  const period = [...document.querySelectorAll('#hubGrid .calPeriod')].find(t => t.getClientRects().length);
  if (period && !element.contains(period)) {
    // Repeated calls can reuse the same heading. Keep only one slide on it.
    period.getAnimations().forEach(a => a.cancel());
    entrance.push(period.animate([{transform: `translate(${NUDGE.month.title * side}px, 0px)`, opacity: .6}, rest],
      {duration: NUDGE.month.time, easing: VIEW_EASE, fill: 'backwards'}));
  }
});
window.vf.settleIn = targets => queueMicrotask(() => {
  if (still()) return;
  const list = targets instanceof Element ? [targets] : [...(targets || [])];
  for (const element of list) {
    if (!element?.isConnected) continue;
    entrance.push(element.animate([{opacity: 0, transform: `translate(0px, ${NUDGE.inner.y}px)`}, {opacity: 1, transform: 'translate(0px, 0px)'}],
      {duration: NUDGE.inner.time, easing: VIEW_EASE, fill: 'backwards'}));
  }
});
// Accordions (every <details> the editor opens): what opens settles in with a short fade and 4 px drop while its
// chevron turns. Closing is immediate, so nothing waits on it.
let openedAt = 0;
document.addEventListener('click', e => { if (e.target.closest?.('summary')) openedAt = performance.now(); }, true);
document.addEventListener('toggle', e => {
  const box = e.target;
  if (!(box instanceof HTMLDetailsElement) || !box.open || still() || performance.now() - openedAt > 800) return;
  for (const part of box.children) if (part.tagName !== 'SUMMARY')
    part.animate([{opacity: 0, transform: `translate(0px, -${NUDGE.inner.y}px)`}, {opacity: 1, transform: 'translate(0px, 0px)'}],
      {duration: NUDGE.inner.time + 40, easing: VIEW_EASE});
}, true);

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
  going = true;
  try { if (name && name !== page) tab(name); }
  finally { going = false; }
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
    if (ticket !== goTicket) return;
    // Nothing to show after all (a part that closed meanwhile): focus still lands on the page, not nowhere.
    if (!element.getClientRects().length) { passFocus(null, pageHeading()); return; }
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
    // A notice about this page's job has been seen: the page itself says what happened.
    for (const notice of backgroundJobs.filter(active => active.ended && pageOf(active.owner) === name)) dropNotice(notice);
    renderBackgroundJob();
    $('workspace').scrollTop = 0;
  }
  // Measure entrance positions only after the new content has settled.
  if (name === 'home') window.vf.renderHome?.();
  pagers[name]?.render();
  if (changed) enterPage(name, from);
  // The underline reads the same layout the entrance just read (one layout for both, not one each).
  if (changed || !gliderOn) placeGlider();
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
    passFocus(step < 0 ? this.previous : this.next, step < 0 ? this.next : this.previous);   // the first or last page: that button is off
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
      value.setAttribute('aria-hidden', 'true');   // the menu itself says its value
      select.before(value);
    }
    value.textContent = select.selectedOptions[0]?.textContent || '';
  }
}
document.addEventListener('change', event => { if (event.target.closest?.('.option-tile')) printSummary(); });
// The same video, part and options as a download just saved: the button says Download again and steps back, so
// the next press isn't a duplicate by accident. Any change makes it a new download again.
let savedKey = '';
const downloadKey = () => info ? JSON.stringify([info.url, section && [a, b], $('kind').value, $('quality').value,
  $('subtitle').value, $('precise').checked, $('level').checked]) : '';
function printSummary() {
  syncTiles();
  const again = !!savedKey && savedKey === downloadKey();
  say('download', again ? 'Download again' : section ? 'Download section' : 'Download video');
  if (!$('finder').classList.contains('primary')) $('download').classList.toggle('primary', !again);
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
  // The playhead and both trim handles are sliders (arrow keys move them): each says where it is.
  for (const [id, t] of [['playhead', current], ['startHandle', a], ['endHandle', b]]) {
    $(id).setAttribute('aria-valuenow', String(Math.round(t * 100) / 100));
    $(id).setAttribute('aria-valuemax', String(info?.duration || 0));
    $(id).setAttribute('aria-valuetext', time(t));
  }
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

/* Play selection: YouTube's plain embed in a frame of its own, driven by the embed's message protocol
   (enablejsapi=1): commands go in with postMessage, and the player reports its time and state back. No YouTube
   script runs in this page, which the Mac app trusts, and only messages from that frame at www.youtube.com count. */
const YOUTUBE = 'https://www.youtube.com';
const player = {frame: null, ready: false, time: 0, at: 0, state: -1, hello: 0};
function command(func, ...args) {
  player.frame?.contentWindow?.postMessage(JSON.stringify({event: 'command', func, args, id: 1, channel: 'widget'}), YOUTUBE);
}
// The events it should report besides its time: asked for with the hello, and again once ready.
const listen = () => { command('addEventListener', 'onStateChange'); command('addEventListener', 'onError'); };
// Where playback is now: the last time the player reported, run on while it plays (it reports a few times a second).
const playerTime = () => player.time + (player.state === 1 ? (performance.now() - player.at) / 1000 : 0);
function dropPlayer() {
  clearInterval(player.hello);
  Object.assign(player, {frame: null, ready: false, time: 0, at: performance.now(), state: -1});
  $('playerHost').replaceChildren();
}
function makePlayer() {
  dropPlayer();
  const frame = document.createElement('iframe');
  frame.id = 'yt';
  frame.title = 'YouTube player';
  frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  const query = new URLSearchParams({enablejsapi: '1', playsinline: '1', origin: location.origin, start: String(Math.floor(section ? a : 0))});
  frame.src = `${YOUTUBE}/embed/${encodeURIComponent(info.id)}?${query}`;
  let loaded = false, tries = 0;
  frame.onload = () => { loaded = true; };
  player.frame = frame;
  $('playerHost').replaceChildren(frame);
  $('playbackNote').textContent = 'Loading playback…';
  // Until the player answers, say hello now and then (the protocol's "listening"), as YouTube's own script does.
  player.hello = setInterval(() => {
    if (++tries > 60) {   // 15 seconds: offline, or blocked
      clearInterval(player.hello);
      $('playbackNote').textContent = 'Playback unavailable. Use Open original.';
    } else if (loaded) {
      frame.contentWindow?.postMessage(JSON.stringify({event: 'listening', id: 1, channel: 'widget'}), YOUTUBE);
      listen();
    }
  }, 250);
}
addEventListener('message', event => {
  if (event.origin !== YOUTUBE || !player.frame || event.source !== player.frame.contentWindow) return;
  let data;
  try { data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data; } catch { return; }
  if (!data || typeof data !== 'object') return;
  const report = data.info && typeof data.info === 'object' ? data.info : {};
  if (Number.isFinite(report.currentTime)) Object.assign(player, {time: report.currentTime, at: performance.now()});
  const state = data.event === 'onStateChange' ? data.info : report.playerState;
  if (Number.isFinite(state) && state !== player.state) Object.assign(player, {time: playerTime(), at: performance.now(), state});
  if (data.event === 'onError') $('playbackNote').textContent = 'Embedded playback unavailable. Use Open original.';
  if (data.event !== 'onReady' || player.ready) return;
  player.ready = true;
  clearInterval(player.hello);
  listen();
  command('unMute');
  command('seekTo', section ? a : 0, true);
  command('playVideo');
  if ($('cc').checked) command('loadModule', 'captions');
  $('playbackNote').textContent = 'Playback is separate from silent frame scrubbing.';
});
$('play').onclick = () => {
  if (!info) return;
  if (!/youtube/i.test(info.site)) { fail(Error('Use Open original for playback on this website.')); return; }
  $('playback').showModal();
  watchLoop(true);
  makePlayer();
};
// Silent at once: the dialog's own close event waits for the next frame (Esc still goes that way).
$('closePlayback').onclick = () => { watchLoop(false); dropPlayer(); $('playback').close(); };
// Closing takes the player away, so nothing keeps sounding (each opening makes a new one).
$('playback').addEventListener('close', () => { watchLoop(false); dropPlayer(); });
$('cc').onchange = () => { if (player.ready) command($('cc').checked ? 'loadModule' : 'unloadModule', 'captions'); };
// While the playback dialog is open, stop (or loop) at the end of the section. The timer runs only then.
let loopTimer = 0;
function watchLoop(on) {
  clearInterval(loopTimer);
  loopTimer = on ? setInterval(() => {
    if (!player.ready || !$('playback').open || !section || player.state !== 1 || playerTime() < b) return;
    if ($('loop').checked) {
      command('seekTo', a, true);
      Object.assign(player, {time: a, at: performance.now()});
    } else {
      command('pauseVideo');
      Object.assign(player, {time: playerTime(), at: performance.now(), state: 2});
    }
  }, 100) : 0;
}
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
  $('chooseFolder').setAttribute('aria-label', `Change download folder (now ${fileName(path)})`);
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
  savedKey = '';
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
  const active = {id, owner, message: 'Starting…', detail: '', percent: null};
  backgroundJobs.push(active);
  renderBackgroundJob();
  let lostSince = null, outcome = null;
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
        active.detail = '';
        renderBackgroundJob();
        await new Promise(resolve => setTimeout(resolve, Math.min(3000, 500 + elapsed / 4)));
        continue;
      }
      lostSince = null;
      if (!state.state) {
        outcome = {state: 'error', message: 'The app no longer knows about this job. Check your folder or History.'};
        throw new Error(outcome.message);
      }
      onState(state);
      if (state.state !== 'running') { outcome = state; return state; }
      // The stage is announced in the bar; the bytes and parts beside it are not.
      active.message = state.stage || 'Working…';
      active.detail = state.detail || '';
      active.percent = state.percent;
      renderBackgroundJob();
      await new Promise(resolve => setTimeout(resolve, every));
    }
  } finally {
    const at = backgroundJobs.indexOf(active);
    if (at >= 0) backgroundJobs.splice(at, 1);
    // It failed, or something else stopped it, while its page wasn't open: the bar says so (see renderBackgroundJob).
    const ended = outcome?.state === 'error' ? 'failed' : outcome?.state === 'cancelled' && !active.cancelling ? 'cancelled' : '';
    if (ended && pageOf(owner) !== page) {
      backgroundJobs.push({id, owner, ended, message: outcome.message || (ended === 'failed' ? 'It stopped.' : 'It was stopped.'), detail: ''});
    }
    renderBackgroundJob();
  }
}
// The stage in plain text (announced), with what is happening right now beside it in grey, not announced
// ("Downloading · Video track · 12 of 80 MB").
function showStage(element, state, detail) {
  say(element, state.stage || 'Working…');
  say(detail, state.detail ? ' · ' + state.detail : '');
}
function reconnecting(ms) {
  return 'Reconnecting to the app’s background service…' +
    (ms > 20000 ? ' If this doesn’t clear, quit and reopen Media Tools; your job may still finish.' : '');
}
async function watch(id, operation) {
  job = id;
  show('cancel',true);
  const state = await track(id, 'download', state => {
    if (state.state === 'running') showStage($('message'), state, $('messageDetail'));
    else setStatus(state.message);
    jobMeter.update(state);
    if (operation === 'inspect') showLoader(state);
    $('log').textContent = state.log || '';
    if (Array.isArray(state.items)) renderBatch(state.items);
    if (Number.isFinite(state.transfer_ms)) metrics.transferMs = state.transfer_ms + (metrics.downloadRequestMs || 0);
    if (Number.isFinite(state.inspection_ms)) metrics.inspectionMs = state.inspection_ms;
    updateTiming();
  }, ms => {
    setStatus(reconnecting(ms));
    if (operation === 'inspect') say('loaderDetail', reconnecting(ms));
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
// Only the stage (#loaderTitle) is announced; the percentage and the detail under it are not.
function showLoader(state) {
  const percent = Number.isFinite(state.percent) ? Math.max(0, Math.min(100, state.percent)) : null;
  $('loaderArc').style.strokeDashoffset = String(100 - (percent ?? 0));
  say('loaderPercent', percent === null ? '' : Math.round(percent) + '%');
  if (state.state === 'running' && state.stage) say('loaderTitle', state.stage);
  say('loaderDetail', state.detail || '');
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
  // Focus on Cancel or the loader's Cancel, just hidden, counts as lost too.
  if (page !== 'download' || !focusLost()) return;
  // Just saved: Show in Finder is the next step, not the same download again. A loaded video: Download.
  // Otherwise the control that had focus, or the link form.
  if (lastFile && usable($('finder'))) $('finder').focus({preventScroll: true});
  else if (info && usable($('download'))) $('download').focus({preventScroll: true});
  else if (usable(was) && was !== document.body && was !== $('url')) was.focus({preventScroll: true});
  else if ($('linkForm').getClientRects().length) restLinkFocus();
}
function finishJob(shown = false) {
  job = null;
  busy = false;
  cancelSoon = false;
  lock(false);
  show('jobMetrics',false);
  // The footer is held in view only while a download runs: how it ended stays on screen too.
  if (shown && page === 'download') $('jobFooter').scrollIntoView({block: 'nearest'});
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
  setStatus('Reading video information…');
  showDownloadStart(false);
  loading(true);
  passFocus(lockedFocus || undefined, 'loaderTitle');   // from Load or the field, now disabled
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
    setStatus('Ready to download');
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
    linkError = true;
  } finally {
    finishJob();
  }
}
// A link that couldn't be read: its error stays until another link is typed or pasted.
let linkError = false;
function clearLinkError() {
  if (!linkError || busy || pending || info) return;
  linkError = false;
  setStatus('');
  $('log').textContent = '';
  $('detailSummary').textContent = '';
  $('detailsTab').open = false;
  show('detailsTab', false);
  show('jobFooter', false);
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
/* One row per link, kept from poll to poll (every 350 ms): only its words and colour change, and a saved link's
   buttons are added once. So a click, keyboard focus and the list's scroll survive the updates. */
let batchRunning = '';
function renderBatch(items) {
  const list = $('batchList');
  const rows = new Map([...list.children].map(row => [row.dataset.key, row]));
  if (!rows.size) batchRunning = '';   // a new list
  const seen = new Map();
  items.forEach((item, index) => {
    // The link is the key (a link listed twice gets a second key).
    const base = String(item.url || index);
    const key = base + '#' + (seen.get(base) || 0);
    seen.set(base, (seen.get(base) || 0) + 1);
    let row = rows.get(key);
    rows.delete(key);
    if (!row) {
      row = document.createElement('li');
      row.dataset.key = key;
      const text = document.createElement('div');
      text.append(document.createElement('strong'), document.createElement('small'));
      row.append(text);
    }
    // Moved only when out of place (moving the row with focus in it would drop the focus).
    if (list.children[index] !== row) list.insertBefore(row, list.children[index] || null);
    const [title, state] = row.firstElementChild.children;
    const name = item.title || shortLink(item.url);
    row.className = 'batch-item ' + item.state;
    say(title, name);
    say(state, row.vfProblem || BATCH_STATES[item.state] + (item.error ? ' · ' + item.error : '') +
      (item.warnings?.length ? ' · ' + item.warnings.join(' ') : ''));
    if (item.state === 'done' && item.file && !row.querySelector('button')) {
      const finder = document.createElement('button');
      finder.className = 'ghost';
      finder.textContent = 'Show in Finder';
      finder.setAttribute('aria-label', 'Show in Finder: ' + name);
      finder.onclick = () => reveal(item.file).catch(error => { row.vfProblem = error.message; say(state, error.message); });
      row.append(finder);
      // Any saved item in a list can go to Captions, not only the last one.
      if (window.vf.useForCaptions && MEDIA_FILE.test(item.file)) {
        const captions = document.createElement('button');
        captions.className = 'ghost';
        captions.textContent = 'Use for captions';
        captions.setAttribute('aria-label', 'Use for captions: ' + name);
        captions.onclick = () => window.vf.useForCaptions(item.file);
        row.append(captions);
      }
    }
  });
  for (const row of rows.values()) row.remove();
  // In a long list, the link being downloaded comes into view when it changes, just enough to show it; in between,
  // the editor's own scrolling stays.
  const running = list.querySelector('.batch-item.running');
  const key = running?.dataset.key || '';
  if (key === batchRunning) return;
  batchRunning = key;
  if (!running) return;
  const view = list.getBoundingClientRect(), box = running.getBoundingClientRect();
  if (box.top < view.top) list.scrollTop += box.top - view.top;
  else if (box.bottom > view.bottom) list.scrollTop += Math.min(box.bottom - view.bottom, box.top - view.top);
}
function refreshLinkMode() {
  const links = linksIn($('url').value);
  const many = links.length > 1;
  $('load').textContent = many ? `Download ${links.length} videos` : 'Load video';
  if ($('url').value.trim()) show('clipOffer', false);
  if (busy || pending || info) return;
  clearLinkError();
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
  passFocus(lockedFocus || undefined, 'jobProgress');
  show('preciseOption', false);
  jobMeter.reset();
  renderBatch(urls.map(url => ({url, state: 'waiting'})));
  setStatus('Preparing downloads…');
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
    finishJob(true);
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
  // Download is now disabled: keyboard focus goes to the progress it started.
  passFocus($('download'), 'jobProgress');
  jobMeter.reset();
  setStatus('Preparing download…');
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
    if (result?.warnings?.length) setStatus('Saved with warnings: '+result.warnings.join(' '));
    if (result && lastFile) {
      savedKey = downloadKey();
      printSummary();
      window.vf.onDownloaded?.(lastFile);
    }
  } catch (error) {
    fail(error);
  } finally {
    pending = false;
    finishJob(true);
  }
};
$('cancel').onclick = async () => {
  if (!job || $('cancel').disabled || isWorking($('cancel'))) return;
  working($('cancel'), true);   // keeps focus; finishJob() moves it on once the job has stopped
  try { await api('/cancel',{job}); }
  catch (error) { fail(error); }
  finally { working($('cancel'), false); }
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
  $('download').classList.toggle('primary', !on && !(savedKey && savedKey === downloadKey()));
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
  // Announced once per search (#historyCount, which follows scrolling, is not a live region).
  const found = $('historyList').querySelectorAll('.history-item').length;
  say('historyFound', !query ? '' : found ? `${found} download${found === 1 ? '' : 's'} found` : 'No downloads match your search.');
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
  if (!rows.length) { say('historyCount', ''); return; }
  const box = list.getBoundingClientRect();
  // Rows wholly in view; when none is (a very short window), the ones partly in view.
  const boxes = rows.map((row, i) => [i + 1, row.getBoundingClientRect()]);
  let seen = boxes.filter(([, r]) => r.top >= box.top - 1 && r.bottom <= box.bottom + 1).map(([i]) => i);
  if (!seen.length) seen = boxes.filter(([, r]) => r.bottom > box.top && r.top < box.bottom).map(([i]) => i);
  say('historyCount', !seen.length || seen.length === rows.length
    ? `${rows.length} download${rows.length === 1 ? '' : 's'}`
    : `${seen[0]}–${seen[seen.length - 1]} of ${rows.length}`);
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
    say('historyCount', '');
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
    if (result?.warnings?.length) setStatus('Saved with warnings: ' + result.warnings.join(' '));
  } catch (error) {
    fail(error);
  } finally {
    finishJob(true);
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
  $('engineLine').textContent = status.version ? status.version : 'Version unknown';
  const lines = [];
  if (note) lines.push(note);
  else if (status.latest && newer(status.latest, status.version)) lines.push(`Version ${status.latest} is available.`);
  if (status.checked) lines.push('Last checked ' + new Date(status.checked * 1000).toLocaleString([], {dateStyle: 'medium', timeStyle: 'short'}) + '.');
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
  working($('engineUpdate'), true);   // keeps keyboard focus while it runs
  $('engineBack').disabled = true;
  $('engineBox').open = true;
  show('engineMetrics', true);
  engineMeter.reset();
  try {
    const state = await track(id, 'engine', state => {
      engineMeter.update(state);
      if (state.state === 'running') say('engineDetail', state.stage || 'Working…');
    }, ms => { say('engineDetail', reconnecting(ms)); }, 400);
    if (state.state === 'error') throw new Error(state.message);
    renderEngine(await api('/engine'), state.message);
  } catch (error) {
    $('engineDetail').textContent = error.message;
  } finally {
    engineRunning = false;
    working($('engineUpdate'), false);
    $('engineBack').disabled = false;
    show('engineMetrics', false);
  }
}
$('engineUpdate').onclick = async () => {
  if (isWorking($('engineUpdate'))) return;
  working($('engineUpdate'), true);
  $('engineDetail').textContent = 'Checking for a newer download engine…';
  try { watchEngine((await api('/engine/update', {})).job); }
  catch (error) { $('engineDetail').textContent = error.message; working($('engineUpdate'), false); }
};
$('engineBack').onclick = async () => {
  try {
    renderEngine(await api('/engine/rollback', {}), 'Using the previous version again.');
    passFocus($('engineBack'), 'engineUpdate');   // its button can go with the version it offered
  }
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

// Appearance (1.37): palette first, with a live preview made of the real colour variables. Presets set colours
// only; the last custom palette is kept while another is auditioned. Brightness and Saturation reach the accent
// and the status colours, within bounds that keep text, status colours and focus rings readable. Reduce motion
// sits below the sections, always in reach. Motion has no other settings: its timing is fixed.
const LOOK_DEFAULTS = {accent_hue:165, grey_hue:250, lightness:0, hex:'', saturation:100,
  brightness:100, tint:100, contrast:100, highlight:100, glow:100};
const LOOK_VISUAL = ['hex','saturation','brightness','tint','contrast','highlight','glow'];
function setupAppearance(saved) {
  const root = document.documentElement;
  const defaults = LOOK_DEFAULTS;
  // Classic, Graphite, Midnight and Frost are the palettes of 1.28–1.36 as they looked then (the accent is
  // brighter and more colourful at 100% since 1.37, so their Brightness and Saturation sit lower).
  const palettes = {
    Mint: defaults,
    Classic: {...defaults, accent_hue:274, grey_hue:286, saturation:61, brightness:95},
    Graphite: {...defaults, accent_hue:274, grey_hue:286, saturation:40, brightness:95, tint:0, glow:0, contrast:110},
    Midnight: {...defaults, accent_hue:262, grey_hue:260, lightness:-60, saturation:61, brightness:95, tint:180},
    Frost: {...defaults, accent_hue:208, grey_hue:230, lightness:40, saturation:52, brightness:95, tint:145}
  };
  const controls = [];
  const options = saved.visual || {};
  const current = {...defaults, reduced:options.reduced === true};
  for (const key of LOOK_VISUAL) if (key in options) current[key] = options[key];
  current.accent_hue = saved.accent_hue ?? defaults.accent_hue;
  current.grey_hue = saved.grey_hue ?? defaults.grey_hue;
  current.lightness = saved.lightness ?? defaults.lightness;
  let custom = saved.custom_palette || null;
  const palette = () => Object.fromEntries(Object.keys(defaults).map(k => [k,current[k]]));
  // The sections share one fixed area. Inactive controls leave the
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
  const presets = [...picker.querySelectorAll('input[name=preset]')];
  function persist() {
    const visual = Object.fromEntries(LOOK_VISUAL.map(k => [k,current[k]]));
    visual.reduced = current.reduced;
    const {accent_hue,grey_hue,lightness} = current;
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
  function slider(key, label, min, max, section, unit = '%', step = 5) {
    const initial = defaults[key];
    let input, reset;
    if (section) {
      const row = document.createElement('div');
      row.className = 'appearance-row';
      row.innerHTML = '<label for="look-' + key + '">' + label + '</label><div class="hue-control">' +
        '<input type="range" id="look-' + key + '"><button class="ghost" type="button">Reset</button></div>';
      $(section).append(row);
      input = row.querySelector('input');
      reset = row.querySelector('button');
      Object.assign(input,{min,max,step});
    } else {
      input = $(label);
      reset = $(label.replace('Hue','') + 'Reset');
    }
    const value = document.createElement('output');
    value.htmlFor.add(input.id);
    input.closest('.hue-control,.lightness-control').insertBefore(value,reset);
    reset.setAttribute('aria-label', 'Reset ' + input.labels[0].textContent.toLowerCase());
    // A saved value from before the bounds were set (an older version) is shown and kept inside them.
    if (typeof current[key] !== 'number') current[key] = initial;
    current[key] = Math.min(max, Math.max(min, current[key]));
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
  slider('accent_hue','accentHue',0,359,null,'°');
  slider('brightness','Brightness',80,120,'paletteDetails','%',1);
  slider('saturation','Saturation',40,160,'paletteDetails','%',1);
  slider('grey_hue','greyHue',0,359,null,'°');
  slider('lightness','lightness',-100,100,null);
  slider('tint','Grey tint',0,200,'backgroundDetails');
  slider('contrast','Text contrast',90,120,'colourDetails');
  slider('highlight','Tab fill',0,100,'colourDetails');
  slider('glow','Glow',0,200,'colourDetails');
  const field = $('accentHex');
  const canvas = document.createElement('canvas').getContext('2d', {willReadFrequently:true});
  // Convert the app's OKLCH hue to an sRGB value for the native colour well.
  function hexForHue(hue) {
    canvas.fillStyle = '#64eab7';
    canvas.fillStyle = 'oklch(.85 .14 ' + hue + ')';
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
    css('base-accent', c.hex || 'oklch(.85 .14 var(--accent-hue))');
    for (const key of ['brightness','saturation','tint','highlight']) css(key,c[key]/100);
    css('ink-adjust',(c.contrast-100)*.002);
    css('glow-alpha',c.glow*.11+'%');
    css('text-glow',c.glow*.08+'%');
    motion.reduced = c.reduced;
    $('lessMotion').checked = c.reduced;
    syncMotion();
    const name = Object.keys(palettes).find(name =>
      Object.keys(defaults).every(k => c[k] === palettes[name][k])) || 'Custom';
    // Keep a combination of your own (or one from an older version) before the first preset change.
    if (!custom && name === 'Custom') custom = palette();
    for (const radio of presets) {
      radio.checked = radio.value === name;
      if (radio.value === 'Custom') radio.disabled = !custom;
    }
    picker.dataset.value = name;
    $('presetName').textContent = name;
    controls.forEach(paint => paint());
  }
  for (const radio of presets) radio.onchange = () => {
    if (!radio.checked) return;
    Object.assign(current, palettes[radio.value] || custom);
    preview();
    persist();
  };
  // Colours only: Reduce motion is an accessibility choice and stays as it is.
  $('resetLook').onclick = () => {
    Object.assign(current,defaults);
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
Object.assign(window.vf, { api, show, say, passFocus, focusLost, working, isWorking, usable, tab, go, time, reveal, refreshHistory, Meter, pagers, track, reconnecting, fileName, MEDIA_FILE });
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
