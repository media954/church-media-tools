const TOKEN = new URLSearchParams(location.search).get('token');
const $ = id => document.getElementById(id);
let info = null, a = 0, b = 0, v0 = 0, v1 = 1, current = 0, section = false;
let job = null, busy = false, player = null, lastFile = null, playReady = false;
let frameTimer = null, frameRequest = null, frameWanted = null, frameSerial = 0;
let historyRows = [], pending = false, isLocked = false;
let configuration = Promise.resolve(), metrics = {}, tickKey = '';
const show = (id, visible) => $(id).classList.toggle('hidden', !visible);
// Shared with tools.js (Prepare lyrics and Updates pages); hooks are filled in there.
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

const TABS = ['download', 'lyrics', 'history', 'updates'];
let page = 'download';
let backgroundJob = null;
const PAGE_LABELS = {download: 'Download', lyrics: 'Lyrics', updates: 'Update'};

function renderBackgroundJob() {
  const visible = backgroundJob && backgroundJob.owner !== page;
  show('backgroundJob', visible);
  if (!visible) return;
  $('backgroundKind').textContent = PAGE_LABELS[backgroundJob.owner];
  $('backgroundStatus').textContent = backgroundJob.message;
  const progress = $('backgroundProgress');
  if (Number.isFinite(backgroundJob.percent)) progress.value = backgroundJob.percent;
  else progress.removeAttribute('value');
}

$('backgroundView').onclick = () => {
  if (backgroundJob) {
    const owner = backgroundJob.owner;
    tab(owner);
    $(owner === 'updates' ? 'updatesNav' : owner + 'Nav').focus();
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

function tab(name) {
  const changed = page !== name;
  page = name;
  for (const id of TABS) show(id+'Tab', id === name);
  for (const button of document.querySelectorAll('[data-tab]')) {
    const selected = button.dataset.tab === name;
    button.classList.toggle('active', selected);
    if (selected) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  if (changed) $('workspace').scrollTop = 0;
  renderBackgroundJob();
  pagers[name]?.render();
  if (name === 'history') refreshHistory();
  window.vf.onTab?.(name);
}

$('newDownload').onclick = () => {
  tab('download');
  if (isLocked) return;
  resetVideo();
  $('url').value = '';
  $('url').focus();
};
$('downloadNav').onclick = () => tab('download');
$('historyNav').onclick = () => tab('history');
$('recentHistory').onclick = () => {
  tab('history');
  $('historySearch').focus();
};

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
function printSummary() {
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
}
$('frameImage').onerror = () => {
  show('frameImage',false);
  show('previewPlaceholder',true);
};
function seek(t) {
  if (!info) return;
  current = Math.max(0, Math.min(Math.max(0,info.duration-.01),t));
  draw();
  frameWanted = { url: info.url, time: current, serial: ++frameSerial };
  $('frameStatus').textContent = 'Fetching still frame · '+time(current);
  clearTimeout(frameTimer);
  frameTimer = setTimeout(() => {
    // A frame still loading for an older position is no longer wanted: drop it and ask
    // for the new one (the server stops the old work when the newer request arrives).
    if (frameRequest) frameRequest.abort();
    else fetchFrame();
  }, 160);
}
async function fetchFrame() {
  if (frameRequest || !frameWanted) return;
  const controller = new AbortController();
  frameRequest = controller;
  const wanted = frameWanted;
  frameWanted = null;
  try {
    const result = await api('/frame', wanted, controller.signal);
    if (wanted.serial !== frameSerial) return;
    $('frameImage').onload = () => {
      if (wanted.serial !== frameSerial) return;
      $('frameStatus').textContent = 'Silent frame preview · '+time(result.time);
      if (metrics.firstFrameMs == null) metrics.firstFrameMs = Math.round(performance.now()-metrics.loadAt);
      updateTiming();
    };
    setFrame(result.image);
  } catch (error) {
    if (wanted.serial === frameSerial && error.name !== 'AbortError') {
      $('frameStatus').textContent = 'Still frame unavailable · '+error.message;
    }
  } finally {
    if (frameRequest === controller) frameRequest = null;
    if (frameWanted) fetchFrame();
  }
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
    clearTimeout(frameTimer);
    fetchFrame();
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
function qualities() {
  const kind = $('kind').value;
  const options = kind === 'mp3' ? ['320','256','192','160','128','96','64']
    : ['mp4','mov','mkv'].includes(kind) ? ['best',...(info?.heights || [])] : ['best'];
  $('quality').replaceChildren(...options.map(value => new Option(value === 'best' ? 'Highest available' : value+(kind === 'mp3' ? ' kbps' : 'p'),value)));
  const note = kind === 'mov' ? 'ProRes HQ creates larger files for editing.'
    : kind === 'mp3' ? '320 kbps is the maximum export setting. Audio quality depends on the source.' : '';
  $('qualityNote').title = note;
  $('qualityNote').setAttribute('aria-label', note);
  show('qualityNote', !!note);
  if (info) mode(section);
  printSummary();
}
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
    ['firstFrameMs','First still frame'],['transferMs','Time to first transfer progress']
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
  frameWanted = null;
  ++frameSerial;
  frameRequest?.abort();
  clearTimeout(frameTimer);
  $('frameImage').onload = null;
  $('frameImage').removeAttribute('src');
  show('frameImage',false);
  show('previewPlaceholder',true);
  $('frameStatus').textContent = 'Silent frame preview';
  $('log').textContent = '';
  $('detailSummary').textContent = '';
  $('detailsTab').open = false;
  $('exportOptions').open = false;
  for (const id of ['detailsTab','jobFooter','mediaWorkspace','exportOptions','download','finder','toLyrics','jobMetrics']) show(id,false);
  showDownloadStart(true);
  printSummary();
}
function lock(on) {
  isLocked = on;
  window.vf.downloadLocked = on;
  window.downloadActive = on || window.vf.toolsActive === true;
  for (const element of document.querySelectorAll('#mediaWorkspace button,#mediaWorkspace input,#mediaWorkspace select,#exportPane button,#exportPane select,#exportPane input,#recentList button,#url,#load,#newDownload')) element.disabled = on;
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
      active.message = state.stage || 'Working…';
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
function reconnecting(ms) {
  return 'Reconnecting to the app’s background service…' +
    (ms > 20000 ? ' If this doesn’t clear, quit and reopen Media Tools; your job may still finish.' : '');
}
async function watch(id, operation) {
  job = id;
  show('cancel',true);
  const state = await track(id, 'download', state => {
    $('message').textContent = state.state === 'running' ? state.stage : state.message;
    jobMeter.update(state);
    $('log').textContent = state.log || '';
    if (Number.isFinite(state.transfer_ms)) metrics.transferMs = state.transfer_ms + (metrics.downloadRequestMs || 0);
    if (Number.isFinite(state.inspection_ms)) metrics.inspectionMs = state.inspection_ms;
    updateTiming();
  }, ms => { $('message').textContent = reconnecting(ms); }, operation === 'inspect' ? 220 : 350);
  if (state.file) {
    lastFile = state.file;
    show('finder',true);
    refreshHistory();
  }
  if (state.state === 'error') throw new Error(state.message);
  return state.state === 'cancelled' ? null : state.result;
}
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
  show('jobFooter',true);
  show('jobMetrics',true);
  jobMeter.reset();
  try {
    const response = await api('/inspect',{url});
    const result = await watch(response.job,'inspect');
    if (!result) { showDownloadStart(true); return; }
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
    showDownloadStart(true);
    fail(error);
  } finally {
    finishJob();
  }
}
$('linkForm').onsubmit = event => {
  event.preventDefault();
  const url = $('url').value.trim();
  if (url) loadVideo(url);
};
$('download').onclick = async () => {
  if (!info || busy || pending) return;
  pending = true;
  lock(true);
  const pressed = performance.now();
  delete metrics.transferMs;
  lastFile = null;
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
      quality: $('quality').value, subtitle: $('subtitle').value, precise: $('precise').checked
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
  tab('download');
  loadVideo(record.request.url,record.request);
}
function historyLabel(record, recent = false) {
  const request = record.request || {};
  const duration = request.end-request.start;
  const context = [request.site && sourceName(request.site), Number.isFinite(duration) && duration > 0 && time(duration,false)].filter(Boolean);
  if ((!recent || !context.length) && record.date) context.push(record.date);
  return context.join(' · ');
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
    title.textContent = record.title || 'Download';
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
}
$('historySearch').addEventListener('input', renderHistory);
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
  $('exportSummary').textContent = active.request?.title || 'Download in progress';
  lock(true);
  try {
    const result = await watch(active.job, 'download');
    if (result?.warnings?.length) $('message').textContent = 'Saved with warnings: ' + result.warnings.join(' ');
  } catch (error) {
    fail(error);
  } finally {
    finishJob();
    if (!info) showDownloadStart(true);
  }
}
addEventListener('DOMContentLoaded', async () => {
  let active = {};
  try { active = await api('/active'); } catch { return; }
  if (active.kind === 'download') reattachDownload(active);
  else if (active.job) window.vf.onActive?.(active);
});
Object.assign(window.vf, { api, show, tab, time, reveal, refreshHistory, Meter, pagers, track, reconnecting });
const initialState = JSON.parse($('initialState').textContent);
const saved = initialState.preferences;
if (Array.from($('kind').options).some(option => option.value === saved.kind)) $('kind').value = saved.kind;
setDestination(saved.destination || 'Downloads');
qualities();
draw();
historyRows = Array.isArray(initialState.history) ? initialState.history : [];
renderHistory();
$('url').focus();
