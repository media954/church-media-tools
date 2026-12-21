/* Import Styled Captions: the panel, and everything it asks Premiere to do. The timing and grouping
   rules, and the two styles, are in captions-core.js (window.MTCaptions), which is tested without Premiere.

   Each style is a Motion Graphics template the editor designed and exported from Premiere. The plugin
   places one copy per caption and writes the words into its TextLayer control; the font, colour, box
   and position stay as the template has them.

   Adding captions is traced stage by stage (preflight, sequence, track, template, insert, text,
   transaction, readback, cleanup). Every caption is read back from the timeline before it counts as
   added, and the last attempt's report, with names and paths taken out, is kept for Copy details.

   Premiere's plugin engine (UXP) isn't a browser: it has no Option constructor, no replaceChildren, no
   :checked selector, no hidden attribute and no <details>, so this file uses only plain element
   creation, text and style. The buttons are wired first, so a later failure can't leave them dead.

   Opened in a browser with ?demo, the panel runs on a pretend 1080×1350, 29.97 fps sequence so its
   controls and sample can be checked; nothing is inserted. Without ?demo it never pretends. */
'use strict';

const C = window.MTCaptions;
const M = window.MTMogrt;
const $ = id => document.getElementById(id);
const LOOK_KEY = 'mediaTools.styledCaptions.look';
/* The version of the saved look. Looks saved before it chose an output when Graphics couldn't write the words
   (2.3.0 and earlier); their output is dropped, so the panel starts on Graphics, which now can. An output picked
   after that is kept. */
const LOOK_VERSION = 3;
const REPORT_KEY = 'mediaTools.styledCaptions.lastImport';
const TEST_KEY = 'mediaTools.styledCaptions.lastTest';
const RESUME_KEY = 'mediaTools.styledCaptions.resume';         // the import that can carry on, across closing the panel
const PICK_KEY = 'mediaTools.styledCaptions.lastPick';         // the last import on a picked track: {id, track}
const LEFTOVER_KEY = 'mediaTools.styledCaptions.leftovers';    // graphics a failed try couldn't take out: {id, track, frame, name}
const PLACED_KEY = 'mediaTools.styledCaptions.placed';         // every checked caption: {id: {track, cues: {index: [start, end ticks, Premiere's name]}}}
const AUDIO_KEY = 'mediaTools.styledCaptions.lastAudio';       // the last Transcribe timeline audio report
const HANDOFF_KEY = 'mediaTools.styledCaptions.lastHandoff';   // the last audio sent: {id, guid, frame, from, when}
const REPORT_LIMIT = 8000;
const POLL_MS = 2000;
const GLOW = 'MotionPulse - Text Glow (10%)';

const env = (() => {
  const search = typeof location !== 'undefined' && location && typeof location.search === 'string' ? location.search : '';
  if (/[?&]demo(?:[=&]|$)/.test(search)) return {kind: 'demo'};
  // The CEP panel: Premiere's older panel engine, which reaches templates' text through ExtendScript (host.jsx).
  if (typeof window !== 'undefined' && window.__adobe_cep__) return {kind: 'cep'};
  try {
    if (typeof require !== 'function') throw new Error('open it from Premiere’s Window › UXP Plugins menu');
    return {kind: 'premiere', ppro: require('premierepro'), uxp: require('uxp')};
  } catch (e) {
    return {kind: 'broken', error: e};
  }
})();
const ppro = env.ppro;
const uxp = env.uxp;
const inPremiere = env.kind === 'premiere' || env.kind === 'cep';
let hostName = uxp && uxp.host ? `${uxp.host.name} ${uxp.host.version}${uxp.host.buildNumber ? ` (build ${uxp.host.buildNumber})` : ''}` : '';

// ---- The CEP bridge: MT.<fn>(arg) in host.jsx, answered as {"ok":…,"data"|"error"} -------------------

function cepPath(kind) {
  let path = decodeURI(window.__adobe_cep__.getSystemPath(kind));
  path = path.replace(/^file:\/{2,3}/, '');
  if (/^[A-Za-z]:/.test(path)) return path.replace(/\//g, '\\');   // Windows
  return path.charAt(0) === '/' ? path : '/' + path;
}

// A value as a script literal in plain ASCII: evalScript can garble other characters on the way (é, ’, emoji).
const asciiJson = v => JSON.stringify(v).replace(/[\u007f-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));

function host(fn, arg) {
  const literal = arg === undefined ? '' : asciiJson(arg);
  return new Promise((resolve, reject) => {
    window.__adobe_cep__.evalScript(`MT.${fn}(${literal})`, raw => {
      let answer;
      try { answer = JSON.parse(raw); }
      catch (e) {
        reject(new Error(raw === 'EvalScript error.' ? 'Premiere’s script engine couldn’t run the panel’s script (host.jsx).'
          : `Premiere answered something unexpected: ${String(raw).slice(0, 160)}`));
        return;
      }
      if (answer && answer.ok) { resolve(answer.data); return; }
      const err = new Error(answer && answer.error ? answer.error : 'Premiere reported an unknown error.');
      if (answer && answer.code) err.code = answer.code;
      if (answer && Array.isArray(answer.params)) err.params = answer.params;
      if (answer && answer.at !== undefined) err.at = answer.at;
      reject(err);
    });
  });
}

// Loads this panel's host.jsx every time the panel opens: Premiere keeps the script engine running, so an
// updated panel would otherwise keep talking to the old script until Premiere restarts.
function loadHost() {
  return new Promise(resolve => {
    const file = cepPath('extension').replace(/\\/g, '/') + '/host.jsx';
    window.__adobe_cep__.evalScript(`$.evalFile(${asciiJson(file)})`, () => resolve());
  });
}

let picked = null;          // {name, text, parsed}: the file, read and checked
let seq = null;             // the active sequence as last read, or null
let seqProblem = '';        // why there is none
let shownKey = null;        // the sequence the header names, so Add never writes somewhere unannounced
let busy = '';              // '' | 'adding' | 'testing': one thing at a time
let stopRequested = false;
let chosenWords = C.DEFAULTS.maxWords;   // the editor's own setting, kept while a style locks the count
let resume = null;          // {id, done, total, track}: a stopped or failed import that can safely carry on
let resumeChecked = '';    // the import and timeline the resume count was last checked against
let rebuild = null;         // an import id whose captions track may be made again from its SRT (CEP)
let lastReport = '';

// ---- Small DOM helpers that work in UXP and in browsers ------------------------------------------

// Hidden by the class and by display: the Mac UXP host didn't hide rows by the class's CSS rule alone (2.2.0).
function setHidden(el, hidden) {
  const rest = el.className.split(' ').filter(c => c && c !== 'is-hidden');
  if (hidden) rest.push('is-hidden');
  el.className = rest.join(' ');
  el.style.display = hidden ? 'none' : '';
}
function setClass(el, name, on) {
  const rest = el.className.split(' ').filter(c => c && c !== name);
  if (on) rest.push(name);
  el.className = rest.join(' ');
}
function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }
function addOption(select, value, text) {
  const option = document.createElement('option');
  option.value = value;
  option.textContent = text;
  select.appendChild(option);
}
function setSelect(select, value) {
  select.value = value;
  for (const option of select.querySelectorAll('option')) option.selected = option.value === value;
}
function show(id, text) {
  $(id).textContent = text || '';
  setHidden($(id), !text);
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const clip = (text, max) => text.length > max ? text.slice(0, max - 1).replace(/\s+\S*$/, '') + '…' : text;

// ---- Look: remembered between sessions -----------------------------------------------------------

function savedLook() {
  let stored = {};
  try { stored = JSON.parse(localStorage.getItem(LOOK_KEY) || '{}') || {}; } catch (e) { stored = {}; }
  const look = Object.assign({}, C.DEFAULTS, stored);
  if (!C.PRESETS[look.preset]) look.preset = C.DEFAULTS.preset;
  if (!(Number.isInteger(look.maxWords) && look.maxWords >= 1 && look.maxWords <= C.MAX_WORDS)) look.maxWords = C.DEFAULTS.maxWords;
  if (look.cueMode !== 'split') look.cueMode = 'keep';
  if (look.placement !== 'playhead') look.placement = 'start';
  if (!C.COLOURS[look.colour]) look.colour = 'style';
  if (stored.v !== LOOK_VERSION || !C.OUTPUTS[look.output]) look.output = '';   // outputOf picks this panel's default
  return look;
}

/* What Add can make here, the first being the default: a text graphic per caption, each from a copy of the
   style's template with its words written in (mogrt-words.js). Only the CEP panel can also make a captions
   track (ExtendScript's createCaptionTrack); the UXP plugin can save an SRT to import by hand instead. */
const outputsHere = () => env.kind === 'cep' ? ['graphics', 'captions'] : ['graphics', 'srt'];
const outputOf = id => outputsHere().includes(id) ? id : outputsHere()[0];

function currentLook() {
  return {preset: $('preset').value || C.DEFAULTS.preset, maxWords: chosenWords,
          cueMode: $('split').checked ? 'split' : 'keep',
          placement: $('placement').value === 'playhead' ? 'playhead' : $('placement').value === 'audio' && picked && picked.anchor ? 'audio' : 'start',
          // The styles' own colour: Premiere-made text graphics have no colour control scripts can reach, so the
          // Text colour menu stays hidden (it worked only with After Effects-made templates).
          colour: 'style',
          output: outputOf($('output').value)};
}

function rememberLook() {
  try { localStorage.setItem(LOOK_KEY, JSON.stringify(Object.assign({v: LOOK_VERSION}, currentLook()))); } catch (e) { /* not remembered; nothing else depends on it */ }
}

function buildMenus(look) {
  clear($('preset'));
  clear($('maxWords'));
  addOption($('preset'), 'gold', C.PRESETS.gold.label);
  addOption($('preset'), 'white', C.PRESETS.white.label);
  cardsKey = '';
  for (const s of myStyles()) addOption($('preset'), s.id, s.label);
  clear($('colour'));
  for (const id of Object.keys(C.COLOURS)) addOption($('colour'), id, C.COLOURS[id].label);
  setSelect($('colour'), look.colour || 'style');
  clear($('output'));
  for (const id of outputsHere()) addOption($('output'), id, C.OUTPUTS[id].label);
  setSelect($('output'), outputOf(look.output));
  for (let n = 1; n <= C.MAX_WORDS; n++) addOption($('maxWords'), String(n), String(n));
  setSelect($('preset'), look.preset);
  chosenWords = look.maxWords;
  setSelect($('maxWords'), String(chosenWords));
  $('split').checked = look.cueMode === 'split';
  setSelect($('placement'), look.placement);
}

// ---- The sequence ----------------------------------------------------------------------------------

const ticksOf = time => Number(time.ticks !== undefined ? time.ticks : time.ticksNumber);
const keyOf = info => info ? `${info.guid}|${info.name}` : null;

function problem(message, stage) {
  const e = new Error(message);
  e.stage = stage;
  return e;
}

async function readSequence() {
  if (env.kind === 'demo') {
    return {demo: true, name: 'Demo sequence', guid: 'demo', tpf: 8475667200, zeroFrames: 0, playheadFrame: 300, endFrame: 1800,
            width: 1080, height: 1350};
  }
  if (env.kind === 'cep') {
    let d;
    try { d = await host('sequenceInfo'); } catch (e) { throw problem(e.message, 'sequence'); }
    hostName = d.host || hostName;
    const tpf = Number(d.tpf);
    const frame = ticks => Math.round(Number(ticks) / tpf);
    return {cep: true, name: d.name, projectName: d.projectName, guid: d.guid, tpf, zeroFrames: frame(d.zero),
            playheadFrame: frame(d.playhead), endFrame: frame(d.end), width: d.width, height: d.height};
  }
  if (env.kind !== 'premiere') throw problem('This panel only works inside Premiere.', 'preflight');
  const project = await ppro.Project.getActiveProject();
  if (!project) throw problem('Open a project in Premiere, then open the timeline for the captions.', 'sequence');
  const sequence = await project.getActiveSequence();
  if (!sequence) throw problem('Open a timeline in Premiere, then click Add again.', 'sequence');
  const tpf = Number(await sequence.getTimebase());
  const frame = async time => Math.round(ticksOf(await time) / tpf);
  const size = await sequence.getFrameSize();
  return {project, sequence, editor: ppro.SequenceEditor.getEditor(sequence), name: String(sequence.name),
          projectName: project.name ? String(project.name) : '', guid: String(sequence.guid), tpf,
          zeroFrames: await frame(sequence.getZeroPoint()), playheadFrame: await frame(sequence.getPlayerPosition()),
          endFrame: await frame(sequence.getEndTime()), width: size.width, height: size.height};
}

/* New handles for the project, timeline and editor, for the same timeline (its guid): Premiere can stop placing
   inserts made through the old ones. Says what it did, for the report. */
async function freshHandles(info) {
  if (info.cep || info.demo) return '';
  try {
    const project = await ppro.Project.getActiveProject();
    const sequence = project && await project.getActiveSequence();
    if (!sequence || String(sequence.guid) !== info.guid) return ' (with the old handles: the timeline in front isn’t this one)';
    Object.assign(info, {project, sequence, editor: ppro.SequenceEditor.getEditor(sequence)});
    return ' with fresh handles';
  } catch (e) { return ` (with the old handles: ${C.errorInfo(e).message})`; }
}

// Reads the active sequence again; the header follows it unless something is running.
async function refreshSequence() {
  if (busy) return;
  const before = keyOf(seq);
  try { seq = await readSequence(); seqProblem = ''; }
  catch (e) { seq = null; seqProblem = C.errorInfo(e).message; }
  if (seq) {
    if (seq.demo) seq.tracks = [{index: 0, count: 1, locked: false}, {index: 1, count: 0, locked: false}, {index: 2, count: 0, locked: false}];
    else try { seq.tracks = await scanTracks(seq); } catch (e) { seq.tracks = []; }
  }
  if (keyOf(seq) !== before) rebuild = null;   // a confirmation is for the timeline it was asked on
  if (!busy) render();
}

function showTimeline() {
  const el = $('timeline');
  if (seq) { el.textContent = `Timeline · ${seq.name}`; setClass(el, 'missing', false); }
  else { el.textContent = inPremiere ? 'Open a timeline in Premiere' : seqProblem || 'Open a timeline in Premiere'; setClass(el, 'missing', true); }
  shownKey = keyOf(seq);
}

// ---- What the panel shows ------------------------------------------------------------------------

function captionsFromFile(look) {
  try { return {captions: C.buildCaptions(picked.parsed, look)}; }
  catch (e) { return {error: e.message}; }
}

// Everything needed to add captions, checked in full: throws the reason it can't be done.
function makePlan(info, look, captions, words) {
  const offset = look.placement === 'playhead' ? info.playheadFrame
    : look.placement === 'audio' && picked && picked.anchor ? picked.anchor.frame : 0;
  const frames = C.toFrames(captions, info.tpf, offset);
  C.validate(frames);
  return {look, words, frames, offset, fit: C.fit(frames, info.endFrame),
          over: picked.parsed.timing === 'cue' && look.cueMode === 'keep' ? C.overLimit(captions, words) : 0};
}

function idWithTrack(info, look, words, offset, pick) {
  const settings = {preset: look.preset, words, cueMode: look.cueMode, offset, sequence: String(info.guid)};
  if (look.output !== 'graphics') settings.output = look.output;   // older ids stay as they were
  else if (look.colour && look.colour !== 'style') settings.colour = C.textColour(look).hex;
  if (pick !== null) settings.track = pick;   // the same captions on another track are another import
  return C.importId(picked.text, settings);
}

/* The track the editor picked for these captions, or null for Next empty. The menu goes back to Next empty once
   the picked track has clips (ours), so the pick is kept with the resume and last-pick records: a retry carries on
   on that track, and Add again after it finished says they're already there. */
function pickedTrack(info, look, words, offset) {
  if (look.output !== 'graphics') return null;
  const pick = trackChoice();
  if (pick !== null) return pick;
  for (const record of [resume, stored(PICK_KEY, null)]) {
    if (record && Number.isInteger(record.track) && record.id === idWithTrack(info, look, words, offset, record.track)) return record.track;
  }
  return null;
}

function importIdFor(info, look, words, offset) {
  return idWithTrack(info, look, words, offset, pickedTrack(info, look, words, offset));
}

// "Where the audio is" is offered only for captions made from the timeline's audio.
function syncPlacement() {
  const menu = $('placement'), anchored = !!(picked && picked.anchor);
  const option = [...menu.options].find(o => o.value === 'audio');
  if (anchored && !option) {
    const add = document.createElement('option');
    add.value = 'audio'; add.textContent = 'Where the audio is';
    menu.appendChild(add);
  } else if (!anchored && option) {
    if (menu.value === 'audio') menu.value = 'start';
    menu.removeChild(option);
  }
}

function render() {
  syncPlacement();
  const look = currentLook();
  const style = C.preset(look.preset);
  const words = C.wordsFor(look);
  const cueFile = !!picked && picked.parsed.timing === 'cue';
  let captions = null, plan = null, reason = '';

  showTimeline();

  // Caption file
  setHidden($('choose'), !!picked);
  setHidden($('fileRow'), !picked);
  if (picked) {
    const built = captionsFromFile(look);
    captions = built.captions || null;
    $('fileName').textContent = picked.name;
    show('fileSummary', captions ? `${picked.parsed.label} · ${plural(captions.length, 'caption', 'captions')} · `
      + (cueFile ? 'caption timing' : 'word timing') : '');
    const estimated = captions ? captions.filter(c => c.estimated).length : 0;
    show('fileNote', estimated ? `${plural(estimated, 'caption has', 'captions have')} estimated times.` : '');
    if (!captions) reason = built.error;
  } else {
    show('fileSummary', '');
    show('fileNote', '');
    reason = 'Choose a caption file first.';
  }

  // Style
  setHidden($('wordsRow'), !!style.lockedWords || (cueFile && look.cueMode !== 'split'));
  setHidden($('oneWord'), !style.lockedWords);
  setHidden($('cueNote'), !cueFile || look.cueMode === 'split');
  setHidden($('splitRow'), !cueFile);
  sample(captions, look);
  styleCards(look.preset);
  trackMenu();
  const own = C.PRESETS[look.preset] && C.PRESETS[look.preset].custom, updated = isUpdated(look.preset);
  setHidden($('removeStyle'), !(own || updated));
  if (removeArmed !== look.preset) $('removeStyle').textContent = own ? 'Remove this style' : 'Put back the original';
  $('addStyle').textContent = readingLook ? 'Reading…' : 'Save selected caption as a new style';
  $('updateStyle').textContent = `Update ${style.label} from selected caption`;

  // What Add makes
  const asTrack = look.output === 'captions', asSrt = look.output === 'srt';
  setHidden($('outputRow'), false);
  show('outputNote', OUTPUT_NOTES[look.output] || '');
  setHidden($('colourRow'), true);

  // Placement and plan
  if (seq && captions) {
    try { plan = makePlan(seq, look, captions, words); } catch (e) { reason = e.message; }
  }
  const kept = plan && trackChoice() === null ? pickedTrack(seq, look, words, plan.offset) : null;
  if (kept !== null) show('trackNote', `Goes on V${kept + 1}, where these captions went before.`);
  show('startTime', seq && look.placement === 'playhead'
    ? `Starts at ${C.timecode(seq.playheadFrame, seq.tpf, seq.zeroFrames)}, where the playhead is now.`
    : seq && look.placement === 'audio'
    ? `Starts at ${C.timecode(picked.anchor.frame, seq.tpf, seq.zeroFrames)}, where the transcribed audio starts.`
      + (picked.anchor.guid !== seq.guid ? ' That was on another timeline.' : '') : '');
  showWarnings(plan, look, words);

  // Action
  const count = plan ? plan.frames.length : captions ? captions.length : 0;
  let label = count ? `Add ${plural(count, 'caption', 'captions')} to timeline` : 'Add captions to timeline';
  if (asTrack) label = count ? `Add ${plural(count, 'caption', 'captions')} as a captions track` : 'Add as a captions track';
  if (asTrack && rebuild && rebuild.confirm) label = 'Add again anyway';
  if (asSrt) label = count ? `Save ${plural(count, 'caption', 'captions')} as an SRT` : 'Save as an SRT';
  else if (plan && resume && resume.id === importIdFor(seq, look, words, plan.offset) && resume.done < resume.total) {
    label = `Add the remaining ${plural(resume.total - resume.done, 'caption', 'captions')}`;
    if (resumeChecked !== resume.id + '|' + keyOf(seq) && !busy) checkResume(resume.id);
    $('import').title = `${resume.done} of ${resume.total} placed`;
  }
  $('import').textContent = label;
  const ready = !!captions && !reason;
  if (busy) reason = busy === 'adding' ? 'Adding captions…' : 'Inserting test graphics…';
  $('import').disabled = !ready || !!busy;
  $('importReason').textContent = ready && !busy ? '' : reason;
  for (const id of ['choose', 'change', 'preset', 'colour', 'output', 'maxWords', 'split', 'placement', 'testInsert', 'testGo',
                    'addStyle', 'updateStyle', 'renameStyle', 'removeStyle', 'styleSave', 'track']) $(id).disabled = !!busy;
  $('addStyle').disabled = $('updateStyle').disabled = !!busy || readingLook;
  $('fromAudio').disabled = !!busy || (transcribing && !handoffWaiting) || handoffStop || !inPremiere;
  $('fromAudio').textContent = handoffWaiting ? 'Stop waiting' : transcribing ? 'Transcribing…' : 'Transcribe timeline audio';
  setHidden($('reloadAudio'), transcribing || !(stored(HANDOFF_KEY, null) || {}).id);
  $('reloadAudio').disabled = !!busy || !inPremiere;
  if (!busy) $('maxWords').disabled = false;
  return plan;
}

const designOf = look => C.preset(look.preset).design || C.DESIGN;

function showWarnings(plan, look, words) {
  const warnings = [];
  const info = seq;
  if (info) {
    const shape = C.designFit(info.width, info.height, look.preset);
    if (!shape.sameShape) warnings.push(`This style was designed for ${designOf(look).width}×${designOf(look).height} and this timeline is `
      + `${info.width}×${info.height}, so check the captions’ size and position after adding them.`);
  }
  if (plan && !plan.fit.fits) warnings.push(info.endFrame === 0
    ? 'The timeline is empty, so the captions will run longer than it.'
    : `The captions run to ${C.timecode(plan.fit.lastFrame, info.tpf, info.zeroFrames)}, past the end of the timeline `
      + `(${C.timecode(info.endFrame, info.tpf, info.zeroFrames)}). They will still be added.`);
  if (plan && plan.over) warnings.push(`${plural(plan.over, 'caption has', 'captions have')} more than ${plural(words, 'word', 'words')}. `
    + 'Tick Split long captions to break them up.');
  show('warning', warnings.join(' '));
}

// A small sample of the first caption in the chosen style, cut short so long text stays readable.
/* A card per style, each with the style's own thumbnail (the one Premiere saved in its template), its name and
   the effects it adds. Clicking one chooses it. Styles taken from a caption show their template's thumbnail;
   the effects line says what they add. */
let cardsKey = '';
function thumbOf(style) {
  const kit = (window.MTTemplateKits || {})[style.template];
  const thumb = kit && kit.files && kit.files.find(f => /thumb\.png$/i.test(f.name) && f.b64);
  return thumb ? 'data:image/png;base64,' + thumb.b64 : '';
}
function styleCards(chosen) {
  const box = $('styleCards');
  if (!box) return;
  const ids = ['gold', 'white'].concat(myStyles().map(s => s.id)).filter(id => C.PRESETS[id]);
  const extra = id => effectCounts(addedEffects(styleEffects(id)));
  const key = ids.map(id => `${id}:${C.PRESETS[id].label}:${extra(id)}:${isUpdated(id)}`).join('|');
  if (key !== cardsKey) {
    cardsKey = key;
    clear(box);
    for (const id of ids) {
      const style = C.PRESETS[id];
      const card = document.createElement('button');
      card.className = 'style-card';
      card.dataset.id = id;
      card.id = 'card-' + id;
      card.title = style.label;
      const thumb = document.createElement('span');
      thumb.className = 'thumb';
      thumb.style.display = 'block';
      const src = thumbOf(style);
      if (src) { const img = document.createElement('img'); img.src = src; img.alt = ''; thumb.appendChild(img); }
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = style.label;
      const more = document.createElement('span');
      more.className = 'extra';
      const effects = extra(id);
      more.textContent = effects ? '+ ' + effects : style.lockedWords === 1 ? 'One word at a time' : 'Phrases';
      card.append(thumb, name, more);
      card.addEventListener('click', () => {
        if (busy || $('preset').value === id) return;
        setSelect($('preset'), id);
        $('preset').dispatchEvent(new Event('change'));
      });
      box.appendChild(card);
    }
  }
  for (const card of box.querySelectorAll('.style-card')) {
    setClass(card, 'chosen', card.dataset.id === chosen);
    card.disabled = !!busy;
  }
}

// ---- Which track: the next empty one, or one the editor picks -------------------------------------------

let trackKey = '';
function trackChoice() {
  const v = $('track').value;
  return v && v !== 'auto' ? Number(v) : null;
}
function trackMenu() {
  const menu = $('track'), tracks = (seq && seq.tracks) || [];
  const key = tracks.map(t => `${t.count}:${t.locked}`).join(',');
  if (key !== trackKey) {
    trackKey = key;
    const was = menu.value;
    clear(menu);
    addOption(menu, 'auto', 'Next empty track');
    for (const t of tracks) {
      addOption(menu, String(t.index), `V${t.index + 1} · ${t.locked ? 'locked' : t.count ? plural(t.count, 'clip', 'clips') : 'empty'}`);
      const option = menu.options[menu.options.length - 1];
      option.disabled = t.locked || t.count > 0;
    }
    const keep = tracks.find(t => String(t.index) === was && !t.locked && !t.count);
    setSelect(menu, keep ? was : 'auto');
  }
  const pick = trackChoice();
  show('trackNote', pick === null
    ? (tracks.length && !tracks.some(t => !t.locked && !t.count && t.index > Math.max(-1, ...tracks.filter(x => x.count).map(x => x.index)))
      ? 'No empty track above your clips: add one (Sequence › Add Tracks…).' : '')
    : `Goes on V${pick + 1}. Captions already on another track stay there; this adds a copy.`);
}

function sample(captions, look) {
  try {
    const style = C.preset(look.preset);
    const text = $('sampleText');
    text.textContent = clip(captions && captions.length ? captions[0].text : (style.lockedWords ? 'Word' : 'Your first caption'), 48);
    text.style.fontFamily = `"${style.font}", "Arial Narrow", Arial, sans-serif`;
    text.style.fontSize = style.lockedWords ? '26px' : '19px';
    text.style.whiteSpace = 'nowrap';
    const colour = C.textColour(look);
    const glow = colour.hex + '8c';   // the style's soft glow, in the text's own colour
    text.style.color = colour.hex;
    $('colourDot').style.backgroundColor = colour.hex;
    $('colourDot').title = colour.label;
    $('colour').title = colour.custom ? colour.label + ' ' + colour.hex : colour.label + ' (' + colour.hex + ')';
    text.style.backgroundColor = style.box ? '#000000' : 'transparent';
    text.style.textShadow = style.glow ? '0 0 6px ' + glow : 'none';
    $('sample').style.backgroundColor = style.box ? '#3a3a40' : '#222225';
  } catch (e) { /* the sample is decoration; never let it stop the panel */ }
}

// ---- Feedback next to Add ------------------------------------------------------------------------

function feedback(text, kind, actions) {
  const a = actions || {};
  $('feedbackText').textContent = text || '';
  $('feedback').className = 'feedback' + (kind ? ' ' + kind : '') + (text ? '' : ' is-hidden');
  setHidden($('stop'), !a.stop);
  setHidden($('copy'), !a.copy);
}

async function copyText(text) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') { await navigator.clipboard.writeText(text); return true; }
  } catch (e) { /* try the next way */ }
  try {
    if (navigator.clipboard && typeof navigator.clipboard.setContent === 'function') { await navigator.clipboard.setContent({'text/plain': text}); return true; }
  } catch (e) { /* not available */ }
  return false;
}

async function copyDetails(button, report) {
  const text = report !== undefined ? report : lastReport || storedReport();
  if (!text) return;
  if (await copyText(text)) {
    const was = button.textContent;
    button.textContent = 'Copied';
    setTimeout(() => { button.textContent = was; }, 1500);
    show('copyNote', '');
  } else {
    openTrouble(true);
    show('copyNote', 'Copying isn’t available here. Select the details above and copy them.');
  }
}

/* Send to GitHub: opens a new file in the repository's docs/claude-prompts folder, filled in with the last
   import and test reports (private names are already taken out), for the editor to commit in the browser.
   Nothing is sent without them clicking Commit there. The full text is also copied, in case the link has to
   be shortened. */
const GITHUB_NEW = 'https://github.com/media954/church-media-tools/new/main/docs/claude-prompts';
/* The whole link's length. 2.5.x allowed about 21,000 characters; on the Mac a long report's link then didn't
   open at all (2.6.0), so nothing reached GitHub. Links of 8,000 characters or so open everywhere. */
const URL_LIMIT = 7500;

function logsFile(now) {
  const parts = [`# Import Styled Captions ${C.PLUGIN_VERSION} logs`, '',
    `Sent from the panel's Send to GitHub button, ${now.toISOString()}${hostName ? `, ${hostName}` : ''}.`, ''];
  const report = lastReport || storedReport(), test = storedTest();
  parts.push('## Last import', '', '```text', report || 'No import yet.', '```', '');
  if (test) parts.push('## Test graphics', '', '```text', test, '```', '');
  const audio = storedAudio();
  if (audio) parts.push('## Last timeline transcription', '', '```text', audio, '```', '');
  const updates = storedUpdateLog();
  if (updates) parts.push('## Update checks', '', '```text', updates, '```', '');
  const styleLog = stored(STYLE_LOG_KEY, null);
  if (styleLog) parts.push('## Last style from a caption', '', '```text', styleLog, '```', '');
  return parts.join('\n');
}

// A long section cut to its last lines for the link: the timings, the steps, the update log.
function compactLogs(text, keep) {
  const out = [];
  let block = null;
  const flush = () => {
    if (!block) return;
    if (block.lines.length > keep) out.push(`  … ${block.lines.length - keep} earlier lines are on the clipboard`);
    out.push(...block.lines.slice(-keep));
    block = null;
  };
  for (const line of text.split('\n')) {
    if (block && /^ {2}\S/.test(line)) { block.lines.push(line); continue; }
    flush();
    out.push(line);
    if (/^(Steps|Timings \(.*\)):$/.test(line)) block = {lines: []};
  }
  flush();
  return out.join('\n');
}

function logsLink(text, now) {
  const name = `${now.toISOString().slice(0, 19).replace(/[T:]/g, '-')}-premiere-panel-logs.md`;
  const head = `${GITHUB_NEW}?filename=${encodeURIComponent(name)}&value=`;
  const fits = body => head.length + encodeURIComponent(body).length <= URL_LIMIT;
  let body = text;
  for (const keep of [12, 6, 3]) if (!fits(body)) body = compactLogs(text, keep);
  if (!fits(body)) {
    const note = '\n\n… (shortened to fit the link; paste the rest from the clipboard)\n';
    while (!fits(body + note)) body = body.slice(0, Math.floor(body.length * 0.9));
    body += note;
  }
  return {name, url: head + encodeURIComponent(body), bare: `${GITHUB_NEW}?filename=${encodeURIComponent(name)}`, shortened: body !== text};
}

async function sendLogs() {
  const now = new Date();
  const text = logsFile(now);
  const link = logsLink(text, now);
  const copied = await copyText(text);
  const open = async url => {
    try {
      if (env.kind === 'cep') { window.cep.util.openURLInDefaultBrowser(url); return true; }
      if (uxp && uxp.shell) return !(await uxp.shell.openExternal(url, 'Opens GitHub with the troubleshooting details, to commit.'));
    } catch (e) { /* said below */ }
    return false;
  };
  if (await open(link.url)) {
    show('sendNote', `GitHub is open with “${link.name}” filled in. Click Commit changes there to save it.${link.shortened ? ' It was shortened to fit; the full text is on the clipboard: select all in the file there and paste to send everything.' : ''}`);
  } else if (copied && await open(link.bare)) {
    show('sendNote', `GitHub is open with an empty “${link.name}”. Paste (⌘V) into it: the details are on the clipboard. Then click Commit changes.`);
  } else {
    show('sendNote', `GitHub couldn’t be opened from here.${copied ? ' The details are on the clipboard: paste them into a new file in docs/claude-prompts.' : ''}`);
  }
}

// ---- The import report -----------------------------------------------------------------------------

function stored(key, fallback) {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch (e) { return fallback; }
}

function store(key, value) {
  try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* this session only */ }
}

function setResume(value) {
  resume = value;
  store(RESUME_KEY, value);
}

function leftovers() {
  const list = stored(LEFTOVER_KEY, []);
  return Array.isArray(list) ? list : [];
}

/* A stored resume count can be out of date (the Mac: a recovered project had 65 captions while the button
   offered the 27 left from before Premiere quit). Once a file and timeline are chosen, it's counted again from
   the captions actually on the timeline. Add itself always counts from the timeline anyway. */
async function checkResume(id) {
  resumeChecked = id + '|' + keyOf(seq);
  if (!seq || seq.demo) return;
  try {
    const {names} = await earlierImport(seq, id);
    if (resume && resume.id === id && names.length !== resume.done && !busy) {
      setResume(Object.assign({}, resume, {done: names.length}));
      render();
    }
  } catch (e) { /* Add counts again before it adds anything */ }
}

function storedReport() {
  try { return localStorage.getItem(REPORT_KEY) || ''; } catch (e) { return ''; }
}

const STAGES = {
  preflight: 'Check the caption file and style, then click Add again.',
  sequence: 'Click in the timeline you want, then click Add again.',
  track: 'Add an empty video track above your clips (Sequence › Add Tracks…), then click Add again.',
  template: 'The caption’s copy of the style’s template couldn’t be made or saved. Reinstall Import Styled Captions; '
    + 'if it still stops, share Copy details.',
  insert: 'Check that the caption track isn’t locked, then click Add again. The styles were made in Premiere 27, so '
    + 'Premiere 26 and earlier can’t place them; there, set Add as to Captions track or SRT file to import.',
  text: 'Premiere didn’t accept the caption’s length or name. Click Add again; captions already added are kept.',
  transaction: 'Premiere didn’t accept the change. Click Add again; captions already added are kept.',
  length: 'Premiere didn’t accept the caption’s length. Click Add again; captions already added are kept.',
  name: 'Premiere didn’t accept the caption’s name. Click Add again; captions already added are kept.',
  readback: 'A caption came out different from what was asked, so it was taken out again. Share Copy details.',
  cleanup: 'A half-made caption may be left on the timeline. Delete it by hand, then click Add again.',
  captions: 'Save the project, then click Add again. If it still stops, share Copy details.',
  srt: 'Click Save again and pick a folder you can write to, such as Desktop or Documents.',
};

// The note under Add as, for each output.
const OUTPUT_NOTES = {
  captions: 'Premiere’s own captions track. To style it, select the track and pick a Track Style in Properties. If the '
    + 'timeline already has a Subtitle captions track, Premiere puts them on it, replacing captions at the same times '
    + '(Edit › Undo brings those back).',
  srt: 'Saves the captions, grouped and timed as set here, as an SRT. You import it into Premiere and drop it on the '
    + 'timeline yourself; the panel says how when it’s saved.',
  graphics: 'One text graphic per caption on a new video track, in the style’s font, size and box, each timed to its '
    + 'words. They are ordinary Premiere text: retype one with the Type tool. Needs Premiere 27 or later.',
};

function newAttempt(kind, look) {
  return {kind, when: new Date().toISOString(), look, steps: [], error: null, committed: 0, total: 0, track: null, tracks: '', stopped: false};
}

// Steps are kept short: the checks before inserting, the first caption in detail, then only failures.
function noteStep(attempt, stage, ok, detail) {
  if (attempt.steps.length >= 60) return;
  attempt.steps.push(`${ok ? 'ok' : 'FAIL'} ${stage}${detail ? ` (${detail})` : ''}`);
}

async function step(attempt, stage, fn, ctx) {
  try {
    const value = await fn();
    if (!ctx || ctx.first) noteStep(attempt, stage, true, ctx ? `caption ${ctx.index + 1}` : '');
    return value;
  } catch (e) {
    throw staged(e, stage, ctx);
  }
}

function staged(e, stage, ctx) {
  if (e && e.staged) return e;
  const info = C.errorInfo(e);
  const err = new Error(info.message);
  err.staged = true;
  err.code = info.code;
  err.stage = (e && e.stage) || stage;
  if (e && Array.isArray(e.params)) err.params = e.params;
  if (ctx) { err.index = ctx.index; err.frames = ctx.frames; }
  return err;
}

function reportText(attempt) {
  const lines = [];
  const look = attempt.look || {};
  lines.push(`Import Styled Captions ${C.PLUGIN_VERSION}${hostName ? ` · ${hostName}` : ''}${env.kind === 'cep' ? ' · CEP panel (ExtendScript)' : ''}`);
  lines.push(`When: ${attempt.when}`);
  lines.push(`What: ${attempt.kind === 'test' ? 'Insert test graphics' : 'Add captions'}`);
  const e = attempt.error;
  if (e) {
    let where = `Failed at ${e.stage}`;
    if (e.index !== undefined) where += ` on caption ${e.index + 1} of ${attempt.total}${e.frames ? ` (frames ${e.frames[0]}–${e.frames[1]})` : ''}`;
    lines.push(`Result: ${where}. Added and verified: ${attempt.committed}.`);
    lines.push(`Error: ${e.message}${e.code ? ` [${e.code}]` : ''}`);
    if (e.cleanup) lines.push(`Cleanup: ${e.cleanup}`);
    if (e.params) {
      lines.push(`Template controls (${e.params.length}):`);
      for (const p of e.params.slice(0, 40)) lines.push('  ' + p);
    }
  } else if (attempt.running) {
    lines.push(`Result: Unfinished. It was adding caption ${attempt.running} of ${attempt.total} when this was saved; `
      + `if Premiere quit, that's where. Added and verified before it: ${attempt.committed}.`);
  } else if (attempt.stopped) {
    lines.push(`Result: Stopped. Added and verified: ${attempt.committed} of ${attempt.total}.`);
  } else {
    lines.push(`Result: Done. Added and verified: ${attempt.committed} of ${attempt.total}.`);
  }
  if (look.preset) {
    lines.push(`Settings: ${C.PRESETS[look.preset].label}, ${look.output === 'captions' ? 'captions track' : look.output === 'srt' ? 'SRT file' : `${C.textColour(look).label} text`}, ${C.wordsFor(look)} words, ${picked ? `${picked.parsed.timing} timing` : 'no file'}`
      + `${picked && picked.parsed.timing === 'cue' ? `, ${look.cueMode === 'split' ? 'split' : 'kept'}` : ''}, start at ${look.placement === 'playhead' ? 'playhead' : look.placement === 'audio' ? 'the transcribed audio' : 'timeline start'}`);
  }
  if (attempt.seq) {
    lines.push(`Timeline: ${attempt.seq.width}×${attempt.seq.height}, ${C.framesPerSecond(attempt.seq.tpf).toFixed(3)} fps`
      + `${attempt.tracks ? `; video tracks: ${attempt.tracks}` : ''}`);
  }
  if (attempt.track) lines.push(`Target: V${attempt.track.index + 1} (${attempt.track.isNew ? 'new track' : attempt.track.earlier ? 'earlier import' : 'empty track'})`);
  lines.push('Steps:');
  for (const s of attempt.steps) lines.push('  ' + s);
  if (attempt.timings && attempt.timings.length) {
    lines.push(`Timings (ms, last ${attempt.timings.length} captions):`);
    for (const t of attempt.timings) lines.push('  ' + t);
  }
  return lines.join('\n');
}

// Saved with private names and paths taken out, and kept to a bounded size.
function saveReport(attempt) {
  const secrets = [];
  if (picked) secrets.push(picked.name, picked.parsed.title || '', picked.name.replace(/\.[^.]+$/, ''));
  if (attempt.seq) secrets.push(attempt.seq.name, attempt.seq.projectName || '');
  let text = C.scrub(reportText(attempt), secrets);
  if (text.length > REPORT_LIMIT) text = text.slice(0, REPORT_LIMIT - 20) + '\n… (shortened)';
  lastReport = text;
  try { localStorage.setItem(REPORT_KEY, text); } catch (e) { /* kept for this session only */ }
  $('lastReport').textContent = text;
  return text;
}

// ---- Choosing a file (works with or without a sequence) ----------------------------------------------

function useFile(name, text) {
  let parsed;
  try { parsed = C.readFile(name, text); }
  catch (e) {
    show('fileError', `“${name}” can’t be used: ${e.message}` + (picked ? ` Still using “${picked.name}”.` : ''));
    render();
    return false;
  }
  picked = {name, text, parsed};
  rebuild = null;
  show('fileError', '');
  feedback('');
  render();
  return true;
}

async function chooseFile() {
  if (busy) return;
  if (env.kind === 'demo') {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.srt,.vtt,.json';
    input.onchange = async () => { const f = input.files[0]; if (f) useFile(f.name, await f.text()); };
    input.click();
    return;
  }
  if (env.kind === 'cep') {
    const chosen = window.cep.fs.showOpenDialogEx(false, false, 'Choose a caption file', '', ['json', 'srt', 'vtt']);
    const path = chosen && !chosen.err && chosen.data && chosen.data[0];
    if (!path) return;   // cancelled: keep what was chosen before
    const read = window.cep.fs.readFile(path);
    if (read.err) { show('fileError', `That file couldn’t be read (error ${read.err}).`); return; }
    useFile(path.split(/[\\/]/).pop(), read.data);
    return;
  }
  if (env.kind !== 'premiere') { show('startup', 'This panel only works inside Premiere.'); return; }
  let entry = await uxp.storage.localFileSystem.getFileForOpening({types: ['json', 'srt', 'vtt']});
  if (Array.isArray(entry)) entry = entry[0];
  if (!entry) return;   // cancelled: keep what was chosen before
  const text = await entry.read({format: uxp.storage.formats.utf8});
  useFile(entry.name, text);
}

// ---- Talking to Premiere -----------------------------------------------------------------------------

/* The style's template with one caption's words in it, saved as its own .mogrt for Premiere to place: in the
   panel's own data folder (Caption graphics), where each import first clears the copies an earlier one left.
   Premiere keeps nothing from the file once the graphic is placed. */
async function captionFile(run, text, index) {
  const style = C.preset(run.preset);
  const kits = window.MTTemplateKits || {};
  if (!M || !kits[style.template]) throw problem(`The plugin is missing the prepared template for ${style.label}.`, 'template');
  let bytes;
  try { bytes = M.mogrtWithWords(kits[style.template], text); }
  catch (e) { throw problem(`The words couldn’t be written into a copy of the ${style.label} template: ${C.errorInfo(e).message}`, 'template'); }
  const name = `${run.fileId || 'test'}-${index + 1}.mogrt`;
  if (env.kind === 'cep') {
    if (!run.folder) run.folder = cepCaptionFolder(run.fileId || 'test');
    const path = run.folder + (/^[A-Za-z]:/.test(run.folder) ? '\\' : '/') + name;
    const written = window.cep.fs.writeFile(path, M.toBase64(bytes), window.cep.encoding.Base64);
    if (written.err) throw problem(`The caption’s template copy couldn’t be saved (error ${written.err}).`, 'template');
    return path;
  }
  if (!run.folder) run.folder = await uxpCaptionFolder(run.fileId || 'test');
  const file = await run.folder.createFile(name, {overwrite: true});
  await file.write(bytes.buffer, {format: uxp.storage.formats.binary});
  return file.nativePath;
}

function cepCaptionFolder(keep) {
  const fs = window.cep.fs, root = cepPath('userData');
  const sep = /^[A-Za-z]:/.test(root) ? '\\' : '/';
  const folder = root + sep + 'Media Tools' + sep + 'Caption graphics';
  fs.makedir(root + sep + 'Media Tools');
  fs.makedir(folder);
  const listed = typeof fs.readdir === 'function' ? fs.readdir(folder) : null;
  for (const old of (listed && !listed.err && listed.data) || []) {
    if (/\.mogrt$/i.test(old) && old.indexOf(keep + '-') !== 0) fs.deleteFile(folder + sep + old);
  }
  return folder;
}

async function uxpCaptionFolder(keep) {
  const data = await uxp.storage.localFileSystem.getDataFolder();
  let folder = null;
  try { folder = await data.getEntry('Caption graphics'); } catch (e) { folder = null; }
  if (!folder) folder = await data.createFolder('Caption graphics');
  try {
    for (const old of await folder.getEntries()) {
      if (/\.mogrt$/i.test(old.name) && old.name.indexOf(keep + '-') !== 0) await old.delete();
    }
  } catch (e) { /* old copies stay; they are only taking space */ }
  return folder;
}

async function trackItems(track) {
  return (await track.getTrackItems(ppro.Constants.TrackItemType.CLIP, false)) || [];
}

async function isLocked(track) {
  try { if (track && typeof track.isLocked === 'function') return !!(await track.isLocked()); } catch (e) { /* unknown: treat as unlocked */ }
  return false;
}

// How many clips are on video track i, or -1 if there is no such track.
async function countOn(info, index) {
  if (info.cep) {
    const tracks = await host('tracks');
    return index >= tracks.length ? -1 : tracks[index].count;
  }
  if (index >= await info.sequence.getVideoTrackCount()) return -1;
  return (await trackItems(await info.sequence.getVideoTrack(index))).length;
}

async function scanTracks(info) {
  if (info.cep) return (await host('tracks')).map((t, index) => ({index, count: t.count, locked: !!t.locked}));
  const tracks = [];
  const count = await info.sequence.getVideoTrackCount();
  for (let i = 0; i < count; i++) {
    const track = await info.sequence.getVideoTrack(i);
    tracks.push({index: i, count: (await trackItems(track)).length, locked: await isLocked(track)});
  }
  return tracks;
}

const describeTracks = tracks => tracks.map(t => `V${t.index + 1} ${t.count}${t.locked ? ' locked' : ''}`).join(', ');

/* The track for new captions: the first empty, unlocked track above every track with clips on it, or else a
   new one on top. Never a track with clips: a caption must not land on media. */
function chooseTrack(tracks) {
  let top = -1;
  for (const t of tracks) if (t.count) top = t.index;
  for (const t of tracks) if (t.index > top && !t.count && !t.locked) return {index: t.index, isNew: false};
  return {index: tracks.length, isNew: true};
}

// Captions an earlier, interrupted import with the same id already made, and the track they are on.
async function earlierImport(info, id) {
  if (info.cep) return host('earlier', id);
  const names = [];
  let track = null;
  const count = await info.sequence.getVideoTrackCount();
  for (let i = 0; i < count; i++) {
    for (const item of await trackItems(await info.sequence.getVideoTrack(i))) {
      const name = await item.getName();
      if (name.includes(`[${id}]`)) { names.push(name); track = i; }
    }
  }
  return {names, track};
}

// Where every clip on every other track is, so the first insert can prove it moved nothing.
async function snapshot(info, skipTrack) {
  if (info.cep) return host('snapshot', skipTrack);
  const marks = [];
  const add = async (kind, count, get) => {
    for (let i = 0; i < count; i++) {
      if (kind === 'V' && i === skipTrack) continue;
      for (const item of await trackItems(await get(i))) {
        marks.push(`${kind}${i}:${ticksOf(await item.getStartTime())}-${ticksOf(await item.getEndTime())}`);
      }
    }
  };
  await add('V', await info.sequence.getVideoTrackCount(), i => info.sequence.getVideoTrack(i));
  await add('A', await info.sequence.getAudioTrackCount(), i => info.sequence.getAudioTrack(i));
  return marks.sort().join('|');
}

/* The template's text control (TextLayer, or else the first text parameter), every component and
   parameter for the test report, and whether a glow effect came with the graphic. */
async function templateParams(item) {
  const chain = await item.getComponentChain();
  const found = {text: null, list: [], params: [], components: [], glow: false};
  const TextClass = ppro && typeof ppro.MogrtText === 'function' ? ppro.MogrtText : null;
  let inPoint = null;
  for (let c = 0; c < chain.getComponentCount(); c++) {
    const component = chain.getComponentAtIndex(c);
    const componentName = await nameOf(component, 'getDisplayName', 'displayName');
    const componentMatch = await nameOf(component, 'getMatchName', 'matchName');
    found.components.push(componentName);
    if (/glow/i.test(componentName)) found.glow = true;
    for (let p = 0; p < component.getParamCount(); p++) {
      const param = component.getParam(p);
      const entry = {component: componentName, componentMatch, name: param.displayName,
                     matchName: await nameOf(param, 'getMatchName', 'matchName'), error: '', type: '', kind: null};
      let raw, readError = null;
      try { raw = await param.getStartValue(); } catch (e) { readError = e; }
      // A value that wouldn't come as a start value may still come at the clip's own start.
      if ((readError || raw === null || raw === undefined) && typeof param.getValueAtTime === 'function') {
        try {
          if (!inPoint) inPoint = await item.getInPoint();
          const at = await param.getValueAtTime(inPoint);
          if (at !== null && at !== undefined) { raw = at; readError = null; }
        } catch (e) { /* the start value's error is the one reported */ }
      }
      const value = C.unwrapValue(raw, TextClass);
      entry.kind = C.textKind(value, TextClass);
      if (readError) entry.error = scrubbed(C.errorInfo(readError));
      else entry.type = C.describeValue(value);
      found.params.push(entry);
      found.list.push(C.paramLine(entry));
      if (/glow/i.test(param.displayName)) found.glow = true;
      if (entry.kind && (!found.text || (param.displayName === C.TEXT_CONTROL && found.text.param.displayName !== C.TEXT_CONTROL)))
        found.text = {param, kind: entry.kind, value};
    }
  }
  if (!found.text) found.problem = C.textProblem(found.params);
  return found;
}

// A component's or parameter's name, by method or property, or '' if neither is there.
async function nameOf(obj, method, prop) {
  try {
    if (typeof obj[method] === 'function') return String(await obj[method]() || '');
    if (obj[prop] !== undefined) return String(obj[prop] || '');
  } catch (e) { /* not available in this version */ }
  return '';
}

const scrubbed = info => `${info.message}${info.code ? ` [${info.code}]` : ''}`;

// The documented return is an array of track items; anything array-like, a single item or a promise works too.
async function insertedItems(result) {
  const value = await Promise.resolve(result);
  if (!value) return [];
  if (Array.isArray(value)) return value;
  if (typeof value.length === 'number') return Array.from(value);
  return [value];
}

// The clips on video track i as {item, start, end, name} (frames), or null if there is no such track.
async function clipsOn(info, trackIndex) {
  if (trackIndex >= await info.sequence.getVideoTrackCount()) return null;
  const out = [];
  for (const item of await trackItems(await info.sequence.getVideoTrack(trackIndex))) {
    const startTicks = ticksOf(await item.getStartTime()), endTicks = ticksOf(await item.getEndTime());
    out.push({item, start: Math.round(startTicks / info.tpf), end: Math.round(endTicks / info.tpf),
              startTicks, endTicks, name: String(await item.getName() || '')});
  }
  return out;
}

/* Where each clip on a track starts, reading one thing per clip (a caption's lookup used to read three per clip,
   several times over: thousands of calls into Premiere for a 72-caption run, whose scripting engine crashed twice
   on the Mac). The handles are only for the caller to use at once, never to keep. */
async function startsOn(info, trackIndex, items) {
  if (!items) {
    if (trackIndex >= await info.sequence.getVideoTrackCount()) return null;
    items = await trackItems(await info.sequence.getVideoTrack(trackIndex));
  }
  const out = [];
  for (const item of items) {
    const startTicks = ticksOf(await item.getStartTime());
    out.push({item, start: Math.round(startTicks / info.tpf), startTicks});
  }
  return out;
}

async function clipOf(info, item) {
  const startTicks = ticksOf(await item.getStartTime()), endTicks = ticksOf(await item.getEndTime());
  return {item, start: Math.round(startTicks / info.tpf), end: Math.round(endTicks / info.tpf), startTicks, endTicks,
          name: String(await item.getName() || '')};
}

/* The clips in `after` that weren't in `before`, matched by where they start (Premiere's handles aren't the same
   object twice, so they can't be compared). */
function newClips(before, after) {
  const left = before.map(c => String(c.start));
  return after.filter(c => {
    const at = left.indexOf(String(c.start));
    if (at === -1) return true;
    left.splice(at, 1);
    return false;
  });
}

/* What a clip's name is, for the report, without the name itself (it can carry a caption's words). */
function nameKind(clipName, name, templatePath) {
  if (clipName === '') return 'empty';
  if (clipName === name) return 'the caption’s';
  const file = String(templatePath || '').split(/[\\/]/).pop();
  if (file && (clipName === file || clipName === file.replace(/\.mogrt$/i, ''))) return 'the template file’s';
  return `another (${clipName.length} characters)`;
}

/* One clip's place and name, for the report: frames, raw ticks against the ticks asked for, and the name's kind. */
function clipFacts(c, info, frames, name, templatePath) {
  return `frames ${c.start}–${c.end}, start ${c.startTicks} ticks (asked ${C.ticks(frames.start, info.tpf)}), `
    + `name ${nameKind(c.name, name, templatePath)}`;
}

/* The graphic one insert made, looked up afresh on the timeline each time it's needed (a handle Premiere has
   refused is never used again): the one clip on the caption's track that starts on the caption's frame, where no
   clip started before the insert. Its name doesn't matter: Premiere names a new graphic itself (2.5.2 wanted it
   unnamed and turned every real one down). Waits up to `ms` for Premiere to show it. {item, clip, clips} when
   exactly one fits; otherwise {item: null, why: 'none' | 'ambiguous' | 'taken', clips, fresh}, `fresh` being the
   clips the insert added or changed. A clip that was already on that frame is never touched: then nothing is.
   Nothing is ever matched on time alone when something else could be it. */
async function findPlaced(info, trackIndex, frames, name, before, ms) {
  const fits = c => c.start === frames.start;
  const started = Date.now();
  if (before.some(fits)) return {item: null, why: 'taken', clips: (await startsOn(info, trackIndex)) || [], fresh: []};
  for (;;) {
    const late = Date.now() - started >= ms;
    let items = [];
    if (trackIndex < await info.sequence.getVideoTrackCount()) items = await trackItems(await info.sequence.getVideoTrack(trackIndex));
    // While the track has as many clips as before, nothing new is there yet: only its count is read.
    if (items.length !== before.length || late) {
      const clips = await startsOn(info, trackIndex, items);
      const fit = clips.filter(fits);
      if (fit.length === 1) return {item: fit[0].item, clip: await clipOf(info, fit[0].item), clips};
      if (fit.length > 1) return {item: null, why: 'ambiguous', clips, fresh: []};
      if (late) {
        const fresh = [];
        for (const c of newClips(before, clips)) fresh.push(await clipOf(info, c.item));
        return {item: null, why: 'none', clips, fresh};
      }
    }
    await pause(250);
  }
}

const SHOW_WAIT = 3000;    // how long Premiere gets to show a new graphic on the track
const LATE_WAIT = 7000;
const CONFIRM_WAIT = 1500; // how long a change Premiere said yes to gets to show on the timeline    // and then, before it's inserted once more (the Mac: a graphic handed back that never showed)
const FIND_WAIT = 1500;    // and to show it again after a change

async function freshSelection(info) {
  if (ppro.TrackItemSelection && typeof ppro.TrackItemSelection.createEmptySelection === 'function') {
    try { return {selection: await ppro.TrackItemSelection.createEmptySelection(), kept: null}; } catch (e) { /* use the sequence's */ }
  }
  const selection = await info.sequence.getSelection();
  const kept = (await selection.getTrackItems()) || [];
  for (const old of kept) selection.removeItem(old);
  return {selection, kept};
}

/* Removes one graphic this import made, leaving the editor's selection as it was, and checks it went. */
async function removeItem(info, item, trackIndex, expectedAfter) {
  const {selection, kept} = await freshSelection(info);
  selection.addItem(item, true);
  let done;
  try {
    info.project.lockedAccess(() => {
      done = info.project.executeTransaction(action => {
        action.addAction(info.editor.createRemoveItemsAction(selection, false, ppro.Constants.MediaType.ANY, false));
      }, 'Remove caption');
    });
    done = await Promise.resolve(done);
  } finally {
    if (kept) {
      try {
        selection.removeItem(item);
        for (const old of kept) selection.addItem(old, true);
        if (typeof info.sequence.setSelection === 'function') await info.sequence.setSelection(selection);
      } catch (e) { /* the selection couldn't be put back; the editor can reselect */ }
    }
  }
  if (done === false) throw new Error('Premiere refused to remove it.');
  if (expectedAfter === undefined) return;
  // Premiere 27 can report the old count for a moment after a change: give it up to 1.5 s.
  let now = await countOn(info, trackIndex);
  for (let wait = 1; now !== expectedAfter && wait <= 6; wait++) { await pause(250); now = await countOn(info, trackIndex); }
  if (now !== expectedAfter) throw new Error(`It is still on the timeline (V${trackIndex + 1} has ${now} clips, not ${expectedAfter}).`);
}

/* Before adding onto an earlier import's track: a graphic an interrupted try made but couldn't take out again
   (the panel noted where) is taken out first, because adding on top of it would replace it. Any other clip where
   a caption still to add starts isn't the panel's to remove, so it stops and says where. */
async function clearLeftovers(info, trackIndex, starts, id) {
  if (info.cep) return 0;
  const noted = leftovers().filter(l => l.id === id && l.track === trackIndex);
  // The name Premiere gave it when the panel noted it (from 2.5.3); before that, only an unnamed one.
  const isNoted = c => noted.some(l => l.frame === c.start && c.name === (typeof l.name === 'string' ? l.name : ''));
  const want = new Set(starts);
  let removed = 0;
  for (const c of (await clipsOn(info, trackIndex)) || []) {
    if (c.name.includes(`[${id}]`) || !want.has(c.start)) continue;
    if (!isNoted(c)) {
      throw problem(`V${trackIndex + 1} has a clip at ${C.timecode(c.start, info.tpf, info.zeroFrames)} that isn’t one of these `
        + 'captions, where one of them goes. Move or delete it, then click Add again.', 'track');
    }
    await removeItem(info, c.item, trackIndex, (await countOn(info, trackIndex)) - 1);
    removed++;
  }
  store(LEFTOVER_KEY, leftovers().filter(l => !(l.id === id && l.track === trackIndex)));
  return removed;
}

/* The placed-caption ledger: for each import, the track and, for every caption the panel checked, its exact
   start and end ticks and the name Premiere gave the graphic before the panel renamed it. It's how a caption is
   still known after Premiere has undone its name (the Mac's White run: an error on caption 9 left caption 5 at
   its place and length but with Premiere's own name again). Kept for the last 10 imports. */
function placedLedger() {
  const all = stored(PLACED_KEY, {});
  return all && typeof all === 'object' && !Array.isArray(all) ? all : {};
}

function notePlaced(id, trackIndex, index, clip, given) {
  if (!id) return;
  const all = placedLedger();
  const entry = all[id] && all[id].track === trackIndex ? all[id] : {track: trackIndex, cues: {}};
  entry.cues[index] = [String(clip.startTicks), String(clip.endTicks), given];
  entry.when = Date.now();
  delete all[id];
  all[id] = entry;
  const ids = Object.keys(all);
  for (const old of ids.slice(0, Math.max(0, ids.length - 10))) delete all[old];
  store(PLACED_KEY, all);
}

/* Every caption of this import the panel checked, as it is on the timeline now: 'ok' (its name is there),
   'renamed' (the one clip at exactly its ticks, named something else), or 'missing'. */
async function checkPlaced(info, id, trackIndex) {
  const entry = placedLedger()[id];
  if (!entry || entry.track !== trackIndex) return [];
  const clips = (await clipsOn(info, trackIndex)) || [];
  return Object.keys(entry.cues).map(Number).sort((a, b) => a - b).map(index => {
    const [startTicks, endTicks, given] = entry.cues[index];
    const name = C.itemName(id, index);
    const named = clips.filter(c => c.name === name);
    if (named.length === 1 && (String(named[0].startTicks) !== startTicks || String(named[0].endTicks) !== endTicks)) {
      return {index, state: 'moved', clip: named[0], want: [Math.round(Number(startTicks) / info.tpf), Math.round(Number(endTicks) / info.tpf)]};
    }
    if (named.length) return {index, state: named.length === 1 ? 'ok' : 'crowded'};
    const there = clips.filter(c => String(c.startTicks) === startTicks && String(c.endTicks) === endTicks);
    if (there.length === 1) return {index, state: 'renamed', clip: there[0], given};
    return {index, state: there.length > 1 ? 'crowded' : 'missing'};
  });
}

function placedText(checks, info) {
  const bad = checks.filter(c => c.state !== 'ok');
  if (!bad.length) return checks.length ? `all ${checks.length} captions checked before it are still as they were` : '';
  return bad.slice(0, 8).map(c => `caption ${c.index + 1} ${c.state === 'renamed'
    ? `lost its name (still at frames ${c.clip.start}–${c.clip.end}; name now ${c.clip.name === c.given ? 'Premiere’s own again' : nameKind(c.clip.name, '', '')})`
    : c.state === 'moved' ? `is at frames ${c.clip.start}–${c.clip.end}, not ${c.want[0]}–${c.want[1]}`
    : c.state === 'crowded' ? 'has more than one clip at its place or with its name' : 'isn’t on the track any more'}`).join('; ')
    + (bad.length > 8 ? `; and ${bad.length - 8} more` : '');
}

/* Before carrying on with an import: a caption that lost its name is given it back, but only when it is
   certainly that caption's graphic: the one clip at exactly the ticks the panel checked it at, carrying the name
   Premiere gave it when it was made. Nothing is ever removed here. Returns the captions put back. */
async function repairNames(info, id, trackIndex) {
  if (info.cep) return [];
  const fixed = [];
  for (const c of await checkPlaced(info, id, trackIndex)) {
    if (c.state !== 'renamed' || c.clip.name !== c.given) continue;
    let done = false;
    info.project.lockedAccess(() => {
      done = info.project.executeTransaction(action => { action.addAction(c.clip.item.createSetNameAction(C.itemName(id, c.index))); }, 'Caption name');
    });
    if (!(await Promise.resolve(done))) throw new Error(`Premiere didn’t take caption ${c.index + 1}’s name back.`);
    fixed.push(c.index + 1);
  }
  return fixed;
}

// The UXP plugin can't make a video track (its API has no way to); it needs an empty one above the clips.
function needsTrack() {
  return problem('Every video track above your clips is in use, and this plugin can’t add tracks.', 'track');
}

/* One caption: insert, find its text, then length, name and text in one transaction, then read it back.
   If anything after the insert fails, the new graphic is removed again, so a retry never finds a leftover. */
/* The same caption, through ExtendScript (CEP): insert, prove the track on the first, then words, length and
   name in one call, then read back. Any failure after the insert takes that graphic out again. */
async function insertCaptionCep(run, index, frames, name) {
  const {info, attempt, track} = run;
  const ctx = {index, frames: [frames.start, frames.end], first: run.count === run.startCount};
  if (ctx.first && track.isNew && await countOn(info, track.index) === -1) {
    await step(attempt, 'track', async () => {
      const made = await host('addTrack');
      if (made.after <= track.index) throw new Error(`Premiere didn’t make a new video track V${track.index + 1} for the captions.`);
    }, ctx);
  }
  const path = await step(attempt, 'template', () => captionFile(run, frames.text, index), ctx);
  const placed = await step(attempt, 'insert', async () => {
    try {
      return await host('insert', {path, ticks: String(C.ticks(frames.start, info.tpf)), end: String(C.ticks(frames.end, info.tpf)),
                                   track: track.index, id: run.fileId});
    } catch (e) {
      // Another clip where this caption goes: importMGT would cut into it, so it's refused, as the UXP plugin does.
      if (e.code !== 'occupied') throw e;
      throw problem(`V${track.index + 1} has a clip at ${C.timecode(Math.round(Number(e.at) / info.tpf), info.tpf, info.zeroFrames)} that isn’t one `
        + 'of these captions, where one of them goes. Move or delete it, then click Add again.', 'track');
    }
  }, ctx);
  const takeOut = async err => {
    try { await host('remove'); err.cleanup = 'the half-made graphic was taken out again'; }
    catch (c) { err.cleanup = `couldn’t take the half-made graphic out: ${C.errorInfo(c).message}`; err.leftover = {frame: frames.start}; }
    return err;
  };
  if (ctx.first) {
    const moved = run.before !== undefined && await snapshot(info, track.index) !== run.before;
    if (placed.count !== run.count + 1 || moved) {
      throw await takeOut(staged(problem(moved ? 'Adding a caption moved other clips.' : `The graphic didn’t land on V${track.index + 1} as expected.`, 'track'), 'track', ctx));
    }
    noteStep(attempt, 'track', true, `V${track.index + 1} gained the graphic`);
  }
  try {
    const set = await step(attempt, 'text', () => host('fill', {end: String(C.ticks(frames.end, info.tpf)), name,
      first: ctx.first || !!run.testing}), ctx);
    if (set.raw) run.sample = set.raw;
    if (ctx.first && set.colour) noteStep(attempt, 'colour', true, `${run.colour.label} through ${set.colour}`);
    await step(attempt, 'readback', async () => {
      const start = Math.round(Number(set.start) / info.tpf), end = Math.round(Number(set.end) / info.tpf);
      if (start !== frames.start || end !== frames.end) throw new Error(`Asked for frames ${frames.start}–${frames.end}, got ${start}–${end}.`);
      if (set.name !== name) throw new Error('The caption’s name didn’t stick.');
      if (ctx.first) noteStep(attempt, 'readback', true, 'times and name checked; the words are in the caption’s template copy');
    }, ctx);
    const components = set.components || [];
    return {item: {getStartTime: async () => ({ticks: set.start}), getEndTime: async () => ({ticks: set.end})},
            found: {text: {param: {displayName: set.control}, kind: 'baked', value: frames.text}, components, colour: set.colour || null,
                    glow: components.some(c => /glow/i.test(c)), list: set.params || []}};
  } catch (e) {
    throw await takeOut(staged(e, 'text', ctx));
  }
}

async function insertCaption(run, index, frames, name) {
  if (run.info.cep) return insertCaptionCep(run, index, frames, name);
  const {info, attempt, track} = run;
  const ctx = {index, frames: [frames.start, frames.end], first: run.count === run.startCount};
  const where = `V${track.index + 1}`;
  const template = await step(attempt, 'template', () => captionFile(run, frames.text, index), ctx);
  const seen = await startsOn(info, track.index);
  if (!seen) throw staged(needsTrack(), 'track', ctx);
  const before = seen.map(c => ({start: c.start, startTicks: c.startTicks}));   // no handles kept
  const timing = {started: Date.now()};
  let mark = Date.now();
  const lap = key => { timing[key] = Date.now() - mark; mark = Date.now(); };
  const insertOnce = () => step(attempt, 'insert', async () => {
    let result;
    info.project.lockedAccess(() => {
      result = info.editor.insertMogrtFromPath(template, ppro.TickTime.createWithTicks(C.ticks(frames.start, info.tpf)), track.index, 0);
    });
    return insertedItems(result);
  }, ctx);
  let items = await insertOnce();
  lap('insert');
  const kinds = items.map(i => !i ? 'nothing' : typeof i.getComponentChain === 'function' ? 'video clip' : (i.constructor && i.constructor.name) || typeof i);

  /* Every caption: the graphic must show up on its track, on its frame, as the only new clip there. The first one
     also proves nothing else on the timeline moved. Premiere's handle is only used to say what it handed back;
     the graphic itself is always the one found on the timeline. */
  let placed = await findPlaced(info, track.index, frames, name, before, SHOW_WAIT);
  const nothing = p => !p.item && p.why === 'none' && !p.fresh.length && p.clips.length === before.length;
  if (nothing(placed)) {
    /* On the Mac (2.5.5, White) Premiere sometimes handed a graphic back that never reached the track. It's given
       longer, then, with the track exactly as it was, inserted once more. Should the first one turn up after all,
       two would start on this frame and nothing would be touched. */
    placed = await findPlaced(info, track.index, frames, name, before, LATE_WAIT);
    if (nothing(placed)) {
      await pause(1000);
      /* The second try goes through fresh handles for the project, timeline and its editor: on the Mac (2.5.9,
         White caption 53) a second insert through the same ones didn't show either, after 52 that did. */
      const fresh = await freshHandles(info);
      items = await insertOnce();
      placed = await findPlaced(info, track.index, frames, name, before, SHOW_WAIT);
      placed.again = true;
      noteStep(attempt, 'insert', !!placed.item, `caption ${index + 1}: nothing showed in ${(SHOW_WAIT + LATE_WAIT) / 1000} s, `
        + `so it was inserted again${fresh}; ${placed.item ? 'that one showed' : 'that one didn’t show either'}`);
    }
  }
  lap('seen');
  const gained = placed.clips.length - before.length;
  let others = '';
  if (run.before !== undefined && (ctx.first || !placed.item)) others = await snapshot(info, track.index) === run.before ? 'unchanged' : 'changed';
  if (!placed.item || (ctx.first && (gained !== 1 || others === 'changed'))) {
    let now = '';
    try { now = describeTracks(await scanTracks(info)); } catch (x) { now = `unknown (${C.errorInfo(x).message})`; }
    const at = `frame ${frames.start} on ${where}`;
    const fresh = placed.fresh || [];
    const err = staged(problem(placed.why === 'ambiguous'
      ? `More than one graphic starts at ${at}, so the new one can’t be told apart.`
      : placed.why === 'taken' ? `A clip already started at ${at} before this caption went in, so the new graphic can’t be told apart from it.`
      : !placed.item && fresh.length ? `A new clip showed up on ${where}, but not at ${at}, where this caption goes `
        + `(${where} has ${plural(placed.clips.length, 'clip', 'clips')}, it had ${before.length}; `
        + `new: ${fresh.slice(0, 3).map(c => clipFacts(c, info, frames, name, template)).join('; ')}).`
      : !placed.item ? `Premiere handed back ${plural(items.length, 'item', 'items')}, but no new graphic showed up at ${at} `
        + `within ${placed.again ? `${(SHOW_WAIT + LATE_WAIT) / 1000} s, nor after inserting it again` : `${SHOW_WAIT / 1000} s`} (${where} has ${plural(placed.clips.length, 'clip', 'clips')}, it had ${before.length}).`
      : gained !== 1 ? `${where} gained ${gained} clips for one caption, not 1.`
      : 'Adding a caption moved other clips.', 'track'), 'track', ctx);
    err.message += ` Other tracks: ${others || 'not checked'}. Video tracks now: ${now}. Handed back: ${kinds.join(', ') || 'nothing'}.`;
    if (placed.item) {
      try { await removeItem(info, placed.item, track.index, placed.clips.length - 1); err.cleanup = 'the graphic was taken out again'; }
      catch (c) { err.cleanup = `couldn’t take the graphic out: ${C.errorInfo(c).message}`; err.leftover = {frame: frames.start, name: placed.clip.name}; }
    } else if (placed.why === 'ambiguous' || placed.why === 'taken') {
      err.cleanup = `nothing was removed: no graphic at ${at} could be told to be this caption’s`;
      err.leftover = {frame: frames.start};
    } else if (fresh.length) {
      err.cleanup = `nothing was removed: the new clip on ${where} isn’t where this caption goes`;
    } else err.cleanup = `no graphic of this caption is on ${where}, so nothing was removed`;
    throw err;
  }
  if (ctx.first) noteStep(attempt, 'track', true, `${where} gained the graphic (${clipFacts(placed.clip, info, frames, name, template)}); other tracks ${others || 'not checked'}`);
  let clip = placed.clip;
  const given = placed.clip.name;   // Premiere's own name for it, kept so the caption is still known if its name is undone

  /* One change per transaction, so a refusal says which. Premiere 27 sometimes refuses a graphic it hasn't
     finished making ("A nullptr was dereferenced"): then the graphic is found afresh on the timeline, the change
     is checked (it may have gone through anyway) and only tried again if it hasn't, up to TRIES times. */
  const confirmed = async isDone => {
    const until = Date.now() + CONFIRM_WAIT;
    let saw = 'the graphic couldn’t be found again';
    for (;;) {
      const again = await findPlaced(info, track.index, frames, name, before, FIND_WAIT);
      if (again.item) {
        if (isDone(again.clip)) return {ok: true, clip: again.clip};
        saw = `frames ${again.clip.start}–${again.clip.end}, name ${nameKind(again.clip.name, name, template)}`;
      }
      if (Date.now() >= until) return {ok: false, saw};
      await pause(250);
    }
  };
  const apply = async (what, label, isDone, makeAction) => {
    let last = null;
    for (let tryNo = 1; tryNo <= TRIES; tryNo++) {
      if (tryNo > 1) {
        await pause(200 * tryNo);
        const again = await findPlaced(info, track.index, frames, name, before, FIND_WAIT);
        if (!again.item) { last = new Error(`${C.errorInfo(last).message} Then the graphic couldn’t be found again on ${where} (${again.why === 'ambiguous' ? 'more than one fits' : 'it isn’t there'}).`); break; }
        clip = again.clip;
        if (isDone(clip)) { noteStep(attempt, what, true, `caption ${index + 1}: it had gone through on try ${tryNo - 1} after all`); return; }
      }
      /* The change is made and added inside the transaction, inside locked access: Premiere refuses to make one
         anywhere else ("Requires locked access": 2.5.4 made it outside and stopped on every first caption).
         `phase` says how far it got, for the report, without awaiting anything inside the lock. */
      let phase = 'running';
      try {
        let done = false;
        info.project.lockedAccess(() => {
          done = info.project.executeTransaction(action => {
            phase = 'making';
            const change = makeAction(clip.item);
            phase = 'adding';
            action.addAction(change);
            phase = 'running';
          }, label);
        });
        if (!(await Promise.resolve(done))) throw new Error(`Premiere didn’t accept the caption’s ${what}.`);
        /* Premiere's yes isn't the end of it: on the Mac (2.5.6, White caption 22) it said yes to a length that
           never took. So the change is looked for on the timeline, for up to CONFIRM_WAIT, before it counts. */
        const took = await confirmed(isDone);
        if (!took.ok) throw new Error(`Premiere said yes to the ${what} change, but it didn’t take (${took.saw}).`);
        clip = took.clip;
        if (tryNo > 1) noteStep(attempt, what, true, `caption ${index + 1} on try ${tryNo}: ${C.errorInfo(last).message}`);
        return;
      } catch (e) {
        if (/^Premiere said yes to the/.test(e.message || '')) { last = e; continue; }
        const doing = phase === 'making' ? `making the ${what} change` : phase === 'adding' ? `adding the ${what} change` : `Premiere ran the ${what} change`;
        last = e.message && /^Premiere didn’t accept/.test(e.message) ? e : new Error(`${C.errorInfo(e).message} (while ${doing})`);
      }
    }
    throw last;
  };

  try {
    // The words are already in the graphic; the first one's controls go in the report (and show a glow).
    const found = ctx.first || run.testing ? await step(attempt, 'text', () => templateParams(clip.item), ctx)
      : {text: null, list: [], params: [], components: [], glow: false};
    found.text = {param: {displayName: 'Source Text'}, kind: 'baked', value: frames.text};
    lap('text');
    await step(attempt, 'length', () => apply('length', 'Caption length', c => c.end === frames.end,
      item => item.createSetEndAction(ppro.TickTime.createWithTicks(C.ticks(frames.end, info.tpf)))), ctx);
    lap('length');
    await step(attempt, 'name', () => apply('name', 'Caption name', c => c.name === name, item => item.createSetNameAction(name)), ctx);
    await step(attempt, 'readback', async () => {
      const again = await findPlaced(info, track.index, frames, name, before, FIND_WAIT);
      if (!again.item) throw new Error(`The caption couldn’t be found again on ${where} to check it.`);
      if (again.clip.end !== frames.end) throw new Error(`Asked for frames ${frames.start}–${frames.end}, got ${again.clip.start}–${again.clip.end}.`);
      if (again.clip.name !== name) throw new Error('The caption’s name didn’t stick.');
      clip = again.clip;
      notePlaced(run.fileId, track.index, index, clip, given);
      lap('name');
      noteTiming(attempt, index, timing, 'ok');
      if (ctx.first) noteStep(attempt, 'readback', true, 'times and name checked; the words are in the caption’s template copy, not read back from Premiere');
    }, ctx);
    /* The style's effects (a glow, Motion, Opacity), taken from a caption the editor styled. If Premiere won't put
       them on, the caption stays as placed and the end says which ones lack them. */
    if (run.effects === undefined) run.effects = run.preset ? styleEffects(run.preset) : [];
    if (run.effects.length) {
      try {
        const did = await applyLook(info, clip.item, run.effects);
        if (ctx.first) noteStep(attempt, 'look', true, `caption ${index + 1}: ${did}`);
      } catch (e) {
        (run.lookMissed || (run.lookMissed = [])).push(index + 1);
        noteStep(attempt, 'look', false, `caption ${index + 1}: ${C.errorInfo(e).message}`);
      }
    }
    return {item: clip.item, found};
  } catch (e) {
    const err = staged(e, 'text', ctx);
    noteTiming(attempt, index, timing, `FAIL ${err.stage}`);
    let again = {item: null, why: 'none', clips: []};
    try { again = await findPlaced(info, track.index, frames, name, before, FIND_WAIT); } catch (x) { again.why = 'ambiguous'; }
    if (again.item) {
      try { await removeItem(info, again.item, track.index, again.clips.length - 1); err.cleanup = 'the half-made graphic was taken out again'; }
      catch (c) { err.cleanup = `couldn’t take the half-made graphic out: ${C.errorInfo(c).message}`; err.leftover = {frame: frames.start, name: again.clip.name}; }
    } else if (again.why === 'ambiguous' || again.why === 'taken') {
      err.cleanup = `nothing was removed: more than one graphic at frame ${frames.start} on ${where} could be this caption’s`;
      err.leftover = {frame: frames.start};
    } else { err.cleanup = `no graphic of this caption is on ${where} any more, so nothing was removed`; err.dropped = true; }
    // What the error did to the captions already placed: each is checked against the ticks it was checked at.
    try {
      const checks = await checkPlaced(info, run.fileId, track.index);
      const said = placedText(checks, info);
      if (said) err.cleanup += `. After it, ${said}`;
      if (checks.some(c => c.state !== 'ok')) err.changed = true;
      /* Premiere sometimes drops a graphic it just made, with "A nullptr was dereferenced" (the Mac, 2.5.7: White
         caption 47 of 72). When the track is then exactly as it was before this caption, and every caption before
         it is intact, nothing is half-done: the caption can simply be added again (addCaptions does). */
      const now = (await startsOn(info, track.index)) || [];
      err.redo = err.dropped && !err.leftover && !err.changed && now.length === before.length
        && now.every((c, i) => before.some(b => b.startTicks === c.startTicks)) && !now.some(c => c.start === frames.start);
    } catch (x) { err.cleanup += `. The captions before it couldn’t be checked: ${C.errorInfo(x).message}`; }
    throw err;
  }
}

const TRIES = 4;
const LOOK_TRIES = 3;   // times a caption's effect settings are set, while some didn't take
const REDOS = 2;        // times one caption is added again after Premiere dropped it
const RUN_REDOS = 12;   // and in one run, all told

/* How long each caption took, step by step (ms), for the report: the last 40. They show where Premiere slows
   down or stalls, which decides whether pacing helps. */
function noteTiming(attempt, index, t, result) {
  if (!attempt.timings) attempt.timings = [];
  const parts = ['insert', 'seen', 'text', 'length', 'name'].filter(k => t[k] !== undefined).map(k => `${k} ${t[k]}`);
  attempt.timings.push(`c${index + 1} ${parts.join(', ')} = ${Date.now() - t.started} ${result}`);
  if (attempt.timings.length > 40) attempt.timings.shift();
}
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

function failureText(attempt, e) {
  let text = `Stopped at ${e.stage}`;
  if (e.index !== undefined) text += ` on caption ${e.index + 1} of ${attempt.total}`;
  text += `: ${e.message} `;
  text += attempt.committed ? `${plural(attempt.committed, 'caption was', 'captions were')} added and checked. ` : 'Nothing was added. ';
  text += e.leftover ? STAGES.cleanup
    : e.code === 'colour-missing' ? 'Set Text colour to Style default to add the captions in the style’s own colour.'
    : STAGES[e.stage] || '';
  if (e.changed) text += ' Premiere’s error also changed captions added before it (Copy details says which). Click Add '
    + 'again: a caption that only lost its name gets it back, and anything else is named before anything is added.';
  return text.trim();
}

// Premiere's major version (26, 27, …), or 0 when it isn't known.
function premiereMajor() {
  const found = /(\d+)\.\d+/.exec(hostName || '');
  return found ? Number(found[1]) : 0;
}

// Saves an SRT where the editor picks (UXP plugin): returns its path, or '' when the save was cancelled.
async function saveSrt(name, srt) {
  const fs = uxp.storage.localFileSystem;
  const file = await fs.getFileForSaving(name, {types: ['srt']});
  if (!file) return '';
  await file.write(C.utf8Bytes('\uFEFF' + srt).buffer, {format: uxp.storage.formats.binary});
  return String(file.nativePath || file.name || name);
}

async function addCaptions() {
  if (busy || env.kind === 'broken') return;
  const look = currentLook();
  const attempt = newAttempt('add', look);
  busy = 'adding';
  stopRequested = false;
  feedback('Checking…', '');
  render();
  let info = null, id = null, finished = false;
  try {
    if (!picked) throw problem('Choose a caption file first.', 'preflight');
    info = await step(attempt, 'sequence', () => readSequence());
    attempt.seq = info;
    if (keyOf(info) !== shownKey) {   // the timeline changed since the header named it: say so before writing
      seq = info;
      busy = '';
      render();
      feedback(`The timeline is now “${info.name}”. Click Add again to add the captions there.`, 'done');
      finished = true;
      return;
    }
    seq = info;
    const words = C.wordsFor(look);
    const plan = await step(attempt, 'preflight', () => makePlan(info, look, C.buildCaptions(picked.parsed, look), words));
    attempt.total = plan.frames.length;
    rememberLook();
    if (info.demo) {
      feedback(`Preview only: in Premiere this adds ${plural(plan.frames.length, 'caption', 'captions')} on a new video track.`, 'done');
      finished = true;
      return;
    }
    const major = premiereMajor();
    if (look.output === 'graphics' && major && major < 27) {
      throw problem(`The two styles were made in Premiere 27, and Premiere ${major} can’t place them. Update Premiere, or set `
        + `Add as to ${env.kind === 'cep' ? 'Captions track' : 'SRT file to import'} to add the captions here.`, 'preflight');
    }
    attempt.pick = pickedTrack(info, look, words, plan.offset);
    id = idWithTrack(info, look, words, plan.offset, attempt.pick);
    if (look.output === 'srt') {
      const name = C.srtName(id, look);
      const saved = await step(attempt, 'srt', () => saveSrt(name, C.toSrt(plan.frames, info.tpf)));
      if (!saved) {
        feedback('Nothing was saved.', 'done');
      } else {
        attempt.committed = plan.frames.length;
        noteStep(attempt, 'srt', true, plural(plan.frames.length, 'caption', 'captions'));
        feedback(`Saved ${plural(plan.frames.length, 'caption', 'captions')} as “${saved}”. To put them on the timeline: `
          + 'File › Import that SRT, then drag it from the Project panel onto the timeline at the very start (00:00); '
          + 'Premiere makes a captions track from it. '
          + (plan.offset ? 'The playhead start is already in the SRT’s times, so drop it at the start, not at the playhead. ' : '')
          + 'To style them, select the captions track and pick a Track Style in Properties. '
          + 'The CEP panel (Import Styled Captions (CEP).zip, then Window › Extensions › Import Styled Captions) does this in one click.', 'done');
      }
      finished = true;
      return;
    }
    if (look.output === 'captions') {
      const name = C.srtName(id, look);
      const force = !!rebuild && rebuild.id === id;
      let made;
      try {
        made = await step(attempt, 'captions', () => host('captionTrack', {name, srt: C.toSrt(plan.frames, info.tpf), seqId: String(info.guid), force}));
      } catch (e) {
        // The SRT is in the project but no track was made: the next Add makes the track from it, without asking.
        rebuild = e.code === 'caption-track' ? {id, confirm: false} : null;
        throw e;
      }
      if (made.already) {
        rebuild = {id, confirm: true};
        feedback(`The SRT for these captions, “${name}”, is already in the project. Premiere doesn’t let scripts check `
          + 'whether its captions are on this timeline, so nothing was added. To put them on this timeline anyway, click '
          + 'Add again anyway. On a timeline with a Subtitle captions track, Premiere replaces captions at the same '
          + 'times (Edit › Undo brings them back).', 'done');
      } else {
        rebuild = null;
        attempt.committed = plan.frames.length;
        noteStep(attempt, 'captions', true, `${plural(plan.frames.length, 'caption', 'captions')}${made.reused ? ', from the SRT already in the project' : ''}`
          + `${made.format ? `, format ${made.format}` : ''}`);
        feedback(`Added ${plural(plan.frames.length, 'caption', 'captions')} as a captions track, from “${name}” (saved in `
          + `${made.path ? `“${made.path.replace(/[\\/][^\\/]*$/, '')}”` : 'a Styled Captions folder on the Desktop'}). `
          + 'To style them, select the captions track and pick a Track Style in Properties. For a graphic per caption, '
          + 'select the new captions, right-click and choose Upgrade caption to graphic.', 'done');
      }
      finished = true;
      return;
    }
    const tracks = await step(attempt, 'track', () => scanTracks(info));
    attempt.tracks = describeTracks(tracks);
    const known = placedLedger()[id];
    if (!info.cep && known) {
      const fixed = await step(attempt, 'track', () => repairNames(info, id, known.track));
      if (fixed.length) noteStep(attempt, 'track', true, `gave ${fixed.length === 1 ? `caption ${fixed[0]} its name` : `captions ${fixed.join(', ')} their names`} back on V${known.track + 1}; Premiere had undone ${fixed.length === 1 ? 'it' : 'them'}`);
    }
    const earlier = await earlierImport(info, id);
    let pick = trackChoice();
    // A pick kept from an earlier Add whose captions are gone: that track again if it's still free, else Next empty.
    if (pick === null && attempt.pick !== null && earlier.track === null) {
      const t = tracks[attempt.pick];
      if (t && !t.locked && !t.count) pick = attempt.pick;
    }
    let track;
    if (pick !== null && earlier.track === null) {
      const t = tracks[pick];
      if (!t) throw staged(problem(`V${pick + 1} isn’t on this timeline any more. Pick another track.`, 'track'), 'track');
      if (t.locked) throw staged(problem(`V${pick + 1} is locked. Unlock it or pick another track, then click Add again.`, 'track'), 'track');
      if (t.count) throw staged(problem(`V${pick + 1} has clips on it now. Pick an empty track, then click Add again.`, 'track'), 'track');
      track = {index: pick, isNew: false};
    } else if (earlier.track !== null) {
      track = {index: earlier.track, isNew: false, earlier: true};
      if (tracks[earlier.track] && tracks[earlier.track].locked)
        throw staged(problem(`V${earlier.track + 1}, where these captions are, is locked. Unlock it, then click Add again.`, 'track'), 'track');
    } else track = chooseTrack(tracks);
    attempt.track = track;
    if (track.isNew && !info.cep) throw staged(needsTrack(), 'track');
    const todo = C.pending(plan.frames, id, earlier.names);
    attempt.committed = earlier.names.length;
    if (!todo.length) {
      feedback(`These captions are already on V${track.index + 1}. Nothing was added. To add them again, pick an empty track under Track.`, 'done');
      finished = true;
      return;
    }
    if (track.earlier || leftovers().some(l => l.id === id && l.track === track.index)) {
      const cleared = await step(attempt, 'track', () => clearLeftovers(info, track.index, todo.map(i => plan.frames[i].start), id));
      if (cleared) noteStep(attempt, 'track', true, `took out ${plural(cleared, 'half-made graphic', 'half-made graphics')} an earlier try left on V${track.index + 1}`);
    }
    const startCount = await countOn(info, track.index);
    const run = {info, preset: look.preset, fileId: id, attempt, track, startCount: Math.max(0, startCount), count: Math.max(0, startCount),
                 before: await snapshot(info, track.index), colour: C.textColour(look)};
    let added = 0, glow = false;
    for (const index of todo) {
      if (stopRequested) { attempt.stopped = true; break; }
      if (!stopRequested) feedback(`Adding caption ${added + 1} of ${todo.length}…`, '', {stop: true});
      // Saved before each caption, so a report survives Premiere quitting (it did, twice, on the Mac).
      attempt.running = index + 1;
      saveReport(attempt);
      let result;
      for (let redo = 0; ; redo++) {
        try { result = await insertCaption(run, index, plan.frames[index], C.itemName(id, index)); break; }
        catch (e) {
          if (!e.redo || redo >= REDOS || run.redos >= RUN_REDOS || stopRequested) throw e;
          run.redos = (run.redos || 0) + 1;
          noteStep(attempt, 'redo', true, `caption ${index + 1}: ${e.stage} failed (${C.errorInfo(e).message}); `
            + `${e.cleanup || 'nothing to clean up'}; the track was as before, so it was added again`);
          await pause(1000);
        }
      }
      const {found} = result;
      if (run.count === run.startCount) glow = found.glow;
      run.count++;
      added++;
      attempt.committed++;
    }
    attempt.running = 0;
    const where = `on V${track.index + 1}`;
    /* The end: every caption of this import is checked again against what was recorded when it was checked. On
       the Mac a Gold caption's name was gone from the saved project though it had read back fine. A name Premiere
       undid is given back (repairNames' rule); anything else is reported. */
    let finalNote = '';
    if (!info.cep && !attempt.stopped) {
      const fixed = await step(attempt, 'final', () => repairNames(info, id, track.index));
      const checks = await checkPlaced(info, id, track.index);
      const bad = checks.filter(c => c.state !== 'ok');
      noteStep(attempt, 'final', !bad.length, `${fixed.length ? `gave caption${fixed.length === 1 ? '' : 's'} ${fixed.join(', ')} `
        + `${fixed.length === 1 ? 'its name' : 'their names'} back; ` : ''}${bad.length ? placedText(checks, info) : `all ${checks.length} named and in place`}`);
      if (bad.length) finalNote = ` But the check at the end found: ${placedText(checks, info)}. Copy details has it.`;
      else if (fixed.length) finalNote = ` Premiere had undone ${plural(fixed.length, 'caption’s name', 'captions’ names')}; ${fixed.length === 1 ? 'it was' : 'they were'} given back.`;
    }
    if (attempt.stopped) {
      setResume({id, done: attempt.committed, total: attempt.total, track: attempt.pick});
      feedback(`Stopped after adding ${plural(added, 'caption', 'captions')} ${where}. `
        + `Click Add to add the remaining ${attempt.total - attempt.committed}.`, 'done');
    } else {
      setResume(null);
      const style = C.preset(look.preset);
      let message = `Added ${plural(added, 'caption', 'captions')} ${where}.`;
      if (earlier.names.length) message += ` ${attempt.committed} in all, with the ${earlier.names.length} from before.`;
      if (run.lookMissed) message += ` The style’s effects didn’t fully go on caption${run.lookMissed.length === 1 ? '' : 's'} `
        + `${run.lookMissed.slice(0, 8).join(', ')}${run.lookMissed.length > 8 ? '…' : ''}; Copy details says why.`;
      else if (addedEffects(run.effects).length) glow = true;
      if (style.glow && !glow) message += ` For the glow, select the captions on V${track.index + 1} and drag ${GLOW} onto them from the Effects panel.`;
      message += finalNote;
      feedback(message, 'done');
    }
    finished = true;
  } catch (e) {
    const err = staged(e, 'preflight');
    attempt.error = err;
    attempt.running = 0;
    noteStep(attempt, err.stage, false, err.index !== undefined ? `caption ${err.index + 1}` : '');
    if (id && err.leftover && attempt.track) {
      store(LEFTOVER_KEY, leftovers().concat(Object.assign({id, track: attempt.track.index, frame: err.leftover.frame},
        typeof err.leftover.name === 'string' ? {name: err.leftover.name} : {})).slice(-50));
      noteStep(attempt, 'cleanup', false, `noted the graphic at frame ${err.leftover.frame} on V${attempt.track.index + 1}; `
        + (info && info.cep ? 'delete it by hand before adding again' : 'Add takes it out first'));
    }
    setResume(id && attempt.committed ? {id, done: attempt.committed, total: attempt.total, track: attempt.pick} : null);
    feedback(failureText(attempt, err), 'error', {copy: true});
  } finally {
    busy = '';
    if (id && attempt.committed && Number.isInteger(attempt.pick)) store(PICK_KEY, {id, track: attempt.pick});
    // Every failure is reported; a run that reached the timeline is too. A changed-timeline notice isn't.
    if (attempt.error || (finished && id)) saveReport(attempt);
    render();
  }
}

// ---- Captions from the timeline's audio, made by Media Downloader --------------------------------------

/* Transcribe timeline audio: the panel exports the timeline's mixed audio as a WAV into Media Downloader's
   handoff folder (Application Support › Victory Faith Media Downloader › Premiere Handoff › <id>), then writes
   request.json beside it: which part to transcribe (the selected clips' span, else In to Out, else all of it),
   in seconds from the timeline's start. Media Downloader, while it's open, picks the request up, cuts that part,
   transcribes it with its own Whisper and keeps status.json there current: working (stage, percent), done (the
   captions file it saved) or error. The panel follows that file, loads the captions, and offers to place them
   where the audio starts. Nothing reaches the timeline until the editor clicks Add. */
const HANDOFF = ['Victory Faith Media Downloader', 'Premiere Handoff'];
const HANDOFF_WAIT = 90 * 60 * 1000;   // the longest one transcription is followed
const HANDOFF_POLL = 1500;
const PRESET = 'presets/wav-48k.epr';
let transcribing = false;
let handoffWaiting = false;   // following Media Downloader: the Transcribe button stops the wait
let handoffStop = false;

const HANDOFF_GONE = 'The last transcription isn’t there any more (Media Downloader clears them after a week). '
  + 'Click Transcribe timeline audio to send the audio again.';

/* The handoff folder for one transcription: made for a new one, only found for one sent before (make false).
   Files are written under a temporary name and then renamed, so Media Downloader never reads half a request. */
function cepHandoff(id, make) {
  const fs = window.cep.fs, root = cepPath('userData');
  const sep = /^[A-Za-z]:/.test(root) ? '\\' : '/';
  let path = root;
  for (const part of HANDOFF.concat(id)) { path += sep + part; if (make) fs.makedir(path); }
  return {
    file: name => path + sep + name,
    write: async (name, text) => {
      const target = path + sep + name, temp = target + '.part';
      try {
        const written = fs.writeFile(temp, text);
        if (!written.err && !fs.rename(temp, target).err) return;
      } catch (e) { /* Some CEP hosts lack rename. */ }
      try { fs.deleteFile(temp); } catch (e) { /* Cleanup must not prevent the direct write. */ }
      const done = fs.writeFile(target, text);
      if (done && done.err) throw new Error(`The request couldn’t be saved for Media Downloader (error ${done.err}).`);
    },
    read: async name => readFileAt(path + sep + name),
  };
}

async function uxpHandoff(id, make) {
  const lfs = uxp.storage.localFileSystem;
  const home = require('os').homedir();
  let folder = await lfs.getEntryWithUrl('file:' + home + '/Library/Application Support');
  for (const part of HANDOFF.concat(id)) {
    let next = null;
    try { next = await folder.getEntry(part); } catch (e) { next = null; }
    if (!next && !make) throw new Error(HANDOFF_GONE);
    folder = next || await folder.createFolder(part);
  }
  const base = String(folder.nativePath).replace(/[\\/]$/, '');
  return {
    file: name => base + '/' + name,
    write: async (name, text) => {
      try {
        const part = await folder.createFile(name + '.part', {overwrite: true});
        await part.write(text);
        await part.moveTo(folder, {newName: name, overwrite: true});
      } catch (e) {   // Look up only the temporary name, never delete a moved entry.
        try { await (await folder.getEntry(name + '.part')).delete(); } catch (ignored) { /* best effort */ }
        const f = await folder.createFile(name, {overwrite: true});
        await f.write(text);
      }
    },
    read: async name => readFileAt(base + '/' + name),
  };
}

// A text file anywhere on the disk, or null if it isn't there (yet).
async function readFileAt(path) {
  try {
    if (env.kind === 'cep') {
      const got = window.cep.fs.readFile(path);
      return got && !got.err ? got.data : null;
    }
    const entry = await uxp.storage.localFileSystem.getEntryWithUrl('file:' + path);
    return entry ? await entry.read() : null;
  } catch (e) { return null; }
}

// Which part of the timeline to transcribe, in frames: {from: 'selection'|'inout'|'all', start, end, count}.
async function audioRange(info) {
  const frame = ticks => Math.round(Number(ticks) / info.tpf);
  if (info.cep) {
    const d = await host('audioRange');
    return {from: d.from, start: frame(d.start), end: frame(d.end), count: d.count || 0};
  }
  let lo = null, hi = null, count = 0;
  try {
    const selection = await info.sequence.getSelection();
    for (const item of (selection ? await selection.getTrackItems() : []) || []) {
      const a = ticksOf(await item.getStartTime()), b = ticksOf(await item.getEndTime());
      if (lo === null || a < lo) lo = a;
      if (hi === null || b > hi) hi = b;
      count++;
    }
  } catch (e) { lo = null; }
  if (lo !== null && hi > lo) return {from: 'selection', start: frame(lo), end: frame(hi), count};
  try {
    const a = frame(ticksOf(await info.sequence.getInPoint())), b = frame(ticksOf(await info.sequence.getOutPoint()));
    if (b > a && (a > 0 || b < info.endFrame)) return {from: 'inout', start: a, end: b, count: 0};
  } catch (e) { /* no In and Out to read */ }
  return {from: 'all', start: 0, end: info.endFrame, count: 0};
}

async function exportAudio(info, path) {
  if (info.cep) {
    await host('exportAudio', {path, preset: cepPath('extension').replace(/\\/g, '/') + '/' + PRESET});
    return;
  }
  const plugin = await uxp.storage.localFileSystem.getPluginFolder();
  const preset = await plugin.getEntry(PRESET);
  const manager = await ppro.EncoderManager.getManager();
  const done = await manager.exportSequence(info.sequence, ppro.Constants.ExportType.IMMEDIATELY, path, preset.nativePath, true);
  if (done === false) throw new Error('Premiere didn’t export the audio.');
  let written = null;
  try { written = await uxp.storage.localFileSystem.getEntryWithUrl('file:' + path); } catch (e) { written = null; }
  if (!written) throw new Error('Premiere didn’t write the audio file.');
}

function rangeText(range, info) {
  const span = `${C.timecode(range.start, info.tpf, info.zeroFrames)}–${C.timecode(range.end, info.tpf, info.zeroFrames)}`;
  return range.from === 'selection' ? `${plural(range.count, 'selected clip', 'selected clips')}, ${span}`
    : range.from === 'inout' ? `In to Out, ${span}` : `the whole timeline, ${span}`;
}

/* Follows status.json until Media Downloader is done. Stop waiting (the Transcribe button, while it waits) ends
   it, and so does the request going (Media Downloader clears old ones), rather than waiting the full 90 minutes. */
async function followHandoff(box, say, log) {
  const started = Date.now();
  let seen = false, nudged = false, lastState = '', gone = 0;
  handoffWaiting = true;
  handoffStop = false;
  render();
  try {
    while (Date.now() - started < HANDOFF_WAIT) {
      for (const end = Date.now() + HANDOFF_POLL; Date.now() < end && !handoffStop;) await pause(100);
      if (handoffStop) throw Object.assign(new Error('Stopped waiting.'), {code: 'stopped'});
      let status = null;
      try { const raw = await box.read('status.json'); status = raw ? JSON.parse(raw) : null; } catch (e) { status = null; }
      if (!status) {
        // Twice in a row: one failed read isn’t the folder being gone.
        gone = await box.read('request.json') === null ? gone + 1 : 0;
        if (gone > 1) throw new Error(HANDOFF_GONE);
        if (!seen && !nudged && Date.now() - started > 15000) {
          nudged = true;
          say('Still waiting for Media Downloader. Open it; it picks the audio up by itself.');
        }
        continue;
      }
      seen = true;
      gone = 0;
      const state = `${status.state}${status.stage ? `: ${status.stage}` : ''}`;
      if (log && state !== lastState) log.push(`  ${((Date.now() - started) / 1000).toFixed(1)} s  ${state}`);
      lastState = state;
      if (status.state === 'done') return status;
      // A request Media Downloader couldn't read yet: it keeps trying, and starts once the file reads.
      if (status.state === 'error' && status.unreadable === true) { say('Media Downloader is reading the request…'); continue; }
      if (status.state === 'error' || status.state === 'cancelled') throw new Error(status.message || 'Media Downloader stopped.');
      const percent = typeof status.percent === 'number' && isFinite(status.percent) ? ` · ${Math.round(status.percent)}%` : '';
      say(status.state === 'waiting' ? status.message || 'Waiting for Media Downloader to finish another job.'
        : `Media Downloader: ${status.stage || 'transcribing'}${percent}`);
    }
  } finally {
    handoffWaiting = false;
    handoffStop = false;
  }
  throw new Error('Media Downloader didn’t finish within 90 minutes. Check it, then try again.');
}

/* Transcribe timeline audio, or (again) pick up the last audio sent, if the panel was closed or missed its
   answer. Every run writes a report for Troubleshooting › Send to GitHub: the range and where it came from, the
   export, each state Media Downloader reported, and what was read back, with no names, paths or words. */
async function transcribeAudio(again) {
  if (busy || transcribing) return;
  transcribing = true;
  setClass($('audioStatus'), 'error-text', false);
  const say = text => show('audioStatus', text);
  const log = [`Import Styled Captions ${C.PLUGIN_VERSION}${hostName ? ` · ${hostName}` : ''}${env.kind === 'cep' ? ' · CEP panel' : ''}`,
    `When: ${new Date().toISOString()}`, `What: ${again ? 'Load the last transcription' : 'Transcribe timeline audio'}`];
  let stage = 'sequence', info = null;
  render();
  try {
    info = await readSequence();
    log.push(`Timeline: ${C.framesPerSecond(info.tpf).toFixed(3)} fps, starts at frame ${info.zeroFrames || 0}, ${info.endFrame} frames long`);
    const seconds = f => +(f * info.tpf / C.TICKS_PER_SECOND).toFixed(4);
    let box, range;
    if (again) {
      stage = 'reload';
      if (!again.id) throw new Error('There’s no earlier transcription to load.');
      range = {from: again.from, start: again.frame, end: again.frame, count: 0};
      box = env.kind === 'cep' ? cepHandoff(again.id, false) : await uxpHandoff(again.id, false);
      if (await box.read('status.json') === null && await box.read('request.json') === null) throw new Error(HANDOFF_GONE);
      log.push(`Audio sent: ${again.when || 'earlier'}, range from ${again.from}, starting at frame ${again.frame}`
        + `${again.guid !== info.guid ? ' (on another timeline)' : ''}`);
    } else {
      stage = 'range';
      if (env.kind !== 'cep') {
        const os = require('os');
        if (typeof os.platform === 'function' && os.platform() !== 'darwin') throw new Error('Media Downloader runs on a Mac, so this only works there.');
      }
      range = await audioRange(info);
      log.push(`Range: ${range.from === 'selection' ? `${plural(range.count, 'selected clip', 'selected clips')}` : range.from === 'inout' ? 'In to Out' : 'whole timeline'}, `
        + `frames ${range.start}–${range.end} (${seconds(range.start)}–${seconds(range.end)} s from the timeline’s start)`);
      if (!(range.end > range.start)) throw new Error('That part of the timeline is empty. Select the clips to transcribe, or set In and Out.');
      const id = 'pr-' + Date.now().toString(36);
      box = env.kind === 'cep' ? cepHandoff(id, true) : await uxpHandoff(id, true);
      stage = 'export';
      say(`Exporting the audio (${rangeText(range, info)})…`);
      const t0 = Date.now();
      await exportAudio(info, box.file('timeline.wav'));
      log.push(`Export: the whole timeline from its start, as timeline.wav, in ${((Date.now() - t0) / 1000).toFixed(1)} s. `
        + 'Media Downloader cuts the range from it; the panel places the captions at the range’s start (the offset is applied once, there).');
      stage = 'request';
      await box.write('request.json', JSON.stringify({version: 1, id, from: 'premiere', audio: 'timeline.wav',
        start: seconds(range.start), end: seconds(range.end), title: info.name, words: C.wordsFor(currentLook()) || 4,
        created: new Date().toISOString()}, null, 2) + '\n');
      store(HANDOFF_KEY, {id, guid: info.guid, frame: range.start, from: range.from, when: new Date().toISOString()});
      log.push(`Request: ${seconds(range.start)}–${seconds(range.end)} s`);
      say('Sent to Media Downloader. Waiting for it to start (open Media Downloader if it isn’t open)…');
    }
    stage = 'worker';
    log.push('Media Downloader:');
    const status = await followHandoff(box, say, log);
    const extra = Object.keys(status).filter(k => typeof status[k] === 'number').map(k => `${k} ${status[k]}`);
    if (extra.length) log.push(`  done with ${extra.join(', ')}`);
    stage = 'read';
    const path = String(status.captions || '');
    const text = path ? await readFileAt(path) : null;
    log.push(`Captions file: ${path ? path.replace(/^.*\./, '.') : 'none named'}, ${text === null ? 'couldn’t be read' : `${text.length} characters`}`);
    if (text === null) throw new Error('Media Downloader finished, but its captions file couldn’t be read here.');
    stage = 'parse';
    // A file that can't be read leaves the one picked before as it was: it's not placed where this audio is.
    if (!useFile(path.replace(/^.*[\\/]/, ''), text)) throw new Error($('fileError').textContent || 'The captions from Media Downloader couldn’t be read.');
    const caps = picked.parsed.cues || [];
    const words = caps.reduce((n, c) => n + ((c.words && c.words.length) || String(c.text || '').split(/\s+/).filter(Boolean).length), 0);
    log.push(`Read: ${plural(caps.length, 'cue', 'cues')}, ${plural(words, 'word', 'words')}, ${picked.parsed.timing} timing`
      + (caps.length ? `, ${(+caps[0].start).toFixed(3)}–${(+caps[caps.length - 1].end).toFixed(3)} s` : ''));
    picked.anchor = {guid: again ? again.guid : info.guid, frame: range.start, from: range.from};
    syncPlacement();
    $('placement').value = 'audio';
    log.push(`Placement: where the audio is, frame ${range.start}${picked.anchor.guid !== info.guid ? ' (on another timeline)' : ''}`);
    log.push('Result: Done. The captions are loaded; nothing is on the timeline until Add.');
    say(again ? 'The last transcription is loaded. Check the style, then click Add.'
      : `Captions are ready from ${rangeText(range, info)}. Check the style, then click Add.`);
  } catch (e) {
    log.push(`Result: ${e.code === 'stopped' ? 'Stopped waiting' : 'Failed'} at ${stage}. ${C.errorInfo(e).message}`);
    if (e.code === 'stopped') say('Stopped waiting. If Media Downloader still finishes, Load the last transcription picks the captions up.');
    else {
      say(`Couldn’t make captions from the audio: ${C.errorInfo(e).message}`);
      setClass($('audioStatus'), 'error-text', true);
    }
  } finally {
    transcribing = false;
    saveAudioReport(log.join('\n'), info);
    render();
  }
}

function saveAudioReport(text, info) {
  let out = C.scrub(text, info ? [info.name, info.projectName || ''] : []);
  if (out.length > REPORT_LIMIT) out = out.slice(0, REPORT_LIMIT - 20) + '\n… (shortened)';
  try { localStorage.setItem(AUDIO_KEY, out); } catch (e) { /* this session only */ }
}

function storedAudio() {
  try { return localStorage.getItem(AUDIO_KEY) || ''; } catch (e) { return ''; }
}

// ---- Troubleshooting: the last report and test graphics -------------------------------------------

function openTrouble(open) {
  setHidden($('trouble'), !open);
  setHidden($('captionsPage'), open);
  setClass($('troubleToggle'), 'is-active', open);
  setClass($('captionsTab'), 'is-active', !open);
  $('troubleToggle').setAttribute('aria-expanded', open ? 'true' : 'false');
  $('troubleToggle').setAttribute('aria-selected', open ? 'true' : 'false');
  $('captionsTab').setAttribute('aria-selected', open ? 'false' : 'true');
  if (open) $('lastReport').textContent = lastReport || storedReport() || 'No import yet.';
}

async function askTest() {
  if (busy) return;
  await refreshSequence();
  if (!seq || seq.demo) {
    $('checkReport').textContent = seq ? 'Preview only: open this panel in Premiere to insert test graphics.' : 'Open a timeline in Premiere first.';
    return;
  }
  $('testConfirmText').textContent = `This adds two test graphics to “${seq.name}” on a new track at the playhead. `
    + 'Use a spare timeline and delete them afterwards.';
  setHidden($('testConfirm'), false);
}

// The prototype check from issue #3, run only when the editor asks for it.
async function testGraphics() {
  if (busy) return;
  setHidden($('testConfirm'), true);
  const report = [];
  const say = line => { report.push(line); $('checkReport').textContent = report.join('\n'); };
  if (!inPremiere) { say('Open this panel in Premiere to insert test graphics.'); return; }
  busy = 'testing';
  setHidden($('copyTest'), true);
  render();
  let info = null;
  try {
    say(`Insert test graphics, ${new Date().toISOString()}`);
    info = await readSequence();
    say(`${hostName || 'Premiere'}; plugin ${C.PLUGIN_VERSION}`);
    say(env.kind === 'cep'
      ? `Templates: ${C.TEMPLATE_SOURCE}, a copy per caption with its words written in, inserted with ExtendScript importMGT (CEP panel)`
      : `Templates: ${C.TEMPLATE_SOURCE}, a copy per caption with its words written in, inserted with insertMogrtFromPath (UXP plugin)`);
    seq = info;
    const shape = C.designFit(info.width, info.height, 'gold');
    say(`Timeline: ${info.width}×${info.height}${shape.exact ? ' (the templates’ own size ✓)' : shape.sameShape ? ' (4:5 ✓)' : ' (not 4:5 ✗)'}, `
        + `${C.framesPerSecond(info.tpf).toFixed(3)} fps`);
    const tracks = await scanTracks(info);
    say(`Video tracks: ${describeTracks(tracks) || 'none'}`);
    const track = chooseTrack(tracks);
    if (track.isNew && !info.cep) { say(`${needsTrack().message} Add an empty video track (Sequence › Add Tracks…), then try again.`); return; }
    say(`Test track: V${track.index + 1} (${track.isNew ? 'new' : 'empty'})`);
    const fps = Math.round(C.framesPerSecond(info.tpf));
    const startCount = Math.max(0, await countOn(info, track.index));
    const run = {info, attempt: newAttempt('test', null), track, startCount, count: startCount, before: await snapshot(info, track.index), testing: true,
                 colour: C.textColour(currentLook())};
    say(`Text colour: ${run.colour.label} (${run.colour.hex})`);
    let at = info.playheadFrame;
    for (const id of ['gold', 'white']) {
      const style = C.PRESETS[id];
      const frames = {start: at, end: at + 2 * fps, text: style.lockedWords ? 'Testing' : 'Media Tools "test" \\ $1 $&'};
      try {
        run.preset = id;
        run.fileId = 'test-' + id;
        say(`\n${style.label}: prepared template found ✓`);
        const {item, found} = await insertCaption(run, run.count, frames, `Test graphic [${id}]`);
        run.count++;
        const start = Math.round(ticksOf(await item.getStartTime()) / info.tpf), end = Math.round(ticksOf(await item.getEndTime()) / info.tpf);
        say(`Frames: asked ${frames.start}–${frames.end}, got ${start}–${end} ✓`);
        say(`Text control: ${found.text.param.displayName} (${found.text.kind})${found.text.param.displayName === C.TEXT_CONTROL ? ' ✓' : ''}`);
        const value = found.text.value;
        if (found.text.kind === 'text' && typeof value.isUniformStyling === 'function' && value.isUniformStyling())
          say(`Font: ${value.getFontName()} ${value.getFontSize()} (designed: ${style.font} ${style.fontSize})`);
        say(`Components: ${found.components.join(', ')}`);
        if (run.colour.custom) say(`Colour: ${run.colour.label} set through ${found.colour} ✓`);
        if (style.glow) say(`Glow inside the template: ${found.glow ? 'yes ✓' : `no; add ${GLOW} after importing`}`);
        say('Parameters:\n  ' + found.list.join('\n  '));
        if (run.sample) { say(`Text value as the template stores it: ${run.sample}`); run.sample = ''; }
      } catch (e) {
        const err = staged(e, 'insert');
        say(`${style.label}: FAILED at ${err.stage} ✗ ${err.message}${err.code ? ` [${err.code}]` : ''}`);
        say(`Cleanup: ${err.cleanup || 'nothing to take out'}`);
        if (err.params) say('Template controls:\n  ' + err.params.join('\n  '));
      }
      at += 3 * fps;
    }
    say(`\nOther clips moved: ${await snapshot(info, track.index) === run.before ? 'no ✓' : 'YES ✗'}`);
    say('\nNext, by hand: check both look like the designs, drag the glow onto the white one if it has none, edit one '
        + 'caption’s text, save, close and reopen the project, and check they are still editable. Then delete them.');
  } catch (e) {
    say(`Stopped: ${C.errorInfo(e).message}`);
  } finally {
    busy = '';
    saveTestReport(report.join('\n'), info);
    render();
  }
}

// The last test run, kept apart from the last import, with names and paths taken out.
function saveTestReport(text, info) {
  let out = C.scrub(text, info ? [info.name, info.projectName || ''] : []);
  if (out.length > REPORT_LIMIT) out = out.slice(0, REPORT_LIMIT - 20) + '\n… (shortened)';
  try { localStorage.setItem(TEST_KEY, out); } catch (e) { /* kept on screen only */ }
  $('checkReport').textContent = out;
  setHidden($('copyTest'), !out);
}

function storedTest() {
  try { return localStorage.getItem(TEST_KEY) || ''; } catch (e) { return ''; }
}

// ---- Styles of the editor's own ----------------------------------------------------------------------

/* A style comes from a caption on the timeline. The editor styles one caption in Premiere (font, size, colour,
   position, effects such as a glow), saves the project, selects the caption and clicks Save as a new style or
   Update this style.
   - Its text: scripts can't read a graphic's text on the timeline, but the saved project has it. The caption's
     text record and the rest of its Text component (position, scale, ...) are read from there
     (MTMogrt.clipTextLook) and put into a copy of the chosen style's template (MTMogrt.restyleKit).
   - Its effects, and its Motion and Opacity, are read through Premiere and put on each caption Add places
     (applyLook).
   New styles are {id: 'my-…', label, oneWord, font, width, height, kit, effects, added}. Gold and White as updated
   are kept apart ({white: {kit, effects, font, updated}}), so their originals can be put back. Both are in the
   panel's own storage and stay through panel updates. */
const STYLES_KEY = 'mediaTools.styledCaptions.styles';
const STYLE_LOG_KEY = 'mediaTools.styledCaptions.lastStyle';   // what the last try read, or why it stopped, for Send to GitHub
const LOOKS_KEY = 'mediaTools.styledCaptions.looks';
const NAMES_KEY = 'mediaTools.styledCaptions.names';   // Gold's and White's names, if the editor renamed them
let pendingStyle = null;   // a caption's look just read, waiting to be saved: {mode: 'new'|'update', target, kit, effects, ...}
let removeArmed = null;    // the style a first click on Remove (or Put back) asked about
let readingLook = false;
const originalKits = {};   // Gold's and White's own templates, for Put back the original
// Effects every graphic has; the rest are ones the editor added.
const STANDARD = /^(Opacity|Motion|Vector Motion|Time Remapping)$/i;

function myStyles() {
  try {
    const list = JSON.parse(localStorage.getItem(STYLES_KEY) || '[]');
    return Array.isArray(list) ? list.filter(s => s && /^my-[a-z0-9-]+$/.test(s.id) && s.kit && s.kit.files) : [];
  } catch (e) { return []; }
}

function updatedLooks() {
  const looks = stored(LOOKS_KEY, {});
  return looks && typeof looks === 'object' && !Array.isArray(looks) ? looks : {};
}

const isUpdated = id => !!(C.PRESETS[id] && !C.PRESETS[id].custom && updatedLooks()[id]);

/* Styles saved by 2.8.3 had their effects inside the template; Premiere crashed after that on the Mac. Those
   templates are cleaned once (the effects stay in the style's list and go on by the panel, as in 2.8.2). */
function cleanCarriedEffects() {
  let removed = 0;
  const clean = kit => { if (!kit || !kit.files) return kit; const r = M.withoutEffects(kit); removed += r.removed; return r.kit; };
  try {
    const list = myStyles();
    const styles = list.map(s => Object.assign({}, s, {kit: clean(s.kit)}));
    const looks = updatedLooks();
    for (const id of Object.keys(looks)) if (looks[id] && looks[id].kit) looks[id] = Object.assign({}, looks[id], {kit: clean(looks[id].kit)});
    if (removed) { saveStyles(styles); saveLooks(looks); }
  } catch (e) { /* left as it is; Remove or Put back the original still work */ }
  return removed;
}

function loadStyles() {
  const kits = window.MTTemplateKits || (window.MTTemplateKits = {});
  if (M && typeof M.withoutEffects === 'function') cleanCarriedEffects();
  for (const s of myStyles()) {
    try { C.addStyle(s.id, s); kits[s.id + '.mogrt'] = s.kit; } catch (e) { /* a broken entry is left out */ }
  }
  const names = stored(NAMES_KEY, {}) || {};
  for (const id of Object.keys(names)) if (C.PRESETS[id] && !C.PRESETS[id].custom) C.renameStyle(id, names[id]);
  const looks = updatedLooks();
  for (const id of Object.keys(looks)) {
    const style = C.PRESETS[id];
    if (!style || style.custom || !looks[id] || !looks[id].kit || !looks[id].kit.files) continue;
    if (!originalKits[id]) originalKits[id] = kits[style.template];
    kits[style.template] = looks[id].kit;
  }
}

const NO_ROOM = 'There’s no room to keep another style. Remove one you don’t use, then try again.';
function saveStyles(list) {
  try { localStorage.setItem(STYLES_KEY, JSON.stringify(list)); } catch (e) { throw new Error(NO_ROOM); }
}
function saveLooks(looks) {
  try { localStorage.setItem(LOOKS_KEY, JSON.stringify(looks)); } catch (e) { throw new Error(NO_ROOM); }
}

// The effects a style puts on each caption: [{matchName, name, params: [{i, name, v | point | color}]}].
function styleEffects(id) {
  const mine = myStyles().find(s => s.id === id);
  if (mine) return mine.effects || [];
  const look = updatedLooks()[id];
  return (look && look.effects) || [];
}
const addedEffects = effects => (effects || []).filter(e => !STANDARD.test(e.name)).map(e => e.name);

// A control's value as something that can be kept: a number, yes/no, a point or a colour; else null.
const round = n => Math.round(n * 10000) / 10000;
function plainValue(v) {
  if (typeof v === 'number') return {v: round(v)};
  if (typeof v === 'boolean') return {v};
  if (Array.isArray(v) && v.length === 2 && v.every(n => typeof n === 'number')) return {point: v.map(round)};
  if (v && typeof v === 'object') {
    if (typeof v.x === 'number' && typeof v.y === 'number') return {point: [round(v.x), round(v.y)]};
    if (['red', 'green', 'blue'].every(k => typeof v[k] === 'number'))
      return {color: [v.red, v.green, v.blue, typeof v.alpha === 'number' ? v.alpha : 1].map(round)};
  }
  return null;
}
const valueText = p => p.point ? `(${p.point.join(', ')})` : p.color ? `rgba(${p.color.join(', ')})` : String(p.v);
// Effects by name with how many of each: "Tint ×3, Drop Shadow ×16".
function effectCounts(names) {
  const counts = new Map();
  for (const n of names) counts.set(n, (counts.get(n) || 0) + 1);
  return Array.from(counts, ([n, c]) => c > 1 ? `${n} ×${c}` : n).join(', ');
}
const plainKey = p => JSON.stringify(p.point ? {point: p.point} : p.color ? {color: p.color} : {v: p.v});
function liveValue(p) {
  try {
    if (p.point && typeof ppro.PointF === 'function') return new ppro.PointF(p.point[0], p.point[1]);
    if (p.color && typeof ppro.Color === 'function') return new ppro.Color(p.color[0], p.color[1], p.color[2], p.color[3]);
  } catch (e) { /* the plain form below */ }
  if (p.point) return p.point;
  if (p.color) return {red: p.color[0], green: p.color[1], blue: p.color[2], alpha: p.color[3]};
  return p.v;
}

/* A clip's effects as they stand: every component but the text's own (its words stay each caption's), with each
   control that holds a plain value and isn't animated. */
async function clipEffects(item) {
  const chain = await item.getComponentChain();
  const effects = [];
  for (let c = 0; c < chain.getComponentCount(); c++) {
    const comp = chain.getComponentAtIndex(c);
    const matchName = await nameOf(comp, 'getMatchName', 'matchName');
    const name = (await nameOf(comp, 'getDisplayName', 'displayName')) || matchName;
    if (!matchName || /^(AE\.)?ADBE Text$|Capsule/i.test(matchName) || /^(Text|Graphic Parameters)$/i.test(name)) continue;
    const params = [];
    for (let p = 0; p < comp.getParamCount(); p++) {
      const param = comp.getParam(p);
      try {
        if (typeof param.isTimeVarying === 'function' && param.isTimeVarying()) continue;
        const value = plainValue(C.unwrapValue(await param.getStartValue()));
        if (value) params.push(Object.assign({i: p, name: String(param.displayName || '')}, value));
      } catch (e) { /* a control that can't be read is left as the template has it */ }
    }
    effects.push({matchName, name, params});
  }
  return effects;
}

async function componentsOf(item) {
  const chain = await item.getComponentChain();
  const list = [];
  for (let c = 0; c < chain.getComponentCount(); c++) {
    const comp = chain.getComponentAtIndex(c);
    list.push({comp, matchName: await nameOf(comp, 'getMatchName', 'matchName')});
  }
  return {chain, list};
}
// Each wanted effect's component on the clip: the nth of its kind for the nth wanted, or null.
const matchEffects = (want, list) => want.map((w, k) => {
  const nth = want.slice(0, k).filter(x => x.matchName === w.matchName).length;
  return list.filter(c => c.matchName === w.matchName)[nth] || null;
});

async function transact(info, label, fill) {
  let done = false;
  info.project.lockedAccess(() => { done = info.project.executeTransaction(action => fill(action), label); });
  if (!(await Promise.resolve(done))) throw new Error(`Premiere didn’t accept the ${label.toLowerCase()}.`);
}

/* A style's effects on one placed caption: the ones it lacks are added, then every control that differs is set,
   each in one transaction. Returns what was done, for the report. */
async function applyLook(info, item, effects) {
  let {chain, list} = await componentsOf(item);
  let found = matchEffects(effects, list);
  // Effects copied into the style's template (2.8.3) arrive with the caption, exactly; only missing ones are added.
  const came = effects.filter((e, k) => found[k] && !STANDARD.test(e.name)).length;
  const missing = effects.filter((e, k) => !found[k]);
  if (missing.length) {
    if (!ppro.VideoFilterFactory || typeof ppro.VideoFilterFactory.createComponent !== 'function')
      throw new Error('This Premiere doesn’t let plugins add effects.');
    const made = [];
    for (const e of missing) {
      let comp = null;
      try { comp = await ppro.VideoFilterFactory.createComponent(e.matchName); } catch (x) { throw new Error(`Premiere couldn’t make ${e.name}: ${C.errorInfo(x).message}`); }
      if (!comp) throw new Error(`Premiere couldn’t make ${e.name}.`);
      made.push(comp);
    }
    await transact(info, 'Caption effects', action => made.forEach(comp => action.addAction(chain.createAppendComponentAction(comp))));
    ({chain, list} = await componentsOf(item));
    found = matchEffects(effects, list);
    const still = effects.filter((e, k) => !found[k]).map(e => e.name);
    if (still.length) throw new Error(`Premiere said yes, but ${still.join(', ')} isn’t on the caption.`);
  }
  const changes = [];
  for (let k = 0; k < effects.length; k++) {
    for (const p of effects[k].params) {
      const param = found[k].comp.getParam(p.i);
      if (!param) continue;
      let now = null;
      try { now = plainValue(C.unwrapValue(await param.getStartValue())); } catch (e) { /* set it anyway */ }
      if (now && plainKey(now) === plainKey(p)) continue;
      changes.push({param, p, k});
    }
  }
  /* Premiere's yes isn't proof: on the Mac (2.7.1) the effects went on but the editor saw no glow. Each setting is
     read back; any that didn't take are set again, up to LOOK_TRIES times in all (2.8.1: one Drop Shadow's
     Softness on caption 4 of 72 stayed at 10). Any still off are named, with what was wanted and what's there. */
  let todo = changes, off = [], retried = 0;
  for (let tryNo = 1; todo.length && tryNo <= LOOK_TRIES; tryNo++) {
    if (tryNo > 1) { retried += todo.length; await pause(150 * tryNo); }
    await transact(info, 'Caption look', action => todo.forEach(({param, p}) =>
      action.addAction(param.createSetValueAction(param.createKeyframe(liveValue(p)), true))));
    const left = [];
    off = [];
    for (const change of todo) {
      const {param, p, k} = change;
      let now = null;
      try { now = plainValue(C.unwrapValue(await param.getStartValue())); } catch (e) { /* unreadable, said below */ }
      if (now && plainKey(now) === plainKey(p)) continue;
      left.push(change);
      off.push(`${effects[k].name} › ${p.name || `control ${p.i + 1}`}: wanted ${valueText(p)}, got ${now ? valueText(now) : 'nothing readable'}`);
    }
    todo = left;
  }
  if (off.length) throw new Error(`${off.length} of ${plural(changes.length, 'setting', 'settings')} didn’t take: ${off.slice(0, 6).join('; ')}${off.length > 6 ? '; …' : ''}`);
  return `${plural(missing.length, 'effect', 'effects')} added${missing.length ? ` (${missing.map(e => e.name).join(', ')})` : ''}, `
    + `${plural(changes.length, 'setting', 'settings')} set${retried ? ` (${retried} set again)` : ''}`
    + `${came ? `, ${came} came with the template` : ''}`;
}

// The open project as saved, as text: a .prproj is gzipped XML.
async function savedProject(info) {
  let path = '';
  try { path = String(info.project.path || ''); } catch (e) { /* said below */ }
  if (!path) throw new Error('Save the project first (⌘S): the caption’s font, size and colour are read from the saved project.');
  let entry = null;
  try { entry = await uxp.storage.localFileSystem.getEntryWithUrl('file:' + path); } catch (e) { /* said below */ }
  if (!entry) throw new Error('The saved project file couldn’t be opened.');
  const data = await entry.read({format: uxp.storage.formats.binary});
  let bytes = typeof data === 'string' ? M.utf8(data) : data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = M.gunzip(bytes);
  return M.utf8Text(bytes);
}

/* The look of the one caption selected on the timeline, put into a copy of the chosen style's template:
   {kit, font, words, copied, effects, clipName}. */
async function selectedLook(log = []) {
  if (env.kind !== 'premiere') throw new Error('Taking a style from a caption works in the Premiere 27 plugin (the .ccx), not in this panel.');
  const info = await readSequence();
  const selection = await info.sequence.getSelection();
  const items = ((selection ? await selection.getTrackItems() : null) || []).filter(i => i && typeof i.getComponentChain === 'function');
  if (!items.length) throw new Error('Select one caption on the timeline first (click it once), then try again.');
  if (items.length > 1) throw new Error(`${items.length} clips are selected. Select just the caption whose look you want, then try again.`);
  const item = items[0];
  const want = {name: String(await item.getName()), startTicks: ticksOf(await item.getStartTime()), endTicks: ticksOf(await item.getEndTime())};
  log.push(`Selected: a clip at frames ${Math.round(want.startTicks / info.tpf)}-${Math.round(want.endTicks / info.tpf)}`
    + `${/^Caption \d+ \[mt[0-9a-f]+\]$/.test(want.name) ? ', one of the panel’s captions' : ', named by the editor or Premiere'}`);
  const effects = await clipEffects(item);
  log.push(`Effects: ${effects.map(e => `${e.name} (${e.params.length} settings)`).join(', ') || 'none'}`);
  const xml = await savedProject(info);
  log.push(`Saved project: ${Math.round(xml.length / 1024)} KB of XML`);
  const look = M.clipTextLook(xml, want);
  log.push(look.record ? `Text: a ${look.record.raw.length}-byte record and ${Object.keys(look.params).length} text controls`
    : `Text: no text record found, so the style keeps its own font, size and colour. Source Text holds ${look.why}`);
  const fx = look.effectXml || [];
  log.push(fx.length ? `In the saved project (not copied, see 2.8.4): ${fx.map(e => `${e.name} (${e.params} controls`
      + `${e.keyframes ? `, ${e.keyframes} animated` : ''}${e.privateBytes > 1 ? `, ${e.privateBytes} bytes of private data` : ''})`).join(', ')}`
    : 'In the saved project: no added effects');
  const base = C.preset(currentLook().preset);
  const kit = (window.MTTemplateKits || {})[base.template];
  if (!kit) throw new Error(`The plugin is missing the template for ${base.label}.`);
  return Object.assign(M.restyleKit(kit, look), {effects, clipName: want.name});
}

function startRename() {
  if (busy || readingLook) return;
  const id = currentLook().preset, style = C.preset(id);
  setHidden($('styleError'), true);
  setHidden($('styleNote'), true);
  pendingStyle = {mode: 'rename', target: id};
  $('styleFrom').textContent = `A new name for ${style.label}.`;
  setHidden($('styleNameRow'), false);
  setHidden($('styleOneWordRow'), true);
  $('styleName').value = style.label;
  $('styleSave').textContent = 'Rename';
  setHidden($('styleForm'), false);
  try { $('styleName').focus(); } catch (e) { /* focus is a nicety */ }
}

async function styleFromCaption(mode) {
  if (busy || readingLook) return;
  setHidden($('styleError'), true);
  setHidden($('styleForm'), true);
  const target = currentLook().preset, style = C.preset(target);
  readingLook = true;
  render();
  show('styleNote', 'Reading the selected caption…');
  let got;
  const log = [`${new Date().toISOString()} ${mode === 'update' ? `Update ${style.label}` : `New style from ${style.label}`}, panel ${C.PLUGIN_VERSION}`];
  try { got = await selectedLook(log); }
  catch (e) {
    log.push(`Stopped: ${C.errorInfo(e).message}`);
    store(STYLE_LOG_KEY, log.join('\n'));
    setHidden($('styleNote'), true);
    show('styleError', C.errorInfo(e).message);
    return;
  } finally { readingLook = false; render(); }
  for (const e of got.effects.filter(x => !STANDARD.test(x.name)).slice(0, 6))
    log.push(`  ${e.name}: ${e.params.map(p => `${p.name || p.i + 1} ${valueText(p)}`).join(' | ')}`);
  log.push(`Read: font ${got.font || 'unknown'}, ${plural(got.copied, 'text setting', 'text settings')} changed from the style's own, `
    + `${got.effects.map(e => `${e.name} [${e.matchName}] ${e.params.length}`).join(', ') || 'no effects'}`);
  store(STYLE_LOG_KEY, log.join('\n'));
  setHidden($('styleNote'), true);
  pendingStyle = Object.assign(got, {mode, target});
  const effects = addedEffects(got.effects);
  const repeated = effects.length !== new Set(effects).size;
  $('styleFrom').textContent = (got.textKept
    ? `From “${got.clipName}”: ${effects.length ? effectCounts(effects) : 'no added effects'}, and its position. Its font, size `
      + `and colour couldn’t be read from the saved project, so ${style.label} keeps its own.`
    : `From “${got.clipName}”: ${got.font || 'its font'}, with its size, colour and position`
      + `${effects.length ? `, and ${effectCounts(effects)}` : ', no added effects'}.`)
    + (mode === 'update' ? ` It replaces ${style.label}’s look.` : '')
    + (effects.length > 8 && repeated ? ` That’s ${effects.length} effects on every caption. If the glow went on this caption more than once`
      + ' (a caption placed with this style already has it), take the extra copies off, save, and try again: that many slows Premiere down.' : '');
  setHidden($('styleNameRow'), mode === 'update');
  setHidden($('styleOneWordRow'), mode === 'update');
  $('styleSave').textContent = mode === 'update' ? `Update ${style.label}` : 'Save this style';
  if (mode === 'new') {
    $('styleName').value = '';
    $('styleOneWord').checked = !!style.lockedWords;
  }
  setHidden($('styleForm'), false);
  try { (mode === 'new' ? $('styleName') : $('styleSave')).focus(); } catch (e) { /* focus is a nicety */ }
}

function saveStyle() {
  if (!pendingStyle || busy) return;
  const p = pendingStyle, kits = window.MTTemplateKits || (window.MTTemplateKits = {});
  const when = new Date().toISOString();
  if (p.mode === 'rename') {
    const label = String($('styleName').value || '').replace(/\s+/g, ' ').trim();
    const style = C.PRESETS[p.target];
    if (!label) { show('styleError', 'Give the style a name.'); return; }
    if (!style) { show('styleError', 'That style isn’t there any more.'); return; }
    if (Object.keys(C.PRESETS).some(id => id !== p.target && C.PRESETS[id].label.toLowerCase() === label.toLowerCase())) {
      show('styleError', `There’s already a style called “${label}”. Pick another name.`); return;
    }
    const was = style.label;
    try {
      if (style.custom) saveStyles(myStyles().map(s => s.id === p.target ? Object.assign({}, s, {label}) : s));
      else { const names = stored(NAMES_KEY, {}) || {}; names[p.target] = label; store(NAMES_KEY, names); }
    } catch (e) { show('styleError', e.message); return; }
    C.renameStyle(p.target, label);
    pendingStyle = null;
    setHidden($('styleForm'), true);
    setHidden($('styleError'), true);
    buildMenus(currentLook());
    render();
    show('styleNote', `Renamed “${was}” to “${C.PRESETS[p.target].label}”.`);
    return;
  }
  const effects = addedEffects(p.effects);
  const withEffects = effects.length ? ` with ${effects.join(', ')}` : '';
  if (p.mode === 'update') {
    const style = C.PRESETS[p.target];
    if (!style) { show('styleError', 'That style isn’t there any more.'); return; }
    try {
      if (style.custom) {
        const list = myStyles().map(s => s.id === p.target ? Object.assign({}, s, {kit: p.kit, effects: p.effects, font: p.font || s.font, updated: when}) : s);
        saveStyles(list);
        C.addStyle(p.target, list.find(s => s.id === p.target));
      } else {
        const looks = updatedLooks();
        looks[p.target] = {kit: p.kit, effects: p.effects, font: p.font, updated: when};
        saveLooks(looks);
        if (!originalKits[p.target]) originalKits[p.target] = kits[style.template];
      }
    } catch (e) { show('styleError', e.message); return; }
    kits[style.template] = p.kit;
    pendingStyle = null;
    setHidden($('styleForm'), true);
    setHidden($('styleError'), true);
    rebuild = null; render();
    show('styleNote', `Updated “${style.label}”${withEffects}. Add places captions with this look now.`
      + (style.custom ? '' : ' Put back the original undoes it.'));
    return;
  }
  const label = String($('styleName').value || '').replace(/\s+/g, ' ').trim();
  if (!label) { show('styleError', 'Give the style a name.'); return; }
  const taken = Object.keys(C.PRESETS).map(id => C.PRESETS[id].label);
  if (taken.some(t => t.toLowerCase() === label.toLowerCase())) { show('styleError', `There’s already a style called “${label}”. Pick another name.`); return; }
  const design = designOf({preset: p.target});
  const style = {id: 'my-' + Date.now().toString(36), label, oneWord: $('styleOneWord').checked, font: p.font,
                 width: design.width, height: design.height, kit: p.kit, effects: p.effects, added: when};
  try { saveStyles(myStyles().concat(style)); } catch (e) { show('styleError', e.message); return; }
  C.addStyle(style.id, style);
  kits[style.id + '.mogrt'] = p.kit;
  pendingStyle = null;
  setHidden($('styleForm'), true);
  setHidden($('styleError'), true);
  buildMenus(Object.assign(currentLook(), {preset: style.id}));
  rebuild = null; rememberLook(); render();
  show('styleNote', `Saved “${label}”${withEffects}. It’s chosen now; Add places your captions in it.`);
}

// Remove a style of the editor's own, or put Gold's or White's original look back. Asks first.
function removeStyle() {
  const id = $('preset').value, style = C.PRESETS[id];
  if (busy || !style || !(style.custom || isUpdated(id))) return;
  if (removeArmed !== id) {
    removeArmed = id;
    $('removeStyle').textContent = style.custom ? `Click again to remove “${style.label}”` : `Click again to put back the original ${style.label}`;
    return;
  }
  removeArmed = null;
  if (!style.custom) {
    const looks = updatedLooks();
    delete looks[id];
    try { saveLooks(looks); } catch (e) { show('styleError', e.message); return; }
    if (originalKits[id]) window.MTTemplateKits[style.template] = originalKits[id];
    rebuild = null; render();
    show('styleNote', `${style.label} is back to its original look. Captions already on your timelines stay as they are.`);
    return;
  }
  try { saveStyles(myStyles().filter(s => s.id !== id)); } catch (e) { show('styleError', e.message); return; }
  C.removeStyle(id);
  if (window.MTTemplateKits) delete window.MTTemplateKits[id + '.mogrt'];
  buildMenus(Object.assign(currentLook(), {preset: C.DEFAULTS.preset}));
  rebuild = null; rememberLook(); render();
  show('styleNote', `Removed “${style.label}”. Captions already on your timelines stay as they are.`);
}

// ---- Updates ---------------------------------------------------------------------------------------

/* The latest version is the plugin manifest on the repository's main branch; its package is in the
   release folder. An update is downloaded to the plugin's temporary folder and opened, which hands it
   to Creative Cloud's installer; if that can't happen, the download link opens in the browser. */
const REPO = 'https://raw.githubusercontent.com/media954/church-media-tools/main/Premiere%20Importer/';
const UPDATE = {
  manifest: REPO + 'plugin/manifest.json',
  ccx: v => `${REPO}release/Import%20Styled%20Captions%20${v}.ccx`,
  cepName: v => `Import Styled Captions ${v} (CEP).zip`,
  cep: v => `${REPO}release/Import%20Styled%20Captions%20${v}%20(CEP).zip`,
};
let latest = null;          // a newer version, once one is found
let updating = false;
/* Each update check and install, step by step, for Send to GitHub: on the Mac the check "didn't work" (2.5.8)
   and nothing said how. Kept to the last 30 lines. */
const UPDATE_LOG_KEY = 'mediaTools.styledCaptions.updateLog';
function noteUpdate(line) {
  try {
    const lines = (localStorage.getItem(UPDATE_LOG_KEY) || '').split('\n').filter(Boolean);
    lines.push(`${new Date().toISOString().slice(11, 19)} ${line}`);
    localStorage.setItem(UPDATE_LOG_KEY, lines.slice(-30).join('\n'));
  } catch (e) { /* not kept; the note on screen still says it */ }
}
function storedUpdateLog() {
  try { return localStorage.getItem(UPDATE_LOG_KEY) || ''; } catch (e) { return ''; }
}
const errorLine = e => `${(e && e.name) || 'Error'}: ${C.errorInfo(e).message}`;
/* The manifest, read as text so a reply that isn't JSON can be shown. If fetch refuses its options, it is
   asked once more without them. */
async function fetchLatest() {
  const url = `${UPDATE.manifest}?t=${Date.now()}`;
  let response;
  try { response = await fetch(url, {cache: 'no-store'}); }
  catch (e) {
    noteUpdate(`fetch failed (${errorLine(e)}); trying again without options`);
    response = await fetch(url);
  }
  noteUpdate(`GitHub answered ${response.status}${response.ok ? '' : ' (not ok)'}`);
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  const text = typeof response.text === 'function' ? await response.text() : JSON.stringify(await response.json());
  let version;
  try { version = String(JSON.parse(text).version || ''); }
  catch (e) { throw new Error(`GitHub’s reply wasn’t the manifest: ${text.slice(0, 80)}`); }
  noteUpdate(`latest is ${version || '(none)'}; this panel is ${C.PLUGIN_VERSION}`);
  return version;
}

function showVersion() {
  $('version').textContent = `v${C.PLUGIN_VERSION}`;
  setHidden($('version'), !!latest);
  setHidden($('update'), !latest);
  if (latest && !updating) $('update').textContent = `Update to ${latest}`;
}

async function checkUpdate(manual) {
  if (typeof fetch !== 'function') { if (manual) show('updateNote', 'Checking for updates isn’t available here.'); return; }
  if (manual) { $('checkUpdate').disabled = true; show('updateNote', 'Checking for updates…'); }
  noteUpdate(`check (${manual ? 'Check for updates' : 'on opening'}), ${env.kind || 'uxp'}, panel ${C.PLUGIN_VERSION}`);
  try {
    const version = await fetchLatest();
    latest = C.newerVersion(version, C.PLUGIN_VERSION) ? version : null;
    noteUpdate(latest ? `update offered: ${latest}` : 'no update offered');
    showVersion();
    if (manual) show('updateNote', latest ? `Version ${latest} is available.` : `You have the latest version (${C.PLUGIN_VERSION}).`);
  } catch (e) {
    noteUpdate(`check failed: ${errorLine(e)}`);
    if (manual) show('updateNote', `Couldn’t check for updates: ${C.errorInfo(e).message}`);
  } finally {
    $('checkUpdate').disabled = false;
  }
}

async function installUpdate() {
  if (!latest || updating) return;
  const url = UPDATE.ccx(latest);
  noteUpdate(`Update to ${latest} pressed (${env.kind || 'uxp'})`);
  if (env.kind === 'cep') {
    // The CEP panel updates from its own zip, installed by the same script as before.
    const zip = UPDATE.cep(latest);
    try { window.cep.util.openURLInDefaultBrowser(zip); } catch (e) { /* the note still names the file */ }
    show('updateNote', `Version ${latest} opened in your browser as “${UPDATE.cepName(latest)}”. Unzip it, run its install script, then restart Premiere.`);
    return;
  }
  updating = true;
  $('update').disabled = true;
  $('update').textContent = 'Downloading…';
  show('updateNote', '');
  try {
    const response = await fetch(url, {cache: 'no-store'});
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    const bytes = await response.arrayBuffer();
    noteUpdate(`downloaded ${bytes.byteLength} bytes (GitHub answered ${response.status})`);
    const head = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
    if (bytes.byteLength < 1000 || head[0] !== 0x50 || head[1] !== 0x4b) throw new Error('the download wasn’t a plugin package');
    const fs = uxp.storage.localFileSystem;
    const folder = await fs.getTemporaryFolder();
    const file = await folder.createFile(`Import Styled Captions ${latest}.ccx`, {overwrite: true});
    await file.write(bytes, {format: uxp.storage.formats.binary});
    noteUpdate(`saved ${bytes.byteLength} bytes to the temporary folder; opening it`);
    const failed = await uxp.shell.openPath(file.nativePath, 'Installs the Import Styled Captions update.');
    noteUpdate(`openPath answered ${failed ? JSON.stringify(failed) : 'nothing (accepted)'}`);
    if (failed) throw new Error(failed);
    show('updateNote', `Creative Cloud is installing ${latest}. When it’s done, close and reopen this panel (or restart Premiere).`);
    $('update').textContent = 'Installing…';
  } catch (e) {
    noteUpdate(`install failed: ${errorLine(e)}`);
    let opened = false;
    try { opened = !(await uxp.shell.openExternal(url, 'Downloads the Import Styled Captions update.')); } catch (x) { opened = false; noteUpdate(`openExternal failed: ${errorLine(x)}`); }
    noteUpdate(opened ? 'opened the download in the browser' : 'couldn’t open the browser either');
    show('updateNote', opened
      ? `The update couldn’t install from here (${C.errorInfo(e).message}), so its download opened in your browser. Double-click the downloaded file to install it.`
      : `The update couldn’t be downloaded (${C.errorInfo(e).message}). Get “Import Styled Captions ${latest}.ccx” from the project’s release folder.`);
    $('update').disabled = false;
    updating = false;
    showVersion();
  }
}

// ---- Start -----------------------------------------------------------------------------------------

function on(id, event, handler) {
  $(id).addEventListener(event, () => {
    Promise.resolve().then(handler).catch(e => feedback(C.errorInfo(e).message, 'error'));
  });
}

function start() {
  resume = stored(RESUME_KEY, null);
  // 1. The buttons first, so nothing that fails later can leave them dead.
  on('choose', 'click', chooseFile);
  on('change', 'click', chooseFile);
  on('import', 'click', addCaptions);
  on('stop', 'click', () => { if (busy !== 'adding') return; stopRequested = true; feedback('Stopping after this caption…', '', {}); });
  on('copy', 'click', () => copyDetails($('copy')));
  on('copyLast', 'click', () => copyDetails($('copyLast')));
  on('copyTest', 'click', () => copyDetails($('copyTest'), storedTest() || $('checkReport').textContent));
  on('troubleToggle', 'click', () => openTrouble(true));
  on('captionsTab', 'click', () => openTrouble(false));
  on('sendLogs', 'click', sendLogs);
  on('fromAudio', 'click', () => { if (handoffWaiting) { handoffStop = true; render(); } else transcribeAudio(); });
  on('reloadAudio', 'click', () => transcribeAudio(stored(HANDOFF_KEY, null)));
  on('testInsert', 'click', askTest);
  on('testGo', 'click', testGraphics);
  on('testCancel', 'click', () => setHidden($('testConfirm'), true));
  const changed = () => { rebuild = null; rememberLook(); render(); };
  on('preset', 'change', () => { removeArmed = null; pendingStyle = null; setHidden($('styleForm'), true); changed(); });
  on('addStyle', 'click', () => styleFromCaption('new'));
  on('updateStyle', 'click', () => styleFromCaption('update'));
  on('renameStyle', 'click', startRename);
  on('track', 'change', () => { rebuild = null; render(); });
  on('styleSave', 'click', saveStyle);
  on('styleCancel', 'click', () => { pendingStyle = null; setHidden($('styleForm'), true); });
  on('removeStyle', 'click', removeStyle);
  on('colour', 'change', changed);
  on('maxWords', 'change', () => { chosenWords = Number($('maxWords').value) || chosenWords; changed(); });
  on('split', 'change', changed);
  on('placement', 'change', changed);
  on('output', 'change', changed);
  on('update', 'click', installUpdate);
  on('checkUpdate', 'click', () => checkUpdate(true));
  showVersion();
  // 2. The menus and saved choices.
  loadStyles();
  try { buildMenus(savedLook()); } catch (e) { show('startup', `The style menus couldn’t be set up: ${e.message}`); }
  lastReport = storedReport();
  const test = storedTest();
  if (test) { $('checkReport').textContent = test; setHidden($('copyTest'), false); }
  if (env.kind === 'broken') {
    show('startup', `This panel couldn’t reach Premiere (${C.errorInfo(env.error).message}). Close and reopen it; if this stays, reinstall the plugin.`);
  }
  // 3. What's on screen, then the sequence, kept current while the panel is open.
  try { render(); } catch (e) { show('startup', `The panel couldn’t show everything: ${e.message}`); }
  if (env.kind === 'cep') loadHost().then(() => refreshSequence());
  else refreshSequence();
  if (inPremiere) {
    try {
      if (uxp && uxp.entrypoints && typeof uxp.entrypoints.setup === 'function')
        uxp.entrypoints.setup({panels: {importStyledCaptions: {show() { refreshSequence(); }}}});
    } catch (e) { /* the show hook is a nicety; the timer below still follows the timeline */ }
    window.addEventListener('focus', () => refreshSequence());
    document.addEventListener('visibilitychange', () => refreshSequence());
    const poll = () => { refreshSequence().then(() => setTimeout(poll, POLL_MS), () => setTimeout(poll, POLL_MS)); };
    setTimeout(poll, POLL_MS);
    setTimeout(() => checkUpdate(false), 1500);   // quietly, once the panel has settled
  }
}

// ---- Premiere's theme: Darkest, Dark or Light, followed live -------------------------------------
// UXP: document.theme (Premiere 25.6+). CEP: the host's panel colour, and its ThemeColorChanged event.
// Premiere doesn't give UXP plugins its colours (no --uxp-host-* variables yet), so panel.css holds a set per
// theme under body.theme-*. A demo page can pick one with ?theme=light|dark|darkest.

function themeName(value) {
  const v = String(value || '').toLowerCase();
  return v.includes('light') ? 'light' : v.includes('darkest') ? 'darkest' : v.includes('dark') ? 'dark' : '';
}
function cepTheme() {
  const skin = JSON.parse(window.__adobe_cep__.getHostEnvironment()).appSkinInfo;
  const c = skin.panelBackgroundColor.color;
  const grey = (c.red + c.green + c.blue) / 3;
  return grey > 160 ? 'light' : grey > 40 ? 'dark' : 'darkest';
}
function applyTheme(value) {
  const name = themeName(value);
  if (!name || !document.body) return;
  const rest = document.body.className.split(' ').filter(c => c && !/^theme-/.test(c));
  rest.push('theme-' + name);
  document.body.className = rest.join(' ');
}
function followTheme() {
  try {
    const asked = /[?&]theme=(\w+)/.exec(typeof location !== 'undefined' && location.search || '');
    if (asked) return applyTheme(asked[1]);
    if (env.kind === 'cep') {
      applyTheme(cepTheme());
      window.__adobe_cep__.addEventListener('com.adobe.csxs.events.ThemeColorChanged', () => {
        try { applyTheme(cepTheme()); } catch (e) { /* keep the last theme */ }
      });
      return;
    }
    const theme = document.theme;
    if (theme && typeof theme.getCurrent === 'function') {
      applyTheme(theme.getCurrent());
      if (theme.onUpdated && typeof theme.onUpdated.addListener === 'function') theme.onUpdated.addListener(applyTheme);
    }
  } catch (e) { /* the look is a nicety: stay on the default (Darkest) */ }
}

// Once, when the panel's elements exist (the script is at the end of the page, so usually at once).
let started = false;
function startOnce() {
  if (started) return;
  started = true;
  followTheme();
  try { start(); } catch (e) { show('startup', `The panel didn’t start: ${e.message}`); }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startOnce);
else startOnce();
