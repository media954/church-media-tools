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
function tab(name) {
  for (const id of TABS) show(id+'Tab', id === name);
  for (const button of document.querySelectorAll('[data-tab]')) {
    const selected = button.dataset.tab === name;
    button.classList.toggle('active', selected);
    if (selected) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  $('workspace').scrollTop = 0;
  if (name === 'history') refreshHistory();
  window.vf.onTab?.(name);
}

function sidebar(open) {
  $('appShell').classList.toggle('sidebar-closed', !open);
  $('sidebarButton').setAttribute('aria-expanded', String(open));
}
sidebar(innerWidth > 560);
$('sidebarButton').onclick = () => sidebar($('appShell').classList.contains('sidebar-closed'));
$('newDownload').onclick = () => {
  tab('download');
  if (isLocked) return;
  resetVideo();
  $('url').value = '';
  $('url').focus();
};
document.querySelector('[data-tab="history"]').onclick = () => tab('history');

function time(seconds, exact = true) {
  const units = Math.round(Math.max(0, seconds || 0) * (exact ? 100 : 1));
  const total = exact ? Math.floor(units / 100) : units;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const ss = String(total % 60).padStart(2, '0');
  if (!exact) return hours ? `${hours}:${String(minutes).padStart(2,'0')}:${ss}` : `${minutes}:${ss}`;
  return `${String(hours).padStart(2,'0')}:${String(minutes).padStart(2,'0')}:${ss}.${String(units%100).padStart(2,'0')}`;
}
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
  $('exportSummary').textContent = info
    ? [format[$('kind').value], quality, time(section ? b-a : info.duration, false)].filter(Boolean).join(' · ')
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
  frameTimer = setTimeout(fetchFrame, 160);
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
  $('qualityNote').textContent = kind === 'mov' ? 'ProRes HQ creates larger files for editing.'
    : kind === 'mp3' ? '320 kbps is the maximum export setting. Audio quality depends on the source.' : '';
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
  }).catch(fail);
};
$('chooseFolder').onclick = () => {
  if (window.webkit?.messageHandlers?.chooseFolder) window.webkit.messageHandlers.chooseFolder.postMessage({});
  else {
    const path = prompt('Download folder (full path):', $('destination').title);
    if (path) window.folderChosen(path);
  }
};

const appearanceDefault={theme:'editor',glass:35,edge:20,tintAmount:12,tint:'#a6a1a0',accent:'#fafafa',buttons:'solid',timeline:'#d2ceca',panelFinish:'flat',tabFinish:'flat',shine:35,background:'#212121',backgroundEnd:'#202020',brightness:100,backgroundGradient:false,panel:'#181818',panelEnd:'#090909',panelGradient:false,panelStrength:65,angle:180};
let appearance={...appearanceDefault},savedAppearance={...appearanceDefault},appearanceSaving=false,pickerTarget=null,hsv={h:0,s:0,v:0};
function rgb(hex){return [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16))}
function mix(a,b,t){return a.map((v,i)=>Math.round(v+(b[i]-v)*t))}function cssRGB(a){return `rgb(${a.join(',')})`}function hexRGB(a){return '#'+a.map(x=>Math.max(0,Math.min(255,Math.round(x))).toString(16).padStart(2,'0')).join('')}
function ink(hex){const c=rgb(hex).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4});return c[0]*.2126+c[1]*.7152+c[2]*.0722>.179?'#151515':'#f3f3f3'}
function applyAppearance(){const r=document.documentElement.style,a=appearance;const bg=rgb(a.background).map(v=>(a.brightness<=100?v*a.brightness/100:v+(255-v)*(a.brightness-100)/100)),bg2=rgb(a.backgroundEnd).map(v=>(a.brightness<=100?v*a.brightness/100:v+(255-v)*(a.brightness-100)/100));r.setProperty('--editor-bg',a.backgroundGradient?`linear-gradient(${a.angle}deg,${cssRGB(bg)},${cssRGB(bg2)})`:cssRGB(bg));const end=mix(rgb(a.panel),rgb(a.panelEnd),a.panelStrength/100);r.setProperty('--editor-panel',a.panelGradient?`linear-gradient(${a.angle}deg,${a.panel},${cssRGB(end)})`:a.panel);r.setProperty('--page-ink',ink(hexRGB(bg)));r.setProperty('--panel-ink',ink(hexRGB(mix(rgb(a.panel),a.panelGradient?end:rgb(a.panel),.5))));r.setProperty('--timeline',a.timeline);r.setProperty('--timeline-rgb',rgb(a.timeline).join(','));r.setProperty('--surface-base',a.panel);r.setProperty('--surface-shine',a.shine/100*.32);r.setProperty('--surface-edge',.06+a.edge/100*.5);document.body.dataset.panelFinish=a.panelFinish;document.body.dataset.tabFinish=a.tabFinish;r.setProperty('--accent',a.accent);r.setProperty('--accent-rgb',rgb(a.accent).join(','));r.setProperty('--accent-ink',ink(a.accent));r.setProperty('--control-colour',cssRGB(mix(rgb(a.panel),rgb(a.tint),a.tintAmount/100)));r.setProperty('--control-ink',ink(hexRGB(mix(rgb(a.panel),rgb(a.tint),a.tintAmount/100))));r.setProperty('--control-shine',a.glass/100*.22);r.setProperty('--control-edge',.06+a.edge/100*.5);document.body.classList.toggle('glass-buttons',a.buttons==='glass');
document.body.classList.toggle('light-page',r.getPropertyValue('--page-ink')==='#151515');
document.body.classList.toggle('light-panel',r.getPropertyValue('--panel-ink')==='#151515');
document.body.classList.toggle('light-control',r.getPropertyValue('--control-ink')==='#151515');document.querySelectorAll('[data-hex]').forEach(e=>{e.value=a[e.dataset.hex];e.removeAttribute('aria-invalid')});document.querySelectorAll('[data-colour]').forEach(e=>e.style.background=a[e.dataset.colour]);document.querySelectorAll('[data-setting]').forEach(e=>{const v=a[e.dataset.setting];if(e.type==='checkbox')e.checked=v;else e.value=v});document.querySelectorAll('[data-output]').forEach(e=>e.textContent=a[e.dataset.output]+(e.dataset.output==='angle'?'°':'%'))}
function changeAppearance(values){Object.assign(appearance,values);applyAppearance();$('appearanceStatus').textContent='Preview only. Apply to save.'}
function closeAppearance(cancel=true){if(appearanceSaving)return;if(cancel){appearance={...savedAppearance};applyAppearance()}$('appearancePanel').classList.add('hidden');$('appShell').classList.remove('drawer-open');$('colourPicker').classList.add('hidden');$('appearanceButton').setAttribute('aria-expanded','false')}
function openAppearance(){savedAppearance={...appearance};$('appearancePanel').classList.remove('hidden');$('appShell').classList.add('drawer-open');$('appearanceButton').setAttribute('aria-expanded','true');$('appearanceStatus').textContent='Preview changes, then Apply.'}
$('appearanceButton').onclick=()=>{$('appearancePanel').classList.contains('hidden')?openAppearance():closeAppearance()};$('cancelAppearance').onclick=$('closeAppearance').onclick=()=>closeAppearance();document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('appearancePanel').classList.contains('hidden')){if($('colourPicker').classList.contains('hidden'))closeAppearance();else $('colourPicker').classList.add('hidden')}});
$('applyAppearance').onclick=async()=>{if(document.querySelector('[data-hex][aria-invalid=true]')){$('appearanceStatus').textContent='Enter valid hex colours before applying.';return}appearanceSaving=true;document.querySelectorAll('#appearancePanel input,#appearancePanel select,#appearancePanel button').forEach(e=>e.disabled=true);$('applyAppearance').disabled=true;$('cancelAppearance').disabled=true;$('appearanceStatus').textContent='Saving…';const snapshot={...appearance};try{await api('/preferences',{appearance:snapshot});savedAppearance=snapshot;$('appearanceStatus').textContent='Saved.';appearanceSaving=false;closeAppearance(false)}catch(e){$('appearanceStatus').textContent='Could not save. Try Apply again.'}finally{appearanceSaving=false;document.querySelectorAll('#appearancePanel input,#appearancePanel select,#appearancePanel button').forEach(e=>e.disabled=false);$('applyAppearance').disabled=false;$('cancelAppearance').disabled=false}};
function validHex(v){return /^#?[0-9a-f]{6}$/i.test(v)}function normalHex(v){return '#'+v.replace('#','').toLowerCase()}
document.querySelectorAll('[data-hex]').forEach(e=>e.oninput=()=>{if(validHex(e.value)){changeAppearance({[e.dataset.hex]:normalHex(e.value)})}else{e.setAttribute('aria-invalid','true');$('appearanceStatus').textContent='Use six hex digits, such as #242424.'}});
document.querySelectorAll('[data-setting]').forEach(e=>e.oninput=()=>changeAppearance({[e.dataset.setting]:e.type==='checkbox'?e.checked:e.type==='range'?+e.value:e.value}));
document.querySelectorAll('[data-appearance-tab]').forEach(button=>button.onclick=()=>{const name=button.dataset.appearanceTab;document.querySelectorAll('[data-appearance-tab]').forEach(b=>b.setAttribute('aria-selected',b===button));document.querySelectorAll('[data-appearance-section]').forEach(p=>p.classList.toggle('hidden',p.dataset.appearanceSection!==name));$('colourPicker').classList.add('hidden')});
const resetGroups={Background:['background','backgroundEnd','brightness','backgroundGradient'],Panels:['panelFinish','tabFinish','shine','panel','panelEnd','panelGradient','panelStrength','angle'],Accents:['accent','timeline','tint','tintAmount','buttons','glass','edge']};document.querySelectorAll('[data-reset]').forEach(e=>e.onclick=()=>changeAppearance(Object.fromEntries(resetGroups[e.dataset.reset].map(k=>[k,appearanceDefault[k]]))));
function toHSV(hex){const [r,g,b]=rgb(hex).map(x=>x/255),max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min;let h=0;if(d)h=(max===r?((g-b)/d)%6:max===g?(b-r)/d+2:(r-g)/d+4)*60;return {h:(h+360)%360,s:max?d/max:0,v:max}}
function fromHSV({h,s,v}){const c=v*s,x=c*(1-Math.abs(h/60%2-1)),m=v-c;const a=h<60?[c,x,0]:h<120?[x,c,0]:h<180?[0,c,x]:h<240?[0,x,c]:h<300?[x,0,c]:[c,0,x];return hexRGB(a.map(n=>(n+m)*255))}
function renderPicker(commit=false){$('svSquare').style.backgroundColor=`hsl(${hsv.h} 100% 50%)`;$('svCursor').style.left=hsv.s*100+'%';$('svCursor').style.top=(1-hsv.v)*100+'%';$('svSquare').setAttribute('aria-valuetext',`Saturation ${Math.round(hsv.s*100)}%, brightness ${Math.round(hsv.v*100)}%`);$('hueSlider').value=hsv.h;$('pickerHex').value=fromHSV(hsv);$('pickerError').textContent='';if(commit)changeAppearance({[pickerTarget]:fromHSV(hsv)})}
document.querySelectorAll('[data-colour]').forEach(e=>e.onclick=()=>{pickerTarget=e.dataset.colour;hsv=toHSV(appearance[pickerTarget]);$('pickerTitle').textContent=e.getAttribute('aria-label').replace('Pick ','');renderPicker();$('colourPicker').classList.remove('hidden');$('colourPicker').scrollIntoView({block:'nearest',behavior:'smooth'})});$('pickerClose').onclick=()=>$('colourPicker').classList.add('hidden');$('hueSlider').oninput=e=>{hsv.h=+e.target.value;renderPicker(true)};$('pickerHex').oninput=e=>{if(validHex(e.target.value)){hsv=toHSV(normalHex(e.target.value));renderPicker(true)}else $('pickerError').textContent='Enter six hex digits.'};
const square=$('svSquare');function point(e){const b=square.getBoundingClientRect();hsv.s=Math.max(0,Math.min(1,(e.clientX-b.left)/b.width));hsv.v=1-Math.max(0,Math.min(1,(e.clientY-b.top)/b.height));renderPicker(true)}square.onpointerdown=e=>{square.setPointerCapture(e.pointerId);point(e)};square.onpointermove=e=>{if(square.hasPointerCapture(e.pointerId))point(e)};square.onpointerup=e=>{if(square.hasPointerCapture(e.pointerId))square.releasePointerCapture(e.pointerId)};square.onkeydown=e=>{if(!e.key.startsWith('Arrow'))return;e.preventDefault();if(e.key==='ArrowLeft')hsv.s-=.01;if(e.key==='ArrowRight')hsv.s+=.01;if(e.key==='ArrowUp')hsv.v+=.01;if(e.key==='ArrowDown')hsv.v-=.01;hsv.s=Math.max(0,Math.min(1,hsv.s));hsv.v=Math.max(0,Math.min(1,hsv.v));renderPicker(true)};
for(const colour of ['#090909','#242424','#eeeeee','#007aff','#7956bd','#247b64','#b65c3c']){const b=document.createElement('button');b.className='swatch';b.style.background=colour;b.setAttribute('aria-label',colour);b.onclick=()=>{hsv=toHSV(colour);renderPicker(true)};$('pickerSwatches').append(b)}applyAppearance();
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
  $('optionDetails').open = false;
  for (const id of ['detailsTab','jobFooter','mediaWorkspace','download','finder','toLyrics','jobMetrics']) show(id,false);
  show('emptyState',true);
  printSummary();
}
function lock(on) {
  isLocked = on;
  window.vf.downloadLocked = on;
  window.downloadActive = on || window.vf.toolsActive === true;
  for (const element of document.querySelectorAll('#mediaWorkspace button,#mediaWorkspace input,#mediaWorkspace select,#url,#load')) element.disabled = on;
  $('download').disabled = on || !info;
  show('cancel',on && !!job);
}
async function watch(id, operation) {
  job = id;
  show('cancel',true);
  let first = true;
  while (true) {
    if (!first) await new Promise(resolve => setTimeout(resolve,operation === 'inspect' ? 220 : 350));
    first = false;
    const state = await api('/job?id='+id);
    $('message').textContent = state.state === 'running' ? state.stage : state.message;
    if (state.percent == null) $('progress').removeAttribute('value');
    else $('progress').value = state.percent;
    $('percentage').textContent = state.percent == null ? '' : Math.floor(state.percent)+'%';
    $('elapsed').textContent = 'Elapsed '+time(Date.now()/1000-state.started,false);
    $('log').textContent = state.log || '';
    if (Number.isFinite(state.transfer_ms)) metrics.transferMs = state.transfer_ms + (metrics.downloadRequestMs || 0);
    if (Number.isFinite(state.inspection_ms)) metrics.inspectionMs = state.inspection_ms;
    updateTiming();
    if (state.state === 'running') continue;
    if (state.file) {
      lastFile = state.file;
      show('finder',true);
      refreshHistory();
    }
    if (state.state === 'error') throw new Error(state.message);
    return state.state === 'cancelled' ? null : state.result;
  }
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
  show('emptyState',false);
  show('jobFooter',true);
  show('jobMetrics',true);
  $('progress').removeAttribute('value');
  $('percentage').textContent = $('elapsed').textContent = '';
  try {
    const response = await api('/inspect',{url});
    const result = await watch(response.job,'inspect');
    if (!result) { show('emptyState',true); return; }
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
    show('emptyState',true);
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
  $('progress').removeAttribute('value');
  $('percentage').textContent = $('elapsed').textContent = '';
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
    if (result?.warnings?.length) $('message').textContent = 'Saved. '+result.warnings.join(' ');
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
    if (index < 7) {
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
    const row = document.createElement('div');
    row.className = 'history-item';
    const text = document.createElement('div');
    text.append(label);
    const again = document.createElement('button');
    again.textContent = 'Load again';
    again.onclick = () => reloadRecord(record);
    const finder = document.createElement('button');
    finder.textContent = 'Show in Finder';
    finder.onclick = () => reveal(record.file).catch(error => { tab('download'); fail(error); });
    row.append(text,again,finder);
    $('historyList').append(row);
  });
}
async function refreshHistory() {
  try { historyRows = await api('/history'); renderHistory(); }
  catch { $('historyList').textContent = 'Could not read download history.'; }
}
Object.assign(window.vf, { api, show, tab, time, reveal, refreshHistory });
const initialState = JSON.parse($('initialState').textContent);
const saved = initialState.preferences;
if (saved.appearance) {
  const legacy = saved.appearance;
  appearance = {...appearanceDefault,...legacy,
    timeline:legacy.timeline || legacy.accent || appearanceDefault.timeline,theme:'editor'};
  savedAppearance = {...appearance};
  applyAppearance();
}
if (Array.from($('kind').options).some(option => option.value === saved.kind)) $('kind').value = saved.kind;
setDestination(saved.destination || 'Downloads');
qualities();
draw();
historyRows = Array.isArray(initialState.history) ? initialState.history : [];
renderHistory();
$('url').focus();
