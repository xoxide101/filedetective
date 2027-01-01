/* FileCraft — tag writing, text functions and name masks.
   Writes tags into the bytes of MP3 (ID3v2.3/2.4), FLAC (Vorbis comments) and MP4/M4A (iTunes atoms).
   Functions change tag text; Actions are lists of functions; masks make a file name from tags and tags from a file name.
   All functions are pure: input bytes go in, new bytes come out. The caller writes the result to disk. */
(function (root) {
  'use strict';

  const FIELDS = ['title', 'artist', 'albumArtist', 'album', 'track', 'disc', 'year', 'genre', 'comment', 'composer', 'bpm'];
  const ALL_FIELDS = FIELDS.concat(['label', 'catno', 'copyright']);
  const FIELD_LABELS = { title: 'Title', artist: 'Artist', albumArtist: 'Album artist', album: 'Album', track: 'Track', disc: 'Disc', year: 'Year', genre: 'Genre', comment: 'Comment', composer: 'Composer', bpm: 'BPM', label: 'Label', catno: 'Record number', copyright: 'Copyright' };

  function str(v) { return v == null ? '' : String(v); }
  function u8(v) { return v instanceof Uint8Array ? v : new Uint8Array(v); }
  function concat(list) {
    let n = 0;
    for (const a of list) n += a.length;
    const out = new Uint8Array(n);
    let p = 0;
    for (const a of list) { out.set(a, p); p += a.length; }
    return out;
  }
  function utf8(s) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(s);
    const t = unescape(encodeURIComponent(s));
    const out = new Uint8Array(t.length);
    for (let i = 0; i < t.length; i++) out[i] = t.charCodeAt(i);
    return out;
  }
  function utf8Decode(b, s, e) {
    const part = b.subarray ? b.subarray(s, e) : b.slice(s, e);
    try { return new TextDecoder('utf-8').decode(part); } catch (x) { let o = ''; for (let i = s; i < e; i++) o += String.fromCharCode(b[i]); return o; }
  }
  function latin1Bytes(s) {
    const t = str(s);
    const out = new Uint8Array(t.length);
    for (let i = 0; i < t.length; i++) out[i] = t.charCodeAt(i) & 0xff;
    return out;
  }
  function be32(n) { return new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]); }
  function le32(n) { return new Uint8Array([n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]); }
  function syncsafeBytes(n) { return new Uint8Array([(n >>> 21) & 127, (n >>> 14) & 127, (n >>> 7) & 127, n & 127]); }
  function syncSafeAt(b, o) { return ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f); }
  function clean(v) {
    const s = str(v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
    return s.length > 300 ? s.slice(0, 300).trim() : s;
  }
  function cleanAll(tags) {
    const out = {};
    for (const k of ALL_FIELDS) { const v = clean(tags && tags[k]); if (v) out[k] = v; }
    return out;
  }

  /* ---------- ID3v2 (MP3) ---------- */
  const ID3_MANAGED = ['TIT2', 'TT2', 'TPE1', 'TP1', 'TPE2', 'TP2', 'TALB', 'TAL', 'TRCK', 'TRK', 'TPOS', 'TPA', 'TDRC', 'TYER', 'TYE', 'TDAT', 'TCON', 'TCO', 'TPUB', 'TCOM', 'TCM', 'TBPM', 'TBP', 'TCOP', 'COMM', 'COM'];
  const ID3_IDS = { title: 'TIT2', artist: 'TPE1', albumArtist: 'TPE2', album: 'TALB', track: 'TRCK', disc: 'TPOS', year: 'TDRC', genre: 'TCON', label: 'TPUB', copyright: 'TCOP', comment: 'COMM', composer: 'TCOM', bpm: 'TBPM' };
  function utf16leBytes(s) {
    const t = str(s);
    const b = new Uint8Array(2 * t.length);
    for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); b[i * 2] = c & 255; b[i * 2 + 1] = (c >> 8) & 255; }
    return b;
  }
  function id3RawFrame(id, data, ver) {
    const h = new Uint8Array(10);
    for (let i = 0; i < 4; i++) h[i] = id.charCodeAt(i);
    h.set(ver === 4 ? syncsafeBytes(data.length) : be32(data.length), 4);
    return concat([h, data]);
  }
  function id3TextFrame(id, value, ver) {
    let data;
    if (/^[\x00-\xFF]*$/.test(value)) data = concat([new Uint8Array([0]), latin1Bytes(value)]);
    else data = concat([new Uint8Array([1, 0xFF, 0xFE]), utf16leBytes(value)]);
    return id3RawFrame(id, data, ver);
  }
  function id3CommFrame(value, ver) {
    let data;
    if (/^[\x00-\xFF]*$/.test(value)) data = concat([new Uint8Array([0]), latin1Bytes('eng'), new Uint8Array([0]), latin1Bytes(value)]);
    else data = concat([new Uint8Array([1]), latin1Bytes('eng'), new Uint8Array([0, 0, 0xFF, 0xFE]), utf16leBytes(value)]);
    return id3RawFrame('COMM', data, ver);
  }
  function id3Existing(buf) {
    if (!(buf.length >= 10 && buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33)) return { size: 0, ver: 0, frames: [] };
    const ver = buf[3], flags = buf[5], size = syncSafeAt(buf, 6);
    const end = Math.min(buf.length, 10 + size);
    const frames = [];
    if (ver === 3 || ver === 4) {
      let p = 10;
      if (flags & 0x40) {
        if (ver === 4) p += syncSafeAt(buf, p);
        else if (p + 4 <= end) p += 4 + (((buf[p] << 24) | (buf[p + 1] << 16) | (buf[p + 2] << 8) | buf[p + 3]) >>> 0);
      }
      let guard = 0;
      while (p + 10 <= end && guard++ < 4000) {
        const id = String.fromCharCode(buf[p], buf[p + 1], buf[p + 2], buf[p + 3]);
        if (!/^[A-Z0-9]{4}$/.test(id)) break;
        const fsz = ver === 4 ? syncSafeAt(buf, p + 4) : (((buf[p + 4] << 24) | (buf[p + 5] << 16) | (buf[p + 6] << 8) | buf[p + 7]) >>> 0);
        if (fsz <= 0 || p + 10 + fsz > end + 4) break;
        if (ID3_MANAGED.indexOf(id) < 0) frames.push(buf.subarray(p, Math.min(end, p + 10 + fsz)));
        p += 10 + fsz;
      }
    }
    let after = 10 + size;
    if (ver === 4 && (flags & 0x10) && after + 10 <= buf.length && buf[after] === 0x33) after += 10;
    return { size: Math.min(buf.length, after), ver: ver, frames: frames };
  }
  function writeId3(buf, tags) {
    const ex = id3Existing(buf);
    const ver = ex.ver === 4 ? 4 : 3;
    const parts = [];
    for (const k of ALL_FIELDS) {
      const id = ID3_IDS[k];
      if (!id) continue;
      const v = clean(tags && tags[k]);
      if (!v) continue;
      parts.push(id === 'COMM' ? id3CommFrame(v, ver) : id3TextFrame(id, v, ver));
    }
    for (const f of ex.frames) parts.push(f);
    const body = concat(parts);
    const tag = concat([new Uint8Array([0x49, 0x44, 0x33, ver, 0, 0]), syncsafeBytes(body.length), body]);
    return concat([tag, buf.subarray(ex.size)]);
  }

  /* ---------- FLAC (Vorbis comments) ---------- */
  const VORBIS = { title: 'TITLE', artist: 'ARTIST', albumArtist: 'ALBUMARTIST', album: 'ALBUM', track: 'TRACKNUMBER', disc: 'DISCNUMBER', year: 'DATE', genre: 'GENRE', label: 'LABEL', catno: 'CATALOGNUMBER', copyright: 'COPYRIGHT', comment: 'COMMENT', composer: 'COMPOSER', bpm: 'BPM' };
  function writeFlac(buf, tags) {
    let p = 4;
    const blocks = [];
    while (p + 4 <= buf.length) {
      const hdr = buf[p], last = !!(hdr & 0x80), type = hdr & 0x7f;
      const len = (buf[p + 1] << 16) | (buf[p + 2] << 8) | buf[p + 3];
      if (p + 4 + len > buf.length) return null;
      blocks.push({ type: type, data: buf.subarray(p + 4, p + 4 + len) });
      p += 4 + len;
      if (last) break;
    }
    if (!blocks.length || blocks[0].type !== 0) return null;
    const audio = buf.subarray(p);
    const managed = {};
    for (const k of Object.keys(VORBIS)) managed[VORBIS[k]] = true;
    const old = blocks.find((b) => b.type === 4);
    let vendor = 'FileCraft', keep = [];
    if (old) {
      const d = old.data;
      const rd = (a) => ((d[a] | (d[a + 1] << 8) | (d[a + 2] << 16) | (d[a + 3] << 24)) >>> 0);
      let q = 0;
      if (q + 4 <= d.length) {
        const vl = rd(q); q += 4;
        if (q + vl <= d.length) { vendor = utf8Decode(d, q, q + vl) || vendor; q += vl; }
      }
      if (q + 4 <= d.length) {
        const n = rd(q); q += 4;
        for (let i = 0; i < n && q + 4 <= d.length; i++) {
          const l = rd(q); q += 4;
          if (q + l > d.length) break;
          const s = utf8Decode(d, q, q + l); q += l;
          const eq = s.indexOf('=');
          if (eq <= 0) continue;
          const key = s.slice(0, eq).toUpperCase().replace(/[_ ]/g, '');
          if (!managed[key]) keep.push(s);
        }
      }
    }
    const list = keep.slice();
    for (const k of ALL_FIELDS) {
      const v = clean(tags && tags[k]);
      if (v) list.push(VORBIS[k] + '=' + v);
    }
    const vb = utf8(vendor);
    const parts = [le32(vb.length), vb, le32(list.length)];
    for (const s of list) { const b = utf8(s); parts.push(le32(b.length), b); }
    const vc = concat(parts);
    if (vc.length > 0xffffff) return null;
    const outBlocks = blocks.map((b) => (b.type === 4 ? { type: 4, data: vc } : b));
    if (!old) outBlocks.splice(1, 0, { type: 4, data: vc });
    const out = [new Uint8Array([0x66, 0x4c, 0x61, 0x43])];
    outBlocks.forEach((b, i) => {
      const head = new Uint8Array([b.type | (i === outBlocks.length - 1 ? 0x80 : 0), (b.data.length >> 16) & 255, (b.data.length >> 8) & 255, b.data.length & 255]);
      out.push(head, b.data);
    });
    out.push(audio);
    return concat(out);
  }

  /* ---------- MP4 / M4A (iTunes atoms) ---------- */
  const MP4_MANAGED = { title: '\u00A9nam', artist: '\u00A9ART', albumArtist: 'aART', album: '\u00A9alb', track: 'trkn', disc: 'disk', year: '\u00A9day', genre: '\u00A9gen', copyright: '\u00A9cpy', comment: '\u00A9cmt', composer: '\u00A9wrt', bpm: 'tmpo' };
  function atoms(b, start, end) {
    const out = [];
    let p = start, guard = 0;
    while (p + 8 <= end && guard++ < 20000) {
      let size = ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;
      const type = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]);
      let hdr = 8;
      if (size === 1) {
        if (p + 16 > end) break;
        const hi = ((b[p + 8] << 24) | (b[p + 9] << 16) | (b[p + 10] << 8) | b[p + 11]) >>> 0;
        const lo = ((b[p + 12] << 24) | (b[p + 13] << 16) | (b[p + 14] << 8) | b[p + 15]) >>> 0;
        size = hi * 4294967296 + lo;
        hdr = 16;
      } else if (size === 0) size = end - p;
      if (size < hdr || p + size > end) break;
      out.push({ type: type, start: p, hdr: hdr, size: size, end: p + size });
      p += size;
    }
    return out;
  }
  function atomBytes(type, payload) { return concat([be32(8 + payload.length), latin1Bytes(type), payload]); }
  function dataAtom(kind, payload) { return concat([be32(16 + payload.length), latin1Bytes('data'), be32(kind), new Uint8Array([0, 0, 0, 0]), payload]); }
  function readMp4Pair(b, atom) {
    const kids = atoms(b, atom.start + atom.hdr, atom.end);
    for (const k of kids) {
      if (k.type !== 'data' || k.end - k.start < 16) continue;
      const p = k.start + k.hdr + 8;
      const avail = k.end - p;
      return { num: avail >= 4 ? ((b[p + 2] << 8) | b[p + 3]) : 0, total: avail >= 6 ? ((b[p + 4] << 8) | b[p + 5]) : 0 };
    }
    return { num: 0, total: 0 };
  }
  function mp4EntryFor(field, value, key, buf, oldAtom) {
    if (key === 'trkn' || key === 'disk') {
      const old = oldAtom ? readMp4Pair(buf, oldAtom) : { num: 0, total: 0 };
      const m = value.match(/(\d+)(?:\s*\/\s*(\d+))?/);
      const num = m ? Number(m[1]) : 0;
      const total = m && m[2] ? Number(m[2]) : old.total || 0;
      if (key === 'trkn') return atomBytes('trkn', dataAtom(0, new Uint8Array([0, 0, (num >> 8) & 255, num & 255, (total >> 8) & 255, total & 255, 0, 0])));
      return atomBytes('disk', dataAtom(0, new Uint8Array([0, 0, (num >> 8) & 255, num & 255, (total >> 8) & 255, total & 255])));
    }
    if (key === 'tmpo') {
      const n = Math.max(0, Math.min(65535, parseInt(value, 10) || 0));
      return atomBytes('tmpo', dataAtom(21, new Uint8Array([(n >> 8) & 255, n & 255])));
    }
    return atomBytes(key, dataAtom(1, utf8(value)));
  }
  function rebuildIlst(b, ilst, tags) {
    const existing = ilst ? atoms(b, ilst.start + ilst.hdr, ilst.end) : [];
    const managedKeys = {};
    for (const k of Object.keys(MP4_MANAGED)) managedKeys[MP4_MANAGED[k]] = k;
    const out = [], seen = {};
    for (const a of existing) {
      const field = managedKeys[a.type];
      if (!field) { out.push(b.subarray(a.start, a.end)); continue; }
      seen[field] = true;
      const v = clean(tags && tags[field]);
      if (!v) continue;
      out.push(mp4EntryFor(field, v, a.type, b, a));
    }
    for (const k of ALL_FIELDS) {
      if (seen[k]) continue;
      const key = MP4_MANAGED[k];
      if (!key) continue;
      const v = clean(tags && tags[k]);
      if (v) out.push(mp4EntryFor(k, v, key, b, null));
    }
    return atomBytes('ilst', concat(out));
  }
  function makeMetaIlst(tags) {
    const hdlr = atomBytes('hdlr', concat([be32(0), be32(0), latin1Bytes('mdir'), latin1Bytes('appl'), new Uint8Array(12), new Uint8Array([0])]));
    return atomBytes('meta', concat([new Uint8Array([0, 0, 0, 0]), hdlr, rebuildIlst(null, null, tags)]));
  }
  function rewriteAtomForTags(b, a, tags) {
    if (a.type === 'ilst') return rebuildIlst(b, a, tags);
    let kids = null, extra = new Uint8Array(0);
    if (a.type === 'moov' || a.type === 'udta' || a.type === 'trak' || a.type === 'mdia' || a.type === 'minf' || a.type === 'stbl') {
      kids = atoms(b, a.start + a.hdr, a.end);
    } else if (a.type === 'meta') {
      const cs = a.start + a.hdr;
      let bodyStart = cs;
      if (cs + 4 <= a.end && !b[cs] && !b[cs + 1] && !b[cs + 2] && !b[cs + 3]) { bodyStart = cs + 4; extra = b.subarray(cs, cs + 4); }
      kids = atoms(b, bodyStart, a.end);
    } else return null;
    const parts = [];
    let changed = false;
    for (const k of kids) {
      let next = null;
      if (k.type === 'ilst' || k.type === 'trak' || k.type === 'mdia' || k.type === 'minf' || k.type === 'stbl' || k.type === 'udta' || k.type === 'meta') next = rewriteAtomForTags(b, k, tags);
      if (next) { parts.push(next); changed = true; }
      else parts.push(b.subarray(k.start, k.end));
    }
    if (a.type === 'moov' && !kids.some((k) => k.type === 'udta')) { parts.push(atomBytes('udta', makeMetaIlst(tags))); changed = true; }
    else if (a.type === 'udta' && !kids.some((k) => k.type === 'meta')) { parts.push(makeMetaIlst(tags)); changed = true; }
    else if (a.type === 'meta' && !kids.some((k) => k.type === 'ilst')) { parts.push(rebuildIlst(b, null, tags)); changed = true; }
    if (!changed) return null;
    return atomBytes(a.type, concat([extra].concat(parts)));
  }
  function walkShift(b, start, end, delta) {
    const kids = atoms(b, start, end);
    const parts = [];
    for (const k of kids) {
      if (k.type === 'stco' || k.type === 'co64') {
        const ps = k.start + k.hdr, pe = k.end;
        if (ps + 8 > pe) { parts.push(b.subarray(k.start, k.end)); continue; }
        const count = ((b[ps + 4] << 24) | (b[ps + 5] << 16) | (b[ps + 6] << 8) | b[ps + 7]) >>> 0;
        const out = [atomBytes(k.type, concat([b.subarray(ps, ps + 8)]))];
        const payload = [b.subarray(ps, ps + 8)];
        let q = ps + 8;
        for (let i = 0; i < count && q < pe; i++) {
          if (k.type === 'stco') {
            if (q + 4 > pe) break;
            const v = (((b[q] << 24) | (b[q + 1] << 16) | (b[q + 2] << 8) | b[q + 3]) >>> 0) + delta;
            payload.push(be32(v >>> 0));
            q += 4;
          } else {
            if (q + 8 > pe) break;
            const hi = (((b[q] << 24) | (b[q + 1] << 16) | (b[q + 2] << 8) | b[q + 3]) >>> 0);
            const lo = (((b[q + 4] << 24) | (b[q + 5] << 16) | (b[q + 6] << 8) | b[q + 7]) >>> 0);
            const v = hi * 4294967296 + lo + delta;
            const vh = Math.floor(v / 4294967296) >>> 0, vl = (v % 4294967296) >>> 0;
            payload.push(be32(vh), be32(vl));
            q += 8;
          }
        }
        parts.push(atomBytes(k.type, concat(payload)));
      } else if (k.type === 'moov' || k.type === 'trak' || k.type === 'mdia' || k.type === 'minf' || k.type === 'stbl' || k.type === 'edts' || k.type === 'dinf') {
        parts.push(atomBytes(k.type, walkShift(b, k.start + k.hdr, k.end, delta)));
      } else {
        parts.push(b.subarray(k.start, k.end));
      }
    }
    if (!parts.length) return b.subarray(start, end);
    return concat(parts);
  }
  function writeMp4(buf, tags) {
    const top = atoms(buf, 0, buf.length);
    if (!top.length) return null;
    const moov = top.find((a) => a.type === 'moov');
    if (!moov) return null;
    let newMoov = rewriteAtomForTags(buf, moov, tags);
    if (!newMoov) newMoov = buf.subarray(moov.start, moov.end);
    const mdatAfter = top.some((a) => a.type === 'mdat' && a.start > moov.start);
    if (mdatAfter) {
      const delta = newMoov.length - moov.size;
      if (delta !== 0) newMoov = walkShift(newMoov, 0, newMoov.length, delta);
    }
    const out = [];
    for (const a of top) out.push(a === moov ? newMoov : buf.subarray(a.start, a.end));
    return concat(out);
  }

  function formatOf(input) {
    const b = input instanceof Uint8Array ? input : new Uint8Array(input || 0);
    if (b.length >= 3 && b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) return 'id3';
    if (b.length >= 4 && b[0] === 0x66 && b[1] === 0x4c && b[2] === 0x61 && b[3] === 0x43) return 'flac';
    if (b.length >= 12 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) return 'mp4';
    if (b.length >= 4 && b[0] === 0x4f && b[1] === 0x67 && b[2] === 0x67 && b[3] === 0x53) return 'ogg';
    if (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return 'id3';
    return '';
  }
  /* Write all managed tags into the file bytes. Empty or missing fields are removed. */
  function editTags(input, tags) {
    const buf = u8(input);
    const fmt = formatOf(buf);
    if (fmt === 'id3') return { ok: true, format: 'MP3 (ID3v2)', bytes: writeId3(buf, tags) };
    if (fmt === 'flac') {
      const out = writeFlac(buf, tags);
      return out ? { ok: true, format: 'FLAC (Vorbis comments)', bytes: out } : { ok: false, error: 'This FLAC file has no readable STREAMINFO block.' };
    }
    if (fmt === 'mp4') {
      const out = writeMp4(buf, tags);
      return out ? { ok: true, format: 'MP4 (iTunes tags)', bytes: out } : { ok: false, error: 'This MP4 file has no moov atom to hold tags.' };
    }
    if (fmt === 'ogg') return { ok: false, error: 'Tag writing for Ogg and Opus files is not supported yet.' };
    return { ok: false, error: 'FileCraft can write tags only in MP3, FLAC and M4A/MP4 files.' };
  }

  /* ---------- text functions and Actions ---------- */
  function titleCase(s) {
    return str(s).toLowerCase().replace(/(^|[\s\-\u2013_/(\[])([a-z\u00e0-\u024f])/g, (m, a, b) => a + b.toUpperCase());
  }
  function applyFunction(value, step) {
    const s = str(value);
    const st = step || {};
    const fn = st.fn || '';
    if (fn === 'replace') {
      const f = str(st.find);
      if (!f) return s;
      if (st.cs) return s.split(f).join(str(st.with));
      const re = new RegExp(f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
      return s.replace(re, () => str(st.with));
    }
    if (fn === 'regex') {
      const p = str(st.pattern);
      if (!p) return s;
      let re;
      try { re = new RegExp(p, str(st.flags || 'g')); } catch (e) { throw new Error('Bad regular expression: ' + ((e && e.message) || String(e))); }
      return s.replace(re, str(st.with));
    }
    if (fn === 'trim') return s.replace(/^\s+|\s+$/g, '').replace(/\s+/g, ' ');
    if (fn === 'case') {
      const m = st.mode || 'upper';
      if (m === 'lower') return s.toLowerCase();
      if (m === 'title') return titleCase(s);
      if (m === 'sentence') return s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : s;
      return s.toUpperCase();
    }
    if (fn === 'prefix') return str(st.text) + s;
    if (fn === 'suffix') return s + str(st.text);
    return s;
  }
  /* Apply an Action (an ordered list of function steps) to a tags object. Empty fields stay empty. */
  function applySteps(tags, steps, fields) {
    const out = {};
    for (const k of ALL_FIELDS) { const v = str(tags && tags[k]); if (v !== '') out[k] = v; }
    const allowed = Array.isArray(fields) && fields.length ? fields : FIELDS;
    for (const step of steps || []) {
      const fld = step && step.field && step.field !== 'all' ? [step.field] : allowed;
      for (const k of fld) {
        if (ALL_FIELDS.indexOf(k) < 0) continue;
        const cur = str(out[k]);
        if (!cur) continue;
        const nv = clean(applyFunction(cur, step));
        if (nv) out[k] = nv;
        else delete out[k];
      }
    }
    return out;
  }

  /* ---------- masks: names from tags, tags from names ---------- */
  const MASK_TOKENS = { title: 'title', artist: 'artist', albumartist: 'albumArtist', album: 'album', track: 'track', disc: 'disc', year: 'year', date: 'year', genre: 'genre', label: 'label', catno: 'catno', catalog: 'catno', copyright: 'copyright', comment: 'comment', composer: 'composer', bpm: 'bpm' };
  function tokenField(name) {
    const k = String(name || '').toLowerCase().replace(/[\s_-]/g, '');
    return MASK_TOKENS[k] || (ALL_FIELDS.indexOf(k) >= 0 ? k : '');
  }
  function safeName(s) {
    const t = clean(s).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '');
    if (!t || t === '.' || t === '..') return '';
    return t.slice(0, 200).replace(/[. ]+$/g, '');
  }
  /* New file name from a mask such as "%albumartist% - %track% - %title%" (with $num(%track%,2) padding). */
  function namesFromMask(mask, tags, ext) {
    const t = tags || {};
    let m = str(mask || '');
    if (!m) return '';
    m = m.replace(/\$num\s*\(\s*%([^%]+)%\s*(?:,\s*(\d+))?\s*\)/gi, (all, name, w) => {
      const f = tokenField(name);
      const v = f ? clean(t[f]).replace(/\D+/g, '') : '';
      if (!v) return '';
      const n = w ? parseInt(w, 10) : 0;
      return n > 0 ? v.padStart(n, '0') : v;
    });
    m = m.replace(/%([^%]+)%/g, (all, name) => {
      const f = tokenField(name);
      if (!f) return '';
      return clean(t[f]).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/\s+/g, ' ');
    });
    m = m.replace(/\s+/g, ' ').replace(/(?:\s*[-\u2013\u2014_]\s*){2,}/g, ' - ').replace(/^[\s\-_.]+|[\s\-_.]+$/g, '');
    m = safeName(m);
    if (!m) return '';
    const e = str(ext || '');
    if (!e) return m;
    const dot = e.charAt(0) === '.' ? e : '.' + e;
    return (m + dot).slice(0, 200);
  }
  /* Tag values from a file name with a mask such as "%artist% - %track% - %title%". Returns null when the name does not match. */
  function tagsFromMask(mask, name) {
    const m = str(mask || '');
    if (!m) return null;
    const base = str(name).replace(/^.*[\\/]/, '').replace(/\.[A-Za-z0-9]{1,5}$/, '');
    const rx = /\$num\s*\(\s*%([^%]+)%\s*(?:,\s*\d+)?\s*\)|%([^%]+)%/gi;
    let re = '', i = 0, mt;
    const tokens = [];
    while ((mt = rx.exec(m)) !== null) {
      re += m.slice(i, mt.index).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const f = tokenField(mt[1] || mt[2]);
      if (!f) return null;
      tokens.push(f);
      re += '(.+?)';
      i = mt.index + mt[0].length;
    }
    re += m.slice(i).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!tokens.length) return null;
    const mm = base.match(new RegExp('^' + re + '$', 'i'));
    if (!mm) return null;
    const out = {};
    tokens.forEach((f, k) => {
      let v = clean(mm[k + 1]);
      if (f === 'track' || f === 'disc' || f === 'bpm') { const d = v.match(/\d+/); v = d ? String(parseInt(d[0], 10)) : ''; }
      if (f === 'year') { const y = v.match(/(?:19|20)\d{2}/); v = y ? y[0] : ''; }
      if (v && !out[f]) out[f] = v;
    });
    return out;
  }

  const api = {
    FIELDS, ALL_FIELDS, FIELD_LABELS,
    clean, cleanAll, formatOf, editTags,
    writeId3, writeFlac, writeMp4,
    applyFunction, applySteps,
    namesFromMask, tagsFromMask,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FileCraftTagWrite = api;
})(typeof window !== 'undefined' ? window : globalThis);
