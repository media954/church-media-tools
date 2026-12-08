/* Import Styled Captions: the panel, and everything it asks Premiere to do. The timing and grouping
   rules are in captions-core.js (window.MTCaptions), which is tested without Premiere.

   Outside Premiere (opened in a browser) the panel runs on a pretend 1920×1080, 29.97 fps sequence so
   its controls and preview can be checked; nothing is inserted. */
'use strict';

const C = window.MTCaptions;
const inPremiere = typeof require === 'function' && (() => { try { require('premierepro'); return true; } catch (e) { return false; } })();
const ppro = inPremiere ? require('premierepro') : null;
const uxp = inPremiere ? require('uxp') : null;

const LOOK_KEY = 'mediaTools.styledCaptions.look';
// Two copies of the same graphic, so "Black box behind text" never depends on a template setting.
const TEMPLATES = {box: 'templates/Media Tools Caption - Box.mogrt', plain: 'templates/Media Tools Caption.mogrt'};
const $ = id => document.getElementById(id);

let picked = null;      // {name, text, file}
let sequenceInfo = null;
let busy = false;

// ---- Look: remembered between sessions -----------------------------------------------------------

function savedLook() {
  try { return Object.assign({}, C.DEFAULTS, JSON.parse(localStorage.getItem(LOOK_KEY) || '{}')); }
  catch (e) { return Object.assign({}, C.DEFAULTS); }
}

function currentLook() {
  return {maxWords: Number($('maxWords').value), color: $('color').value, box: $('box').checked,
          cueMode: document.querySelector('input[name=cueMode]:checked').value,
          placement: document.querySelector('input[name=placement]:checked').value};
}

function rememberLook() {
  const {maxWords, color, box, cueMode, placement} = currentLook();
  localStorage.setItem(LOOK_KEY, JSON.stringify({maxWords, color, box, cueMode, placement}));
}

function showLook(look) {
  const select = $('maxWords');
  for (let n = 1; n <= C.MAX_WORDS; n++) select.append(new Option(n === 1 ? '1 (one word at a time)' : String(n), String(n)));
  select.value = String(look.maxWords);
  if (![...$('color').options].some(o => o.value === look.color)) $('color').append(new Option(look.color, look.color));
  $('color').value = look.color;
  $('box').checked = !!look.box;
  for (const name of ['cueMode', 'placement']) {
    const input = document.querySelector(`input[name=${name}][value="${look[name]}"]`);
    if (input) input.checked = true;
  }
}

// ---- The sequence ----------------------------------------------------------------------------------

const ticksOf = time => Number(time.ticks !== undefined ? time.ticks : time.ticksNumber);

async function readSequence() {
  if (!inPremiere) {
    const tpf = 8475667200;
    return {demo: true, name: 'Demo sequence', tpf, zeroFrames: 0, playheadFrame: 300, endFrame: 1800,
            width: 1920, height: 1080, trackCount: 2};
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
  const captions = C.buildCaptions(file, look);
  const offset = look.placement === 'playhead' ? info.playheadFrame : 0;
  const frames = C.toFrames(captions, info.tpf, offset);
  C.validate(frames);
  return {file, look, frames, offset, fit: C.fit(frames, info.endFrame),
          over: file.timing === 'cue' && look.cueMode === 'keep' ? C.overLimit(captions, look.maxWords) : 0,
          estimated: frames.filter(c => c.estimated).length};
}

function describe(plan, info) {
  const {file, look, frames, offset} = plan;
  $('fileInfo').hidden = false;
  $('fileName').textContent = `${picked.name} (${file.label})`;
  $('timing').textContent = file.timing === 'word'
    ? `Word timings. Regrouped to at most ${look.maxWords} word${look.maxWords === 1 ? '' : 's'} per caption.`
    : look.cueMode === 'split'
      ? (plan.estimated
        ? `Whole-caption timing. Long captions are split; ${plan.estimated} caption${plan.estimated === 1 ? ' has' : 's have'} estimated times.`
        : `Whole-caption timing. No caption has more than ${look.maxWords} words, so none needed splitting.`)
      : 'Whole-caption timing, kept as the file has it.';
  $('firstCaption').textContent = `“${frames[0].text}”`;
  const where = look.placement === 'playhead' ? 'the playhead' : 'the sequence start';
  $('placementText').textContent = `${frames.length} caption${frames.length === 1 ? '' : 's'} from ${C.timecode(frames[0].start, info.tpf, info.zeroFrames)} `
    + `(file time 0 at ${where}, ${C.timecode(offset, info.tpf, info.zeroFrames)}) on a new video track in “${info.name}”.`;
  $('cueChoice').hidden = file.timing !== 'cue';
  const warnings = [];
  if (!plan.fit.fits) warnings.push(info.endFrame === 0
    ? 'The sequence is empty, so the captions will be longer than it.'
    : `The captions run to ${C.timecode(plan.fit.lastFrame, info.tpf, info.zeroFrames)}, past the end of the sequence `
      + `(${C.timecode(info.endFrame, info.tpf, info.zeroFrames)}). ${plan.fit.beyond} caption${plan.fit.beyond === 1 ? ' starts' : 's start'} after it ends. `
      + (offset ? 'Check the playhead, or ' : '') + 'they will still be added if you go on.');
  if (plan.over) warnings.push(`${plan.over} caption${plan.over === 1 ? ' has' : 's have'} more than ${look.maxWords} words. Choose Split approximately to break them up.`);
  $('warning').hidden = !warnings.length;
  $('warning').textContent = warnings.join(' ');
}

function preview(plan, info) {
  const box = $('preview');
  const width = box.clientWidth || 340;
  box.style.height = `${Math.round(width * info.height / info.width)}px`;
  const scale = width / info.width;
  const layout = C.layout(info.width, info.height);
  const text = $('previewText');
  text.style.top = `${(layout.y / info.height) * 100}%`;
  text.style.transform = 'translateY(-50%)';
  text.style.fontSize = `${Math.max(7, layout.fontSize * scale)}px`;
  const span = document.createElement('span');
  span.textContent = plan ? plan.frames[0].text : 'Your first caption shows here';
  span.style.color = $('color').value;
  span.style.background = $('box').checked ? '#000' : 'transparent';
  text.replaceChildren(span);
}

function refresh() {
  if (!sequenceInfo) return;
  let plan = null;
  try {
    if (picked) { plan = makePlan(sequenceInfo); describe(plan, sequenceInfo); setStatus(''); }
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

async function templatePath(box) {
  const folder = await uxp.storage.localFileSystem.getPluginFolder();
  try { return (await folder.getEntry(box ? TEMPLATES.box : TEMPLATES.plain)).nativePath; }
  catch (e) { throw new Error(`The caption template is missing from the plugin (${box ? TEMPLATES.box : TEMPLATES.plain}). Reinstall Import Styled Captions.`); }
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

// The template's editable text and colour, found by what they are rather than a fixed position.
async function templateParams(item) {
  const chain = await item.getComponentChain();
  const found = {text: null, color: null, list: []};
  for (let c = 0; c < chain.getComponentCount(); c++) {
    const component = chain.getComponentAtIndex(c);
    const componentName = await component.getDisplayName();
    for (let p = 0; p < component.getParamCount(); p++) {
      const param = component.getParam(p);
      let start = null;
      try { start = await param.getStartValue(); } catch (e) { /* some parameters have no readable value */ }
      const value = start && start.value !== undefined ? start.value : start;
      const kind = value && typeof value.setText === 'function' ? 'text'
        : typeof value === 'string' && /textEditValue/.test(value) ? 'text-json'
        : value && typeof value.red === 'number' ? 'color' : typeof value;
      found.list.push(`${componentName} › ${param.displayName} (${kind})`);
      if (!found.text && (kind === 'text' || kind === 'text-json')) found.text = {param, kind, value};
      if (!found.color && kind === 'color' && /fill|colou?r/i.test(param.displayName) && !/stroke|shadow|background|box/i.test(param.displayName))
        found.color = param;
    }
  }
  return found;
}

function textKeyframe(found, text) {
  if (!found.text) return null;
  const {param, kind, value} = found.text;
  if (kind === 'text') {   // Premiere 27.0 and later: MogrtText
    value.setText(text);
    return param.createKeyframe(value);
  }
  // Earlier versions hand the text over as JSON; only its textEditValue changes.
  return param.createKeyframe(value.replace(/"textEditValue"\s*:\s*"(?:[^"\\]|\\.)*"/, `"textEditValue":${JSON.stringify(text)}`));
}

async function insertCaption(info, template, trackIndex, caption, name, look) {
  let items = [];
  info.project.lockedAccess(() => {
    items = info.editor.insertMogrtFromPath(template, ppro.TickTime.createWithTicks(C.ticks(caption.start, info.tpf)), trackIndex, 0);
  });
  const item = (items || []).find(i => typeof i.getComponentChain === 'function');
  if (!item) throw new Error('Premiere didn’t add the caption graphic.');
  const found = await templateParams(item);
  const textFrame = textKeyframe(found, caption.text);
  const rgb = C.checkedColor(look.color);
  let done = false;
  info.project.lockedAccess(() => {
    done = info.project.executeTransaction(action => {
      action.addAction(item.createSetEndAction(ppro.TickTime.createWithTicks(C.ticks(caption.end, info.tpf))));
      action.addAction(item.createSetNameAction(name));
      if (textFrame) action.addAction(found.text.param.createSetValueAction(textFrame, true));
      if (found.color) action.addAction(found.color.createSetValueAction(found.color.createKeyframe(new ppro.Color(rgb.red, rgb.green, rgb.blue, 1)), true));
    }, 'Style caption');
  });
  if (!done) throw new Error('Premiere didn’t accept the caption’s length, text or colour.');
  return {item, found};
}

async function removeItem(info, item) {
  const selection = await info.sequence.getSelection();
  for (const old of await selection.getTrackItems()) selection.removeItem(old);
  selection.addItem(item, true);
  info.project.lockedAccess(() => info.project.executeTransaction(action => {
    action.addAction(info.editor.createRemoveItemsAction(selection, false, ppro.Constants.MediaType.ANY, false));
  }, 'Remove test caption'));
}

async function addCaptions() {
  if (busy) return;
  busy = true;
  $('import').disabled = true;
  try {
    sequenceInfo = await readSequence();
    const plan = makePlan(sequenceInfo);   // checked in full before the timeline is touched
    rememberLook();
    if (sequenceInfo.demo) { setStatus(`Preview only: in Premiere this adds ${plan.frames.length} captions.`, 'done'); return; }
    const info = sequenceInfo;
    const id = C.importId(picked.text, {look: plan.look, offset: plan.offset, sequence: String(info.sequence.guid)});
    const earlier = await earlierImport(info, id);
    const todo = C.pending(plan.frames, id, earlier.names);
    const trackIndex = earlier.track !== null ? earlier.track : info.trackCount;
    if (!todo.length) { setStatus(`These captions are already on V${trackIndex + 1}. Nothing was added.`, 'done'); return; }
    const template = await templatePath(plan.look.box);
    const before = await snapshot(info, trackIndex);
    let count = 0;
    for (const index of todo) {
      setStatus(`Adding caption ${count + 1} of ${todo.length}…`);
      const {item, found} = await insertCaption(info, template, trackIndex, plan.frames[index], C.itemName(id, index), plan.look);
      if (count === 0) {
        if (!found.text) { await removeItem(info, item); throw new Error('The caption template has no editable text. Reinstall Import Styled Captions.'); }
        if (await snapshot(info, trackIndex) !== before) {
          await removeItem(info, item);
          throw new Error('Adding a caption moved other clips, so it was taken out again and nothing else was added. '
                          + 'Use Check template and report what it says.');
        }
      }
      count++;
    }
    const total = earlier.names.length + count;
    setStatus(`Added ${count} caption${count === 1 ? '' : 's'} on V${trackIndex + 1}`
              + (earlier.names.length ? ` (${total} in all, with the ${earlier.names.length} from the earlier try).` : '.')
              + ' Each one is an editable graphic.', 'done');
  } catch (e) {
    setStatus(`${e.message} If some captions were added, click Add captions again: it adds only the missing ones.`, 'error');
  } finally {
    busy = false;
    refresh();
  }
}

// The prototype check from issue #3, runnable by whoever installs the plugin.
async function checkTemplate() {
  const report = [];
  const say = line => { report.push(line); $('checkReport').textContent = report.join('\n'); };
  try {
    if (!inPremiere) { say('Open this panel in Premiere to check the template.'); return; }
    say(`Premiere ${uxp.host.version}, ${uxp.host.name}`);
    const info = await readSequence();
    sequenceInfo = info;
    say(`Sequence “${info.name}”: ${info.width}×${info.height}, ${C.framesPerSecond(info.tpf).toFixed(3)} fps, starts at ${C.timecode(0, info.tpf, info.zeroFrames)}`);
    const fps = Math.round(C.framesPerSecond(info.tpf));
    const caption = {start: info.playheadFrame, end: info.playheadFrame + 2 * fps, text: 'Media Tools test caption'};
    const before = await snapshot(info, info.trackCount);
    for (const box of [true, false]) {
      const template = await templatePath(box);
      const look = {color: box ? '#ffd400' : '#ffffff'};
      const at = {start: caption.start + (box ? 0 : 3 * fps), end: caption.end + (box ? 0 : 3 * fps), text: caption.text};
      const {item, found} = await insertCaption(info, template, info.trackCount, at, `Template check [${box ? 'box' : 'plain'}]`, look);
      const start = Math.round(ticksOf(await item.getStartTime()) / info.tpf), end = Math.round(ticksOf(await item.getEndTime()) / info.tpf);
      say(`\n${box ? 'With box' : 'Without box'}: asked for frames ${at.start}–${at.end}, got ${start}–${end} ${start === at.start && end === at.end ? '✓' : '✗'}`);
      say(`Text parameter: ${found.text ? found.text.kind : 'NOT FOUND ✗'}; colour parameter: ${found.color ? found.color.displayName : 'NOT FOUND ✗'}`);
      say('Parameters:\n  ' + found.list.join('\n  '));
    }
    say(`\nOther clips moved: ${await snapshot(info, info.trackCount) === before ? 'no ✓' : 'YES ✗'}`);
    say('\nNext, by hand: look at both test captions (yellow with a box, white without), double-click one and edit its text, '
        + 'save the project, close and reopen it, and check the captions are still editable. Then delete them.');
  } catch (e) {
    say(`Stopped: ${e.message}`);
  }
}

// ---- Start -----------------------------------------------------------------------------------------

showLook(savedLook());
for (const el of document.querySelectorAll('select, input')) el.addEventListener('change', () => { rememberLook(); refresh(); });
$('choose').addEventListener('click', () => chooseFile().catch(e => setStatus(e.message, 'error')));
$('import').addEventListener('click', addCaptions);
$('check').addEventListener('click', checkTemplate);
$('refresh').addEventListener('click', async () => {
  try { sequenceInfo = await readSequence(); refresh(); } catch (e) { setStatus(e.message, 'error'); }
});
readSequence().then(info => { sequenceInfo = info; refresh(); }, e => setStatus(e.message, 'error'));
