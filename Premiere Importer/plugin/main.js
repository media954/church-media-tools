/* Import Styled Captions: the panel, and everything it asks Premiere to do. The timing and grouping
   rules, and the two styles, are in captions-core.js (window.MTCaptions), which is tested without Premiere.

   Each style is a Motion Graphics template the editor designed and exported from Premiere. The plugin
   places one copy per caption and writes the words into its TextLayer control; the font, colour, box
   and position stay as the template has them.

   Premiere's plugin engine (UXP) isn't a browser: it has no Option constructor, no replaceChildren, no
   :checked selector and no hidden attribute, so this file uses only plain element creation, text and
   style. The buttons are wired first, so a later failure can't leave them dead, and every failure shows
   in the status line under the title.

   Opened in a browser with ?demo, the panel runs on a pretend 1080×1350, 29.97 fps sequence so its
   controls and preview can be checked; nothing is inserted. Without ?demo it never pretends. */
'use strict';

const C = window.MTCaptions;
const $ = id => document.getElementById(id);
const LOOK_KEY = 'mediaTools.styledCaptions.look';
const GLOW = 'MotionPulse - Text Glow (10%)';

const env = (() => {
  const search = typeof location !== 'undefined' && location && typeof location.search === 'string' ? location.search : '';
  if (/[?&]demo(?:[=&]|$)/.test(search)) return {kind: 'demo'};
  try {
    if (typeof require !== 'function') throw new Error('open it from Premiere’s Window › UXP Plugins menu');
    return {kind: 'premiere', ppro: require('premierepro'), uxp: require('uxp')};
  } catch (e) {
    return {kind: 'broken', error: e};
  }
})();
const ppro = env.ppro;
const uxp = env.uxp;

let picked = null;          // {name, text, parsed}: the file, read and checked
let sequenceInfo = null;
let sequenceError = '';
let busy = '';              // '' or what is running: one thing at a time
let chosenWords = C.DEFAULTS.maxWords;   // the editor's own setting, kept while a style locks the count

// ---- Small DOM helpers that work in UXP and in browsers ------------------------------------------

function setHidden(el, hidden) {
  const rest = el.className.split(' ').filter(c => c && c !== 'is-hidden');
  if (hidden) rest.push('is-hidden');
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
function radios(name) { return Array.from(document.querySelectorAll(`input[name="${name}"]`)); }
function radioValue(name) {
  const on = radios(name).find(r => r.checked);
  return on ? on.value : radios(name)[0].value;
}
function setRadio(name, value) { for (const r of radios(name)) r.checked = r.value === value; }

function setStatus(text, kind) {
  $('status').textContent = text;
  $('status').className = 'status' + (kind ? ' ' + kind : '');
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// ---- Look: remembered between sessions -----------------------------------------------------------

function savedLook() {
  let stored = {};
  try { stored = JSON.parse(localStorage.getItem(LOOK_KEY) || '{}') || {}; } catch (e) { stored = {}; }
  const look = Object.assign({}, C.DEFAULTS, stored);
  if (!C.PRESETS[look.preset]) look.preset = C.DEFAULTS.preset;
  if (!(Number.isInteger(look.maxWords) && look.maxWords >= 1 && look.maxWords <= C.MAX_WORDS)) look.maxWords = C.DEFAULTS.maxWords;
  if (look.cueMode !== 'split') look.cueMode = 'keep';
  if (look.placement !== 'playhead') look.placement = 'start';
  return look;
}

function currentLook() {
  return {preset: $('preset').value || C.DEFAULTS.preset, maxWords: chosenWords,
          cueMode: radioValue('cueMode'), placement: radioValue('placement')};
}

function rememberLook() {
  try { localStorage.setItem(LOOK_KEY, JSON.stringify(currentLook())); } catch (e) { /* not remembered; nothing else depends on it */ }
}

function buildMenus(look) {
  clear($('preset'));
  clear($('maxWords'));
  for (const id of Object.keys(C.PRESETS)) addOption($('preset'), id, C.PRESETS[id].label);
  for (let n = 1; n <= C.MAX_WORDS; n++) addOption($('maxWords'), String(n), n === 1 ? '1 (one word at a time)' : String(n));
  setSelect($('preset'), look.preset);
  chosenWords = look.maxWords;
  setRadio('cueMode', look.cueMode);
  setRadio('placement', look.placement);
  showWords();
}

// A style that locks the count shows it and can't be changed; switching back restores the editor's choice.
function showWords() {
  const style = C.preset($('preset').value || C.DEFAULTS.preset);
  setSelect($('maxWords'), String(style.lockedWords || chosenWords));
  $('maxWords').disabled = !!style.lockedWords;
  $('presetHint').textContent = style.lockedWords
    ? `${style.font}, white, no box. One word per caption while this style is chosen.${style.glow ? ` If the template doesn’t bring its glow, the panel says how to add ${GLOW} after importing.` : ''}`
    : `${style.font}, gold on a black box.`;
}

// ---- The sequence ----------------------------------------------------------------------------------

const ticksOf = time => Number(time.ticks !== undefined ? time.ticks : time.ticksNumber);

async function readSequence() {
  if (env.kind === 'demo') {
    return {demo: true, name: 'Demo sequence', tpf: 8475667200, zeroFrames: 0, playheadFrame: 300, endFrame: 1800,
            width: 1080, height: 1350, trackCount: 2};
  }
  if (env.kind !== 'premiere') throw new Error('This panel only works inside Premiere.');
  const project = await ppro.Project.getActiveProject();
  if (!project) throw new Error('Open a project in Premiere, open the sequence for the captions, then click Update from sequence.');
  const sequence = await project.getActiveSequence();
  if (!sequence) throw new Error('Open the sequence for the captions in the Timeline, then click Update from sequence.');
  const tpf = Number(await sequence.getTimebase());
  const frame = async time => Math.round(ticksOf(await time) / tpf);
  const size = await sequence.getFrameSize();
  return {project, sequence, editor: ppro.SequenceEditor.getEditor(sequence), name: sequence.name, tpf,
          zeroFrames: await frame(sequence.getZeroPoint()), playheadFrame: await frame(sequence.getPlayerPosition()),
          endFrame: await frame(sequence.getEndTime()), width: size.width, height: size.height,
          trackCount: await sequence.getVideoTrackCount()};
}

async function updateSequence(announce) {
  try {
    sequenceInfo = await readSequence();
    sequenceError = '';
    if (announce) setStatus(`Found the sequence “${sequenceInfo.name}”.`, 'done');
  } catch (e) {
    sequenceInfo = null;
    sequenceError = e.message;
    if (announce) setStatus(e.message, 'error');
  }
  render();
}

// ---- What the panel shows ------------------------------------------------------------------------

// The captions from the file alone (no sequence needed), or an error message.
function captionsFromFile(look) {
  try { return {captions: C.buildCaptions(picked.parsed, look)}; }
  catch (e) { return {error: e.message}; }
}

function timingText(parsed, look, captions, words) {
  if (parsed.timing === 'word') return `Word timings (accurate). Regrouped to at most ${plural(words, 'word', 'words')} per caption.`;
  const estimated = captions.filter(c => c.estimated).length;
  if (look.cueMode !== 'split') return 'Whole-caption timing (no word times), kept as the file has it.';
  return estimated
    ? `Whole-caption timing (no word times). Long captions are split; ${plural(estimated, 'caption has', 'captions have')} estimated times.`
    : `Whole-caption timing (no word times). No caption has more than ${plural(words, 'word', 'words')}, so none needed splitting.`;
}

// Everything needed to add captions, checked in full, or the reason it can't be done yet.
function makePlan(info, look, captions, words) {
  const offset = look.placement === 'playhead' ? info.playheadFrame : 0;
  const frames = C.toFrames(captions, info.tpf, offset);
  C.validate(frames);
  return {look, words, frames, offset, fit: C.fit(frames, info.endFrame),
          over: picked.parsed.timing === 'cue' && look.cueMode === 'keep' ? C.overLimit(captions, words) : 0};
}

function render() {
  const look = currentLook();
  const words = C.wordsFor(look);
  let plan = null, reason = '', captions = null;

  setHidden($('fileInfo'), !picked);
  setHidden($('cueChoice'), !picked || picked.parsed.timing !== 'cue');
  if (picked) {
    const built = captionsFromFile(look);
    captions = built.captions;
    $('fileName').textContent = `${picked.name} (${picked.parsed.label})`;
    $('timing').textContent = captions ? timingText(picked.parsed, look, captions, words) : built.error;
    $('firstCaption').textContent = captions && captions.length ? `“${captions[0].text}”` : '';
    if (!captions) reason = built.error;
  } else reason = 'Choose a captions file first.';

  if (sequenceInfo) {
    const info = sequenceInfo;
    $('sequenceText').textContent = `Sequence: “${info.name}”, ${info.width}×${info.height}, ${C.framesPerSecond(info.tpf).toFixed(2)} fps.`;
    if (captions) {
      try { plan = makePlan(info, look, captions, words); } catch (e) { reason = e.message; }
    }
  } else {
    $('sequenceText').textContent = sequenceError || 'No sequence yet. Open one, then click Update from sequence.';
    if (!reason) reason = 'Open the sequence for the captions, then click Update from sequence.';
  }

  if (picked) {
    $('placementText').textContent = plan
      ? `${plural(plan.frames.length, 'caption', 'captions')} in ${C.preset(look.preset).label} from `
        + `${C.timecode(plan.frames[0].start, sequenceInfo.tpf, sequenceInfo.zeroFrames)} (file time 0 at `
        + `${look.placement === 'playhead' ? 'the playhead' : 'the sequence start'}, ${C.timecode(plan.offset, sequenceInfo.tpf, sequenceInfo.zeroFrames)}) `
        + `on a new video track in “${sequenceInfo.name}”.`
      : `${look.placement === 'playhead' ? 'At the playhead' : 'At the sequence start'}, once a sequence is found.`;
  }
  showWarnings(plan, look, words);
  preview(captions, look);
  if (busy) reason = busy === 'adding' ? 'Adding captions…' : 'Checking the templates…';
  $('import').disabled = !plan || !!busy;
  $('check').disabled = !!busy;
  $('importReason').textContent = plan && !busy ? '' : reason;
  return plan;
}

function showWarnings(plan, look, words) {
  const warnings = [];
  const info = sequenceInfo;
  if (info) {
    const shape = C.designFit(info.width, info.height, look.preset);
    if (!shape.sameShape) warnings.push(`The styles were designed for ${C.DESIGN.width}×${C.DESIGN.height} (4:5) and this sequence is `
      + `${info.width}×${info.height}, so check the captions’ size and position after adding them.`);
  }
  if (plan && !plan.fit.fits) warnings.push(info.endFrame === 0
    ? 'The sequence is empty, so the captions will be longer than it.'
    : `The captions run to ${C.timecode(plan.fit.lastFrame, info.tpf, info.zeroFrames)}, past the end of the sequence `
      + `(${C.timecode(info.endFrame, info.tpf, info.zeroFrames)}). ${plural(plan.fit.beyond, 'caption starts', 'captions start')} after it ends. `
      + (plan.offset ? 'Check the playhead, or ' : '') + 'they will still be added if you go on.');
  if (plan && plan.over) warnings.push(`${plural(plan.over, 'caption has', 'captions have')} more than ${plural(words, 'word', 'words')}. `
    + 'Choose Split approximately to break them up.');
  $('warning').textContent = warnings.join(' ');
  setHidden($('warning'), !warnings.length);
}

function preview(captions, look) {
  try {
    const style = C.preset(look.preset);
    const width = sequenceInfo ? sequenceInfo.width : C.DESIGN.width, height = sequenceInfo ? sequenceInfo.height : C.DESIGN.height;
    const box = $('preview');
    const shown = box.clientWidth || 340;
    box.style.height = `${Math.round(shown * height / width)}px`;
    const text = $('previewText');
    text.style.top = '72%';
    text.style.transform = 'translateY(-50%)';
    text.style.fontSize = `${Math.max(7, C.designFit(width, height, look.preset).fontSize * shown / width)}px`;
    text.style.fontFamily = `"${style.font}", "Arial Narrow", Arial, sans-serif`;
    text.style.fontWeight = '400';
    clear(text);
    const span = document.createElement('span');
    span.textContent = captions && captions.length ? captions[0].text : (style.lockedWords ? 'Word' : 'Your first caption');
    span.style.color = style.color;
    span.style.backgroundColor = style.box ? '#000000' : 'transparent';
    span.style.textShadow = style.glow ? '0 0 6px rgba(255,255,255,.55)' : 'none';
    text.appendChild(span);
  } catch (e) { /* the preview is decoration; never let it stop the panel */ }
}

// ---- Choosing a file (works with or without a sequence) ----------------------------------------------

function useFile(name, text) {
  let parsed;
  try { parsed = C.readFile(name, text); }
  catch (e) {
    $('fileError').textContent = `“${name}” can’t be used: ${e.message}` + (picked ? ` Still using “${picked.name}”.` : '');
    setHidden($('fileError'), false);
    render();
    return false;
  }
  picked = {name, text, parsed};
  setHidden($('fileError'), true);
  setStatus('');
  render();
  return true;
}

async function chooseFile() {
  if (env.kind === 'demo') {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.srt,.json';
    input.onchange = async () => { const f = input.files[0]; if (f) useFile(f.name, await f.text()); };
    input.click();
    return;
  }
  if (env.kind !== 'premiere') { setStatus('This panel only works inside Premiere.', 'error'); return; }
  let entry = await uxp.storage.localFileSystem.getFileForOpening({types: ['json', 'srt']});
  if (Array.isArray(entry)) entry = entry[0];
  if (!entry) {   // cancelled: keep what was chosen before
    setStatus(picked ? `Still using “${picked.name}”.` : 'No file chosen.');
    return;
  }
  const text = await entry.read({format: uxp.storage.formats.utf8});
  useFile(entry.name, text);
}

// ---- Talking to Premiere -----------------------------------------------------------------------------

async function templatePath(presetId) {
  const name = C.preset(presetId).template;
  const folder = await uxp.storage.localFileSystem.getPluginFolder();
  try { return (await folder.getEntry(`templates/${name}`)).nativePath; }
  catch (e) { throw new Error(`The template “${name}” is missing from the plugin. Reinstall Import Styled Captions.`); }
}

async function trackItems(track) {
  return (await track.getTrackItems(ppro.Constants.TrackItemType.CLIP, false)) || [];
}

// Captions an earlier, interrupted import with the same id already made, and the track they are on.
async function earlierImport(info, id) {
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
   parameter for the template check, and whether a glow effect came with the graphic. */
async function templateParams(item) {
  const chain = await item.getComponentChain();
  const found = {text: null, list: [], components: [], glow: false};
  for (let c = 0; c < chain.getComponentCount(); c++) {
    const component = chain.getComponentAtIndex(c);
    const componentName = await component.getDisplayName();
    found.components.push(componentName);
    if (/glow/i.test(componentName)) found.glow = true;
    for (let p = 0; p < component.getParamCount(); p++) {
      const param = component.getParam(p);
      let start = null;
      try { start = await param.getStartValue(); } catch (e) { /* some parameters have no readable value */ }
      const value = start && start.value !== undefined ? start.value : start;
      const kind = value && typeof value.setText === 'function' ? 'text'
        : typeof value === 'string' && /textEditValue/.test(value) ? 'text-json' : typeof value;
      found.list.push(`${componentName} › ${param.displayName} (${kind})`);
      if (/glow/i.test(param.displayName)) found.glow = true;
      const isText = kind === 'text' || kind === 'text-json';
      if (isText && (!found.text || (param.displayName === C.TEXT_CONTROL && found.text.param.displayName !== C.TEXT_CONTROL)))
        found.text = {param, kind, value};
    }
  }
  return found;
}

function textKeyframe(found, text) {
  const {param, kind, value} = found.text;
  if (kind === 'text') {   // Premiere 27.0 and later: MogrtText keeps the template's font and size
    value.setText(text);
    return param.createKeyframe(value);
  }
  // Earlier versions hand the text over as JSON; only its textEditValue changes.
  return param.createKeyframe(value.replace(/"textEditValue"\s*:\s*"(?:[^"\\]|\\.)*"/, `"textEditValue":${JSON.stringify(text)}`));
}

// The documented return is an array of track items; anything array-like, a single item or a promise works too.
async function insertedItems(result) {
  const value = await Promise.resolve(result);
  if (!value) return [];
  if (Array.isArray(value)) return value;
  if (typeof value.length === 'number') return Array.from(value);
  return [value];
}

// An unnamed graphic starting at this frame on the target track: the one just inserted, if the API didn't say.
async function itemAt(info, trackIndex, startFrame) {
  if (trackIndex >= await info.sequence.getVideoTrackCount()) return null;
  for (const item of await trackItems(await info.sequence.getVideoTrack(trackIndex))) {
    if (Math.round(ticksOf(await item.getStartTime()) / info.tpf) === startFrame && !/\[mt[0-9a-f]{8}\]/.test(await item.getName()))
      return item;
  }
  return null;
}

async function removeItem(info, item) {
  const selection = await info.sequence.getSelection();
  for (const old of (await selection.getTrackItems()) || []) selection.removeItem(old);
  selection.addItem(item, true);
  let done = false;
  info.project.lockedAccess(() => {
    done = info.project.executeTransaction(action => {
      action.addAction(info.editor.createRemoveItemsAction(selection, false, ppro.Constants.MediaType.ANY, false));
    }, 'Remove caption');
  });
  return await Promise.resolve(done);
}

/* One caption: insert the template, then length, name and text in one step. If anything after the insert
   fails, the new graphic is removed again, so a retry never finds an unnamed leftover to double. */
async function insertCaption(info, template, trackIndex, caption, name) {
  let result;
  info.project.lockedAccess(() => {
    result = info.editor.insertMogrtFromPath(template, ppro.TickTime.createWithTicks(C.ticks(caption.start, info.tpf)), trackIndex, 0);
  });
  let item = (await insertedItems(result)).find(i => i && typeof i.getComponentChain === 'function');
  if (!item) item = await itemAt(info, trackIndex, caption.start);
  if (!item) throw new Error('Premiere didn’t add the caption graphic.');
  try {
    const found = await templateParams(item);
    if (!found.text) throw new Error(`The template has no editable text (${C.TEXT_CONTROL}).`);
    const textFrame = textKeyframe(found, caption.text);
    let done = false;
    info.project.lockedAccess(() => {
      done = info.project.executeTransaction(action => {
        action.addAction(item.createSetEndAction(ppro.TickTime.createWithTicks(C.ticks(caption.end, info.tpf))));
        action.addAction(item.createSetNameAction(name));
        action.addAction(found.text.param.createSetValueAction(textFrame, true));
      }, 'Caption text and length');
    });
    if (!(await Promise.resolve(done))) throw new Error('Premiere didn’t accept the caption’s text or length.');
    return {item, found};
  } catch (e) {
    try { await removeItem(info, item); } catch (cleanup) { e.message += ' The half-made caption couldn’t be removed; delete it by hand.'; }
    throw e;
  }
}

async function addCaptions() {
  if (busy || env.kind === 'broken') return;
  busy = 'adding';
  render();
  try {
    if (!picked) throw new Error('Choose a captions file first.');
    sequenceInfo = await readSequence();
    sequenceError = '';
    const look = currentLook();
    const words = C.wordsFor(look);
    const plan = makePlan(sequenceInfo, look, C.buildCaptions(picked.parsed, look), words);   // all checked first
    rememberLook();
    if (sequenceInfo.demo) { setStatus(`Preview only: in Premiere this adds ${plural(plan.frames.length, 'caption', 'captions')}.`, 'done'); return; }
    const info = sequenceInfo;
    const style = C.preset(look.preset);
    const id = C.importId(picked.text, {preset: look.preset, words, cueMode: look.cueMode,
                                        offset: plan.offset, sequence: String(info.sequence.guid)});
    const earlier = await earlierImport(info, id);
    const todo = C.pending(plan.frames, id, earlier.names);
    const trackIndex = earlier.track !== null ? earlier.track : info.trackCount;
    if (!todo.length) { setStatus(`These captions are already on V${trackIndex + 1}. Nothing was added.`, 'done'); return; }
    const template = await templatePath(look.preset);
    const before = await snapshot(info, trackIndex);
    let count = 0, glow = false;
    for (const index of todo) {
      setStatus(`Adding caption ${count + 1} of ${todo.length}…`);
      const {item, found} = await insertCaption(info, template, trackIndex, plan.frames[index], C.itemName(id, index));
      if (count === 0) {
        if (await snapshot(info, trackIndex) !== before) {
          await removeItem(info, item);
          throw new Error('Adding a caption moved other clips, so it was taken out again and nothing else was added. '
                          + 'Run Check template and report what it says.');
        }
        glow = found.glow;
      }
      count++;
    }
    const total = earlier.names.length + count;
    let message = `Added ${plural(count, 'caption', 'captions')} in ${style.label} on V${trackIndex + 1}`
      + (earlier.names.length ? ` (${total} in all, with the ${earlier.names.length} from the earlier try).` : '.')
      + ' Each one is an editable graphic.';
    if (style.glow && !glow) message += ` Glow: select every caption on V${trackIndex + 1} and drag ${GLOW} onto them from the Effects panel.`;
    setStatus(message, 'done');
  } catch (e) {
    setStatus(`${e.message} If some captions were added, click Add captions again: it adds only the missing ones.`, 'error');
  } finally {
    busy = '';
    render();
  }
}

// The prototype check from issue #3, runnable by whoever installs the plugin.
async function checkTemplate() {
  if (busy) return;
  const report = [];
  const say = line => { report.push(line); $('checkReport').textContent = report.join('\n'); };
  if (env.kind !== 'premiere') { say('Open this panel in Premiere to check the templates.'); return; }
  busy = 'checking';
  render();
  try {
    say(`Premiere ${uxp.host.version}, ${uxp.host.name}; plugin ${C.PLUGIN_VERSION}`);
    const info = await readSequence();
    sequenceInfo = info;
    sequenceError = '';
    const shape = C.designFit(info.width, info.height, 'gold');
    say(`Sequence “${info.name}”: ${info.width}×${info.height}${shape.exact ? ' (the templates’ own size ✓)' : shape.sameShape ? ' (4:5 ✓)' : ' (not 4:5 ✗)'}, `
        + `${C.framesPerSecond(info.tpf).toFixed(3)} fps, starts at ${C.timecode(0, info.tpf, info.zeroFrames)}`);
    const fps = Math.round(C.framesPerSecond(info.tpf));
    const before = await snapshot(info, info.trackCount);
    let at = info.playheadFrame;
    for (const id of Object.keys(C.PRESETS)) {
      const style = C.PRESETS[id];
      const caption = {start: at, end: at + 2 * fps, text: style.lockedWords ? 'Testing' : 'Media Tools test'};
      try {
        const {item, found} = await insertCaption(info, await templatePath(id), info.trackCount, caption, `Template check [${id}]`);
        const start = Math.round(ticksOf(await item.getStartTime()) / info.tpf), end = Math.round(ticksOf(await item.getEndTime()) / info.tpf);
        say(`\n${style.label}: asked for frames ${caption.start}–${caption.end}, got ${start}–${end} ${start === caption.start && end === caption.end ? '✓' : '✗'}`);
        say(`Text control: ${found.text.param.displayName} (${found.text.kind})${found.text.param.displayName === C.TEXT_CONTROL ? ' ✓' : ''}`);
        const value = found.text.value;
        if (found.text.kind === 'text' && value.isUniformStyling())
          say(`Font: ${value.getFontName()} ${value.getFontSize()} (designed: ${style.font} ${style.fontSize})`);
        say(`Components: ${found.components.join(', ')}`);
        if (style.glow) say(`Glow inside the template: ${found.glow ? 'yes ✓' : `no; add ${GLOW} to the clips after importing`}`);
        say('Parameters:\n  ' + found.list.join('\n  '));
      } catch (e) {
        say(`\n${style.label}: FAILED ✗ ${e.message}`);
      }
      at += 3 * fps;
    }
    say(`\nOther clips moved: ${await snapshot(info, info.trackCount) === before ? 'no ✓' : 'YES ✗'}`);
    say('\nNext, by hand: check both test captions look like the designs (fonts, gold and box, white), '
        + `drag ${GLOW} onto the white one, edit one caption’s text, save, close and reopen the project, `
        + 'and check they are still editable and the glow is still there. Then delete them.');
  } catch (e) {
    say(`Stopped: ${e.message}`);
  } finally {
    busy = '';
    render();
  }
}

// ---- Start -----------------------------------------------------------------------------------------

function on(id, event, handler) {
  $(id).addEventListener(event, () => {
    Promise.resolve().then(handler).catch(e => setStatus(e.message || String(e), 'error'));
  });
}

function start() {
  // 1. The buttons first, so nothing that fails later can leave them dead.
  on('choose', 'click', chooseFile);
  on('import', 'click', addCaptions);
  on('check', 'click', checkTemplate);
  on('refresh', 'click', () => updateSequence(true));
  on('preset', 'change', () => { showWords(); rememberLook(); render(); });
  on('maxWords', 'change', () => { chosenWords = Number($('maxWords').value) || chosenWords; rememberLook(); render(); });
  for (const name of ['cueMode', 'placement']) {
    for (const radio of radios(name)) {
      // UXP doesn't always group radio buttons by name, so the group is kept exclusive here.
      on(radio.id || (radio.id = `${name}-${radio.value}`), 'click', () => { setRadio(name, radio.value); rememberLook(); render(); });
    }
  }
  // 2. The menus and saved choices.
  try { buildMenus(savedLook()); } catch (e) { setStatus(`The style menus couldn’t be set up: ${e.message}`, 'error'); }
  if (env.kind === 'broken') {
    setStatus(`This panel couldn’t reach Premiere (${env.error.message}). Close and reopen it; if this stays, reinstall the plugin.`, 'error');
  }
  // 3. What's on screen, then the sequence.
  try { render(); } catch (e) { setStatus(`The panel couldn’t show everything: ${e.message}`, 'error'); }
  updateSequence(false);
}

// Once, when the panel's elements exist (the script is at the end of the page, so usually at once).
let started = false;
function startOnce() {
  if (started) return;
  started = true;
  try { start(); } catch (e) { setStatus(`The panel didn’t start: ${e.message}`, 'error'); }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startOnce);
else startOnce();
