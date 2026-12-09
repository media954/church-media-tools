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

  return {fromBase64, toBase64, utf8, crc32, gzipStored, zipStored, rewriteRecord, mogrtWithWords, identities, MAGIC};
}));
