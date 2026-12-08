/* Import Styled Captions: the panel, and everything it asks Premiere to do. The timing and grouping
   rules, and the two styles, are in captions-core.js (window.MTCaptions), which is tested without Premiere.

   Each style is a Motion Graphics template the editor designed and exported from Premiere. The plugin
   places one copy per caption and writes the words into its TextLayer control; the font, colour, box
   and position stay as the template has them.

   Outside Premiere (opened in a browser) the panel runs on a pretend 1080×1350, 29.97 fps sequence so its
   controls and preview can be checked; nothing is inserted. */
'use strict';

const C = window.MTCaptions;
const inPremiere = typeof require === 'function' && (() => { try { require('premierepro'); return true; } catch (e) { return false; } })();
const ppro = inPremiere ? require('premierepro') : null;
const uxp = inPremiere ? require('uxp') : null;

const LOOK_KEY = 'mediaTools.styledCaptions.look';
const GLOW = 'MotionPulse - Text Glow (10%)';
const $ = id => document.getElementById(id);

let picked = null;      // {name, text, file}
let sequenceInfo = null;
let busy = false;
let chosenWords = C.DEFAULTS.maxWords;   // the editor's own setting, kept while a style locks the count

// ---- Look: remembered between sessions -----------------------------------------------------------

function savedLook() {
  let look;
  try { look = Object.assign({}, C.DEFAULTS, JSON.parse(localStorage.getItem(LOOK_KEY) || '{}')); }
  catch (e) { look = Object.assign({}, C.DEFAULTS); }
  if (!C.PRESETS[look.preset]) look.preset = C.DEFAULTS.preset;
  if (!(look.maxWords >= 1 && look.maxWords <= C.MAX_WORDS)) look.maxWords = C.DEFAULTS.maxWords;
  return look;
}

function currentLook() {
  return {preset: $('preset').value, maxWords: chosenWords,
          cueMode: document.querySelector('input[name=cueMode]:checked').value,
          placement: document.querySelector('input[name=placement]:checked').value};
}

function rememberLook() { localStorage.setItem(LOOK_KEY, JSON.stringify(currentLook())); }

function showLook(look) {
  for (const [id, p] of Object.entries(C.PRESETS)) $('preset').append(new Option(p.label, id));
  for (let n = 1; n <= C.MAX_WORDS; n++) $('maxWords').append(new Option(n === 1 ? '1 (one word at a time)' : String(n), String(n)));
  $('preset').value = look.preset;
  chosenWords = look.maxWords;
  for (const name of ['cueMode', 'placement']) {
    const input = document.querySelector(`input[name=${name}][value="${look[name]}"]`);
    if (input) input.checked = true;
  }
  showWords();
}

// A style that locks the count shows it and can't be changed; switching back restores the editor's choice.
function showWords() {
  const style = C.preset($('preset').value);
  $('maxWords').value = String(style.lockedWords || chosenWords);
  $('maxWords').disabled = !!style.lockedWords;
  $('presetHint').textContent = style.lockedWords
    ? `${style.font}, white, no box. One word per caption while this style is chosen.${style.glow ? ` If the template doesn’t bring its glow, the panel says how to add ${GLOW} after importing.` : ''}`
    : `${style.font}, gold on a black box.`;
}

// ---- The sequence ----------------------------------------------------------------------------------

const ticksOf = time => Number(time.ticks !== undefined ? time.ticks : time.ticksNumber);

async function readSequence() {
  if (!inPremiere) {
    return {demo: true, name: 'Demo sequence', tpf: 8475667200, zeroFrames: 0, playheadFrame: 300, endFrame: 1800,
            width: 1080, height: 1350, trackCount: 2};
  }
  const project = await ppro.Project.getActiveProject();
  if (!project) throw new Error('Open a project in Premiere first.');
  const sequence = await project.getActiveSequence();
  if (!sequence) throw new Error('Open the sequence you want captions in, then click Update from sequence.');
  const tpf = Number(await sequence.getTimebase());
  const frame = async time => Math.round(ticksOf(await time) / tpf);
  const size = await sequence.getFrameSize();
  return {project, sequence, editor: ppro.SequenceEditor.getEditor(sequence), name: sequence.name, tpf,
          zeroFrames: await frame(sequence.getZeroPoint()), playheadFrame: await frame(sequence.getPlayerPosition()),
          endFrame: await frame(sequence.getEndTime()), width: size.width, height: size.height,
          trackCount: await sequence.getVideoTrackCount()};
}

// ---- The plan: what will be added, computed and checked before anything is inserted -----------------

function makePlan(info) {
  const file = C.readFile(picked.name, picked.text);
  const look = currentLook();
  const words = C.wordsFor(look);
  const captions = C.buildCaptions(file, look);
  const offset = look.placement === 'playhead' ? info.playheadFrame : 0;
  const frames = C.toFrames(captions, info.tpf, offset);
  C.validate(frames);
  return {file, look, words, frames, offset, fit: C.fit(frames, info.endFrame),
          over: file.timing === 'cue' && look.cueMode === 'keep' ? C.overLimit(captions, words) : 0,
          estimated: frames.filter(c => c.estimated).length};
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function describe(plan, info) {
  const {file, look, words, frames, offset} = plan;
  $('fileInfo').hidden = false;
  $('fileName').textContent = `${picked.name} (${file.label})`;
  $('timing').textContent = file.timing === 'word'
    ? `Word timings. Regrouped to at most ${plural(words, 'word', 'words')} per caption.`
    : look.cueMode === 'split'
      ? (plan.estimated
        ? `Whole-caption timing. Long captions are split; ${plural(plan.estimated, 'caption has', 'captions have')} estimated times.`
        : `Whole-caption timing. No caption has more than ${plural(words, 'word', 'words')}, so none needed splitting.`)
      : 'Whole-caption timing, kept as the file has it.';
  $('firstCaption').textContent = `“${frames[0].text}”`;
  const where = look.placement === 'playhead' ? 'the playhead' : 'the sequence start';
  $('placementText').textContent = `${plural(frames.length, 'caption', 'captions')} in ${C.preset(look.preset).label} from `
    + `${C.timecode(frames[0].start, info.tpf, info.zeroFrames)} (file time 0 at ${where}, ${C.timecode(offset, info.tpf, info.zeroFrames)}) `
    + `on a new video track in “${info.name}”.`;
  $('cueChoice').hidden = file.timing !== 'cue';
  const warnings = [];
  const shape = C.designFit(info.width, info.height, look.preset);
  if (!shape.sameShape) warnings.push(`The styles were designed for ${C.DESIGN.width}×${C.DESIGN.height} (4:5) and this sequence is `
    + `${info.width}×${info.height}, so check the captions’ size and position after adding them.`);
  if (!plan.fit.fits) warnings.push(info.endFrame === 0
    ? 'The sequence is empty, so the captions will be longer than it.'
    : `The captions run to ${C.timecode(plan.fit.lastFrame, info.tpf, info.zeroFrames)}, past the end of the sequence `
      + `(${C.timecode(info.endFrame, info.tpf, info.zeroFrames)}). ${plural(plan.fit.beyond, 'caption starts', 'captions start')} after it ends. `
      + (offset ? 'Check the playhead, or ' : '') + 'they will still be added if you go on.');
  if (plan.over) warnings.push(`${plural(plan.over, 'caption has', 'captions have')} more than ${plural(words, 'word', 'words')}. `
    + 'Choose Split approximately to break them up.');
  $('warning').hidden = !warnings.length;
  $('warning').textContent = warnings.join(' ');
}

function preview(plan, info) {
  const style = C.preset($('preset').value);
  const box = $('preview');
  const width = box.clientWidth || 340;
  box.style.height = `${Math.round(width * info.height / info.width)}px`;
  const shape = C.designFit(info.width, info.height, $('preset').value);
  const text = $('previewText');
  text.style.top = '72%';
  text.style.transform = 'translateY(-50%)';
  text.style.fontSize = `${Math.max(7, shape.fontSize * width / info.width)}px`;
  text.style.fontFamily = `"${style.font}", "Arial Narrow", Arial, sans-serif`;
  text.style.fontWeight = '400';
  const span = document.createElement('span');
  span.textContent = plan ? plan.frames[0].text : (style.lockedWords ? 'Word' : 'Your first caption');
  span.style.color = style.color;
  span.style.background = style.box ? '#000' : 'transparent';
  span.style.textShadow = style.glow ? '0 0 6px rgba(255,255,255,.55)' : 'none';
  text.replaceChildren(span);
}

// keepStatus: after adding captions, so the result (or the error) stays on screen.
function refresh(keepStatus) {
  if (!sequenceInfo) return null;
  let plan = null;
  try {
    if (picked) { plan = makePlan(sequenceInfo); describe(plan, sequenceInfo); if (keepStatus !== true) setStatus(''); }
  } catch (e) {
    $('fileInfo').hidden = $('warning').hidden = $('cueChoice').hidden = true;   // nothing stale from the last file
    setStatus(e.message, 'error');
  }
  preview(plan, sequenceInfo);
  $('import').disabled = !plan || busy;
  return plan;
}

function setStatus(text, kind) {
  $('status').textContent = text;
  $('status').className = 'status' + (kind ? ' ' + kind : '');
}

// ---- Choosing a file ---------------------------------------------------------------------------------

async function chooseFile() {
  if (!inPremiere) {
    const input = Object.assign(document.createElement('input'), {type: 'file', accept: '.srt,.json'});
    input.onchange = async () => { const f = input.files[0]; if (f) { picked = {name: f.name, text: await f.text()}; refresh(); } };
    input.click();
    return;
  }
  const file = await uxp.storage.localFileSystem.getFileForOpening({types: ['srt', 'json']});
  if (!file) return;
  picked = {name: file.name, text: await file.read({format: uxp.storage.formats.utf8}), file};
  refresh();
}

// ---- Talking to Premiere -----------------------------------------------------------------------------

async function templatePath(presetId) {
  const name = C.preset(presetId).template;
  const folder = await uxp.storage.localFileSystem.getPluginFolder();
  try { return (await folder.getEntry(`templates/${name}`)).nativePath; }
  catch (e) { throw new Error(`The template “${name}” is missing from the plugin. Reinstall Import Styled Captions.`); }
}

async function trackItems(track) {
  return track.getTrackItems(ppro.Constants.TrackItemType.CLIP, false);
}

// Captions an earlier, interrupted import with the same id already made, and the track they are on.
async function earlierImport(info, id) {
  const names = [];
  let track = null;
  for (let i = 0; i < info.trackCount; i++) {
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

async function insertCaption(info, template, trackIndex, caption, name) {
  let items = [];
  info.project.lockedAccess(() => {
    items = info.editor.insertMogrtFromPath(template, ppro.TickTime.createWithTicks(C.ticks(caption.start, info.tpf)), trackIndex, 0);
  });
  const item = (items || []).find(i => typeof i.getComponentChain === 'function');
  if (!item) throw new Error('Premiere didn’t add the caption graphic.');
  const found = await templateParams(item);
  if (!found.text) return {item, found};
  const textFrame = textKeyframe(found, caption.text);
  let done = false;
  info.project.lockedAccess(() => {
    done = info.project.executeTransaction(action => {
      action.addAction(item.createSetEndAction(ppro.TickTime.createWithTicks(C.ticks(caption.end, info.tpf))));
      action.addAction(item.createSetNameAction(name));
      action.addAction(found.text.param.createSetValueAction(textFrame, true));
    }, 'Caption text and length');
  });
  if (!done) throw new Error('Premiere didn’t accept the caption’s text or length.');
  return {item, found};
}

async function removeItem(info, item) {
  const selection = await info.sequence.getSelection();
  for (const old of await selection.getTrackItems()) selection.removeItem(old);
  selection.addItem(item, true);
  info.project.lockedAccess(() => info.project.executeTransaction(action => {
    action.addAction(info.editor.createRemoveItemsAction(selection, false, ppro.Constants.MediaType.ANY, false));
  }, 'Remove caption'));
}

async function addCaptions() {
  if (busy) return;
  busy = true;
  $('import').disabled = true;
  try {
    sequenceInfo = await readSequence();
    const plan = makePlan(sequenceInfo);   // checked in full before the timeline is touched
    rememberLook();
    if (sequenceInfo.demo) { setStatus(`Preview only: in Premiere this adds ${plural(plan.frames.length, 'caption', 'captions')}.`, 'done'); return; }
    const info = sequenceInfo;
    const style = C.preset(plan.look.preset);
    const id = C.importId(picked.text, {preset: plan.look.preset, words: plan.words, cueMode: plan.look.cueMode,
                                        offset: plan.offset, sequence: String(info.sequence.guid)});
    const earlier = await earlierImport(info, id);
    const todo = C.pending(plan.frames, id, earlier.names);
    const trackIndex = earlier.track !== null ? earlier.track : info.trackCount;
    if (!todo.length) { setStatus(`These captions are already on V${trackIndex + 1}. Nothing was added.`, 'done'); return; }
    const template = await templatePath(plan.look.preset);
    const before = await snapshot(info, trackIndex);
    let count = 0, glow = false;
    for (const index of todo) {
      setStatus(`Adding caption ${count + 1} of ${todo.length}…`);
      const {item, found} = await insertCaption(info, template, trackIndex, plan.frames[index], C.itemName(id, index));
      if (count === 0) {
        if (!found.text) {
          await removeItem(info, item);
          throw new Error(`The template has no editable text (${C.TEXT_CONTROL}), so nothing was added. Run Check template and report what it says.`);
        }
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
    busy = false;
    refresh(true);
  }
}

// The prototype check from issue #3, runnable by whoever installs the plugin.
async function checkTemplate() {
  const report = [];
  const say = line => { report.push(line); $('checkReport').textContent = report.join('\n'); };
  try {
    if (!inPremiere) { say('Open this panel in Premiere to check the templates.'); return; }
    say(`Premiere ${uxp.host.version}, ${uxp.host.name}`);
    const info = await readSequence();
    sequenceInfo = info;
    const shape = C.designFit(info.width, info.height, 'gold');
    say(`Sequence “${info.name}”: ${info.width}×${info.height}${shape.exact ? ' (the templates’ own size ✓)' : shape.sameShape ? ' (4:5 ✓)' : ' (not 4:5 ✗)'}, `
        + `${C.framesPerSecond(info.tpf).toFixed(3)} fps, starts at ${C.timecode(0, info.tpf, info.zeroFrames)}`);
    const fps = Math.round(C.framesPerSecond(info.tpf));
    const before = await snapshot(info, info.trackCount);
    let at = info.playheadFrame;
    for (const [id, style] of Object.entries(C.PRESETS)) {
      const caption = {start: at, end: at + 2 * fps, text: style.lockedWords ? 'Testing' : 'Media Tools test'};
      const {item, found} = await insertCaption(info, await templatePath(id), info.trackCount, caption, `Template check [${id}]`);
      const start = Math.round(ticksOf(await item.getStartTime()) / info.tpf), end = Math.round(ticksOf(await item.getEndTime()) / info.tpf);
      say(`\n${style.label}: asked for frames ${caption.start}–${caption.end}, got ${start}–${end} ${start === caption.start && end === caption.end ? '✓' : '✗'}`);
      if (found.text) {
        say(`Text control: ${found.text.param.displayName} (${found.text.kind})${found.text.param.displayName === C.TEXT_CONTROL ? ' ✓' : ''}`);
        const value = found.text.value;
        if (found.text.kind === 'text' && value.isUniformStyling())
          say(`Font: ${value.getFontName()} ${value.getFontSize()} (designed: ${style.font} ${style.fontSize})`);
      } else say('Text control: NOT FOUND ✗');
      say(`Components: ${found.components.join(', ')}`);
      if (style.glow) say(`Glow inside the template: ${found.glow ? 'yes ✓' : `no; add ${GLOW} to the clips after importing`}`);
      say('Parameters:\n  ' + found.list.join('\n  '));
      at += 3 * fps;
    }
    say(`\nOther clips moved: ${await snapshot(info, info.trackCount) === before ? 'no ✓' : 'YES ✗'}`);
    say('\nNext, by hand: check both test captions look like the designs (fonts, gold and box, white with glow), '
        + `drag ${GLOW} onto the white one if it has no glow, edit one caption’s text, save, close and reopen the project, `
        + 'and check they are still editable and the glow is still there. Then delete them.');
  } catch (e) {
    say(`Stopped: ${e.message}`);
  }
}

// ---- Start -----------------------------------------------------------------------------------------

showLook(savedLook());
$('preset').addEventListener('change', () => { showWords(); rememberLook(); refresh(); });
$('maxWords').addEventListener('change', () => { chosenWords = Number($('maxWords').value); rememberLook(); refresh(); });
for (const el of document.querySelectorAll('input[type=radio]')) el.addEventListener('change', () => { rememberLook(); refresh(); });
$('choose').addEventListener('click', () => chooseFile().catch(e => setStatus(e.message, 'error')));
$('import').addEventListener('click', addCaptions);
$('check').addEventListener('click', checkTemplate);
$('refresh').addEventListener('click', async () => {
  try { sequenceInfo = await readSequence(); refresh(); } catch (e) { setStatus(e.message, 'error'); }
});
readSequence().then(info => { sequenceInfo = info; refresh(); }, e => setStatus(e.message, 'error'));
