/* FileCraft Zip — read a ZIP archive, extract entries, and make a new ZIP.
   Uses the browser's DecompressionStream / CompressionStream ("deflate-raw").
   Browser and Node. API: window.FileCraftZip = { read, extract, make, gzip, gunzip, isZip } */
(function (root) {
  'use strict';

  const Hash = (typeof require === 'function' && typeof module !== 'undefined') ? require('./hash.js') : root.FileCraftHash;
  const MAX_ENTRY = 200 * 1024 * 1024;   // 200 MB per entry
  const MAX_TOTAL = 512 * 1024 * 1024;   // 512 MB for one extraction run

  const u16 = (b, o) => (b[o] | (b[o + 1] << 8)) >>> 0;
  const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
  function at(b, off, s) {
    if (off < 0 || off + s.length > b.length) return false;
    for (let i = 0; i < s.length; i++) if (b[off + i] !== s.charCodeAt(i)) return false;
    return true;
  }
  function isZip(bytes) {
    return !!bytes && (at(bytes, 0, 'PK\x03\x04') || at(bytes, 0, 'PK\x05\x06') || at(bytes, 0, 'PK\x07\x08'));
  }
  /* Legacy ZIP name encodings: entry names without the UTF-8 flag are often Shift-JIS,
     GBK, Big5 or EUC-KR. Decode with each candidate and keep the most likely text:
     common characters (tables from zip-legacy.js) and expected scripts score higher.
     Very short names can match more than one encoding; the best score wins. */
  const LEGACY_ENCODINGS = ['shift_jis', 'gbk', 'big5', 'euc-kr'];
  let legacySets = null;
  let hanCore = null;
  function legacyTables() {
    if (legacySets) return legacySets;
    const data = (typeof require === 'function' && typeof module !== 'undefined')
      ? (function () { try { return require('./zip-legacy.js'); } catch (e) { return null; } })()
      : root.FileCraftZipLegacy;
    if (!data || !data.S || !data.T || !data.K) return null;
    const idx = (s) => new Map(Array.from(s).map((ch, i) => [ch, i]));
    legacySets = { s: idx(data.S), t: idx(data.T), k: idx(data.K), n: (data.size || 1000) - 1 };
    return legacySets;
  }
  function legacyHanCore() {
    if (hanCore) return hanCore;
    const han = (typeof require === 'function' && typeof module !== 'undefined')
      ? (function () { try { return require('./names-han.js'); } catch (e) { return null; } })()
      : root.FileCraftNamesHan;
    if (!han || !han.HAN) return null;
    hanCore = new Set();
    for (let i = 0; i < han.HAN.length; i++) hanCore.add(han.HAN.charAt(i));
    return hanCore;
  }
  function legacyCharScore(ch, sets) {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) return (cp >= 0x20 && cp !== 0x7f) ? 1 : -8;
    if (cp >= 0x3040 && cp <= 0x30ff) return 2;                    // kana
    if (cp >= 0xff61 && cp <= 0xff9f) return 1.25;                 // half-width katakana
    if (cp >= 0xac00 && cp <= 0xd7a3) {                            // Hangul: common syllables score higher
      const k = sets.k.get(ch);
      return k === undefined ? 1 : 3 - k / sets.n;
    }
    if (cp >= 0x4e00 && cp <= 0x9fff) {
      const si = sets.s.get(ch), ti = sets.t.get(ch);
      if (si !== undefined || ti !== undefined) {                  // common Han: more common scores higher
        const at = Math.min(si === undefined ? sets.n : si, ti === undefined ? sets.n : ti);
        return 3 - at / sets.n;
      }
      const core = legacyHanCore();
      return core ? (core.has(ch) ? 1 : -3) : 0;
    }
    return -2;
  }
  function legacyScore(text, sets) {
    let score = 0, n = 0;
    for (const ch of text) { score += legacyCharScore(ch, sets); n++; }
    return n ? score / n : -99;
  }
  function win1252Score(text) {
    let score = 0, n = 0;
    for (const ch of text) {
      const cp = ch.codePointAt(0); n++;
      if (cp < 0x80) score += (cp >= 0x20 && cp !== 0x7f) ? 1 : -8;
      else if (cp >= 0xc0 && cp <= 0xff) score += 1;
      else if (cp >= 0xa0 && cp <= 0xbf) score -= 3;
      else score -= 8;
    }
    return n ? score / n : -99;
  }
  function tryDecode(label, slice) {
    try { return new TextDecoder(label, { fatal: true }).decode(slice); } catch (e) { return null; }
  }
  function nameCandidates(slice, sets) {
    const out = [];
    for (const label of LEGACY_ENCODINGS) {
      const text = tryDecode(label, slice);
      if (text === null) continue;
      out.push({ label, text, score: legacyScore(text, sets) });
    }
    return out;
  }
  /* One encoding per archive: short names that fit more than one encoding are
     decoded with the encoding that fits all the other names in the archive. */
  function legacyLabelFor(bytes, raws) {
    const sets = legacyTables();
    if (!sets || !raws || !raws.length) return '';
    let best = null;
    let legacyNames = 0;
    for (const r of raws) if (tryDecode('utf-8', bytes.subarray(r.nameOff, r.nameOff + r.nameLen)) === null) legacyNames++;
    if (legacyNames < 2) return '';
    for (const label of LEGACY_ENCODINGS) {
      let sum = 0, n = 0, dec = 0;
      for (const r of raws) {
        const slice = bytes.subarray(r.nameOff, r.nameOff + r.nameLen);
        if (tryDecode('utf-8', slice) !== null) continue;
        const text = tryDecode(label, slice);
        if (text === null) continue;
        dec++;
        for (const ch of text) { sum += legacyCharScore(ch, sets); n++; }
      }
      if (!dec || !n) continue;
      const score = sum / n;
      if (!best || score > best.score) best = { label, score };
    }
    return best ? best.label : '';
  }
  /* Non-ASCII and Han counts for short-name rules. */
  function nonAsciiCount(text) {
    let n = 0;
    for (const ch of text) if (ch.codePointAt(0) >= 0x80) n++;
    return n;
  }
  function halfKanaCount(text) {
    let n = 0;
    for (const ch of text) { const cp = ch.codePointAt(0); if (cp >= 0xff61 && cp <= 0xff9f) n++; }
    return n;
  }
  function hanAvgScore(text, sets) {
    let sum = 0, n = 0;
    for (const ch of text) {
      const cp = ch.codePointAt(0);
      if (cp >= 0x4e00 && cp <= 0x9fff) { sum += legacyCharScore(ch, sets); n++; }
    }
    return n ? sum / n : -99;
  }
  function nonAsciiScore(text, sets) {
    let sum = 0, n = 0;
    for (const ch of text) {
      if (ch.codePointAt(0) >= 0x80) { sum += legacyCharScore(ch, sets); n++; }
    }
    return n ? sum / n : -99;
  }
  function decodeName(bytes, start, len, utf8, archiveLabel) {
    const slice = bytes.subarray(start, start + len);
    if (utf8) { try { return new TextDecoder('utf-8').decode(slice); } catch (e) { /* fall through */ } }
    const plain = tryDecode('utf-8', slice);
    const win = new TextDecoder('windows-1252').decode(slice);
    const sets = legacyTables();
    if (!sets) return plain !== null ? plain : win;
    const cands = nameCandidates(slice, sets);
    let best = null;
    for (const c of cands) if (!best || c.score > best.score) best = c;
    if (plain !== null) {
      /* Bytes that read as UTF-8 can also be one legacy character (GBK 小 is D0 A1,
         which is UTF-8 for Cyrillic С). Keep UTF-8 when it has a 3-byte character
         or when no legacy encoding gives common characters. */
      let high = false;
      for (let i = 0; i < slice.length; i++) if (slice[i] >= 0xe0) { high = true; break; }
      if (high || !best || nonAsciiScore(best.text, sets) < 2.5) return plain;
    }
    if (!best) return plain !== null ? plain : win;
    /* Half-width katakana name: prefer it over a decode that yields only rare Han characters. */
    if (hanAvgScore(best.text, sets) < 2.5 && nonAsciiCount(best.text) === hanCount(best.text)) {
      const kana = cands.find((c) => c.label === 'shift_jis' && halfKanaCount(c.text) >= 2 && halfKanaCount(c.text) === nonAsciiCount(c.text));
      if (kana) best = kana;
    }
    /* Short names: the encoding that fits the other names in the archive wins when it is close. */
    if (archiveLabel) {
      const arch = cands.find((c) => c.label === archiveLabel);
      const margin = nonAsciiCount(best.text) <= 4 ? 0.5 : 0.15;
      if (arch && arch.score >= best.score - margin) best = arch;
    }
    return (best.score > 0.6 && best.score > win1252Score(win) + 0.05) ? best.text : win;
  }
  function hanCount(text) {
    let n = 0;
    for (const ch of text) { const cp = ch.codePointAt(0); if (cp >= 0x4e00 && cp <= 0x9fff) n++; }
    return n;
  }
  function dosDate(date, time) {
    return new Date(1980 + (date >> 9), ((date >> 5) & 15) - 1, date & 31, time >> 11, (time >> 5) & 63, (time & 31) * 2);
  }
  function dosNow() {
    const d = new Date();
    const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    return { date, time };
  }

  /* ---------- read the central directory ---------- */
  function read(bytes) {
    if (!bytes || bytes.length < 22) throw new Error('Not a ZIP file: too short.');
    let eocd = -1;
    const stop = Math.max(0, bytes.length - 65557);
    for (let i = bytes.length - 22; i >= stop; i--) {
      if (at(bytes, i, 'PK\x05\x06')) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Not a ZIP file: no end-of-central-directory record.');
    let count = u16(bytes, eocd + 10);
    let cdSize = u32(bytes, eocd + 12);
    let cdOff = u32(bytes, eocd + 16);
    const commentLen = u16(bytes, eocd + 20);
    let zip64 = false;
    if (count === 0xFFFF || cdOff === 0xFFFFFFFF || cdSize === 0xFFFFFFFF) {
      // ZIP64 end of central directory locator sits just before the EOCD record
      const loc = eocd - 20;
      if (loc >= 0 && at(bytes, loc, 'PK\x06\x07')) {
        const z64 = Number(u64(bytes, loc + 8));
        if (z64 + 56 <= bytes.length && at(bytes, z64, 'PK\x06\x06')) {
          count = Number(u64(bytes, z64 + 32));
          cdSize = Number(u64(bytes, z64 + 40));
          cdOff = Number(u64(bytes, z64 + 48));
          zip64 = true;
        }
      }
    }
    const raws = [];
    let p = cdOff;
    const end = Math.min(bytes.length, cdOff + cdSize);
    for (let i = 0; i < count; i++) {
      if (p + 46 > end || !at(bytes, p, 'PK\x01\x02')) break;
      raws.push({
        nameOff: p + 46, flags: u16(bytes, p + 8), method: u16(bytes, p + 10), time: u16(bytes, p + 12), date: u16(bytes, p + 14),
        crc: u32(bytes, p + 16), csize: u32(bytes, p + 20), usize: u32(bytes, p + 24),
        nameLen: u16(bytes, p + 28), extraLen: u16(bytes, p + 30), commentLenE: u16(bytes, p + 32), localOff: u32(bytes, p + 42),
      });
      p += 46 + raws[raws.length - 1].nameLen + raws[raws.length - 1].extraLen + raws[raws.length - 1].commentLenE;
    }
    const archiveLabel = legacyLabelFor(bytes, raws);
    const entries = [];
    for (const r of raws) {
      const name = decodeName(bytes, r.nameOff, r.nameLen, (r.flags & 0x800) !== 0, archiveLabel);
      let csize = r.csize, usize = r.usize, localOff = r.localOff;
      // ZIP64 extra field
      if (csize === 0xFFFFFFFF || usize === 0xFFFFFFFF || localOff === 0xFFFFFFFF) {
        let e = r.nameOff + r.nameLen;
        const eEnd = e + r.extraLen;
        while (e + 4 <= eEnd) {
          const id = u16(bytes, e), sz = u16(bytes, e + 2);
          if (id === 0x0001) {
            let q = e + 4;
            if (usize === 0xFFFFFFFF && q + 8 <= e + 4 + sz) { usize = Number(u64(bytes, q)); q += 8; }
            if (csize === 0xFFFFFFFF && q + 8 <= e + 4 + sz) { csize = Number(u64(bytes, q)); q += 8; }
            if (localOff === 0xFFFFFFFF && q + 8 <= e + 4 + sz) { localOff = Number(u64(bytes, q)); q += 8; }
            break;
          }
          e += 4 + sz;
        }
      }
      entries.push({
        i: entries.length, name, method: r.method, flags: r.flags, crc: r.crc, csize, size: usize, date: dosDate(r.date, r.time),
        dir: name.endsWith('/'), encrypted: (r.flags & 1) !== 0, offset: localOff,
        ratio: usize ? Math.round((1 - csize / usize) * 100) : 0,
      });
    }
    return { entries, count: entries.length, comment: decodeName(bytes, eocd + 22, Math.min(commentLen, 256), true), zip64, size: bytes.length };
  }
  function u64(b, o) {
    const lo = u32(b, o), hi = u32(b, o + 4);
    return hi * 4294967296 + lo;
  }

  /* ---------- inflate raw deflate ---------- */
  async function inflateRaw(data, maxBytes) {
    if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot decompress deflate data (no DecompressionStream).');
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const reader = stream.getReader();
    const chunks = [];
    let total = 0;
    const cap = maxBytes || MAX_ENTRY;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > cap) { try { await reader.cancel(); } catch (e) { /* ignore */ } throw new Error('Entry is larger than the ' + Math.round(cap / 1048576) + ' MB safety limit.'); }
      chunks.push(value);
    }
    const out = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) { out.set(c, off); off += c.byteLength; }
    return out;
  }

  async function extract(bytes, entry, maxBytes) {
    if (entry.dir) return new Uint8Array(0);
    if (entry.encrypted) throw new Error('This entry is password protected. FileCraft cannot decrypt it.');
    if (!at(bytes, entry.offset, 'PK\x03\x04')) throw new Error('The ZIP entry header is damaged or missing.');
    const nameLen = u16(bytes, entry.offset + 26);
    const extraLen = u16(bytes, entry.offset + 28);
    const start = entry.offset + 30 + nameLen + extraLen;
    const raw = bytes.subarray(start, start + entry.csize);
    if (entry.method === 0) {
      const out = new Uint8Array(raw.length);
      out.set(raw);
      return out;
    }
    if (entry.method === 8) {
      const out = await inflateRaw(raw, maxBytes || MAX_ENTRY);
      return out;
    }
    throw new Error('Compression method ' + entry.method + ' is not supported (only store and deflate).');
  }

  /* ---------- write a new ZIP (store or deflate) ---------- */
  async function deflateRaw(data) {
    if (typeof CompressionStream === 'undefined') return null;
    try {
      const buf = await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer();
      return new Uint8Array(buf);
    } catch (e) { return null; }
  }
  async function make(files, opts) {
    opts = opts || {};
    const useDeflate = !!opts.deflate;
    const { date, time } = dosNow();
    const te = new TextEncoder();
    const parts = [];
    const central = [];
    let offset = 0;
    for (const f of files) {
      const name = String(f.name || 'file').replace(/^\/+/, '');
      const nameBytes = te.encode(name);
      let data = f.data instanceof Uint8Array ? f.data : new Uint8Array(f.data);
      const crc = Hash.crc32(data);
      let method = 0, store = data;
      if (useDeflate && data.length > 64) {
        const z = await deflateRaw(data);
        if (z && z.length < data.length) { method = 8; store = z; }
      }
      const local = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(local.buffer);
      local.set([0x50, 0x4B, 0x03, 0x04], 0);
      lv.setUint16(4, 20, true);            // version needed
      lv.setUint16(6, 0x0800, true);        // UTF-8 names
      lv.setUint16(8, method, true);
      lv.setUint16(10, time, true); lv.setUint16(12, date, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, store.length, true);
      lv.setUint32(22, data.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      local.set(nameBytes, 30);
      parts.push(local, store);
      central.push({ nameBytes, method, time, date, crc, csize: store.length, usize: data.length, offset });
      offset += local.length + store.length;
    }
    const cstart = offset;
    for (const c of central) {
      const h = new Uint8Array(46 + c.nameBytes.length);
      const dv = new DataView(h.buffer);
      h.set([0x50, 0x4B, 0x01, 0x02], 0);
      dv.setUint16(4, 20, true);             // made by
      dv.setUint16(6, 20, true);             // needed
      dv.setUint16(8, 0x0800, true);         // UTF-8
      dv.setUint16(10, c.method, true);
      dv.setUint16(12, c.time, true); dv.setUint16(14, c.date, true);
      dv.setUint32(16, c.crc, true);
      dv.setUint32(20, c.csize, true);
      dv.setUint32(24, c.usize, true);
      dv.setUint16(28, c.nameBytes.length, true);
      dv.setUint32(42, c.offset, true);
      h.set(c.nameBytes, 46);
      parts.push(h);
      offset += h.length;
    }
    const csize = offset - cstart;
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    eocd.set([0x50, 0x4B, 0x05, 0x06], 0);
    ev.setUint16(8, central.length, true);
    ev.setUint16(10, central.length, true);
    ev.setUint32(12, csize, true);
    ev.setUint32(16, cstart, true);
    parts.push(eocd);
    const out = new Uint8Array(offset + 22);
    let p = 0;
    for (const part of parts) { out.set(part, p); p += part.length; }
    return out;
  }

  /* ---------- gzip ---------- */
  async function gunzip(bytes, maxBytes) {
    if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot decompress gzip (no DecompressionStream).');
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    const reader = stream.getReader();
    const chunks = []; let total = 0;
    const cap = maxBytes || MAX_TOTAL;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > cap) { try { await reader.cancel(); } catch (e) { /* ignore */ } throw new Error('Unpacked data is larger than the ' + Math.round(cap / 1048576) + ' MB safety limit.'); }
      chunks.push(value);
    }
    const out = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) { out.set(c, off); off += c.byteLength; }
    return out;
  }
  async function gzip(bytes) {
    const buf = await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
    return new Uint8Array(buf);
  }

  const api = { read, extract, make, gzip, gunzip, isZip, MAX_ENTRY, MAX_TOTAL };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FileCraftZip = api;
})(typeof window !== 'undefined' ? window : globalThis);
