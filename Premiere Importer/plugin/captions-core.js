/* Import Styled Captions: everything that doesn't touch Premiere. Reading the three Media Tools files,
   grouping words into captions, turning seconds into frames, checking the plan before anything is
   inserted, and knowing which captions an earlier, interrupted import already made. It runs in the
   plugin and in the test page (Premiere Importer/test/core.test.html) alike. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MTCaptions = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TICKS_PER_SECOND = 254016000000;   // Premiere's tick, the same at every frame rate
  const PLUGIN_VERSION = '2.3.1';   // keep in step with manifest.json
  const MAX_WORDS = 12;
  /* The two looks the editor designed in Premiere and exported as Motion Graphics templates (issue #3).
     Each template is 1080 × 1350 (4:5) and has one editable text control, TextLayer. The look (font,
     size, colour, box, place in the frame) lives in the template; the plugin only fills in the words.
     The preview values here only imitate it. */
  const PRESETS = {
    white: {label: 'White single-word', template: 'White single-word.mogrt', lockedWords: 1, glow: true,
            font: 'Bebas Neue', fontSize: 109, color: '#ffffff', box: false},
    gold: {label: 'Gold with black box', template: 'Gold with black box.mogrt', lockedWords: null, glow: false,
           font: 'Coolvetica', fontSize: 65, color: '#e8b84a', box: true},
  };
  const DESIGN = {width: 1080, height: 1350};
  const TEXT_CONTROL = 'TextLayer';
  // Where the templates come from: Premiere's Essential Graphics (authorApp "ppro"), not After Effects.
  const TEMPLATE_SOURCE = 'Premiere-authored MOGRTs (authorApp ppro)';
  // Text colour: the style's own, or one of Media Tools' two accent colours (same values as the app's).
  const COLOURS = {
    style: {label: 'Style default', hex: null},
    sky: {label: 'Sky Blue', hex: '#8BD4FF'},
    coral: {label: 'Soft Coral', hex: '#FF9C88'},
  };
  const DEFAULTS = {preset: 'gold', maxWords: 4, cueMode: 'keep', placement: 'start', colour: 'style', output: 'captions'};
  // What Add makes: Premiere's own captions track from an SRT (CEP panel only), an SRT file to import by hand
  // (UXP plugin only), or one graphic per caption.
  const OUTPUTS = {
    captions: {label: 'Captions track'},
    srt: {label: 'SRT file to import'},
    graphics: {label: 'Graphics, one per caption'},
  };
  /* Text as UTF-8 bytes, written out by hand: the Mac UXP host dropped a byte-order mark from text written as
     utf8 (2.2.0), so the SRT is written as these bytes instead. */
  function utf8Bytes(text) {
    const out = [];
    for (const ch of String(text)) {
      const c = ch.codePointAt(0);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xC0 | c >> 6, 0x80 | c & 63);
      else if (c < 0x10000) out.push(0xE0 | c >> 12, 0x80 | c >> 6 & 63, 0x80 | c & 63);
      else out.push(0xF0 | c >> 18, 0x80 | c >> 12 & 63, 0x80 | c >> 6 & 63, 0x80 | c & 63);
    }
    return new Uint8Array(out);
  }
  const MAX_CAPTIONS = 3000;
  const SHORTS_SCHEMA = 'media-tools/transcript-for-shorts';

  function fail(message) { throw new Error(message); }
  const finite = n => typeof n === 'number' && isFinite(n);
  const clean = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

  // ---- Reading the file ----------------------------------------------------------------------------

  function srtSeconds(stamp) {
    const m = /^\s*(\d+):(\d{2}):(\d{2})[,.](\d{1,3})\s*$/.exec(stamp);
    if (!m) fail(`“${stamp.trim()}” isn’t an SRT time (00:00:00,000).`);
    return +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4].padEnd(3, '0') / 1000;
  }

  function parseSrt(text) {
    const cues = [];
    const blocks = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').trim().split(/\n\s*\n/);
    for (const block of blocks) {
      const lines = block.split('\n').map(l => l.trim()).filter(Boolean);
      const at = lines.findIndex(l => l.includes('-->'));
      if (at < 0) continue;
      const [a, b] = lines[at].split('-->');
      const start = srtSeconds(a), end = srtSeconds(b.split(/\s+/).filter(Boolean)[0] || '');
      const words = clean(lines.slice(at + 1).join(' '));
      if (words) cues.push({start, end, text: words});
    }
    if (!cues.length) fail('This SRT has no captions in it.');
    return cues;
  }

  function checkedWords(list, where) {
    if (!Array.isArray(list)) return null;
    const words = [];
    for (const w of list) {
      const text = clean(w && w.word);
      if (!text) continue;
      if (!finite(w.start) || !finite(w.end) || w.start < 0 || w.end < w.start)
        fail(`The timing of “${text}” ${where} is broken.`);
      words.push({text, start: w.start, end: w.end});
    }
    return words;
  }

  /* What the editor picked, read and checked:
     {kind, label, title, timing: 'word'|'cue', lead, duration, cues: [{start, end, text, words?}]}
     Word-timed files keep spoken times and the reading lead apart; an SRT already has the lead in. */
  function readFile(name, text) {
    const file = String(name || '');
    if (/\.srt$/i.test(file)) {
      return {kind: 'srt', label: 'Captions SRT', title: file.replace(/\.srt$/i, '').replace(/ - Captions$/, '').replace(/^\d+ - CAPTIONS SRT - /, ''),
              timing: 'cue', lead: 0, duration: null, cues: parseSrt(text)};
    }
    let data;
    try { data = JSON.parse(String(text).replace(/^﻿/, '')); }
    catch (e) { fail('This file isn’t an SRT or a Media Tools JSON file.'); }
    if (!data || typeof data !== 'object' || !Array.isArray(data.cues)) fail('This JSON file has no captions (cues) in it.');
    let kind, label, lead, cues;
    if (data.schema === SHORTS_SCHEMA) {
      if ((data.schema_version || 0) > 1) fail('This transcript was made by a newer Media Tools. Update the importer.');
      kind = 'shorts'; label = 'Media Tools transcript';
      lead = finite(data.captions_srt_reading_lead_seconds) ? data.captions_srt_reading_lead_seconds : 0;
      cues = data.cues.map((c, i) => {
        if (!finite(c.start) || !finite(c.end) || c.end < c.start) fail(`Caption ${i + 1} has broken times.`);
        const words = data.timing_precision === 'word' ? checkedWords(c.words, `in caption ${i + 1}`) : null;
        return {start: c.start, end: c.end, text: clean(c.text), words: words && words.length ? words : null};
      });
    } else if ('lead_seconds' in data && data.cues.every(c => c && 'start_ms' in c)) {
      kind = 'grouped'; label = 'grouped-timings.json';
      lead = finite(data.lead_seconds) ? data.lead_seconds : 0;
      cues = data.cues.map((c, i) => {
        if (!finite(c.start_ms) || !finite(c.end_ms) || c.end_ms < c.start_ms) fail(`Caption ${i + 1} has broken times.`);
        const words = checkedWords(c.words, `in caption ${i + 1}`);
        // start_ms/end_ms already include the lead; the words are spoken times.
        return {start: c.start_ms / 1000 + lead, end: c.end_ms / 1000 + lead, text: clean(c.text),
                words: words && words.length ? words : null};
      });
    } else {
      fail('This JSON file isn’t from Media Tools. Pick “01 - PREMIERE CAPTIONS” or “02 - CAPTIONS SRT” from a ' +
           'Media Tools run (an older run’s SEND FOR SHORTS.json or Captions.srt works too).');
    }
    cues = cues.filter(c => c.text);
    if (!cues.length) fail('This file has no caption text in it.');
    const timing = cues.every(c => c.words) ? 'word' : 'cue';
    const fileTitle = file.replace(/\.json$/i, '').replace(/^\d+ - (PREMIERE CAPTIONS|SEND FOR SHORTS) - /i, '')
      .replace(/ - SEND FOR SHORTS$/i, '');
    return {kind, label, title: clean(data.title) || fileTitle, timing, lead,
            duration: finite(data.duration_seconds) ? data.duration_seconds : null, cues};
  }

  // ---- Grouping ------------------------------------------------------------------------------------

  const ENDS_SENTENCE = /[.!?]["'’”)]*$/;
  const ENDS_CLAUSE = /[,;:—]["'’”)]*$/;

  /* Words into captions of at most maxWords. A caption ends at a sentence end, at a pause of 0.6 s or
     more, or at a comma once it is nearly full; otherwise when it is full. No word is dropped or moved. */
  function groupWords(words, maxWords) {
    const groups = [];
    let current = [];
    const nearlyFull = Math.max(2, maxWords - 1);
    words.forEach((word, i) => {
      current.push(word);
      const next = words[i + 1];
      if (!next || current.length >= maxWords || ENDS_SENTENCE.test(word.text) || next.start - word.end >= 0.6 ||
          (ENDS_CLAUSE.test(word.text) && current.length >= nearlyFull)) {
        groups.push(current);
        current = [];
      }
    });
    return groups;
  }

  // A cue with no word times, split into nearly equal groups, timed in proportion to their letters.
  function splitCue(cue, maxWords) {
    const words = cue.text.split(' ');
    const count = Math.ceil(words.length / maxWords);
    if (count <= 1) return [{start: cue.start, end: cue.end, text: cue.text, estimated: false}];
    const size = Math.ceil(words.length / count);
    const parts = [];
    for (let i = 0; i < words.length; i += size) parts.push(words.slice(i, i + size).join(' '));
    const total = parts.reduce((n, p) => n + p.length, 0);
    let at = cue.start;
    return parts.map((text, i) => {
      const end = i === parts.length - 1 ? cue.end : at + (cue.end - cue.start) * text.length / total;
      const piece = {start: at, end, text, estimated: true};
      at = end;
      return piece;
    });
  }

  function preset(id) {
    if (!Object.prototype.hasOwnProperty.call(PRESETS, id)) fail('Choose a caption style.');
    return PRESETS[id];
  }

  // The words per caption that apply: a preset that locks the count wins over the editor's setting.
  function wordsFor(look) {
    const locked = look && look.preset ? preset(look.preset).lockedWords : null;
    return locked || (look && look.maxWords);
  }

  function checkedLook(options) {
    const maxWords = wordsFor(options);
    if (!Number.isInteger(maxWords) || maxWords < 1 || maxWords > MAX_WORDS)
      fail(`Choose 1 to ${MAX_WORDS} words per caption.`);
    return maxWords;
  }

  /* Captions in seconds, with the reading lead in: [{start, end, text, estimated}].
     options: {maxWords, cueMode: 'keep'|'split'}. cueMode matters only for files without word times. */
  function buildCaptions(file, options) {
    const maxWords = checkedLook(options);
    if (file.timing === 'word') {
      const words = [].concat(...file.cues.map(c => c.words));
      const groups = groupWords(words, maxWords);
      const captions = groups.map(g => ({start: Math.max(0, g[0].start - file.lead), spokenEnd: g[g.length - 1].end,
                                         text: g.map(w => w.text).join(' '), estimated: false}));
      // Like the Captions SRT: each caption stays until the next begins; the last one a moment longer.
      captions.forEach((c, i) => {
        const next = captions[i + 1];
        c.end = next ? next.start : Math.max(c.spokenEnd + 0.5, c.start + 0.5);
        if (!next && file.duration && file.duration > c.start) c.end = Math.min(c.end, file.duration);
        delete c.spokenEnd;
      });
      return captions;
    }
    const shift = file.kind === 'shorts' ? file.lead : 0;   // an SRT already shows its captions early
    const cues = file.cues.map(c => ({start: Math.max(0, c.start - shift), end: Math.max(0, c.end - shift), text: c.text}));
    if (options.cueMode === 'split') return [].concat(...cues.map(c => splitCue(c, maxWords)));
    return cues.map(c => ({start: c.start, end: c.end, text: c.text, estimated: false}));
  }

  // How many captions have more words than the limit (shown for cue-only files kept as they are).
  function overLimit(captions, maxWords) {
    return captions.filter(c => c.text.split(' ').length > maxWords).length;
  }

  // ---- Frames --------------------------------------------------------------------------------------

  function checkedTimebase(ticksPerFrame) {
    const tpf = Number(ticksPerFrame);
    if (!finite(tpf) || tpf <= 0 || Math.round(tpf) !== tpf) fail('Premiere didn’t give a usable frame rate for this sequence.');
    return tpf;
  }

  function frameAt(seconds, ticksPerFrame) {
    return Math.round(seconds * TICKS_PER_SECOND / checkedTimebase(ticksPerFrame));
  }

  /* Seconds to whole frames, converted once, then moved by offsetFrames (0 for the sequence start, or
     the playhead's frame). Every caption gets at least one frame of its own and no two overlap: a
     caption that lands on the frame of the one before starts a frame later, and one with no frame
     left joins the caption before it, so no words are lost. */
  function toFrames(captions, ticksPerFrame, offsetFrames) {
    const tpf = checkedTimebase(ticksPerFrame);
    const offset = offsetFrames || 0;
    if (!Number.isInteger(offset) || offset < 0) fail('The start position must be a whole frame at or after the sequence start.');
    const out = [];
    for (const c of captions) {
      let start = frameAt(c.start, tpf), end = frameAt(c.end, tpf);
      const prior = out[out.length - 1];
      if (prior) {
        if (start <= prior.start) start = prior.start + 1;
        if (start >= end) {
          prior.text += ' ' + c.text;
          prior.estimated = !!(prior.estimated || c.estimated);
          prior.end = Math.max(prior.end, end);
          continue;
        }
        if (prior.end > start) prior.end = start;
      }
      if (end <= start) end = start + 1;
      out.push({start, end, text: c.text, estimated: !!c.estimated});
    }
    return out.map(c => ({start: c.start + offset, end: c.end + offset, text: c.text, estimated: c.estimated}));
  }

  function ticks(frame, ticksPerFrame) {
    const tpf = checkedTimebase(ticksPerFrame);
    return typeof BigInt === 'function' ? (BigInt(frame) * BigInt(tpf)).toString() : String(frame * tpf);
  }

  function framesPerSecond(ticksPerFrame) { return TICKS_PER_SECOND / checkedTimebase(ticksPerFrame); }

  // hh:mm:ss:ff, counting from the sequence's start timecode (zeroFrames).
  function timecode(frame, ticksPerFrame, zeroFrames) {
    const fps = Math.round(framesPerSecond(ticksPerFrame));
    const f = frame + (zeroFrames || 0);
    const pad = n => String(n).padStart(2, '0');
    const secs = Math.floor(f / fps);
    return `${pad(Math.floor(secs / 3600))}:${pad(Math.floor(secs / 60) % 60)}:${pad(secs % 60)}:${pad(f % fps)}`;
  }

  // ---- Before inserting ----------------------------------------------------------------------------

  // Everything is checked first, so a bad file stops before the timeline is touched.
  function validate(frames) {
    if (!Array.isArray(frames) || !frames.length) fail('There are no captions to add.');
    if (frames.length > MAX_CAPTIONS) fail(`That would make ${frames.length} captions; the most at once is ${MAX_CAPTIONS}.`);
    frames.forEach((c, i) => {
      if (!Number.isInteger(c.start) || !Number.isInteger(c.end) || c.start < 0 || c.end <= c.start)
        fail(`Caption ${i + 1} would have no length on the timeline.`);
      if (i && c.start < frames[i - 1].end) fail(`Caption ${i + 1} would overlap the one before it.`);
      if (!clean(c.text)) fail(`Caption ${i + 1} has no text.`);
    });
    return true;
  }

  /* Whether the captions fit in the sequence as it is: {fits, lastFrame, beyond} where beyond counts
     the captions that would start at or after the sequence's end. sequenceEndFrame 0 means empty. */
  function fit(frames, sequenceEndFrame) {
    const lastFrame = frames[frames.length - 1].end;
    const beyond = frames.filter(c => c.start >= sequenceEndFrame).length;
    return {fits: lastFrame <= sequenceEndFrame, lastFrame, beyond};
  }

  // ---- Retrying safely -----------------------------------------------------------------------------

  // A short fingerprint of the file, the look and the placement (FNV-1a), stamped on each caption.
  function importId(text, settings) {
    let h = 0x811c9dc5;
    const s = String(text) + '\u0000' + JSON.stringify(settings);
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return 'mt' + h.toString(16).padStart(8, '0');
  }

  // The colour a look's text gets: {id, label, hex}, where hex is the style's own when it's left at the default.
  function textColour(look) {
    const id = look && COLOURS[look.colour] ? look.colour : 'style';
    const style = preset(look && look.preset);
    return {id, label: COLOURS[id].label, hex: (COLOURS[id].hex || style.color).toUpperCase(), custom: id !== 'style'};
  }

  // '#8BD4FF' → {red: 139, green: 212, blue: 255}
  function rgb(hex) {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex));
    if (!m) fail(`Not a colour: ${hex}`);
    return {red: parseInt(m[1], 16), green: parseInt(m[2], 16), blue: parseInt(m[3], 16)};
  }

  function itemName(id, index) { return `Caption ${String(index + 1).padStart(4, '0')} [${id}]`; }

  /* The captions as an SRT, for Premiere's own captions track. Times are the frames' own (from the
     sequence start), in milliseconds, so Premiere lands each one back on its frame. */
  function srtStamp(frame, ticksPerFrame) {
    const ms = Math.round(frame * checkedTimebase(ticksPerFrame) / TICKS_PER_SECOND * 1000);
    const pad = (n, w) => String(n).padStart(w || 2, '0');
    return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
  }

  function toSrt(frames, ticksPerFrame) {
    return frames.map((c, i) => `${i + 1}\r\n${srtStamp(c.start, ticksPerFrame)} --> ${srtStamp(c.end, ticksPerFrame)}\r\n${clean(c.text)}\r\n`)
      .join('\r\n');
  }

  // The SRT's name, which is also its name in the Project panel; the id finds an earlier copy.
  function srtName(id, look) { return `Styled captions, ${preset(look && look.preset).label} [${id}].srt`; }

  // The captions an earlier attempt with the same id hasn't made yet, so a retry never doubles one.
  function pending(frames, id, existingNames) {
    const made = new Set(existingNames || []);
    return frames.map((c, i) => i).filter(i => !made.has(itemName(id, i)));
  }

  // ---- Look ----------------------------------------------------------------------------------------

  /* Whether the sequence has the shape the templates were designed for, and the preview's font size:
     the template's size scaled to the sequence the way a fit-to-height graphic would be. */
  function designFit(frameWidth, frameHeight, presetId) {
    const look = preset(presetId);
    const sameShape = Math.abs(frameWidth / frameHeight - DESIGN.width / DESIGN.height) < 0.005;
    return {sameShape, exact: frameWidth === DESIGN.width && frameHeight === DESIGN.height,
            fontSize: Math.round(look.fontSize * frameHeight / DESIGN.height)};
  }

  // ---- Writing text into an older template value -----------------------------------------------------

  /* Before Premiere 27, a template's text arrives as a JSON string with a textEditValue in it. The text is
     replaced structurally (parse, set, stringify), so quotes, backslashes and $ signs in a caption are
     kept exactly; only if the value isn't valid JSON is the one field replaced in place. */
  function setLegacyText(value, text) {
    const source = String(value);
    try {
      const doc = JSON.parse(source);
      let found = false;
      (function walk(node) {
        if (!node || typeof node !== 'object') return;
        for (const key of Object.keys(node)) {
          if (key === 'textEditValue' && typeof node[key] === 'string') { node[key] = text; found = true; }
          else walk(node[key]);
        }
      })(doc);
      if (found) return JSON.stringify(doc);
    } catch (e) { /* not JSON: fall through */ }
    const field = /"textEditValue"\s*:\s*"(?:[^"\\]|\\.)*"/;
    if (!field.test(source)) fail('The template’s text value has no textEditValue to set.');
    return source.replace(field, () => `"textEditValue":${JSON.stringify(text)}`);   // a function: no $ patterns
  }

  // The text in a value read back from a template parameter, or null if it can't be read.
  function readTemplateText(value, TextClass) {
    const v = unwrapValue(value, TextClass);
    if (v && typeof v.getText === 'function') { try { return String(v.getText()); } catch (e) { return null; } }
    if (typeof v === 'string') {
      try {
        let text = null;
        (function walk(node) {
          if (!node || typeof node !== 'object' || text !== null) return;
          for (const key of Object.keys(node)) {
            if (key === 'textEditValue' && typeof node[key] === 'string') { text = node[key]; return; }
            walk(node[key]);
          }
        })(JSON.parse(v));
        return text;
      } catch (e) { return null; }
    }
    return null;
  }

  // ---- Finding the template's text control ---------------------------------------------------------

  // A text-capable value: Premiere 27's MogrtText (or anything with setText), or an older JSON string.
  function textKind(v, TextClass) {
    if (v === null || v === undefined) return null;
    try { if (TextClass && v instanceof TextClass) return 'text'; } catch (e) { /* not a class here */ }
    if (typeof v === 'object' && typeof v.setText === 'function') return 'text';
    if (typeof v === 'string' && /textEditValue/.test(v)) return 'text-json';
    return null;
  }

  /* A parameter's start value can arrive bare, or wrapped once or more in {value: …} (a keyframe).
     Unwraps until it reaches text or something that isn't wrapped. */
  function unwrapValue(value, TextClass) {
    let v = value;
    for (let i = 0; i < 4; i++) {
      if (!v || typeof v !== 'object' || textKind(v, TextClass)) break;
      let inner;
      try { inner = v.value; } catch (e) { break; }
      if (inner === undefined || inner === v) break;
      v = inner;
    }
    return v;
  }

  // What a value is, for the report: its type, its class, and a few of its keys and methods.
  function describeValue(v) {
    if (v === null) return 'null';
    if (v === undefined) return 'nothing';
    if (typeof v === 'string') return `string(${v.length})${/textEditValue/.test(v) ? ' with textEditValue' : ''}`;
    if (typeof v !== 'object' && typeof v !== 'function') return `${typeof v} ${String(v).slice(0, 24)}`;
    const parts = [];
    try { const ctor = v.constructor && v.constructor.name; parts.push(ctor && ctor !== 'Object' ? ctor : 'object'); } catch (e) { parts.push('object'); }
    try { const keys = Object.keys(v).slice(0, 8); if (keys.length) parts.push(`keys ${keys.join(',')}`); } catch (e) { /* unlistable */ }
    try {
      const proto = Object.getPrototypeOf(v);
      const methods = proto && proto !== Object.prototype
        ? Object.getOwnPropertyNames(proto).filter(n => n !== 'constructor' && (() => { try { return typeof v[n] === 'function'; } catch (e) { return false; } })()).slice(0, 10)
        : [];
      if (methods.length) parts.push(`methods ${methods.join(',')}`);
    } catch (e) { /* unlistable */ }
    return parts.join('; ');
  }

  // Names a template's text control goes by: our templates' layer name, or After Effects' Source Text.
  const isTextName = name => typeof name === 'string' && (name === TEXT_CONTROL || /^source text$/i.test(name.trim()));

  /* Why no text control was found, from every parameter seen ({component, name, matchName, error, type}):
     read — Premiere threw when the text control (or, with none named, any control) was read;
     format — the control is there and readable, but its value isn't text this plugin can set;
     missing — nothing in the template is a text control. The host's own error is kept. */
  function textProblem(params) {
    const list = params || [];
    const named = list.filter(p => isTextName(p.name) || /text ?document|source ?text/i.test(p.matchName || ''));
    const pool = named.length ? named : list;
    const failed = pool.find(p => p.error) || named.find(p => p.type === 'null' || p.type === 'nothing');
    if (failed) {
      return {code: 'text-read',
        message: `Premiere couldn’t read the template’s text control (${failed.name || 'unnamed'} in ${failed.component || 'the graphic'}): `
          + (failed.error || `it returned ${failed.type === 'null' ? 'null' : 'no value'}.`)};
    }
    if (named.length) {
      return {code: 'text-format',
        message: `The template’s text control (${named[0].name}) came back as ${named[0].type}, which this plugin can’t set yet.`};
    }
    const checked = `${list.length} other control${list.length === 1 ? '' : 's'} checked`;
    // No template component at all (only the clip's own Opacity, Motion and so on): the text layer isn't shown to plugins.
    if (!list.some(p => /Capsule/i.test(p.componentMatch || ''))) {
      const parts = [];
      for (const p of list) if (p.component && parts.indexOf(p.component) < 0) parts.push(p.component);
      return {code: 'text-missing',
        message: `Premiere shows plugins no text control in this graphic (only ${parts.join(', ') || 'nothing'}; ${checked}). `
          + 'Premiere 27 lets plugins edit text only in templates made in After Effects; these were made in Premiere.'};
    }
    return {code: 'text-missing', message: `The template has no editable text control (${TEXT_CONTROL}); ${checked}.`};
  }

  // One parameter as a report line.
  function paramLine(p) {
    return `${p.component || '?'}${p.componentMatch ? ` [${p.componentMatch}]` : ''} › ${p.name || '?'}`
      + `${p.matchName ? ` [${p.matchName}]` : ''}: ${p.error ? `read failed: ${p.error}` : p.type}${p.kind ? ` → ${p.kind}` : ''}`;
  }

  // ---- Updates -------------------------------------------------------------------------------------

  // True when version a (like 1.0.10) is newer than b; anything that isn't a version never is.
  function newerVersion(a, b) {
    const parse = v => /^\d+(\.\d+){0,2}$/.test(String(v || '').trim()) ? String(v).trim().split('.').map(Number) : null;
    const x = parse(a), y = parse(b);
    if (!x || !y) return false;
    for (let i = 0; i < 3; i++) {
      const d = (x[i] || 0) - (y[i] || 0);
      if (d) return d > 0;
    }
    return false;
  }

  // ---- Diagnostics ---------------------------------------------------------------------------------

  // Whatever was thrown (an Error, a string, a host object), as {message, code?}.
  function errorInfo(error) {
    if (error === null || error === undefined) return {message: 'Unknown error (nothing was reported).'};
    if (typeof error === 'string') return {message: error || 'Unknown error.'};
    let message = typeof error.message === 'string' && error.message ? error.message : '';
    if (!message) {
      try { message = JSON.stringify(error); } catch (e) { message = ''; }
      if (!message || message === '{}') message = String(error);
    }
    const code = error.code !== undefined ? error.code : error.number !== undefined ? error.number
      : error.name && error.name !== 'Error' ? error.name : undefined;
    return code === undefined ? {message} : {message, code: String(code)};
  }

  /* Diagnostics to copy and share: private names (the file, the transcript's lines, the sequence and
     project) become <name>, and anything that looks like a file path becomes <path>. */
  function scrub(text, secrets) {
    let out = String(text);
    const list = (secrets || []).filter(s => typeof s === 'string' && s.trim().length >= 3)
      .sort((a, b) => b.length - a.length);
    for (const secret of list) out = out.split(secret).join('<name>');
    return out.replace(/(?:[A-Za-z]:)?(?:[\\/][^\\/\s"'<>|]+){2,}[\\/]?/g, '<path>');
  }

  return {PLUGIN_VERSION, TICKS_PER_SECOND, DEFAULTS, MAX_WORDS, PRESETS, DESIGN, TEXT_CONTROL, TEMPLATE_SOURCE, readFile, parseSrt, groupWords, splitCue,
          buildCaptions, overLimit, frameAt, toFrames, ticks, toSrt, srtName, framesPerSecond, timecode, validate, fit, importId, itemName,
          pending, preset, wordsFor, textColour, rgb, COLOURS, OUTPUTS, utf8Bytes, designFit, setLegacyText, readTemplateText, errorInfo, scrub,
          textKind, unwrapValue, describeValue, textProblem, paramLine, newerVersion};
}));
