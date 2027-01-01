/* FileCraft — tag writing, text functions and name masks.
   Writes tags into the bytes of MP3 (ID3v2.3/2.4), FLAC (Vorbis comments) and MP4/M4A (iTunes atoms).
   Functions change tag text; Actions are lists of functions; masks make a file name from tags and tags from a file name.
   All functions are pure: input bytes go in, new bytes come out. The caller writes the result to disk. */
(function (root) {
  'use strict';

  const MB_FIELDS = ['musicbrainzTrackId', 'musicbrainzReleaseId', 'musicbrainzReleaseTrackId', 'musicbrainzReleaseGroupId', 'musicbrainzArtistId', 'musicbrainzAlbumArtistId'];
  const SORT_FIELDS = ['titleSort', 'artistSort', 'albumArtistSort', 'albumSort'];
  const FIELDS = ['title', 'artist', 'albumArtist', 'album', 'track', 'disc', 'year', 'genre', 'label', 'catno', 'comment', 'composer', 'bpm', 'copyright'].concat(MB_FIELDS, SORT_FIELDS);
  const ALL_FIELDS = FIELDS.slice();
  const FIELD_LABELS = { title: 'Title', artist: 'Artist', albumArtist: 'Album artist', album: 'Album', track: 'Track', disc: 'Disc', year: 'Year', genre: 'Genre', comment: 'Comment', composer: 'Composer', bpm: 'BPM', label: 'Label', catno: 'Record number', copyright: 'Copyright', musicbrainzTrackId: 'Track MBID', musicbrainzReleaseId: 'Release MBID', musicbrainzReleaseTrackId: 'Release track MBID', musicbrainzReleaseGroupId: 'Release group MBID', musicbrainzArtistId: 'Artist MBID', musicbrainzAlbumArtistId: 'Album artist MBID', titleSort: 'Title sort', artistSort: 'Artist sort', albumArtistSort: 'Album artist sort', albumSort: 'Album sort' };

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
  /* Number and total of a track or disc value: "3", "03", "3/12", "1 / 2". Returns null when there is no number. */
  function splitNumTotal(v) {
    const m = str(v).match(/(\d+)(?:\s*\/\s*(\d+))?/);
    if (!m) return null;
    const num = parseInt(m[1], 10);
    const total = m[2] ? parseInt(m[2], 10) : 0;
    if (!(num > 0)) return null;
    return { num: num, total: total > 0 ? total : 0 };
  }
  /* Track: 01 to 99, or 001 to 999 when the number or the total has 3 digits. A total stays after a slash: 03/12. */
  function formatTrack(v) {
    const p = splitNumTotal(v);
    if (!p) return '';
    const width = p.num >= 100 || p.total >= 100 ? 3 : 2;
    const out = String(p.num).padStart(width, '0');
    return p.total ? out + '/' + String(p.total) : out;
  }
  /* Disc: always number/total, so single-disc albums show 1/1 and disc 1 of 2 shows 1/2. */
  function formatDisc(v) {
    const p = splitNumTotal(v);
    if (!p) return '';
    return p.num + '/' + Math.max(p.num, p.total || p.num);
  }
  function tagNum(v) { const p = splitNumTotal(v); return p ? String(p.num) : ''; }
  function cleanAll(tags) {
    const out = {};
    for (const k of ALL_FIELDS) { const v = clean(tags && tags[k]); if (v) out[k] = v; }
    if (out.track) { const t = formatTrack(out.track); if (t) out.track = t; else delete out.track; }
    if (out.disc) { const d = formatDisc(out.disc); if (d) out.disc = d; else delete out.disc; }
    return out;
  }

  /* ---------- ID3v2 (MP3) ---------- */
  const ID3_MANAGED = ['TIT2', 'TT2', 'TPE1', 'TP1', 'TPE2', 'TP2', 'TALB', 'TAL', 'TRCK', 'TRK', 'TPOS', 'TPA', 'TDRC', 'TYER', 'TYE', 'TDAT', 'TCON', 'TCO', 'TPUB', 'TCOM', 'TCM', 'TBPM', 'TBP', 'TCOP', 'COMM', 'COM', 'TSOT', 'TSOP', 'TSO2', 'TSOA'];
  const ID3_IDS = { title: 'TIT2', artist: 'TPE1', albumArtist: 'TPE2', album: 'TALB', track: 'TRCK', disc: 'TPOS', year: 'TDRC', genre: 'TCON', label: 'TPUB', copyright: 'TCOP', comment: 'COMM', composer: 'TCOM', bpm: 'TBPM' };
  const ID3_SORT = { titleSort: 'TSOT', artistSort: 'TSOP', albumArtistSort: 'TSO2', albumSort: 'TSOA' };
  const ID3_TXXX = { musicbrainzTrackId: 'MusicBrainz Track Id', musicbrainzReleaseId: 'MusicBrainz Album Id', musicbrainzReleaseTrackId: 'MusicBrainz Release Track Id', musicbrainzReleaseGroupId: 'MusicBrainz Release Group Id', musicbrainzArtistId: 'MusicBrainz Artist Id', musicbrainzAlbumArtistId: 'MusicBrainz Album Artist Id' };
  const MANAGED_TXXX = Object.keys(ID3_TXXX).map((k) => ID3_TXXX[k].toLowerCase());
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
  /* TXXX frame (user text): latin1 description and value (MusicBrainz IDs are ASCII). */
  function id3TxxxFrame(desc, value, ver) {
    const data = concat([new Uint8Array([0]), latin1Bytes(desc), new Uint8Array([0]), latin1Bytes(value)]);
    return id3RawFrame('TXXX', data, ver);
  }
  function id3TxxxDesc(f) {
    if (f.length < 11) return '';
    const d = f.subarray(10);
    const enc = d[0];
    if (enc !== 0 && enc !== 3) return '';
    let e = 1;
    while (e < d.length && d[e] !== 0) e++;
    return latin1Str(d.subarray(1, e));
  }
  /* Build an ID3v2 tag from tags plus the frames of the old tag that FileCraft does not manage. Returns null when there is nothing to write. */
  function id3Build(frames, ver, tags) {
    const parts = [];
    for (const k of ALL_FIELDS) {
      const id = ID3_IDS[k];
      if (!id) continue;
      const v = clean(tags && tags[k]);
      if (!v) continue;
      if (k === 'year' && ver !== 4) {
        /* ID3v2.3 has TYER (4 digits), not TDRC. TDRC is an ID3v2.4 frame. Keep the 4-digit year. */
        const y = v.match(/\d{4}/);
        parts.push(id3TextFrame('TYER', y ? y[0] : v.slice(0, 4), ver));
        continue;
      }
      parts.push(id === 'COMM' ? id3CommFrame(v, ver) : id3TextFrame(id, v, ver));
    }
    for (const k of Object.keys(ID3_SORT)) { const v = clean(tags && tags[k]); if (v) parts.push(id3TextFrame(ID3_SORT[k], v, ver)); }
    for (const k of Object.keys(ID3_TXXX)) { const v = clean(tags && tags[k]); if (v) parts.push(id3TxxxFrame(ID3_TXXX[k], v, ver)); }
    for (const f of frames) {
      const fid = String.fromCharCode(f[0], f[1], f[2], f[3]);
      if (ID3_MANAGED.indexOf(fid) >= 0) continue;
      if (fid === 'TXXX') { const d = id3TxxxDesc(f).toLowerCase(); if (d && MANAGED_TXXX.indexOf(d) >= 0) continue; }
      parts.push(f);
    }
    const body = concat(parts);
    if (!body.length) return null;
    return concat([new Uint8Array([0x49, 0x44, 0x33, ver, 0, 0]), syncsafeBytes(body.length), body]);
  }
  function writeId3(buf, tags) {
    const ex = id3Existing(buf);
    const ver = ex.ver === 4 ? 4 : 3;
    const tag = id3Build(ex.frames, ver, tags);
    return concat([tag || new Uint8Array(0), buf.subarray(ex.size)]);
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
    } else if (b.length >= 30 && b[0] === 0x42 && b[1] === 0x4D) {
      if (!m) m = 'image/bmp';
      const rd32 = (o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
      if (rd32(14) >= 40) { width = rd32(18); const hh = rd32(22); height = hh > 0x7FFFFFFF ? 0x100000000 - hh : hh; depth = (b[28] | (b[29] << 8)) || 24; }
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
  const VORBIS = { title: 'TITLE', artist: 'ARTIST', albumArtist: 'ALBUMARTIST', album: 'ALBUM', track: 'TRACKNUMBER', disc: 'DISCNUMBER', year: 'DATE', genre: 'GENRE', label: 'LABEL', catno: 'CATALOGNUMBER', copyright: 'COPYRIGHT', comment: 'COMMENT', composer: 'COMPOSER', bpm: 'BPM', musicbrainzTrackId: 'MUSICBRAINZ_TRACKID', musicbrainzReleaseId: 'MUSICBRAINZ_ALBUMID', musicbrainzReleaseTrackId: 'MUSICBRAINZ_RELEASETRACKID', musicbrainzReleaseGroupId: 'MUSICBRAINZ_RELEASEGROUPID', musicbrainzArtistId: 'MUSICBRAINZ_ARTISTID', musicbrainzAlbumArtistId: 'MUSICBRAINZ_ALBUMARTISTID', titleSort: 'TITLESORT', artistSort: 'ARTISTSORT', albumArtistSort: 'ALBUMARTISTSORT', albumSort: 'ALBUMSORT' };
  const VORBIS_TOTALS = ['TRACKTOTAL', 'TOTALTRACKS', 'DISCTOTAL', 'TOTALDISCS'];
  function vorbisManaged() {
    const m = {};
    for (const k of Object.keys(VORBIS)) m[VORBIS[k].replace(/[_ ]/g, '')] = true;
    for (const t of VORBIS_TOTALS) m[t] = true;
    return m;
  }
  /* Vorbis comment lines for the managed tags: track as TRACKNUMBER (01..99 / 001..999) + TRACKTOTAL, disc as DISCNUMBER + DISCTOTAL. */
  function vorbisLines(tags) {
    const list = [];
    for (const k of ALL_FIELDS) {
      const v = clean(tags && tags[k]);
      if (!v) continue;
      if (k === 'track' && splitNumTotal(v)) {
        const p0 = splitNumTotal(v);
        list.push('TRACKNUMBER=' + formatTrack(v).split('/')[0]);
        if (p0.total) list.push('TRACKTOTAL=' + p0.total);
        continue;
      }
      if (k === 'disc' && splitNumTotal(v)) {
        const d = formatDisc(v).split('/');
        list.push('DISCNUMBER=' + d[0]); list.push('DISCTOTAL=' + d[1]);
        continue;
      }
      list.push(VORBIS[k] + '=' + v);
    }
    return list;
  }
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
    const managed = vorbisManaged();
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
    const list = keep.concat(vorbisLines(tags));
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
  const MP4_MANAGED = { title: '\u00A9nam', artist: '\u00A9ART', albumArtist: 'aART', album: '\u00A9alb', track: 'trkn', disc: 'disk', year: '\u00A9day', genre: '\u00A9gen', copyright: '\u00A9cpy', comment: '\u00A9cmt', composer: '\u00A9wrt', bpm: 'tmpo', titleSort: 'sonm', artistSort: 'soar', albumArtistSort: 'soaa', albumSort: 'soal' };
  /* Freeform iTunes atoms ("----") with mean com.apple.iTunes: label, catalog number and the MusicBrainz IDs. */
  const MP4_FREE = { label: 'LABEL', catno: 'CATALOGNUMBER', musicbrainzTrackId: 'MusicBrainz Track Id', musicbrainzReleaseId: 'MusicBrainz Album Id', musicbrainzReleaseTrackId: 'MusicBrainz Release Track Id', musicbrainzReleaseGroupId: 'MusicBrainz Release Group Id', musicbrainzArtistId: 'MusicBrainz Artist Id', musicbrainzAlbumArtistId: 'MusicBrainz Album Artist Id' };
  function mp4FreeAtom(name, value) {
    const mean = atomBytes('mean', concat([new Uint8Array(4), latin1Bytes('com.apple.iTunes')]));
    const nm = atomBytes('name', concat([new Uint8Array(4), latin1Bytes(name)]));
    return atomBytes('----', concat([mean, nm, dataAtom(1, utf8(value))]));
  }
  function mp4FreeInfo(b, a) {
    const kids = atoms(b, a.start + a.hdr, a.end);
    let mean = '', name = '', value = '';
    for (const k of kids) {
      const p = k.start + k.hdr, e = k.end;
      if (k.type === 'mean') mean = latin1Str(b.subarray(p + 4, e));
      else if (k.type === 'name') name = latin1Str(b.subarray(p + 4, e));
      else if (k.type === 'data' && e - p >= 8) value = utf8Decode(b, p + 8, e);
    }
    return { mean: mean, name: name, value: value };
  }
  function mp4FreeField(b, a, freeByUpper) {
    const info = mp4FreeInfo(b, a);
    if (!/com\.apple\.iTunes/i.test(info.mean)) return '';
    return freeByUpper[info.name.toUpperCase()] || '';
  }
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
    const freeByUpper = {};
    for (const k of Object.keys(MP4_FREE)) freeByUpper[MP4_FREE[k].toUpperCase()] = k;
    const out = [], seen = {};
    for (const a of existing) {
      const field = a.type === '----' ? mp4FreeField(b, a, freeByUpper) : managedKeys[a.type];
      if (!field) { out.push(b.subarray(a.start, a.end)); continue; }
      if (seen[field]) continue;
      seen[field] = true;
      const v = clean(tags && tags[field]);
      if (!v) continue;
      out.push(a.type === '----' ? mp4FreeAtom(MP4_FREE[field], v) : mp4EntryFor(field, v, a.type, b, a));
    }
    for (const k of ALL_FIELDS) {
      if (seen[k]) continue;
      const v = clean(tags && tags[k]);
      if (!v) continue;
      if (MP4_MANAGED[k]) out.push(mp4EntryFor(k, v, MP4_MANAGED[k], b, null));
      else if (MP4_FREE[k]) out.push(mp4FreeAtom(MP4_FREE[k], v));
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
    if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x41 && b[10] === 0x56 && b[11] === 0x45) return 'wav';
    if (b.length >= 12 && b[0] === 0x46 && b[1] === 0x4f && b[2] === 0x52 && b[3] === 0x4d && b[8] === 0x41 && b[9] === 0x49 && b[10] === 0x46 && (b[11] === 0x46 || b[11] === 0x43)) return 'aiff';
    if (b.length >= 30 && guidEq(b, 0, ASF_HEADER)) return 'asf';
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
    const managed = vorbisManaged();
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
    const list = tags !== null ? keep.concat(vorbisLines(tags)) : keep.slice();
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

  /* ---------- WAV and AIFF: ID3v2 tag in a RIFF or FORM chunk ---------- */
  function riffChunks(buf, be) {
    const rd = (o) => be ? (((buf[o] << 24) | (buf[o + 1] << 16) | (buf[o + 2] << 8) | buf[o + 3]) >>> 0) : (((buf[o] | (buf[o + 1] << 8) | (buf[o + 2] << 16) | (buf[o + 3] << 24)) >>> 0));
    const out = [];
    let p = 12, guard = 0;
    while (p + 8 <= buf.length && guard++ < 4000) {
      const id = String.fromCharCode(buf[p], buf[p + 1], buf[p + 2], buf[p + 3]);
      const sz = rd(p + 4);
      const cs = p + 8, ce = Math.min(buf.length, cs + sz);
      out.push({ id: id, data: buf.subarray(cs, ce), raw: buf.subarray(p, Math.min(buf.length, cs + sz + (sz & 1))) });
      p = cs + sz + (sz & 1);
    }
    return out;
  }
  function riffBuild(formId, sub, be, chunks) {
    const sz = be ? be32 : le32;
    const parts = [latin1Bytes(sub)];
    for (const c of chunks) {
      if (c.raw) { parts.push(c.raw); continue; }
      parts.push(latin1Bytes(c.id), sz(c.data.length), c.data);
      if (c.data.length & 1) parts.push(new Uint8Array(1));
    }
    const body = concat(parts);
    return concat([latin1Bytes(formId), sz(body.length), body]);
  }
  function riffId3Tag(buf, be) {
    for (const c of riffChunks(buf, be)) {
      if (!/^id3 $/i.test(c.id) || c.data.length < 10) continue;
      if (c.data[0] === 0x49 && c.data[1] === 0x44 && c.data[2] === 0x33) return c.data;
    }
    return null;
  }
  /* Write the ID3v2 tag into a WAV (RIFF 'id3 ' chunk) or AIFF (FORM 'ID3 ' chunk) file.
     tags = null keeps the tag values as they are; cover: undefined = keep, { bytes, mime } = set, null = remove. */
  function riffWrite(buf, tags, cover) {
    const formId = String.fromCharCode(buf[0], buf[1], buf[2], buf[3]);
    const be = formId === 'FORM';
    const sub = String.fromCharCode(buf[8], buf[9], buf[10], buf[11]);
    const chunks = riffChunks(buf, be);
    const old = chunks.find((c) => /^id3 $/i.test(c.id) && c.data.length >= 10 && c.data[0] === 0x49 && c.data[1] === 0x44 && c.data[2] === 0x33) || null;
    const ex = old ? id3Existing(old.data) : { frames: [], size: 0, ver: 3 };
    const ver = ex.ver === 4 ? 4 : 3;
    let tag = null;
    if (tags !== null) tag = id3Build(ex.frames, ver, tags);
    else if (old) { const t = u8(old.data.subarray(0, Math.min(old.data.length, ex.size || old.data.length))); tag = t.length > 10 ? t : null; }
    if (cover !== undefined && cover !== 'keep') {
      const r = writeId3Cover(tag || new Uint8Array(0), cover);
      tag = r.length > 10 && r[0] === 0x49 && r[1] === 0x44 && r[2] === 0x33 ? r : null;
    }
    const keep = [];
    for (const c of chunks) { if (c === old) continue; keep.push({ raw: c.raw }); }
    if (tag && tag.length > 10) keep.push({ id: be ? 'ID3 ' : 'id3 ', data: tag });
    return riffBuild(formId, sub, be, keep);
  }

  /* ---------- WMA (ASF): Content Description and Extended Content Description objects ---------- */
  const ASF_HEADER = new Uint8Array([0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11, 0xa6, 0xd9, 0x00, 0xaa, 0x00, 0x62, 0xce, 0x6c]);
  const ASF_FILEPROP = new Uint8Array([0xa1, 0xdc, 0xab, 0x8c, 0x47, 0xa9, 0xcf, 0x11, 0x8e, 0xe4, 0x00, 0xc0, 0x0c, 0x20, 0x53, 0x65]);
  const ASF_CONTENT = new Uint8Array([0x33, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11, 0xa6, 0xd9, 0x00, 0xaa, 0x00, 0x62, 0xce, 0x6c]);
  const ASF_EXT = new Uint8Array([0x40, 0xa4, 0xd0, 0xd2, 0x07, 0xe3, 0xd2, 0x11, 0x97, 0xf0, 0x00, 0xa0, 0xc9, 0x5e, 0xa8, 0x50]);
  function guidEq(b, o, g) { if (o + 16 > b.length) return false; for (let i = 0; i < 16; i++) if (b[o + i] !== g[i]) return false; return true; }
  function u16le(n) { return new Uint8Array([n & 255, (n >>> 8) & 255]); }
  function le64(n) { const out = new Uint8Array(8); let v = n; for (let i = 0; i < 8; i++) { out[i] = v % 256; v = Math.floor(v / 256); } return out; }
  function rd64(b, o) { let v = 0, m = 1; for (let i = 0; i < 8; i++) { v += b[o + i] * m; m *= 256; } return v; }
  function rd32(b, o) { return ((b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0); }
  function rd16(b, o) { return b[o] | (b[o + 1] << 8); }
  function asfWstr(s) {
    const t = str(s), out = new Uint8Array(2 * t.length + 2);
    for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); out[i * 2] = c & 255; out[i * 2 + 1] = (c >> 8) & 255; }
    return out;
  }
  function asfStr(b, s, e) { let out = ''; for (let i = s; i + 1 < e; i += 2) { const c = b[i] | (b[i + 1] << 8); if (!c) break; out += String.fromCharCode(c); } return out; }
  const ASF_EXT_FIELDS = [
    ['album', 'WM/AlbumTitle'], ['albumArtist', 'WM/AlbumArtist'], ['albumArtistSort', 'WM/AlbumArtistSortOrder'], ['artistSort', 'WM/ArtistSortOrder'],
    ['titleSort', 'WM/TitleSortOrder'], ['albumSort', 'WM/AlbumSortOrder'], ['year', 'WM/Year'], ['genre', 'WM/Genre'], ['track', 'WM/TrackNumber'], ['disc', 'WM/PartOfSet'],
    ['composer', 'WM/Composer'], ['label', 'WM/Publisher'], ['catno', 'WM/CatalogNo'], ['bpm', 'WM/BeatsPerMinute'],
    ['musicbrainzTrackId', 'MusicBrainz/Track Id'], ['musicbrainzReleaseId', 'MusicBrainz/Album Id'], ['musicbrainzReleaseTrackId', 'MusicBrainz/Release Track Id'],
    ['musicbrainzReleaseGroupId', 'MusicBrainz/Release Group Id'], ['musicbrainzArtistId', 'MusicBrainz/Artist Id'], ['musicbrainzAlbumArtistId', 'MusicBrainz/Album Artist Id'],
  ];
  const ASF_EXT_MAP = {};
  for (const p of ASF_EXT_FIELDS) ASF_EXT_MAP[p[1].toUpperCase()] = p[0];
  function asfHeader(buf) {
    if (buf.length < 30 || !guidEq(buf, 0, ASF_HEADER)) return null;
    const size = rd64(buf, 16), count = rd32(buf, 24);
    if (size < 30 || size > buf.length) return null;
    const kids = [];
    let p = 30;
    for (let i = 0; i < count && p + 24 <= size; i++) {
      const osz = rd64(buf, p + 16);
      if (osz < 24 || p + osz > buf.length) return null;
      kids.push({ off: p, size: osz, guid: buf.subarray(p, p + 16) });
      p += osz;
    }
    return { size: size, kids: kids };
  }
  function asfDescriptors(buf, obj) {
    const start = obj.off + 24, end = obj.off + obj.size;
    if (start + 2 > end) return [];
    const count = rd16(buf, start);
    let p = start + 2;
    const out = [];
    for (let i = 0; i < count && p + 2 <= end; i++) {
      const ds = p;
      const nl = rd16(buf, p); p += 2;
      if (p + nl > end) break;
      const name = asfStr(buf, p, p + nl); p += nl;
      if (p + 4 > end) break;
      const type = rd16(buf, p), vl = rd16(buf, p + 2); p += 4;
      if (p + vl > end) break;
      const vs = p; p += vl;
      let value = '';
      if (type === 0) value = asfStr(buf, vs, vs + vl);
      else if (type === 2) value = buf[vs] ? '1' : '0';
      else if (type === 3 && vl >= 4) value = String(rd32(buf, vs));
      else if (type === 5 && vl >= 2) value = String(rd16(buf, vs));
      out.push({ name: name, type: type, value: value, vs: vs, ve: vs + vl, raw: buf.subarray(ds, vs + vl) });
    }
    return out;
  }
  function asfPicture(pic) {
    const b = u8(pic || new Uint8Array(0));
    if (b.length < 6) return null;
    const mime = asfStr(b, 5, b.length);
    let p = 5 + 2 * (mime.length + 1);
    const desc = asfStr(b, p, b.length);
    p += 2 * (desc.length + 1);
    const bytes = b.subarray(p);
    if (!bytes.length) return null;
    const info = imageInfo(bytes, mime || 'image/jpeg');
    return { bytes: bytes, mime: info.mime, width: info.width, height: info.height };
  }
  function asfPictureBytes(cover) {
    const bytes = u8(cover.bytes);
    const info = imageInfo(bytes, cover.mime);
    return concat([new Uint8Array([3]), le32(bytes.length), asfWstr(info.mime), asfWstr(''), bytes]);
  }
  function asfContentFields(obj, buf) {
    const out = { title: '', artist: '', copyright: '', comment: '' };
    if (!obj) return out;
    const end = obj.off + obj.size;
    let p = obj.off + 24;
    if (p + 10 > end) return out;
    const names = ['title', 'artist', 'copyright', 'comment', ''];
    const lens = [];
    for (let i = 0; i < 5; i++) { lens.push(rd16(buf, p)); p += 2; }
    for (let i = 0; i < 5; i++) {
      if (!lens[i]) continue;
      if (p + lens[i] > end) break;
      if (names[i]) out[names[i]] = asfStr(buf, p, p + lens[i]);
      p += lens[i];
    }
    return out;
  }
  function asfContentBytes(v) {
    const vals = [str(v.title), str(v.artist), str(v.copyright), str(v.comment), ''];
    const parts = [];
    for (const s of vals) parts.push(u16le(s ? 2 * s.length + 2 : 0));
    for (const s of vals) if (s) parts.push(asfWstr(s));
    return concat(parts);
  }
  /* Read the tags FileCraft manages from an ASF (WMA) file. */
  function asfRead(buf) {
    const h = asfHeader(buf);
    if (!h) return null;
    const content = h.kids.find((k) => guidEq(k.guid, 0, ASF_CONTENT)) || null;
    const ext = h.kids.find((k) => guidEq(k.guid, 0, ASF_EXT)) || null;
    const tags = asfContentFields(content, buf);
    for (const d of ext ? asfDescriptors(buf, ext) : []) {
      const f = ASF_EXT_MAP[d.name.toUpperCase()];
      if (f && d.value) tags[f] = d.value;
    }
    return tags;
  }
  function asfFindPic(buf) {
    const h = asfHeader(buf);
    if (!h) return null;
    const ext = h.kids.find((k) => guidEq(k.guid, 0, ASF_EXT)) || null;
    if (!ext) return null;
    for (const d of asfDescriptors(buf, ext)) {
      if (d.name.toUpperCase() !== 'WM/PICTURE') continue;
      const pic = asfPicture(buf.subarray(d.vs, d.ve));
      if (pic) return pic;
    }
    return null;
  }
  function asfObj(guid, payload) { return concat([guid, le64(24 + payload.length), payload]); }
  function asfDescList(list) {
    const parts = [u16le(list.length)];
    for (const d of list) {
      if (d.raw) { parts.push(d.raw); continue; }
      const nm = asfWstr(d.name);
      let v;
      if (d.bytes) v = d.bytes;
      else if (d.type === 3) v = le32(Math.max(0, parseInt(d.value, 10) || 0));
      else if (d.type === 5) v = u16le(Math.min(65535, Math.max(0, parseInt(d.value, 10) || 0)));
      else { const s = str(d.value); v = asfWstr(s.length > 1000 ? s.slice(0, 1000) : s); }
      parts.push(u16le(nm.length), nm, u16le(d.type), u16le(v.length), v);
    }
    return concat(parts);
  }
  /* Write tags and/or cover into a WMA (ASF) file. tags = null keeps the tag values as they are; cover: undefined = keep, { bytes, mime } = set, null = remove. */
  function writeAsf(buf, tags, cover) {
    const h = asfHeader(buf);
    if (!h) return null;
    const oldContent = h.kids.find((k) => guidEq(k.guid, 0, ASF_CONTENT)) || null;
    const oldExt = h.kids.find((k) => guidEq(k.guid, 0, ASF_EXT)) || null;
    const base = tags === null ? (asfRead(buf) || {}) : (tags || {});
    const contentBytes = asfContentBytes({ title: clean(base.title), artist: clean(base.artist), copyright: clean(base.copyright), comment: clean(base.comment) });
    const list = [];
    const keepCover = cover === undefined || cover === 'keep';
    for (const d of oldExt ? asfDescriptors(buf, oldExt) : []) {
      const up = d.name.toUpperCase();
      if (ASF_EXT_MAP[up]) continue;
      if (up === 'WM/PICTURE') { if (keepCover) list.push({ raw: d.raw }); continue; }
      list.push({ raw: d.raw });
    }
    for (const p of ASF_EXT_FIELDS) {
      const v = clean(base[p[0]]);
      if (v) list.push({ name: p[1], type: 0, value: v });
    }
    if (cover && !keepCover) {
      const bytes = asfPictureBytes(cover);
      if (bytes.length <= 65535) list.push({ name: 'WM/Picture', type: 1, bytes: bytes });
    }
    const extBytes = asfDescList(list);
    const objects = [];
    let sawContent = false, sawExt = false;
    for (const k of h.kids) {
      if (guidEq(k.guid, 0, ASF_CONTENT)) { objects.push({ kind: 'content' }); sawContent = true; }
      else if (guidEq(k.guid, 0, ASF_EXT)) { objects.push({ kind: 'ext' }); sawExt = true; }
      else objects.push({ kind: 'raw', raw: buf.subarray(k.off, k.off + k.size), guid: k.guid });
    }
    if (!sawContent) objects.push({ kind: 'content' });
    if (!sawExt) objects.push({ kind: 'ext' });
    let newSize = 30;
    for (const o of objects) { o.size = o.kind === 'content' ? 24 + contentBytes.length : o.kind === 'ext' ? 24 + extBytes.length : o.raw.length; newSize += o.size; }
    const total = buf.length + (newSize - h.size);
    const head = [ASF_HEADER, le64(newSize), le32(objects.length), new Uint8Array([1, 2])];
    for (const o of objects) {
      if (o.kind === 'content') head.push(asfObj(ASF_CONTENT, contentBytes));
      else if (o.kind === 'ext') head.push(asfObj(ASF_EXT, extBytes));
      else if (guidEq(o.guid, 0, ASF_FILEPROP)) { const c = u8(o.raw); c.set(le64(total), 40); head.push(c); }
      else head.push(o.raw);
    }
    return concat(head.concat([buf.subarray(h.size)]));
  }

  /* Write all managed tags into the file bytes. Empty or missing fields are removed. */
  function editTags(input, tags) {
    const buf = u8(input);
    tags = cleanAll(tags);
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
    if (fmt === 'wav') return { ok: true, format: 'WAV (ID3v2)', bytes: riffWrite(buf, tags, undefined) };
    if (fmt === 'aiff') return { ok: true, format: 'AIFF (ID3v2)', bytes: riffWrite(buf, tags, undefined) };
    if (fmt === 'asf') {
      const out = writeAsf(buf, tags, undefined);
      return out ? { ok: true, format: 'WMA (ASF tags)', bytes: out } : { ok: false, error: 'This WMA (ASF) file has no readable header.' };
    }
    return { ok: false, error: 'FileCraft can write tags only in MP3, FLAC, M4A/MP4, Ogg Vorbis/Opus, WAV, AIFF and WMA files.' };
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
    if (fmt === 'wav' || fmt === 'aiff') {
      const tag = riffId3Tag(buf, fmt === 'aiff');
      const r = tag ? readCover(tag) : null;
      return { ok: true, format: fmt === 'wav' ? 'WAV (ID3v2)' : 'AIFF (ID3v2)', cover: r ? r.cover : null };
    }
    if (fmt === 'asf') {
      if (!asfHeader(buf)) return { ok: false, error: 'This WMA (ASF) file has no readable header.' };
      return { ok: true, format: 'WMA (ASF tags)', cover: asfFindPic(buf) };
    }
    return { ok: false, error: 'FileCraft can read and write covers only in MP3, FLAC, M4A/MP4, Ogg Vorbis/Opus, WAV, AIFF and WMA files.' };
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
    if (fmt === 'wav') return { ok: true, format: 'WAV (ID3v2)', bytes: riffWrite(buf, null, pic) };
    if (fmt === 'aiff') return { ok: true, format: 'AIFF (ID3v2)', bytes: riffWrite(buf, null, pic) };
    if (fmt === 'asf') {
      const out = writeAsf(buf, null, pic);
      return out ? { ok: true, format: 'WMA (ASF tags)', bytes: out } : { ok: false, error: 'This WMA (ASF) file has no readable header.' };
    }
    return { ok: false, error: 'FileCraft can write covers only in MP3, FLAC, M4A/MP4, Ogg Vorbis/Opus, WAV, AIFF and WMA files.' };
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
  const MASK_TOKENS = { title: 'title', artist: 'artist', albumartist: 'albumArtist', album: 'album', track: 'track', disc: 'disc', year: 'year', date: 'year', genre: 'genre', label: 'label', catno: 'catno', catalog: 'catno', copyright: 'copyright', comment: 'comment', composer: 'composer', bpm: 'bpm', musicbrainztrackid: 'musicbrainzTrackId', musicbrainzalbumid: 'musicbrainzReleaseId', musicbrainzreleasetrackid: 'musicbrainzReleaseTrackId', musicbrainzreleasegroupid: 'musicbrainzReleaseGroupId', musicbrainzartistid: 'musicbrainzArtistId', musicbrainzalbumartistid: 'musicbrainzAlbumArtistId', titlesort: 'titleSort', artistsort: 'artistSort', albumartistsort: 'albumArtistSort', albumsort: 'albumSort' };
  function tokenField(name) {
    const k = String(name || '').toLowerCase().replace(/[\s_-]/g, '');
    return MASK_TOKENS[k] || (ALL_FIELDS.indexOf(k) >= 0 ? k : '');
  }
  function safeName(s) {
    const t = clean(s).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '');
    if (!t || t === '.' || t === '..') return '';
    return t.slice(0, 200).replace(/[. ]+$/g, '');
  }
  /* Saved naming layouts: { name, mask } pairs. Trim, drop empty items, skip duplicate names (by case) and keep at most 40. */
  const MAX_LAYOUTS = 40;
  function cleanLayouts(list) {
    const out = [], seen = {};
    for (const x of Array.isArray(list) ? list : []) {
      if (!x) continue;
      const name = clean(x.name).replace(/\s+/g, ' ').slice(0, 60);
      const mask = str(x.mask).trim().slice(0, 400);
      if (!name || !mask) continue;
      const key = name.toLowerCase();
      if (seen[key]) continue;
      seen[key] = true;
      out.push({ name: name, mask: mask });
      if (out.length >= MAX_LAYOUTS) break;
    }
    return out;
  }
  /* Lossless audio file types (FLAC, WAV, AIFF, APE and others). M4A counts as Lossy because it is mostly AAC. */
  const LOSSLESS_EXT = ['flac', 'wav', 'wave', 'aif', 'aiff', 'aifc', 'ape', 'wv', 'dsf', 'dff', 'shn', 'tta', 'tak', 'alac'];
  function qualityOf(ext) {
    const e = str(ext || '').replace(/^\./, '').toLowerCase();
    return LOSSLESS_EXT.indexOf(e) >= 0 ? 'Lossless' : 'Lossy';
  }
  function maskTokenText(name, t, e0) {
    const low = String(name || '').toLowerCase().replace(/[\s_-]/g, '');
    if (low === 'quality') return e0 ? qualityOf(e0) : '';
    if (low === 'format') return e0.toUpperCase();
    const f = tokenField(name);
    if (!f) return '';
    if (f === 'track' || f === 'disc') return tagNum(t[f]);
    /* No album artist: use the artist (as foobar2000 does), so the artist folder does not drop out of a path. */
    const v = f === 'albumArtist' ? clean(t.albumArtist) || clean(t.artist) : clean(t[f]);
    return v.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/\s+/g, ' ');
  }
  function maskTokenExpand(s, t, e0) { return String(s).replace(/%([^%]+)%/g, (all, name) => maskTokenText(name, t, e0)); }
  function maskSplitArgs(inner) {
    const args = [];
    let cur = '', d = 0;
    for (let i = 0; i < inner.length; i++) {
      const ch = inner[i];
      if (ch === '(') d++;
      else if (ch === ')') d--;
      if (ch === ',' && d === 0) { args.push(cur); cur = ''; }
      else cur += ch;
    }
    args.push(cur);
    return args;
  }
  /* Picard style mask functions: $if2(a,b,...) = first non-empty value; $if(cond,then,else) and $ifnot(cond,then,else);
     $ifgt(a,b,then,else) and $ifeq(a,b,then,else) compare two values. Commas separate the arguments. */
  function maskFunctions(m, t, e0) {
    if (m.indexOf('$') < 0) return m;
    let out = '', i = 0, guard = 0;
    while (i < m.length && guard++ < 4000) {
      if (m[i] === '$') {
        const mt = /^\$(if2|ifnot|ifgt|ifeq|if|upper|lower|title|left|replace)\s*\(/i.exec(m.slice(i));
        if (mt) {
          const fn = mt[1].toLowerCase();
          let p = i + mt[0].length, lvl = 1, start = p;
          while (p < m.length && lvl > 0) { if (m[p] === '(') lvl++; else if (m[p] === ')') lvl--; p++; }
          if (lvl === 0) {
            const args = maskSplitArgs(m.slice(start, p - 1));
            const val = (s) => maskTokenExpand(maskFunctions(String(s == null ? '' : s).trim(), t, e0), t, e0);
            let res = '';
            if (fn === 'if2') {
              for (const a of args) { const v = val(a).trim(); if (v) { res = v; break; } }
            } else if (fn === 'upper') res = val(args[0]).toUpperCase();
            else if (fn === 'lower') res = val(args[0]).toLowerCase();
            else if (fn === 'title') res = titleCase(val(args[0]));
            else if (fn === 'left') res = val(args[0]).slice(0, Math.max(0, parseInt(val(args[1]), 10) || 0));
            else if (fn === 'replace') {
              /* Spaces are part of the searched and replacement text, so these two are not trimmed. */
              const raw = (s) => maskTokenExpand(maskFunctions(String(s == null ? '' : s), t, e0), t, e0);
              const find = raw(args[1]);
              res = find ? val(args[0]).split(find).join(raw(args[2]).replace(/[\\/]/g, '-')) : val(args[0]);
            } else {
              const a0 = val(args[0]).trim();
              if (fn === 'if' || fn === 'ifnot') {
                const cond = !!a0 && !/^(?:0|false|no)$/i.test(a0);
                res = (fn === 'if' ? cond : !cond) ? val(args[1] || '') : val(args[2] || '');
              } else {
                const b0 = val(args[1]).trim();
                const ok = fn === 'ifgt' ? (a0 !== '' && b0 !== '' && isFinite(Number(a0)) && isFinite(Number(b0)) && Number(a0) > Number(b0)) : a0 === b0;
                res = ok ? val(args[2] || '') : val(args[3] || '');
              }
            }
            out += res;
            i = p;
            continue;
          }
        }
      }
      out += m[i]; i++;
    }
    return out;
  }
  /* New file name from a mask such as "%albumartist% - %track% - %title%" (with $num(%track%,2) padding).
     A / makes subfolders. %quality% is Lossless or Lossy (from ext) and %format% is the file type in capitals.
     Functions: $if2(a,b,...), $if(cond,then,else), $ifnot(cond,then,else), $ifgt(a,b,then,else), $ifeq(a,b,then,else). */
  function namesFromMask(mask, tags, ext) {
    const t = tags || {};
    const e0 = str(ext || '').replace(/^\./, '');
    let m = str(mask || '');
    if (!m) return '';
    m = m.replace(/\$num\s*\(\s*%([^%]+)%\s*(?:,\s*(\d+))?\s*\)/gi, (all, name, w) => {
      const f = tokenField(name);
      const v = f ? (f === 'track' || f === 'disc' ? tagNum(t[f]) : clean(t[f]).replace(/\D+/g, '')) : '';
      if (!v) return '';
      const n = w ? parseInt(w, 10) : 0;
      return n > 0 ? v.padStart(n, '0') : v;
    });
    m = maskTokenExpand(maskFunctions(m, t, e0), t, e0);
    m = m.replace(/\s+/g, ' ').replace(/(?:\s*[-\u2013\u2014_]\s*){2,}/g, ' - ');
    /* Empty brackets from an empty token (for example a missing year) go away, so "(%year%) - Album" becomes "Album". */
    m = m.replace(/\(\s*\)|\[\s*\]/g, ' ').replace(/\s+/g, ' ');
    /* A / in the mask makes subfolders: each part is a folder name and the last part is the file name. */
    const parts = m.split('/').map((p) => safeName(p.replace(/^[\s\-_.]+|[\s\-_.]+$/g, '')));
    /* Nothing left for the file name: no new name, else a folder name would become the file name.
       A mask without an extension is a folder path, and a mask written with a / at its end keeps its last folder part. */
    if (ext && !parts[parts.length - 1] && !/\/\s*$/.test(str(mask))) return '';
    const segs = parts.filter(Boolean);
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
      if (f === 'track') v = formatTrack(v);
      if (f === 'disc') v = formatDisc(v);
      if (f === 'bpm') { const d = v.match(/\d+/); v = d ? String(parseInt(d[0], 10)) : ''; }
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
  /* True when the folder lists an entry spelled exactly like name. A folder that cannot be listed counts as true. */
  async function hasExactName(dir, name) {
    if (typeof dir.values !== 'function') return true;
    for await (const h of dir.values()) if (h && h.name === name) return true;
    return false;
  }
  async function moveHandle(sdir, oldName, ddir, newName) {
    const fh = await sdir.getFileHandle(oldName, { create: false });
    if (fh && typeof fh.move === 'function') {
      try { await fh.move(ddir, newName); return; } catch (e) { /* copy below */ }
    }
    const file = await fh.getFile();
    const dest = await ddir.getFileHandle(newName, { create: true });
    try {
      const w = await dest.createWritable();
      await w.write(await file.arrayBuffer());
      await w.close();
    } catch (e) {
      try { await ddir.removeEntry(newName); } catch (e2) { /* ignore */ }
      throw e;
    }
    await sdir.removeEntry(oldName);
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
    if (exists) {
      /* On Windows and macOS a name that differs only in capitals finds the file itself: go through a temporary name. */
      if (src.toLowerCase() !== dst.toLowerCase() || await hasExactName(ddir, newName)) throw new Error('A file named "' + newName + '" is already in that folder.');
      if (oldName === newName) return { moved: false, same: true };
      const tmp = '.fc-case-' + Date.now().toString(36) + '-' + oldName.slice(-40);
      await moveHandle(sdir, oldName, sdir, tmp);
      try { await moveHandle(sdir, tmp, sdir, newName); }
      catch (e) { try { await moveHandle(sdir, tmp, sdir, oldName); } catch (e2) { /* the temporary name stays */ } throw e; }
      return { moved: true };
    }
    await moveHandle(sdir, oldName, ddir, newName);
    return { moved: true };
  }

  /* Move a file from one folder tree into another (for example a picked folder into the music root). It does not overwrite. */
  async function moveFileBetween(srcDir, oldRel, dstDir, newRel) {
    const sp = String(oldRel || '').split('/').filter(Boolean), dp = String(newRel || '').split('/').filter(Boolean);
    if (!srcDir || !dstDir || !sp.length || !dp.length) throw new Error('The new path is empty.');
    const oldName = sp.pop(), newName = dp.pop();
    let sdir = srcDir;
    for (const seg of sp) sdir = await sdir.getDirectoryHandle(seg, { create: false });
    let ddir = dstDir;
    for (const seg of dp) ddir = await ddir.getDirectoryHandle(seg, { create: true });
    let exists = true;
    try { await ddir.getFileHandle(newName, { create: false }); } catch (e) { exists = false; }
    if (exists) throw new Error('A file named "' + newName + '" is already in that folder.');
    await moveHandle(sdir, oldName, ddir, newName);
    return { moved: true };
  }
  /* Remove folders a move left empty, deepest first. A folder with anything in it, or listed in keep, stays.
     Returns the removed paths. */
  async function removeEmptyDirs(dir, paths, keep) {
    const all = {};
    for (const p of paths || []) {
      const segs = String(p || '').split('/').filter(Boolean);
      while (segs.length) { all[segs.join('/')] = segs.length; segs.pop(); }
    }
    for (const p of keep || []) {
      const segs = String(p || '').split('/').filter(Boolean);
      while (segs.length) { delete all[segs.join('/')]; segs.pop(); }
    }
    const removed = [];
    for (const rel of Object.keys(all).sort((a, b) => all[b] - all[a])) {
      try {
        const segs = rel.split('/'), name = segs.pop();
        let parent = dir;
        for (const seg of segs) parent = await parent.getDirectoryHandle(seg);
        const child = await parent.getDirectoryHandle(name);
        let empty = true;
        for await (const h of child.values()) { if (h) { empty = false; break; } }
        if (empty) { await parent.removeEntry(name); removed.push(rel); }
      } catch (e) { /* already gone or not empty */ }
    }
    return removed;
  }

  const api = {
    FIELDS, ALL_FIELDS, FIELD_LABELS,
    moveFileBetween, removeEmptyDirs,
    clean, cleanAll, formatOf, editTags,
    splitNumTotal, formatTrack, formatDisc, tagNum,
    writeId3, writeFlac, writeMp4, writeOgg,
    writeId3Cover, writeFlacCover, writeMp4Cover, readCover, setCover, imageInfo,
    audioBytesForHash, moveFileInDir,
    applyFunction, applySteps,
    namesFromMask, tagsFromMask, qualityOf, cleanLayouts,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FileCraftTagWrite = api;
})(typeof window !== 'undefined' ? window : globalThis);
