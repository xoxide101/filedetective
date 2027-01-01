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
        frames.push(buf.subarray(p, Math.min(end, p + 10 + fsz)));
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
    for (const f of ex.frames) {
      const fid = String.fromCharCode(f[0], f[1], f[2], f[3]);
      if (ID3_MANAGED.indexOf(fid) < 0) parts.push(f);
    }
    const body = concat(parts);
    const tag = concat([new Uint8Array([0x49, 0x44, 0x33, ver, 0, 0]), syncsafeBytes(body.length), body]);
    return concat([tag, buf.subarray(ex.size)]);
  }
  function latin1Str(bytes) {
    let s = '';
    const b = bytes || [];
    for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return s;
  }
  /* Front cover frame (ID3v2.3/2.4 APIC, picture type 3, empty description). */
  function id3ApicFrame(cover, ver) {
    const mime = latin1Bytes(imageInfo(cover.bytes, cover.mime).mime);
    const data = concat([new Uint8Array([0]), mime, new Uint8Array([0, 3, 0]), u8(cover.bytes)]);
    return id3RawFrame('APIC', data, ver);
  }
  function parseApic(fr) {
    const d = fr.subarray(10);
    if (d.length < 4) return null;
    const enc = d[0];
    let p = 1, mEnd = p;
    while (mEnd < d.length && d[mEnd] !== 0) mEnd++;
    const mime = latin1Str(d.subarray(p, mEnd)) || 'image/jpeg';
    p = mEnd + 1;
    if (p >= d.length) return null;
    const ptype = d[p++];
    if (enc === 1 || enc === 2) {
      while (p + 1 < d.length && !(d[p] === 0 && d[p + 1] === 0)) p += 2;
      p += 2;
    } else {
      while (p < d.length && d[p] !== 0) p++;
      p++;
    }
    if (p >= d.length) return null;
    return { bytes: d.subarray(p), mime: mime, type: ptype };
  }
  /* Set (cover = { bytes, mime }) or remove (cover = null) the cover picture in an MP3 ID3v2 tag. Other frames stay as they are. */
  function writeId3Cover(buf, cover) {
    const ex = id3Existing(buf);
    if (!ex.size && !cover) return u8(buf);
    const ver = ex.ver === 4 ? 4 : 3;
    const keep = [];
    for (const f of ex.frames) {
      const fid = String.fromCharCode(f[0], f[1], f[2], f[3]);
      if (fid === 'APIC') continue;
      if (fid === 'PIC' && ver === 3) continue;
      keep.push(f);
    }
    if (cover) keep.push(id3ApicFrame(cover, ver));
    if (!keep.length) return u8(buf.subarray(ex.size));
    const body = concat(keep);
    const tag = concat([new Uint8Array([0x49, 0x44, 0x33, ver, 0, 0]), syncsafeBytes(body.length), body]);
    return concat([tag, buf.subarray(ex.size)]);
  }

  /* ---------- pictures: image size, FLAC PICTURE block ---------- */
  function imageInfo(bytes, mime) {
    const b = u8(bytes || new Uint8Array(0));
    let m = str(mime || '').toLowerCase();
    let width = 0, height = 0, depth = 24;
    if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
      if (!m) m = 'image/png';
      const rd = (o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
      width = rd(16); height = rd(20);
    } else if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
      if (!m) m = 'image/jpeg';
      let p = 2, guard = 0;
      while (p + 9 < b.length && guard++ < 4000) {
        if (b[p] !== 0xff) { p++; continue; }
        const marker = b[p + 1];
        if (marker === 0xff) { p++; continue; }
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { p += 2; continue; }
        const len = (b[p + 2] << 8) | b[p + 3];
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          depth = (b[p + 9] || 3) * 8;
          height = (b[p + 5] << 8) | b[p + 6];
          width = (b[p + 7] << 8) | b[p + 8];
          break;
        }
        if (len < 2) break;
        p += 2 + len;
      }
    } else if (b.length >= 10 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) {
      if (!m) m = 'image/gif';
      width = b[6] | (b[7] << 8); height = b[8] | (b[9] << 8);
    }
    if (!m) m = 'application/octet-stream';
    return { mime: m, width: width, height: height, depth: depth };
  }
  function buildPictureBlock(cover) {
    const bytes = u8(cover.bytes);
    const info = imageInfo(bytes, cover.mime);
    const mime = utf8(info.mime);
    return concat([be32(3), be32(mime.length), mime, be32(0), be32(info.width), be32(info.height), be32(info.depth), be32(0), be32(bytes.length), bytes]);
  }
  function parsePictureBlock(b, start, end) {
    const rd = (o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
    let p = start;
    if (p + 8 > end) return null;
    const type = rd(p); p += 4;
    const ml = rd(p); p += 4;
    if (p + ml > end) return null;
    const mime = latin1Str(b.subarray(p, p + ml)); p += ml;
    if (p + 4 > end) return null;
    const dl = rd(p); p += 4;
    if (p + dl > end) return null;
    p += dl;
    if (p + 20 > end) return null;
    const width = rd(p), height = rd(p + 4), depth = rd(p + 8);
    const len = rd(p + 16);
    p += 20;
    if (p + len > end) return null;
    const bytes = b.subarray(p, p + len);
    const info = imageInfo(bytes, mime);
    return { type: type, mime: mime || info.mime, width: width || info.width, height: height || info.height, depth: depth || info.depth, bytes: bytes };
  }
  function b64(bytes) {
    if (typeof Buffer !== 'undefined') return Buffer.from(u8(bytes)).toString('base64');
    const b = u8(bytes); let s = '';
    const CH = 0x8000;
    for (let i = 0; i < b.length; i += CH) s += String.fromCharCode.apply(null, b.subarray(i, i + CH));
    return btoa(s);
  }
  function unb64(s) {
    const t = str(s);
    if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(t, 'base64'));
    const bin = atob(t); const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  /* ---------- FLAC (Vorbis comments) ---------- */
  const VORBIS = { title: 'TITLE', artist: 'ARTIST', albumArtist: 'ALBUMARTIST', album: 'ALBUM', track: 'TRACKNUMBER', disc: 'DISCNUMBER', year: 'DATE', genre: 'GENRE', label: 'LABEL', catno: 'CATALOGNUMBER', copyright: 'COPYRIGHT', comment: 'COMMENT', composer: 'COMPOSER', bpm: 'BPM' };
  function flacBlocks(buf) {
    if (!(buf.length >= 8 && buf[0] === 0x66 && buf[1] === 0x4c && buf[2] === 0x61 && buf[3] === 0x43)) return null;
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
    return { blocks: blocks, audio: buf.subarray(p) };
  }
  function flacBuild(blocks, audio) {
    const out = [new Uint8Array([0x66, 0x4c, 0x61, 0x43])];
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (b.data.length > 0xffffff) return null;
      out.push(new Uint8Array([b.type | (i === blocks.length - 1 ? 0x80 : 0), (b.data.length >> 16) & 255, (b.data.length >> 8) & 255, b.data.length & 255]), b.data);
    }
    out.push(audio);
    return concat(out);
  }
  function writeFlac(buf, tags) {
    const fl = flacBlocks(buf);
    if (!fl) return null;
    const blocks = fl.blocks;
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
    return flacBuild(outBlocks, fl.audio);
  }
  /* Set (cover = { bytes, mime }) or remove (cover = null) the PICTURE blocks in a FLAC file. Vorbis comments stay as they are. */
  function writeFlacCover(buf, cover) {
    const fl = flacBlocks(buf);
    if (!fl) return null;
    const outBlocks = fl.blocks.filter((b) => b.type !== 6);
    if (cover) outBlocks.push({ type: 6, data: buildPictureBlock(cover) });
    return flacBuild(outBlocks, fl.audio);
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
  function mp4CovrEntry(cover) {
    const bytes = u8(cover.bytes);
    const info = imageInfo(bytes, cover.mime);
    return atomBytes('covr', dataAtom(/png/i.test(info.mime) ? 14 : 13, bytes));
  }
  function rebuildIlstCover(b, ilst, cover) {
    const existing = ilst ? atoms(b, ilst.start + ilst.hdr, ilst.end) : [];
    const out = [];
    let put = false;
    for (const a of existing) {
      if (a.type !== 'covr') { out.push(b.subarray(a.start, a.end)); continue; }
      if (cover && !put) { out.push(mp4CovrEntry(cover)); put = true; }
    }
    if (cover && !put) out.push(mp4CovrEntry(cover));
    return atomBytes('ilst', concat(out));
  }
  function makeMetaIlstWith(ilstBytes) {
    const hdlr = atomBytes('hdlr', concat([be32(0), be32(0), latin1Bytes('mdir'), latin1Bytes('appl'), new Uint8Array(12), new Uint8Array([0])]));
    return atomBytes('meta', concat([new Uint8Array([0, 0, 0, 0]), hdlr, ilstBytes || atomBytes('ilst', new Uint8Array(0))]));
  }
  /* Rebuild the moov tree. ilstWriter(b, ilstAtomOrNull) returns new ilst bytes (or null to keep it). ensure = make the udta/meta/ilst path when it is missing. */
  function rewriteAtomTree(b, a, ilstWriter, ensure) {
    if (a.type === 'ilst') return ilstWriter(b, a);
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
      if (k.type === 'ilst' || k.type === 'trak' || k.type === 'mdia' || k.type === 'minf' || k.type === 'stbl' || k.type === 'udta' || k.type === 'meta') next = rewriteAtomTree(b, k, ilstWriter, ensure);
      if (next) { parts.push(next); changed = true; }
      else parts.push(b.subarray(k.start, k.end));
    }
    if (ensure) {
      if (a.type === 'moov' && !kids.some((k) => k.type === 'udta')) { parts.push(atomBytes('udta', makeMetaIlstWith(ilstWriter(b, null)))); changed = true; }
      else if (a.type === 'udta' && !kids.some((k) => k.type === 'meta')) { parts.push(makeMetaIlstWith(ilstWriter(b, null))); changed = true; }
      else if (a.type === 'meta' && !kids.some((k) => k.type === 'ilst')) { const x = ilstWriter(b, null); if (x) { parts.push(x); changed = true; } }
    }
    if (!changed) return null;
    return atomBytes(a.type, concat([extra].concat(parts)));
  }
  function mp4FindCover(b, moov) {
    const stack = [moov];
    while (stack.length) {
      const a = stack.pop();
      let start = a.start + a.hdr;
      const end = a.end;
      if (a.type === 'meta') { if (start + 4 <= end && !b[start] && !b[start + 1] && !b[start + 2] && !b[start + 3]) start += 4; }
      else if (a.type !== 'moov' && a.type !== 'udta' && a.type !== 'trak' && a.type !== 'mdia' && a.type !== 'minf' && a.type !== 'stbl' && a.type !== 'ilst') continue;
      const kids = atoms(b, start, end);
      if (a.type === 'ilst') {
        for (const k of kids) {
          if (k.type !== 'covr') continue;
          for (const d of atoms(b, k.start + k.hdr, k.end)) {
            if (d.type !== 'data' || d.end - d.start < 16) continue;
            const p = d.start + d.hdr;
            const kind = ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;
            const bytes = b.subarray(p + 8, d.end);
            if (!bytes.length) continue;
            const info = imageInfo(bytes, kind === 14 ? 'image/png' : (kind === 13 ? 'image/jpeg' : ''));
            return { bytes: bytes, mime: info.mime, width: info.width, height: info.height };
          }
        }
        continue;
      }
      for (const k of kids) stack.push(k);
    }
    return null;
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
  function writeMp4With(buf, ilstWriter, ensure) {
    const top = atoms(buf, 0, buf.length);
    if (!top.length) return null;
    const moov = top.find((a) => a.type === 'moov');
    if (!moov) return null;
    let newMoov = rewriteAtomTree(buf, moov, ilstWriter, ensure);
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
  function writeMp4(buf, tags) { return writeMp4With(buf, (b, ilst) => rebuildIlst(b, ilst, tags), true); }
  function writeMp4Cover(buf, cover) { return writeMp4With(buf, (b, ilst) => rebuildIlstCover(b, ilst, cover), !!cover); }

  function formatOf(input) {
    const b = input instanceof Uint8Array ? input : new Uint8Array(input || 0);
    if (b.length >= 3 && b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) return 'id3';
    if (b.length >= 4 && b[0] === 0x66 && b[1] === 0x4c && b[2] === 0x61 && b[3] === 0x43) return 'flac';
    if (b.length >= 12 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) return 'mp4';
    if (b.length >= 4 && b[0] === 0x4f && b[1] === 0x67 && b[2] === 0x67 && b[3] === 0x53) return 'ogg';
    if (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return 'id3';
    return '';
  }
  /* ---------- Ogg (Vorbis and Opus) ---------- */
  const OGG_CRC = (function () {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let r = (i << 24) >>> 0;
      for (let k = 0; k < 8; k++) r = ((r & 0x80000000) ? ((r << 1) ^ 0x04c11db7) : (r << 1)) >>> 0;
      t[i] = r;
    }
    return t;
  })();
  function oggCrc(bytes) {
    let crc = 0;
    for (let i = 0; i < bytes.length; i++) crc = ((crc << 8) ^ OGG_CRC[((crc >>> 24) & 0xff) ^ bytes[i]]) >>> 0;
    return crc >>> 0;
  }
  function oggPageBytes(serial, seq, flags, lacing, data) {
    const page = new Uint8Array(27 + lacing.length + data.length);
    page[0] = 0x4f; page[1] = 0x67; page[2] = 0x67; page[3] = 0x53; page[4] = 0;
    page[5] = flags & 0xff;
    page.set(u8(serial).subarray(0, 4), 14);
    page.set(le32(seq >>> 0), 18);
    page[26] = lacing.length;
    page.set(lacing, 27);
    page.set(data, 27 + lacing.length);
    const crc = oggCrc(page);
    page[22] = crc & 255; page[23] = (crc >>> 8) & 255; page[24] = (crc >>> 16) & 255; page[25] = (crc >>> 24) & 255;
    return page;
  }
  function buildOggPages(serial, startSeq, firstFlags, packets) {
    const pages = [];
    let seq = startSeq, segs = [], chunks = [], cont = false;
    function flush() {
      const flags = (cont ? 0x01 : 0) | (pages.length === 0 ? (firstFlags || 0) : 0);
      pages.push(oggPageBytes(serial, seq++, flags, Uint8Array.from(segs), concat(chunks)));
      segs = []; chunks = []; cont = false;
    }
    for (const pkt of packets) {
      let off = 0;
      while (true) {
        if (segs.length === 255) { flush(); cont = off > 0; }
        const take = Math.min(255, pkt.length - off);
        segs.push(take);
        chunks.push(pkt.subarray(off, off + take));
        off += take;
        if (take < 255) break;
        if (off >= pkt.length) {
          if (segs.length === 255) { flush(); cont = true; }
          segs.push(0);
          break;
        }
      }
    }
    if (segs.length) flush();
    return pages;
  }
  function oggHeader(buf) {
    const hdr = [];
    let p = 0;
    while (p + 27 <= buf.length && buf[p] === 0x4f && buf[p + 1] === 0x67 && buf[p + 2] === 0x67 && buf[p + 3] === 0x53 && buf[p + 4] === 0) {
      const flags = buf[p + 5], nseg = buf[p + 26];
      if (p + 27 + nseg > buf.length) break;
      let dlen = 0;
      for (let i = 0; i < nseg; i++) dlen += buf[p + 27 + i];
      const dataStart = p + 27 + nseg;
      if (dataStart + dlen > buf.length) break;
      hdr.push({ flags: flags, serial: buf.subarray(p + 14, p + 18), start: p, end: dataStart + dlen, segs: buf.subarray(p + 27, dataStart), data: buf.subarray(dataStart, dataStart + dlen) });
      p = dataStart + dlen;
    }
    if (!hdr.length) return null;
    let cur = [], packets = [], codec = '', headerEndPage = -1;
    for (let pi = 0; pi < hdr.length && headerEndPage < 0; pi++) {
      const pg = hdr[pi];
      let off = 0;
      for (let i = 0; i < pg.segs.length; i++) {
        const len = pg.segs[i];
        cur.push(pg.data.subarray(off, off + len));
        off += len;
        if (len === 255) continue;
        const pkt = concat(cur); cur = [];
        packets.push(pkt);
        if (packets.length === 1) {
          if (pkt.length >= 8 && pkt[0] === 0x4f && pkt[1] === 0x70 && pkt[2] === 0x75 && pkt[3] === 0x73 && pkt[4] === 0x48 && pkt[5] === 0x65 && pkt[6] === 0x61 && pkt[7] === 0x64) codec = 'opus';
          else if (pkt.length >= 7 && pkt[0] === 1 && pkt[1] === 0x76 && pkt[2] === 0x6f && pkt[3] === 0x72 && pkt[4] === 0x62 && pkt[5] === 0x69 && pkt[6] === 0x73) codec = 'vorbis';
          else return { unsupported: 'not' };
        }
        const need = codec === 'opus' ? 2 : 3;
        if (packets.length >= need) {
          if (i !== pg.segs.length - 1) return { unsupported: 'shared' };
          headerEndPage = pi;
          break;
        }
      }
    }
    if (headerEndPage < 0) return null;
    return { pages: hdr, codec: codec, packets: packets, headerEndPage: headerEndPage, serial: hdr[0].serial };
  }
  function parseOggComment(payload, codec) {
    const magic = codec === 'opus' ? 8 : 7;
    if (payload.length < magic + 8) return null;
    const d = payload;
    const rd = (a) => ((d[a] | (d[a + 1] << 8) | (d[a + 2] << 16) | (d[a + 3] << 24)) >>> 0);
    let q = magic;
    const vl = rd(q); q += 4;
    if (q + vl + 4 > d.length) return null;
    const vendor = utf8Decode(d, q, q + vl); q += vl;
    const n = rd(q); q += 4;
    const comments = [];
    for (let i = 0; i < n && q + 4 <= d.length; i++) {
      const l = rd(q); q += 4;
      if (q + l > d.length) break;
      comments.push(utf8Decode(d, q, q + l)); q += l;
    }
    return { vendor: vendor, comments: comments };
  }
  function buildOggComment(codec, vendor, comments) {
    const vb = utf8(vendor || 'FileCraft');
    const parts = [codec === 'opus' ? latin1Bytes('OpusTags') : new Uint8Array([3, 0x76, 0x6f, 0x72, 0x62, 0x69, 0x73]), le32(vb.length), vb, le32(comments.length)];
    for (const s of comments) { const b = utf8(s); parts.push(le32(b.length), b); }
    if (codec !== 'opus') parts.push(new Uint8Array([1]));
    return concat(parts);
  }
  /* Write Ogg Vorbis / Opus comments. tags = null keeps the managed comments as they are (cover-only change).
     cover: undefined = keep the picture comment, { bytes, mime } = set it, null = remove it. */
  function writeOgg(buf, tags, cover) {
    const h = oggHeader(buf);
    if (!h || h.unsupported) return null;
    const info = parseOggComment(h.packets[1], h.codec);
    if (!info) return null;
    const managed = {};
    for (const k of Object.keys(VORBIS)) managed[VORBIS[k]] = true;
    const keep = [];
    for (const s of info.comments) {
      const eq = s.indexOf('=');
      if (eq <= 0) { keep.push(s); continue; }
      const key = s.slice(0, eq).toUpperCase().replace(/[_ ]/g, '');
      if (key === 'METADATABLOCKPICTURE') {
        if (cover === undefined || cover === 'keep') keep.push(s);
        continue;
      }
      if (tags !== null && managed[key]) continue;
      keep.push(s);
    }
    const list = keep.slice();
    if (tags !== null) {
      for (const k of ALL_FIELDS) { const v = clean(tags && tags[k]); if (v) list.push(VORBIS[k] + '=' + v); }
    }
    if (cover && cover !== 'keep') list.push('METADATA_BLOCK_PICTURE=' + b64(buildPictureBlock(cover)));
    const pkt = buildOggComment(h.codec, info.vendor, list);
    const rest = h.codec === 'vorbis' ? [pkt, h.packets[2]] : [pkt];
    const out = [];
    const first = buildOggPages(h.serial, 0, 0x02, [h.packets[0]]);
    for (const p of first) out.push(p);
    const more = buildOggPages(h.serial, first.length, 0, rest);
    for (const p of more) out.push(p);
    let seq = out.length;
    for (let pi = h.headerEndPage + 1; pi < h.pages.length; pi++) {
      const pg = h.pages[pi];
      const page = new Uint8Array(buf.subarray(pg.start, pg.end));
      page.set(le32(seq++), 18);
      page[22] = 0; page[23] = 0; page[24] = 0; page[25] = 0;
      const crc = oggCrc(page);
      page[22] = crc & 255; page[23] = (crc >>> 8) & 255; page[24] = (crc >>> 16) & 255; page[25] = (crc >>> 24) & 255;
      out.push(page);
    }
    return concat(out);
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
    if (fmt === 'ogg') {
      const out = writeOgg(buf, tags);
      return out ? { ok: true, format: 'Ogg (Vorbis comments)', bytes: out } : { ok: false, error: 'Ogg tag writing supports Vorbis and Opus files only.' };
    }
    return { ok: false, error: 'FileCraft can write tags only in MP3, FLAC, M4A/MP4 and Ogg Vorbis/Opus files.' };
  }
  /* Read the cover picture of an audio file. Returns { ok, format, cover: { bytes, mime, width, height } | null }. */
  function readCover(input) {
    const buf = u8(input);
    const fmt = formatOf(buf);
    let cover = null;
    if (fmt === 'id3') {
      const ex = id3Existing(buf);
      for (const f of ex.frames) {
        if (String.fromCharCode(f[0], f[1], f[2], f[3]) !== 'APIC') continue;
        const pic = parseApic(f);
        if (pic && pic.bytes.length) { const info = imageInfo(pic.bytes, pic.mime); cover = { bytes: pic.bytes, mime: info.mime, width: info.width, height: info.height }; break; }
      }
      return { ok: true, format: 'MP3 (ID3v2)', cover: cover };
    }
    if (fmt === 'flac') {
      const fl = flacBlocks(buf);
      if (!fl) return { ok: false, error: 'This FLAC file has no readable STREAMINFO block.' };
      for (const b of fl.blocks) {
        if (b.type !== 6) continue;
        const pic = parsePictureBlock(b.data, 0, b.data.length);
        if (pic && pic.bytes.length) { cover = { bytes: pic.bytes, mime: pic.mime, width: pic.width, height: pic.height }; break; }
      }
      return { ok: true, format: 'FLAC (Vorbis comments)', cover: cover };
    }
    if (fmt === 'mp4') {
      const top = atoms(buf, 0, buf.length);
      const moov = top.find((a) => a.type === 'moov');
      if (!moov) return { ok: false, error: 'This MP4 file has no moov atom.' };
      return { ok: true, format: 'MP4 (iTunes tags)', cover: mp4FindCover(buf, moov) };
    }
    if (fmt === 'ogg') {
      const h = oggHeader(buf);
      if (!h) return { ok: false, error: 'This Ogg file cannot be read.' };
      if (h.unsupported) return { ok: false, error: 'Cover and tag changes support only Ogg Vorbis and Opus files.' };
      const info = parseOggComment(h.packets[1], h.codec);
      if (info) {
        for (const s of info.comments) {
          const eq = s.indexOf('=');
          if (eq <= 0) continue;
          if (s.slice(0, eq).toUpperCase().replace(/[_ ]/g, '') !== 'METADATABLOCKPICTURE') continue;
          const blk = unb64(s.slice(eq + 1));
          const pic = parsePictureBlock(blk, 0, blk.length);
          if (pic && pic.bytes.length) { cover = { bytes: pic.bytes, mime: pic.mime, width: pic.width, height: pic.height }; break; }
        }
      }
      return { ok: true, format: h.codec === 'opus' ? 'Ogg Opus' : 'Ogg Vorbis', cover: cover };
    }
    return { ok: false, error: 'FileCraft can read and write covers only in MP3, FLAC, M4A/MP4 and Ogg Vorbis/Opus files.' };
  }
  /* Set (cover = { bytes, mime }) or remove (cover = null) the cover picture inside the audio file. All other tags stay as they are. */
  function setCover(input, cover) {
    const buf = u8(input);
    const fmt = formatOf(buf);
    const pic = cover ? { bytes: u8(cover.bytes), mime: str(cover.mime) } : null;
    if (fmt === 'id3') return { ok: true, format: 'MP3 (ID3v2)', bytes: writeId3Cover(buf, pic) };
    if (fmt === 'flac') {
      const out = writeFlacCover(buf, pic);
      return out ? { ok: true, format: 'FLAC (Vorbis comments)', bytes: out } : { ok: false, error: 'This FLAC file has no readable STREAMINFO block.' };
    }
    if (fmt === 'mp4') {
      const out = writeMp4Cover(buf, pic);
      return out ? { ok: true, format: 'MP4 (iTunes tags)', bytes: out } : { ok: false, error: 'This MP4 file has no moov atom to hold a cover.' };
    }
    if (fmt === 'ogg') {
      const h = oggHeader(buf);
      if (h && h.unsupported) return { ok: false, error: 'Cover writing supports only Ogg Vorbis and Opus files.' };
      const out = h ? writeOgg(buf, null, pic) : null;
      return out ? { ok: true, format: h.codec === 'opus' ? 'Ogg Opus' : 'Ogg Vorbis', bytes: out } : { ok: false, error: 'This Ogg file cannot be read.' };
    }
    return { ok: false, error: 'FileCraft can write covers only in MP3, FLAC, M4A/MP4 and Ogg Vorbis/Opus files.' };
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
  /* Lossless audio file types (FLAC, WAV, AIFF, APE and others). M4A counts as Lossy because it is mostly AAC. */
  const LOSSLESS_EXT = ['flac', 'wav', 'wave', 'aif', 'aiff', 'aifc', 'ape', 'wv', 'dsf', 'dff', 'shn', 'tta', 'tak', 'alac'];
  function qualityOf(ext) {
    const e = str(ext || '').replace(/^\./, '').toLowerCase();
    return LOSSLESS_EXT.indexOf(e) >= 0 ? 'Lossless' : 'Lossy';
  }
  /* New file name from a mask such as "%albumartist% - %track% - %title%" (with $num(%track%,2) padding).
     A / makes subfolders. %quality% is Lossless or Lossy (from ext) and %format% is the file type in capitals. */
  function namesFromMask(mask, tags, ext) {
    const t = tags || {};
    const e0 = str(ext || '').replace(/^\./, '');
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
      const low = String(name || '').toLowerCase().replace(/[\s_-]/g, '');
      if (low === 'quality') return e0 ? qualityOf(e0) : '';
      if (low === 'format') return e0.toUpperCase();
      const f = tokenField(name);
      if (!f) return '';
      return clean(t[f]).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/\s+/g, ' ');
    });
    m = m.replace(/\s+/g, ' ').replace(/(?:\s*[-\u2013\u2014_]\s*){2,}/g, ' - ');
    /* Empty brackets from an empty token (for example a missing year) go away, so "(%year%) - Album" becomes "Album". */
    m = m.replace(/\(\s*\)|\[\s*\]/g, ' ').replace(/\s+/g, ' ');
    /* A / in the mask makes subfolders: each part is a folder name and the last part is the file name. */
    const segs = [];
    for (const part of m.split('/')) {
      const seg = safeName(part.replace(/^[\s\-_.]+|[\s\-_.]+$/g, ''));
      if (seg) segs.push(seg);
    }
    if (!segs.length) return '';
    const e = str(ext || '');
    let dot = '';
    if (e) dot = e.charAt(0) === '.' ? e : '.' + e;
    const last = (segs.pop() + dot).slice(0, 200);
    segs.push(last);
    return segs.join('/');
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

  /* Bytes that hold the audio (ID3v2 and FLAC metadata are left out) for duplicate checks. */
  function audioBytesForHash(input) {
    const buf = u8(input);
    const fmt = formatOf(buf);
    if (fmt === 'id3') { const ex = id3Existing(buf); return buf.subarray(Math.min(ex.size, buf.length)); }
    if (fmt === 'flac') {
      const fl = flacBlocks(buf);
      if (fl) { const off = buf.length - fl.audio.length; return buf.subarray(off); }
    }
    return buf;
  }
  /* Move a file inside a folder tree (File System Access handles). oldRel and newRel are paths from dir, with / between folders.
     It makes the folders of newRel and does not overwrite a file that is already there. */
  async function moveFileInDir(dir, oldRel, newRel) {
    if (!dir) throw new Error('This folder has no directory handle with edit access.');
    const src = String(oldRel || '').replace(/^\/+|\/+$/g, '');
    const dst = String(newRel || '').replace(/^\/+|\/+$/g, '');
    if (!src || !dst) throw new Error('The new path is empty.');
    if (src === dst) return { moved: false, same: true };
    const sp = src.split('/').filter(Boolean), dp = dst.split('/').filter(Boolean);
    const oldName = sp.pop(), newName = dp.pop();
    let sdir = dir;
    for (const seg of sp) sdir = await sdir.getDirectoryHandle(seg, { create: false });
    let ddir = dir;
    for (const seg of dp) ddir = await ddir.getDirectoryHandle(seg, { create: true });
    let exists = true;
    try { await ddir.getFileHandle(newName, { create: false }); } catch (e) { exists = false; }
    if (exists) throw new Error('A file named "' + newName + '" is already in that folder.');
    const fh = await sdir.getFileHandle(oldName, { create: false });
    if (fh && typeof fh.move === 'function') {
      try { await fh.move(ddir, newName); return { moved: true }; } catch (e) { /* copy below */ }
    }
    const file = await fh.getFile();
    const dest = await ddir.getFileHandle(newName, { create: true });
    const w = await dest.createWritable();
    await w.write(await file.arrayBuffer());
    await w.close();
    await sdir.removeEntry(oldName);
    return { moved: true };
  }

  const api = {
    FIELDS, ALL_FIELDS, FIELD_LABELS,
    clean, cleanAll, formatOf, editTags,
    writeId3, writeFlac, writeMp4, writeOgg,
    writeId3Cover, writeFlacCover, writeMp4Cover, readCover, setCover, imageInfo,
    audioBytesForHash, moveFileInDir,
    applyFunction, applySteps,
    namesFromMask, tagsFromMask, qualityOf,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FileCraftTagWrite = api;
})(typeof window !== 'undefined' ? window : globalThis);
