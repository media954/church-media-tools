/* Import Styled Captions: a copy of a caption template with one caption's words already in it.
   Scripts can't change the words of a template made in Premiere once it is on the timeline (its Source Text
   comes back as stored data), but Premiere places a template file with whatever words are stored in it.
   So each caption gets its own copy of the template file, written here, with its words in the text record:
   the font, size, colour and box stay exactly as the editor designed them, and the graphic on the timeline
   is an ordinary Premiere text graphic the editor can retype with the Type tool.

   The templates come prepared by build.py as kits (templates/kits.js): every file of the template, with the
   project file split around its text record. Writing a copy needs no unzipping: only CRC-32, stored (not
   compressed) ZIP entries and a stored gzip stream. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MTMogrt = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAGIC = 0x11223344;   // the text record's marker, after its 8-byte size header
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

  function fromBase64(text) {
    const clean = String(text).replace(/[^A-Za-z0-9+/]/g, '');
    const out = new Uint8Array(Math.floor(clean.length * 3 / 4));
    let bits = 0, value = 0, n = 0;
    for (let i = 0; i < clean.length; i++) {
      value = (value << 6) | B64.indexOf(clean[i]);
      bits += 6;
      if (bits >= 8) { bits -= 8; out[n++] = (value >> bits) & 0xff; }
    }
    return out.subarray(0, n);
  }

  function toBase64(bytes) {
    let out = '';
    for (let i = 0; i < bytes.length; i += 3) {
      const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2];
      out += B64[a >> 2] + B64[((a & 3) << 4) | (b === undefined ? 0 : b >> 4)]
        + (b === undefined ? '=' : B64[((b & 15) << 2) | (c === undefined ? 0 : c >> 6)])
        + (c === undefined ? '=' : B64[c & 63]);
    }
    return out;
  }

  function utf8(text) {
    if (typeof TextEncoder === 'function') return new TextEncoder().encode(text);
    const out = [];
    for (let i = 0; i < text.length; i++) {
      let c = text.codePointAt(i);
      if (c > 0xffff) i++;
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | c >> 6, 0x80 | c & 63);
      else if (c < 0x10000) out.push(0xe0 | c >> 12, 0x80 | c >> 6 & 63, 0x80 | c & 63);
      else out.push(0xf0 | c >> 18, 0x80 | c >> 12 & 63, 0x80 | c >> 6 & 63, 0x80 | c & 63);
    }
    return Uint8Array.from(out);
  }

  let table = null;
  function crc32(bytes) {
    if (!table) {
      table = new Uint32Array(256);
      for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        table[n] = c >>> 0;
      }
    }
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) crc = table[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  function concat(parts) {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  }

  const le = (n, size) => { const b = new Uint8Array(size); for (let i = 0; i < size; i++) b[i] = (n >>> (8 * i)) & 0xff; return b; };

  // A gzip stream whose deflate data is stored blocks (no compression), which every gzip reader takes.
  function gzipStored(data) {
    const parts = [Uint8Array.from([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 255])];
    let at = 0;
    do {
      const n = Math.min(65535, data.length - at), last = at + n >= data.length;
      parts.push(Uint8Array.from([last ? 1 : 0]), le(n, 2), le(~n & 0xffff, 2), data.subarray(at, at + n));
      at += n;
    } while (at < data.length);
    parts.push(le(crc32(data), 4), le(data.length >>> 0, 4));
    return concat(parts);
  }

  // A ZIP of stored entries: [{name, bytes}].
  function zipStored(entries) {
    const local = [], central = [];
    let offset = 0;
    for (const e of entries) {
      const name = utf8(e.name), crc = crc32(e.bytes), size = e.bytes.length;
      // version 20, flag bit 11 (UTF-8 names), method 0, a fixed date (1 Jan 2020) so copies are identical
      const common = concat([le(20, 2), le(0x0800, 2), le(0, 2), le(0, 2), le(0x5021, 2), le(crc, 4), le(size, 4), le(size, 4),
                             le(name.length, 2), le(0, 2)]);
      const head = concat([le(0x04034b50, 4), common, name]);
      local.push(head, e.bytes);
      central.push(concat([le(0x02014b50, 4), le(20, 2), common, le(0, 2), le(0, 2), le(0, 2), le(0, 4), le(offset, 4), name]));
      offset += head.length + size;
    }
    const dir = concat(central);
    const end = concat([le(0x06054b50, 4), le(0, 2), le(0, 2), le(entries.length, 2), le(entries.length, 2), le(dir.length, 4),
                        le(offset, 4), le(0, 2)]);
    return concat(local.concat([dir, end]));
  }

  const u32 = (b, at) => (b[at] | b[at + 1] << 8 | b[at + 2] << 16 | b[at + 3] << 24) >>> 0;
  const put32 = (b, at, n) => { for (let i = 0; i < 4; i++) b[at + i] = (n >>> (8 * i)) & 0xff; };

  /* Whether the 4 bytes at `at` start a table rather than point at something: a table starts with the distance
     back to its vtable, and here that vtable (its size, then the table's size) sits right before it. In the White
     style an empty table's 4 sits just before the words, so it looks like a pointer to them; changing it broke
     every White copy in 2.3.0. */
  function tableStart(record, at) {
    const back = u32(record, at), vt = at - back;
    if (back < 4 || back > 128 || vt < 12) return false;
    const size = record[vt] | record[vt + 1] << 8, object = record[vt + 2] | record[vt + 3] << 8;
    return size === back && size % 2 === 0 && object >= 4;
  }

  /* The text record with new words: the words are a length-prefixed string that one 4-byte offset points at.
     The new string goes at the end, that offset points at it, and the size header grows. The old string stays
     where it was, unreferenced, so nothing else in the record moves. */
  function rewriteRecord(record, oldText, newText) {
    if (record.length < 16 || u32(record, 8) !== MAGIC || u32(record, 0) !== record.length - 12) throw new Error('Not a text record.');
    const old = utf8(oldText);
    let target = -1;
    for (let at = 12; at + 4 + old.length < record.length; at++) {
      if (u32(record, at) !== old.length || record[at + 4 + old.length] !== 0) continue;
      let same = true;
      for (let i = 0; i < old.length && same; i++) same = record[at + 4 + i] === old[i];
      if (same) { if (target >= 0) throw new Error('The template’s words appear twice in its text record.'); target = at; }
    }
    if (target < 0) throw new Error('The template’s words aren’t in its text record.');
    const refs = [];
    for (let at = 12; at + 4 <= record.length; at += 4) if (at + u32(record, at) === target && !tableStart(record, at)) refs.push(at);
    if (refs.length !== 1) throw new Error(`The template’s words are pointed at ${refs.length} times in its text record, not once.`);
    const words = utf8(newText);
    let size = record.length + ((4 - record.length % 4) % 4);
    const at = size;
    size += 4 + words.length + 1;
    size += (4 - size % 4) % 4;
    const out = new Uint8Array(size);
    out.set(record);
    put32(out, at, words.length);
    out.set(words, at + 4);
    put32(out, refs[0], at - refs[0]);
    put32(out, 0, size - 12);
    return out;
  }

  const jsonString = text => JSON.stringify(String(text)).slice(1, -1);

  const hex = n => {
    const b = new Uint8Array(n);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(b);
    else for (let i = 0; i < n; i++) b[i] = Math.floor(Math.random() * 256);
    return Array.from(b, x => (x < 16 ? '0' : '') + x.toString(16)).join('');
  };
  const uuid = () => { const h = hex(16); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${h.slice(16, 20)}-${h.slice(20)}`; };
  const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

  /* Each copy is its own template. Every copy used to carry the style's template ID (capsuleID), source ID and
     clip IDs, and its words' data the style's BinaryHash, so Premiere saw 72 versions of one template with
     different words (the Mac, 2.5.3–2.5.10: lengths back to the template's own 81 frames, names undone on
     captions placed earlier, graphics dropped or never shown, more often the more captions). Now each copy gets
     new IDs, used the same way everywhere they appear, and its words a key of its own. Premiere's BinaryHash is
     a 12-byte hash, then the data's length plus 12 as the last 8 hex digits; the hash's method isn't known, so
     it's random, and the length is right. */
  function identities(kit) {
    const project = kit.files.reduce((all, f) => all.concat(f.inner || []), []).find(f => f.head !== undefined);
    const definition = (kit.files.find(f => f.definition !== undefined) || {}).definition || '';
    const ids = new Set();
    const capsule = definition.match(new RegExp(`"capsuleID":"(${UUID})"`));
    if (capsule) ids.add(capsule[1]);
    const source = definition.match(new RegExp(`"sourceInfoLocalized":\\{"[^"]+":\\{[\\s\\S]*?"id":"(${UUID})"`));
    if (source) ids.add(source[1]);
    if (project) for (const m of (project.head + project.tail).matchAll(new RegExp(`<ClipID>(${UUID})</ClipID>`, 'g'))) ids.add(m[1]);
    return Array.from(ids);
  }
  const swapAll = (text, map) => map.reduce((t, [from, to]) => t.split(from).join(to), text);

  /* The template file with these words: kit = {old, files: [{name, b64} | {name, inner: [...]}]}, an inner
     entry being {name, b64} or the project {name, head, record, tail, gz}. Returns the .mogrt's bytes. */
  function mogrtWithWords(kit, text) {
    const bytes = rewriteRecord(fromBase64(kit.record), kit.old, text);
    const record = toBase64(bytes);
    const map = identities(kit).map(id => [id, uuid()]);
    const key = (bytes.length + 12).toString(16).padStart(8, '0');
    const hash = hex(12);
    const ownKey = head => head.replace(/BinaryHash="[0-9a-f-]+">\s*$/, `BinaryHash="${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20, 24)}${key}">`);
    const entry = f => {
      if (f.inner) return {name: f.name, bytes: zipStored(f.inner.map(entry))};
      if (f.head !== undefined) {
        const xml = utf8(swapAll(ownKey(f.head), map) + record + swapAll(f.tail, map));
        return {name: f.name, bytes: f.gz ? gzipStored(xml) : xml};
      }
      if (f.definition !== undefined) return {name: f.name, bytes: utf8(swapAll(f.definition, map).split(kit.marker).join(jsonString(text)))};
      return {name: f.name, bytes: fromBase64(f.b64)};
    };
    return zipStored(kit.files.map(entry));
  }

  // ---- Reading a template the editor exported from Premiere (Add a style) -------------------------------

  /* Premiere's exports are compressed (deflate) ZIPs, and the project inside is gzipped, so reading one needs
     inflate. This is the plain algorithm (RFC 1951), as in zlib's puff.c. */
  const LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  const LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097,
                 6145, 8193, 12289, 16385, 24577];
  const DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
  const damaged = () => new Error('The template file is damaged or cut short.');

  function huffman(lengths) {
    const counts = new Uint16Array(16), offsets = new Uint16Array(16), symbols = new Uint16Array(lengths.length);
    for (const l of lengths) counts[l]++;
    counts[0] = 0;
    for (let i = 1; i < 16; i++) offsets[i] = offsets[i - 1] + counts[i - 1];
    for (let s = 0; s < lengths.length; s++) if (lengths[s]) symbols[offsets[lengths[s]]++] = s;
    return {counts, symbols};
  }
  let fixed = null;
  function fixedTables() {
    if (!fixed) {
      const l = new Uint8Array(288);
      l.fill(8, 0, 144); l.fill(9, 144, 256); l.fill(7, 256, 280); l.fill(8, 280, 288);
      fixed = {lit: huffman(l), dist: huffman(new Uint8Array(30).fill(5))};
    }
    return fixed;
  }

  function inflateRaw(data, start) {
    let pos = start || 0, bit = 0, n = 0;
    let out = new Uint8Array(Math.max(1024, data.length * 4));
    const room = k => {
      if (n + k <= out.length) return;
      const bigger = new Uint8Array(Math.max(out.length * 2, n + k));
      bigger.set(out.subarray(0, n));
      out = bigger;
    };
    const bits = k => {
      let v = 0;
      for (let i = 0; i < k; i++) {
        if (pos >= data.length) throw damaged();
        v |= ((data[pos] >> bit) & 1) << i;
        if (++bit === 8) { bit = 0; pos++; }
      }
      return v;
    };
    const decode = t => {
      let code = 0, first = 0, index = 0;
      for (let len = 1; len < 16; len++) {
        code |= bits(1);
        const count = t.counts[len];
        if (code - count < first) return t.symbols[index + (code - first)];
        index += count; first += count; first <<= 1; code <<= 1;
      }
      throw damaged();
    };
    let last;
    do {
      last = bits(1);
      const type = bits(2);
      if (type === 0) {
        if (bit) { bit = 0; pos++; }
        if (pos + 4 > data.length) throw damaged();
        const len = data[pos] | data[pos + 1] << 8;
        pos += 4;
        if (pos + len > data.length) throw damaged();
        room(len);
        out.set(data.subarray(pos, pos + len), n);
        n += len; pos += len;
        continue;
      }
      let lit, dist;
      if (type === 1) ({lit, dist} = fixedTables());
      else if (type === 2) {
        const nlen = bits(5) + 257, ndist = bits(5) + 1, ncode = bits(4) + 4;
        const lengths = new Uint8Array(19);
        for (let i = 0; i < ncode; i++) lengths[ORDER[i]] = bits(3);
        const codes = huffman(lengths);
        const all = new Uint8Array(nlen + ndist);
        for (let i = 0; i < nlen + ndist;) {
          const sym = decode(codes);
          if (sym < 16) { all[i++] = sym; continue; }
          let value = 0, times;
          if (sym === 16) { if (!i) throw damaged(); value = all[i - 1]; times = 3 + bits(2); }
          else if (sym === 17) times = 3 + bits(3);
          else times = 11 + bits(7);
          if (i + times > nlen + ndist) throw damaged();
          while (times--) all[i++] = value;
        }
        lit = huffman(all.subarray(0, nlen));
        dist = huffman(all.subarray(nlen));
      } else throw damaged();
      for (;;) {
        const sym = decode(lit);
        if (sym < 256) { room(1); out[n++] = sym; continue; }
        if (sym === 256) break;
        const li = sym - 257;
        if (li >= 29) throw damaged();
        const len = LBASE[li] + bits(LEXT[li]);
        const di = decode(dist);
        if (di >= 30) throw damaged();
        const back = DBASE[di] + bits(DEXT[di]);
        if (back > n) throw damaged();
        room(len);
        for (let i = 0; i < len; i++, n++) out[n] = out[n - back];
      }
    } while (!last);
    return out.slice(0, n);
  }

  function gunzip(data) {
    if (data[0] !== 0x1f || data[1] !== 0x8b || data[2] !== 8) throw damaged();
    const flags = data[3];
    let at = 10;
    if (flags & 4) at += 2 + (data[at] | data[at + 1] << 8);
    if (flags & 8) { while (data[at]) at++; at++; }
    if (flags & 16) { while (data[at]) at++; at++; }
    if (flags & 2) at += 2;
    return inflateRaw(data, at);
  }

  const u16 = (b, at) => b[at] | b[at + 1] << 8;

  // The files of a ZIP: [{name, data}], stored or deflated, read from its central directory.
  function readZip(bytes) {
    let end = -1;
    for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 65557); at--) if (u32(bytes, at) === 0x06054b50) { end = at; break; }
    if (end < 0) throw new Error('That isn’t a Motion Graphics template file (it isn’t a ZIP).');
    const count = u16(bytes, end + 10);
    let at = u32(bytes, end + 16);
    const files = [];
    for (let i = 0; i < count; i++) {
      if (u32(bytes, at) !== 0x02014b50) throw damaged();
      const method = u16(bytes, at + 10), size = u32(bytes, at + 20);
      const nameLength = u16(bytes, at + 28), extra = u16(bytes, at + 30), comment = u16(bytes, at + 32);
      const local = u32(bytes, at + 42);
      const name = utf8Text(bytes.subarray(at + 46, at + 46 + nameLength));
      at += 46 + nameLength + extra + comment;
      if (u32(bytes, local) !== 0x04034b50) throw damaged();
      const from = local + 30 + u16(bytes, local + 26) + u16(bytes, local + 28);
      const raw = bytes.subarray(from, from + size);
      if (method === 0) files.push({name, data: raw.slice()});
      else if (method === 8) files.push({name, data: inflateRaw(raw)});
      else throw new Error(`The template file uses a kind of compression this panel can’t read (${method}).`);
    }
    return files;
  }

  /* UTF-8 bytes as text. Premiere's plugins have no TextDecoder, so this is done by hand. Bytes that aren't
     UTF-8 become U+FFFD, or, with strict, make it return null. 2.7.0 turned any byte sequence into a code point,
     and on the Mac a text record's bytes made one past U+10FFFF, which stopped Update White with "Invalid code
     point 2097134". */
  function utf8Decode(bytes, strict) {
    const units = [];
    let out = '';
    const flush = () => { out += String.fromCharCode.apply(null, units); units.length = 0; };
    for (let i = 0; i < bytes.length;) {
      const c = bytes[i++];
      let cp = -1, need = 0, min = 0;
      if (c < 0x80) cp = c;
      else if (c >= 0xc2 && c < 0xe0) { cp = c & 31; need = 1; min = 0x80; }
      else if (c >= 0xe0 && c < 0xf0) { cp = c & 15; need = 2; min = 0x800; }
      else if (c >= 0xf0 && c < 0xf5) { cp = c & 7; need = 3; min = 0x10000; }
      for (let k = 0; k < need && cp >= 0; k++) {
        const b = bytes[i];
        if (b === undefined || (b & 0xc0) !== 0x80) cp = -1;
        else { cp = cp << 6 | b & 63; i++; }
      }
      if (cp < 0 || (need && cp < min) || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
        if (strict) return null;
        cp = 0xfffd;
      }
      if (cp > 0xffff) { cp -= 0x10000; units.push(0xd800 + (cp >> 10), 0xdc00 + (cp & 1023)); }
      else units.push(cp);
      if (units.length > 8000) flush();
    }
    flush();
    return out;
  }
  const utf8Text = bytes => utf8Decode(bytes, false);
  const utf8Strict = bytes => utf8Decode(bytes, true);

  // Every UTF-8 string a 4-byte offset in a text record points at (as build.py's record_strings).
  function recordStrings(raw) {
    const found = new Set();
    for (let p = 12; p + 4 <= raw.length; p += 4) {
      const t = p + u32(raw, p);
      if (t < 12 || t + 4 > raw.length) continue;
      const len = u32(raw, t);
      if (len > 0 && len < 10000 && t + 4 + len < raw.length && raw[t + 4 + len] === 0) {
        const text = utf8Strict(raw.subarray(t + 4, t + 4 + len));
        if (text !== null) found.add(text);
      }
    }
    return found;
  }

  /* A template file Premiere exported (Graphics › Export As Motion Graphics Template), made ready for copies with
     words, the way build.py prepares the built-in styles. Returns {kit, info: {name, font, width, height}}, or
     throws a message for the editor. The same checks as build.py: one text record holding the words its text
     control shows, and those words in definition.json. */
  function kitFromMogrt(bytes, marker) {
    const MARKER = marker || '@@MT_WORDS@@';
    const files = readZip(bytes);
    const named = n => files.find(f => f.name === n);
    if (!named('definition.json')) throw new Error('That isn’t a Motion Graphics template: it has no definition.json.');
    const definition = utf8Text(named('definition.json').data).replace(/^\uFEFF/, '');
    let def;
    try { def = JSON.parse(definition); } catch (e) { throw new Error('That template’s definition.json can’t be read.'); }
    if (def.authorApp && def.authorApp !== 'ppro')
      throw new Error('That template was made in After Effects. Make the style in Premiere: a text layer, then Graphics › Export As Motion Graphics Template.');
    if (!named('project.prgraphic')) throw new Error('That template has no Premiere graphic in it (project.prgraphic).');
    const samples = [];
    for (const m of definition.matchAll(/"str"\s*:\s*"((?:[^"\\]|\\.)*)"/g)) {
      try { samples.push(JSON.parse('"' + m[1] + '"')); } catch (e) { /* not a plain string */ }
    }
    const kit = {files: []}, inner = [];
    let font = '';
    for (const f of readZip(named('project.prgraphic').data)) {
      if (!/\.prproj$/i.test(f.name)) { inner.push({name: f.name, b64: toBase64(f.data)}); continue; }
      const gz = f.data[0] === 0x1f && f.data[1] === 0x8b;
      const xml = utf8Text(gz ? gunzip(f.data) : f.data);
      const hits = [];
      for (const m of xml.matchAll(/<StartKeyframeValue[^>]*>([A-Za-z0-9+/=\s]{40,})<\/StartKeyframeValue>/g)) {
        const raw = fromBase64(m[1]);
        if (raw.length <= 16 || u32(raw, 8) !== MAGIC) continue;
        const strings = recordStrings(raw);
        const words = samples.filter(w => strings.has(w));
        if (words.length) {
          hits.push({m, words: words[0]});
          font = Array.from(strings).find(x => x !== words[0] && /^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$/.test(x) && x !== 'AnimationType') || '';
        }
      }
      if (hits.length === 0) throw new Error('That template has no text layer the panel can fill. In Essential Graphics, its text layer’s Source Text needs to be an editable control.');
      if (hits.length > 1) throw new Error(`That template has ${hits.length} editable text layers; a caption style needs exactly one.`);
      const {m, words} = hits[0];
      const start = m.index + m[0].indexOf(m[1]);
      Object.assign(kit, {old: words, marker: MARKER, record: m[1].replace(/\s/g, '')});
      inner.push({name: f.name, head: xml.slice(0, start), tail: xml.slice(start + m[1].length), gz});
    }
    if (kit.old === undefined) throw new Error('That template has no Premiere project inside it.');
    const sample = '"str":"' + JSON.stringify(kit.old).slice(1, -1) + '"';
    if (definition.indexOf(sample) < 0) throw new Error('That template’s text control doesn’t show its words; the panel can’t fill it.');
    for (const f of files) {
      if (f.name === 'project.prgraphic') kit.files.push({name: f.name, inner});
      else if (f.name === 'definition.json') kit.files.push({name: f.name, definition: definition.split(sample).join('"str":"' + MARKER + '"')});
      else if (!/\.mp4$/i.test(f.name)) kit.files.push({name: f.name, b64: toBase64(f.data)});   // the preview video isn't needed
    }
    const info = (def.sourceInfoLocalized && def.sourceInfoLocalized[Object.keys(def.sourceInfoLocalized)[0]]) || {};
    const size = (info.framesize && info.framesize.size) || {};
    return {kit, info: {name: String(def.capsuleName || '').trim(), font, width: Number(size.x) || 0, height: Number(size.y) || 0}};
  }

  // ---- A caption's look, from the project as saved (Save as a style, Update this style) --------------------

  /* Scripts can't read the text inside a Premiere graphic on the timeline (its font, size, colour, and where it
     sits in the frame), but the saved project holds all of it: the clip's Text component (AE.ADBE Text), whose
     first parameter is the text record and the rest its transform. The project is XML of numbered objects:
     VideoClipTrackItem → (ComponentOwner) VideoComponentChain → Component → its Params; SubClip → Name. */
  const entities = t => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

  function objectsOf(xml) {
    const byId = new Map();
    const re = /<(\w+) ObjectID="(\d+)"[^>]*>/g;
    let m;
    while ((m = re.exec(xml))) {
      const close = xml.indexOf(`</${m[1]}>`, re.lastIndex);
      if (close < 0) continue;
      byId.set(m[2], {tag: m[1], start: m.index, open: re.lastIndex, close, end: close + m[1].length + 3});
    }
    return byId;
  }
  const inner = (xml, o) => xml.slice(o.open, o.close);
  const refIn = (text, tag) => { const m = text.match(new RegExp(`<${tag}[^>]*ObjectRef="(\\d+)"`)); return m ? m[1] : null; };

  // The text component's parameters of one object chain: [{index, id}] in order, or null.
  function textParams(xml, byId, chainId) {
    const chain = byId.get(chainId);
    if (!chain) return null;
    for (const m of inner(xml, chain).matchAll(/<Component Index="\d+" ObjectRef="(\d+)"/g)) {
      const comp = byId.get(m[1]);
      if (!comp || !/<MatchName>AE\.ADBE Text<\/MatchName>/.test(inner(xml, comp))) continue;
      return Array.from(inner(xml, comp).matchAll(/<Param Index="(\d+)" ObjectRef="(\d+)"/g), p => ({index: Number(p[1]), id: p[2]}));
    }
    return null;
  }

  /* The clip in a saved project with this name (and, if several have it, these start and end ticks): its text
     parameters as {index: {tag, body}} and its text record. Throws a message for the editor. */
  // Every clip on a timeline: its name, start and end ticks, and its chain of components.
  function clipItems(xml, byId) {
    const out = [];
    for (const [id, o] of byId) {
      if (o.tag !== 'VideoClipTrackItem') continue;
      const body = inner(xml, o);
      const sub = byId.get(refIn(body, 'SubClip'));
      const name = sub && (inner(xml, sub).match(/<Name>([\s\S]*?)<\/Name>/) || [])[1];
      const tick = tag => { const m = body.match(new RegExp(`<TrackItem[^>]*>[\\s\\S]*?<${tag}>(-?\\d+)</${tag}>`)); return m ? m[1] : '0'; };
      out.push({id, name: name === undefined ? null : entities(name), start: tick('Start'), end: tick('End'), chain: refIn(body, 'Components')});
    }
    return out;
  }

  /* The effects the editor added to a clip, exactly as Premiere saved them: each component with every object it
     refers to (its controls, keyframes, private data). A bought preset can hold more than the controls Premiere's
     API shows (the Mac, 2.8.2: the same visible settings, made by hand, didn't glow), so the style copies all of it.
     [{matchName, name, objects: [text], ids: [id], uids: [uid], params, keyframes, privateBytes}] */
  const BUILT_IN = /^AE\.ADBE (Text|Opacity|Motion|Graphic Group|Time Remapping)$/;
  function uidObjects(xml) {
    const byUid = new Map();
    const re = /<(\w+) ObjectUID="([0-9a-f-]+)"[^>]*>/g;
    let m;
    while ((m = re.exec(xml))) {
      const close = xml.indexOf(`</${m[1]}>`, re.lastIndex);
      if (close >= 0) byUid.set(m[2], {start: m.index, end: close + m[1].length + 3});
    }
    return byUid;
  }
  function clipEffectXml(xml, byId, chainId) {
    const chain = byId.get(chainId);
    if (!chain) return [];
    let byUid = null;
    const out = [];
    for (const m of inner(xml, chain).matchAll(/<Component Index="\d+" ObjectRef="(\d+)"/g)) {
      const comp = byId.get(m[1]);
      if (!comp) continue;
      const body = inner(xml, comp);
      const matchName = (body.match(/<MatchName>([^<]*)<\/MatchName>/) || [])[1] || '';
      if (!matchName || BUILT_IN.test(matchName)) continue;
      const ids = [], uids = [], seen = new Set(), queue = [m[1]];
      while (queue.length) {
        const id = queue.shift();
        if (seen.has(id)) continue;
        seen.add(id);
        let text;
        if (/^\d+$/.test(id)) { const o = byId.get(id); if (!o) continue; text = xml.slice(o.start, o.end); ids.push(id); }
        else {
          byUid = byUid || uidObjects(xml);
          const o = byUid.get(id);
          if (!o) continue;
          text = xml.slice(o.start, o.end); uids.push(id);
        }
        for (const r of text.matchAll(/ObjectRef="(\d+)"/g)) queue.push(r[1]);
        for (const r of text.matchAll(/ObjectURef="([0-9a-f-]+)"/g)) queue.push(r[1]);
      }
      const objects = ids.map(id => { const o = byId.get(id); return xml.slice(o.start, o.end); })
        .concat(uids.map(id => { const o = byUid.get(id); return xml.slice(o.start, o.end); }));
      const all = objects.join('');
      const priv = (body.match(/<PremiereFilterPrivateData[^>]*>([^<]*)</) || [])[1] || '';
      out.push({matchName, name: entities((body.match(/<DisplayName>([^<]*)<\/DisplayName>/) || [])[1] || matchName),
                objects, ids, uids, params: (body.match(/<Param Index=/g) || []).length,
                keyframes: (all.match(/<Keyframes>[^<]*\S/g) || []).length,
                privateBytes: Math.max(0, Math.floor(priv.replace(/\s/g, '').length * 3 / 4) - (priv.match(/=/g) || []).length)});
    }
    return out;
  }

  function clipTextLook(xml, want) {
    const byId = objectsOf(xml);
    let clips = clipItems(xml, byId).filter(c => c.name === want.name);
    if (clips.length > 1 && want.startTicks !== undefined)
      clips = clips.filter(c => c.start === String(want.startTicks) && c.end === String(want.endTicks));
    if (!clips.length) throw new Error('That caption isn’t in the project as last saved. Save the project (⌘S), then try again.');
    if (clips.length > 1) throw new Error('More than one clip in the saved project has that name and place; rename the one you mean, save, and try again.');
    const params = textParams(xml, byId, clips[0].chain);
    if (!params) throw new Error('That clip has no Premiere text in it. Select a caption (a text graphic), then try again.');
    const out = {};
    let record = null;
    const asRecord = (b64, index) => {
      const raw = fromBase64(b64);
      return raw.length > 16 && u32(raw, 8) === MAGIC ? {index, b64: b64.replace(/\s/g, ''), raw} : null;
    };
    for (const p of params) {
      const o = byId.get(p.id);
      if (!o) continue;
      const body = inner(xml, o);
      out[p.index] = {tag: o.tag, body};
      if (record) continue;
      // Any base64 value in the control (the record is the Source Text's start value)
      for (const v of body.matchAll(/<(\w+)[^>]*Encoding="base64"[^>]*>([A-Za-z0-9+/=\s]{40,})<\/\1>/g)) {
        record = asRecord(v[2], p.index);
        if (record) break;
      }
      /* An empty value with a BinaryHash: on the Mac (2.8.0) a caption whose words weren't edited had no record
         in its own control; the same data may be kept once elsewhere in the project under that hash. */
      if (!record) {
        for (const h of body.matchAll(/BinaryHash="([0-9a-f-]+)"/g)) {
          const re = new RegExp(`BinaryHash="${h[1]}"[^>]*>([A-Za-z0-9+/=\\s]{40,})<`, 'g');
          for (const v of xml.matchAll(re)) { record = asRecord(v[1], p.index); if (record) break; }
          if (record) break;
        }
      }
    }
    /* No record found: what the Source Text control holds instead, its tags and the sizes of their values (no
       words), for the report. The style keeps its own text look then. */
    let why = '';
    if (!record) {
      const first = params.length && byId.get(params[0].id);
      why = first ? `${first.tag}: ` + inner(xml, first).replace(/>([^<]{24,})</g, (m, c) => `>[${c.trim().length} chars]<`)
        .replace(/\s+/g, ' ').trim().slice(0, 600) : 'no controls';
    }
    return {params: out, record, why, effectXml: clipEffectXml(xml, byId, clips[0].chain)};
  }

  /* The caption's words in a text record: a referenced string that isn't a font name (BebasNeue-Regular) or
     another of the style's own strings; of several, the one that comes last (the panel adds a caption's words at
     the end of its record). */
  function recordWords(raw, base) {
    const own = base ? new Set(Array.from(recordStrings(fromBase64(base.record))).filter(t => t !== base.old)) : new Set();
    let best = null;
    for (let p = 12; p + 4 <= raw.length; p += 4) {
      const t = p + u32(raw, p);
      if (t < 12 || t + 4 > raw.length) continue;
      const len = u32(raw, t);
      if (!(len > 0 && len < 10000 && t + 4 + len < raw.length && raw[t + 4 + len] === 0)) continue;
      const text = utf8Strict(raw.subarray(t + 4, t + 4 + len));
      if (text === null || /[\u0000-\u0008�]/.test(text) || text === 'AnimationType' || own.has(text) || /^[A-Za-z0-9]+(-[A-Za-z0-9]+)+$/.test(text)) continue;
      if (!best || t > best.at) best = {at: t, text};
    }
    return best && best.text;
  }

  // The font name in a text record, for showing: a referenced string like BebasNeue-Regular.
  function recordFont(raw, words) {
    for (let p = 12; p + 4 <= raw.length; p += 4) {
      const t = p + u32(raw, p);
      if (t < 12 || t + 4 > raw.length) continue;
      const len = u32(raw, t);
      if (!(len > 2 && len < 100 && t + 4 + len < raw.length && raw[t + 4 + len] === 0)) continue;
      const text = utf8Strict(raw.subarray(t + 4, t + 4 + len));
      if (text !== null && text !== words && text !== 'AnimationType' && /^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$/.test(text)) return text;
    }
    return '';
  }

  /* A style's template with a caption's look: its text record (words, font, size, colour, box) and every other
     text parameter (position, scale, rotation, ...) taken from the caption, when the two line up (same parameter
     numbers, same kinds). Returns {kit, font, copied}. */
  /* The template's clip with these effects on it: their objects get new ObjectIDs (and UIDs) after the template's
     own, each component its own ID in the chain, and the chain lists them after the text. */
  function withEffects(xml, chainId, effects) {
    if (!effects.length) return {xml, effects: 0};
    const byId = objectsOf(xml);
    const chain = byId.get(chainId);
    const end = xml.lastIndexOf('</PremiereData>');
    if (!chain || end < 0 || end < chain.end) throw new Error('The style’s template can’t take effects (its clip wasn’t found).');
    let next = Math.max(0, ...Array.from(xml.matchAll(/ObjectID="(\d+)"/g), m => Number(m[1]))) + 1;
    const ids = new Map(), uids = new Map();
    for (const e of effects) {
      for (const id of e.ids) if (!ids.has(id)) ids.set(id, String(next++));
      for (const id of e.uids) if (!uids.has(id)) uids.set(id, uuid());
    }
    const chainText = inner(xml, chain);
    let compId = Math.max(3, ...Array.from(chainText.matchAll(/<Default\w+ComponentID>(\d+)</g), m => Number(m[1])));
    for (const m of chainText.matchAll(/<Component Index="\d+" ObjectRef="(\d+)"/g)) {
      const c = byId.get(m[1]);
      const id = c && inner(xml, c).match(/<ID>(\d+)<\/ID>/);
      if (id) compId = Math.max(compId, Number(id[1]));
    }
    let index = (chainText.match(/<Component Index=/g) || []).length;
    const renumber = text => text
      .replace(/(Object(?:ID|Ref))="(\d+)"/g, (m, k, id) => ids.has(id) ? `${k}="${ids.get(id)}"` : m)
      .replace(/(Object(?:UID|URef))="([0-9a-f-]+)"/g, (m, k, id) => uids.has(id) ? `${k}="${uids.get(id)}"` : m);
    const objects = [], refs = [];
    for (const e of effects) {
      e.objects.forEach((text, k) => {
        let t = renumber(text);
        if (k === 0) t = t.replace(/(<Component Version="\d+">[\s\S]*?<ID>)\d+(<\/ID>)/, `$1${++compId}$2`);
        objects.push('\t' + t + '\n');
      });
      refs.push(`\t\t\t\t<Component Index="${index++}" ObjectRef="${ids.get(e.ids[0])}"/>\n`);
    }
    let body = chainText;
    if (/<\/Components>/.test(body)) body = body.replace(/([ \t]*)<\/Components>/, m => refs.join('') + m);
    else body = body.replace(/([ \t]*)<\/ComponentChain>/, m => `\t\t\t<Components Version="1">\n${refs.join('')}\t\t\t</Components>\n` + m);
    const out = xml.slice(0, chain.open) + body + xml.slice(chain.close, end) + objects.join('') + xml.slice(end);
    return {xml: out, effects: effects.length};
  }

  // A template without effects added by 2.8.3: its clip's chain keeps the text alone. Returns the kit and how many
  // effects were taken out.
  function withoutEffects(kit) {
    const project = kit && kit.files && kit.files.reduce((all, f) => all.concat(f.inner || []), []).find(f => f.head !== undefined);
    if (!project) return {kit, removed: 0};
    const MARK = '\u0000MT-RECORD\u0000';
    const xml = project.head + MARK + project.tail;
    const byId = objectsOf(xml);
    const clip = clipItems(xml, byId).find(c => textParams(xml, byId, c.chain));
    if (!clip) return {kit, removed: 0};
    const effects = clipEffectXml(xml, byId, clip.chain);
    if (!effects.length) return {kit, removed: 0};
    const cut = [];
    for (const e of effects) for (const id of e.ids) { const o = byId.get(id); if (o) cut.push([o.start, o.end]); }
    if (effects.some(e => e.uids.length)) {
      const byUid = uidObjects(xml);
      for (const e of effects) for (const id of e.uids) { const o = byUid.get(id); if (o) cut.push([o.start, o.end]); }
    }
    const refs = new Set(effects.map(e => e.ids[0]));
    let out = xml;
    for (const [from, to] of cut.sort((a, b) => b[0] - a[0])) {
      const lineStart = out.lastIndexOf('\n', from) + 1;
      const pre = /^[ \t]*$/.test(out.slice(lineStart, from)) ? lineStart : from;
      const post = out[to] === '\n' ? to + 1 : to;
      out = out.slice(0, pre) + out.slice(post);
    }
    out = out.replace(/[ \t]*<Component Index="\d+" ObjectRef="(\d+)"\/>\n?/g, (m, id) => refs.has(id) ? '' : m);
    const at = out.indexOf(MARK);
    const clean = JSON.parse(JSON.stringify(kit));
    const target = clean.files.reduce((all, f) => all.concat(f.inner || []), []).find(f => f.head !== undefined);
    target.head = out.slice(0, at);
    target.tail = out.slice(at + MARK.length);
    return {kit: clean, removed: effects.length};
  }

  function restyleKit(kit, look) {
    const MARK = '\u0000MT-RECORD\u0000';
    const project = kit.files.reduce((all, f) => all.concat(f.inner || []), []).find(f => f.head !== undefined);
    const xml = project.head + MARK + project.tail;
    const byId = objectsOf(xml);
    const clip = clipItems(xml, byId).find(c => textParams(xml, byId, c.chain));
    const params = clip && textParams(xml, byId, clip.chain);
    if (!params) throw new Error('The style’s template has no text component to restyle.');
    // Without the caption's text record (see clipTextLook) the style keeps its own font, size and colour.
    const words = look.record ? recordWords(look.record.raw, kit) : null;
    if (look.record && !words) throw new Error('The caption’s words couldn’t be told apart in its text.');
    if (look.record) {
      try { rewriteRecord(look.record.raw, words, 'check'); }
      catch (e) { throw new Error(`The caption’s words can’t be swapped for others the usual way (${e.message})`); }
    }
    const recordIndex = look.record ? look.record.index : 0;   // the Source Text control is the first
    const edits = [];
    let copied = 0;
    for (const p of params) {
      if (p.index === recordIndex) continue;
      const o = byId.get(p.id), theirs = look.params[p.index];
      if (!o || !theirs) continue;
      if (theirs.tag !== o.tag) throw new Error('The caption’s text isn’t the same kind as the style’s; it can’t be copied across.');
      if (inner(xml, o) === theirs.body) continue;
      edits.push({from: o.open, to: o.close, body: theirs.body});
      copied++;
    }
    let out = xml;
    for (const e of edits.sort((a, b) => b.from - a.from)) out = out.slice(0, e.from) + e.body + out.slice(e.to);
    /* 2.8.3 put the effects into the template here (withEffects); on the Mac Premiere crashed after it, so the
       template stays the text alone. withEffects is kept for a later, tested try. */
    const carried = {effects: 0};
    const at = out.indexOf(MARK);
    const restyled = JSON.parse(JSON.stringify(kit));
    const target = restyled.files.reduce((all, f) => all.concat(f.inner || []), []).find(f => f.head !== undefined);
    target.head = out.slice(0, at);
    target.tail = out.slice(at + MARK.length);
    const fx = carried.effects;
    if (!look.record) return {kit: restyled, font: '', copied, words: null, textKept: true, effectsCarried: fx};
    Object.assign(restyled, {old: words, record: look.record.b64});
    return {kit: restyled, font: recordFont(look.record.raw, words), copied, words, effectsCarried: fx};
  }

  return {fromBase64, toBase64, utf8, crc32, gzipStored, zipStored, rewriteRecord, mogrtWithWords, identities, MAGIC,
          inflateRaw, gunzip, readZip, recordStrings, kitFromMogrt, clipTextLook, restyleKit, recordWords, utf8Text, withEffects, withoutEffects};
}));
