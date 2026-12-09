/* Import Styled Captions: the Premiere side of the CEP panel (ExtendScript, ES3).

   Premiere 27's UXP API can't see the text inside templates made in Premiere (it shows only Opacity,
   Motion and Vector Motion). ExtendScript can: importMGT places the template and getMGTComponent()
   exposes its TextLayer control, whose value is a JSON string with the words in textEditValue.

   The panel (main.js) calls MT.<name>(arg) through CSInterface's evalScript and gets back a string:
   {"ok":true,"data":...} or {"ok":false,"error":"...","code":"..."}. ExtendScript here has no JSON object,
   so MT.str writes the answers. The graphic just inserted is kept in MT.current, so the next call
   can fill it in or take it out again; nothing else is ever removed. */
var MT = MT || {};

MT.str = function (v) {
  var t = typeof v, i, out, k;
  if (v === null || v === undefined) return 'null';
  if (t === 'number') return isFinite(v) ? String(v) : 'null';
  if (t === 'boolean') return v ? 'true' : 'false';
  if (t === 'string') {
    out = '"';
    for (i = 0; i < v.length; i++) {
      var c = v.charAt(i), n = v.charCodeAt(i);
      if (c === '"' || c === '\\') out += '\\' + c;
      else if (n < 32 || n === 0x2028 || n === 0x2029) out += '\\u' + ('0000' + n.toString(16)).slice(-4);
      else out += c;
    }
    return out + '"';
  }
  if (v instanceof Array) {
    out = [];
    for (i = 0; i < v.length; i++) out.push(MT.str(v[i]));
    return '[' + out.join(',') + ']';
  }
  out = [];
  for (k in v) if (v.hasOwnProperty(k)) out.push(MT.str(k) + ':' + MT.str(v[k]));
  return '{' + out.join(',') + '}';
};

MT.ok = function (data) { return MT.str({ok: true, data: data === undefined ? null : data}); };
MT.fail = function (e, code, extra) {
  var r = {ok: false, error: String(e && e.message !== undefined ? e.message : e)};
  if (code) r.code = code;
  else if (e && e.number !== undefined) r.code = String(e.number);
  if (extra) for (var k in extra) if (extra.hasOwnProperty(k)) r[k] = extra[k];
  return MT.str(r);
};

MT.seq = function () {
  if (!app.project) throw new Error('Open a project in Premiere, then open the timeline for the captions.');
  var s = app.project.activeSequence;
  if (!s) throw new Error('Open a timeline in Premiere, then click Add again.');
  return s;
};

MT.ticks = function (t) { return t === undefined || t === null ? '0' : String(t.ticks !== undefined ? t.ticks : t); };

// The open timeline: name, id, frame size, timebase, and where its start, playhead and end are (in ticks).
MT.sequenceInfo = function () {
  try {
    var s = MT.seq();
    return MT.ok({name: String(s.name), guid: String(s.sequenceID), projectName: String(app.project.name || ''),
                  tpf: String(s.timebase), width: Number(s.frameSizeHorizontal), height: Number(s.frameSizeVertical),
                  zero: MT.ticks(s.zeroPoint), playhead: MT.ticks(s.getPlayerPosition()), end: MT.ticks(s.end),
                  host: 'Premiere ' + String(app.version) + (app.build ? ' (build ' + app.build + ')' : '')});
  } catch (e) { return MT.fail(e); }
};

MT.locked = function (track) {
  try { return typeof track.isLocked === 'function' ? !!track.isLocked() : false; } catch (e) { return false; }
};

// Every video track: how many clips, and whether it's locked.
MT.tracks = function () {
  try {
    var s = MT.seq(), out = [], i;
    for (i = 0; i < s.videoTracks.numTracks; i++) {
      out.push({count: s.videoTracks[i].clips.numItems, locked: MT.locked(s.videoTracks[i])});
    }
    return MT.ok(out);
  } catch (e) { return MT.fail(e); }
};

// Captions an earlier, interrupted import with this id made, and the track they're on.
MT.earlier = function (id) {
  try {
    var s = MT.seq(), names = [], track = null, i, j, clips, name;
    for (i = 0; i < s.videoTracks.numTracks; i++) {
      clips = s.videoTracks[i].clips;
      for (j = 0; j < clips.numItems; j++) {
        name = String(clips[j].name);
        if (name.indexOf('[' + id + ']') >= 0) { names.push(name); track = i; }
      }
    }
    return MT.ok({names: names, track: track});
  } catch (e) { return MT.fail(e); }
};

// Where every clip on every other track is, so the first insert can prove it moved nothing.
MT.snapshot = function (skip) {
  try {
    var s = MT.seq(), marks = [], i, j, clips;
    for (i = 0; i < s.videoTracks.numTracks; i++) {
      if (i === skip) continue;
      clips = s.videoTracks[i].clips;
      for (j = 0; j < clips.numItems; j++) marks.push('V' + i + ':' + MT.ticks(clips[j].start) + '-' + MT.ticks(clips[j].end));
    }
    for (i = 0; i < s.audioTracks.numTracks; i++) {
      clips = s.audioTracks[i].clips;
      for (j = 0; j < clips.numItems; j++) marks.push('A' + i + ':' + MT.ticks(clips[j].start) + '-' + MT.ticks(clips[j].end));
    }
    marks.sort();
    return MT.ok(marks.join('|'));
  } catch (e) { return MT.fail(e); }
};

// One new, empty video track on top (through the QE DOM, the only way scripts can add tracks).
MT.addTrack = function () {
  try {
    var s = MT.seq(), before = s.videoTracks.numTracks;
    app.enableQE();
    qe.project.getActiveSequence().addTracks(1, before, 0);
    return MT.ok({before: before, after: MT.seq().videoTracks.numTracks});
  } catch (e) { return MT.fail(e); }
};

MT.current = null;

// Places one template at a time on a track. The panel checks the track gained exactly this one.
MT.insert = function (a) {
  try {
    var s = MT.seq();
    MT.current = null;
    if (a.track >= s.videoTracks.numTracks) return MT.fail('There is no video track V' + (a.track + 1) + '.', 'track');
    var item = s.importMGT(a.path, String(a.ticks), a.track, 0);
    if (!item) return MT.fail('Premiere did not place the template.', 'insert');
    MT.current = item;
    return MT.ok({count: MT.seq().videoTracks[a.track].clips.numItems, start: MT.ticks(item.start), end: MT.ticks(item.end)});
  } catch (e) { return MT.fail(e); }
};

// Every control of the graphic's template component, for the report.
MT.controls = function (component) {
  var list = [], i, p, v;
  for (i = 0; i < component.properties.numItems; i++) {
    p = component.properties[i];
    try { v = p.getValue(); } catch (e) { v = 'read failed: ' + e; }
    list.push(String(component.displayName) + ' > ' + String(p.displayName) + ': '
      + (typeof v === 'string' ? (v.indexOf('textEditValue') >= 0 ? 'text (JSON, ' + v.length + ' chars)' : 'string(' + v.length + MT.codes(v) + ')') : typeof v));
  }
  return list;
};

// Array position (ExtendScript arrays have no indexOf).
MT.indexOf = function (list, v) {
  for (var i = 0; i < list.length; i++) if (list[i] === v) return i;
  return -1;
};

// The first character codes of a short value Premiere hands back, so a binary value can be told from text.
MT.codes = function (v) {
  var out = [], i;
  for (i = 0; i < v.length && i < 6; i++) out.push(v.charCodeAt(i));
  return out.length ? ' codes ' + out.join(' ') : '';
};

MT.components = function (item) {
  var names = [], i;
  try { for (i = 0; i < item.components.numItems; i++) names.push(String(item.components[i].displayName)); } catch (e) { /* none listed */ }
  return names;
};

// The control holding the words: the template's TextLayer (an After Effects-style template), or, when
// Premiere turned a Premiere-made template into an ordinary graphic, the Source Text of its Text component.
MT.findText = function (item, control) {
  var comps = [], i, j, c, p, v;
  try { var mgt = item.getMGTComponent ? item.getMGTComponent() : null; if (mgt) comps.push(mgt); } catch (e) { /* none */ }
  try { for (i = 0; i < item.components.numItems; i++) comps.push(item.components[i]); } catch (e) { /* none listed */ }
  for (i = 0; i < comps.length; i++) {
    c = comps[i];
    try { p = c.properties.getParamForDisplayName(control); } catch (e) { p = null; }
    if (p) { try { v = p.getValue(); } catch (e) { v = null; } if (typeof v === 'string' && v.indexOf('textEditValue') >= 0) return {comp: c, param: p}; }
  }
  for (i = 0; i < comps.length; i++) {
    c = comps[i];
    for (j = 0; j < c.properties.numItems; j++) {
      p = c.properties[j];
      try { v = p.getValue(); } catch (e) { v = null; }
      if (typeof v === 'string' && v.indexOf('textEditValue') >= 0) return {comp: c, param: p};
    }
  }
  return null;
};

// Every control of every component, for the report.
MT.everyControl = function (item) {
  var list = [], i;
  try { var mgt = item.getMGTComponent ? item.getMGTComponent() : null; if (mgt) list = list.concat(MT.controls(mgt)); } catch (e) { /* none */ }
  try { for (i = 0; i < item.components.numItems; i++) list = list.concat(MT.controls(item.components[i])); } catch (e) { list.push('components unreadable: ' + e); }
  return list;
};

/* Sets the text colour through the template's own colour control (one named Color, Colour or Fill), the
   only colour scripts can change. Returns its name, or null when the template has none. */
MT.colour = function (comp, c) {
  var i, p, name;
  for (i = 0; i < comp.properties.numItems; i++) {
    p = comp.properties[i];
    name = String(p.displayName);
    if (/colou?r|fill/i.test(name) && typeof p.setColorValue === 'function') {
      p.setColorValue(255, c.red, c.green, c.blue, true);
      return name;
    }
  }
  return null;
};

/* Fills in the graphic just inserted: its words (only textEditValue and the text run's length change, so
   the template's font, size and colour stay), its colour when one was chosen, its end and its name.
   Reads them back. */
MT.fill = function (a) {
  try {
    var item = MT.current;
    if (!item) return MT.fail('The caption graphic was lost before its text was set.', 'text');
    var t, components = MT.components(item);
    if (a.baked) {   // the words are already in the caption's own template copy: only its length and name
      t = new Time();
      t.ticks = String(a.end);
      item.end = t;
      item.name = a.name;
      return MT.ok({control: 'Source Text', start: MT.ticks(item.start), end: MT.ticks(item.end), name: String(item.name),
                    components: components, colour: null, params: a.first ? MT.everyControl(item) : [], raw: ''});
    }
    var found = MT.findText(item, a.control);
    if (!found) return MT.fail(MT.indexOf(components, 'Text') >= 0
        ? 'This template was made in Premiere, so once placed it is a plain text graphic (' + components.join(', ')
          + '). Scripts can read and write the words only in templates made in After Effects; its Source Text comes back as stored data, not text.'
        : 'Premiere shows no text control on this graphic (only ' + components.join(', ') + ').', 'text-missing',
      {params: MT.everyControl(item)});
    var comp = found.comp, param = found.param;
    var before = param.getValue();
    if (typeof before !== 'string' || !/"textEditValue"\s*:\s*"/.test(before)) {
      return MT.fail('The text control came back as ' + typeof before + ' without textEditValue.', 'text-format', {params: MT.everyControl(item)});
    }
    var next = before.replace(/"textEditValue"\s*:\s*"(?:[^"\\]|\\.)*"/, function () { return '"textEditValue":' + a.encoded; });
    next = next.replace(/"fontTextRunLength"\s*:\s*\[[^\]]*\]/, function () { return '"fontTextRunLength":[' + a.length + ']'; });
    var colour = null;
    if (a.colour) {
      colour = MT.colour(comp, a.colour);
      if (!colour) return MT.fail('This template has no colour control, so its text keeps the colour it was designed with.',
                                  'colour-missing', {params: MT.everyControl(item)});
    }
    param.setValue(next, true);
    t = new Time();
    t.ticks = String(a.end);
    item.end = t;
    item.name = a.name;
    return MT.ok({value: param.getValue(), control: String(param.displayName), start: MT.ticks(item.start), end: MT.ticks(item.end),
                  name: String(item.name), components: components, colour: colour, params: a.first ? MT.everyControl(item) : [],
                  raw: a.first ? before : ''});
  } catch (e) { return MT.fail(e, 'text'); }
};

// Takes the graphic just inserted out again (never anything else).
MT.remove = function () {
  try {
    if (!MT.current) return MT.fail('There was no graphic to take out.');
    MT.current.remove(false, false);
    MT.current = null;
    return MT.ok(true);
  } catch (e) { return MT.fail(e); }
};

/* Whether two file paths are the same file, compared without case or slash direction; an empty path never
   matches. MT.findItemByPath finds the project item imported from a file, in the project or any bin in it. */
MT.samePath = function (a, b) {
  // As the file system names it (fsName), slashes one way. Only Windows paths ignore case: a Mac volume can be
  // case-sensitive, where A.srt and a.srt are two files.
  var norm = function (s) {
    s = String(s || '');
    try { if (s) s = new File(s).fsName; } catch (e) { /* kept as given */ }
    s = s.replace(/\\/g, '/');
    return /^[A-Za-z]:\//.test(s) || /^\/\//.test(s) ? s.toLowerCase() : s;
  };
  return norm(a) !== '' && norm(a) === norm(b);
};
MT.findItemByPath = function (bin, path) {
  for (var i = 0; i < bin.children.numItems; i++) {
    var c = bin.children[i], found = null, media = '';
    try { media = c.getMediaPath ? c.getMediaPath() : ''; } catch (e) { media = ''; }
    if (MT.samePath(media, path)) return c;
    if (c.children && c.children.numItems) { found = MT.findItemByPath(c, path); if (found) return found; }
  }
  return null;
};

/* The captions as Premiere's own captions track, in three steps:
   1. the SRT, saved in a "Styled Captions" folder on the Desktop (Documents if there is none), checked after
      it is written;
   2. its project item: the one already imported from that same file, or a fresh import of it (an item that
      only shares the name is someone else's, and is left alone);
   3. a captions track from it on the timeline the panel named (a.seqId), checked just before.
   An item already imported from the file means these captions were made before; scripts can't see captions
   tracks, so that is reported (already) and only a.force makes the track again, from the same item. */
MT.captionTrack = function (a) {
  try {
    var s = MT.seq(), root = app.project.rootItem;
    if (a.seqId && String(s.sequenceID) !== String(a.seqId))
      return MT.fail('The open timeline is now \u201c' + s.name + '\u201d. Click Add again to add the captions there.', 'sequence-changed');
    var base = (Folder.desktop && Folder.desktop.exists) ? Folder.desktop : Folder.myDocuments;
    var folder = new Folder(base.fsName + '/Styled Captions');
    if (!folder.exists && !folder.create()) return MT.fail('Couldn\u2019t make the Styled Captions folder (' + folder.fsName + ').', 'srt');
    var f = new File(folder.fsName + '/' + a.name);
    var item = MT.findItemByPath(root, f.fsName), reused = !!item;
    if (item && !a.force) return MT.ok({already: true, name: a.name, path: f.fsName});
    if (!item) {
      f.encoding = 'UTF-8';
      f.lineFeed = 'Unix';   // the SRT already has its CRLFs; written as they are
      if (!f.open('w')) return MT.fail('Couldn\u2019t write the captions file (' + f.fsName + ').', 'srt');
      var wrote = f.write('\uFEFF' + a.srt), closed = f.close();
      if (wrote === false || closed === false || !new File(f.fsName).exists)
        return MT.fail('The captions file couldn\u2019t be saved (' + f.fsName + ').', 'srt');
      app.project.importFiles([f.fsName], true, root, false);
      item = MT.findItemByPath(root, f.fsName);
      if (!item) return MT.fail('Premiere didn\u2019t import the captions file.', 'srt-import');
    }
    var format = typeof Sequence !== 'undefined' && Sequence.CAPTION_FORMAT_SUBTITLE !== undefined ? Sequence.CAPTION_FORMAT_SUBTITLE : undefined;
    var now = MT.seq();   // checked again right before the track is made
    if (a.seqId && String(now.sequenceID) !== String(a.seqId))
      return MT.fail('The open timeline changed while the captions were being prepared. Click Add again.', 'sequence-changed');
    var made = format === undefined ? now.createCaptionTrack(item, 0) : now.createCaptionTrack(item, 0, format);
    if (made === false) return MT.fail('Premiere didn\u2019t make a captions track from the file. The file is in the project; click Add again to try once more.', 'caption-track');
    return MT.ok({already: false, reused: reused, name: a.name, path: f.fsName, format: format === undefined ? '' : String(format)});
  } catch (e) { return MT.fail(e); }
};

MT.about = function () {
  try { return MT.ok({host: 'Premiere ' + String(app.version) + (app.build ? ' (build ' + app.build + ')' : '')}); }
  catch (e) { return MT.fail(e); }
};

// ---- Captions from the timeline's audio --------------------------------------------------------------

// The part of the timeline to transcribe, in ticks: the selected clips' span, else In to Out, else all of it.
MT.audioRange = function () {
  try {
    var s = MT.seq(), sel = null, lo = null, hi = null, i, a, b;
    try { sel = s.getSelection(); } catch (e) { sel = null; }
    for (i = 0; sel && i < sel.length; i++) {
      a = Number(MT.ticks(sel[i].start)); b = Number(MT.ticks(sel[i].end));
      if (lo === null || a < lo) lo = a;
      if (hi === null || b > hi) hi = b;
    }
    if (lo !== null && hi > lo) return MT.ok({from: 'selection', start: String(lo), end: String(hi), count: sel.length});
    var end = Number(MT.ticks(s.end)), inT = 0, outT = end;
    try { inT = Number(MT.ticks(s.getInPointAsTime())); outT = Number(MT.ticks(s.getOutPointAsTime())); } catch (e) { inT = 0; outT = end; }
    if (outT > inT && (inT > 0 || outT < end)) return MT.ok({from: 'inout', start: String(inT), end: String(outT)});
    return MT.ok({from: 'all', start: '0', end: String(end)});
  } catch (e) { return MT.fail(e); }
};

// The whole timeline's mixed audio as a WAV, with the preset that comes with the panel.
MT.exportAudio = function (a) {
  try {
    var s = MT.seq(), out = new File(a.path);
    if (out.exists) out.remove();
    if (!new File(a.preset).exists) return MT.fail('The panel\u2019s audio preset is missing. Reinstall Import Styled Captions.', 'preset');
    var said = s.exportAsMediaDirect(out.fsName, new File(a.preset).fsName, app.encoder.ENCODE_ENTIRE);
    if (!new File(out.fsName).exists) return MT.fail('Premiere didn\u2019t export the audio' + (said ? ' (' + said + ').' : '.'), 'export');
    return MT.ok({path: out.fsName, size: new File(out.fsName).length});
  } catch (e) { return MT.fail(e); }
};
