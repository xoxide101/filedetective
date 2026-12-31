/* FileCraft — album check. Reads audio tags from file bytes, guesses the artist, album,
   title, year and track from file and folder names, formats release names and compares
   them with online album databases (MusicBrainz first, then the iTunes Search API).
   Only text is sent to the lookup services; the file itself is never uploaded. */
(function (root) {
  'use strict';

  const JUNK = /^(?:flac|mp3|wav|m4a|aac|ogg|opus|wma|aiff?|alac|ape|wv|320|256|192|160|128|v0|v2|vbr|cbr|web|web-dl|webrip|web-rip|bluray|blu-ray|bdrip|brrip|dvdrip|hdtv|rip|x264|x265|h264|h265|hevc|10bit|8bit|discography|album|albums|single|singles|ep|ost|deluxe|edition|remaster|remastered|bonus|tracks?|cd\d*|disc\s*\d+|vinyl|lp|jpg|jpeg|png|scan|scans|cue|log|m3u|playlist|download)$/i;
  const FIELD_KEYS = ['title', 'artist', 'albumArtist', 'album', 'year', 'track', 'disc', 'genre', 'label', 'catno', 'copyright'];
  const AUDIO_EXT = /\.(mp3|flac|m4a|m4b|m4p|aac|ogg|oga|opus|wav|wma|aiff?|alac|ape|wv|mpc|dsf|dff|mid|midi|mka|tak|tta|ofr|spx)$/i;

  function str(v) { return v == null ? '' : String(v); }
  function collapse(s) {
    const t = str(s);
    const z = t.indexOf('\u0000');
    return (z >= 0 ? t.slice(0, z) : t).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function tidyTag(v) { const s = collapse(v); return s.length > 300 ? s.slice(0, 300).trim() : s; }
  function bytesOf(input) {
    if (input instanceof Uint8Array) return input;
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    if (input && input.buffer instanceof ArrayBuffer) return new Uint8Array(input.buffer, input.byteOffset || 0, input.byteLength || 0);
    if (Array.isArray(input)) return new Uint8Array(input);
    return new Uint8Array(0);
  }
  function latin1(b, start, end) {
    let out = '';
    for (let i = start; i < end; i++) out += String.fromCharCode(b[i]);
    return out;
  }
  function utf8Decode(b, start, end) {
    const s = b.subarray ? b.subarray(start, end) : b.slice(start, end);
    try { return new TextDecoder('utf-8').decode(s); } catch (e) { return latin1(b, start, end); }
  }
  function cleanTagValue(key, v) {
    const s = tidyTag(v);
    if (!s) return '';
    if (key === 'year') { const m = s.match(/(?:19|20)\d{2}/); return m ? m[0] : ''; }
    if (key === 'track' || key === 'disc') { const m = s.match(/\d+/); return m ? String(Number(m[0])) : ''; }
    if (key === 'label' || key === 'copyright') {
      return s.replace(/^[\u2117\u00A9]\s*/g, '').replace(/^(?:19|20)\d{2}\s*/, '').replace(/\s*\.\s*$/, '').trim().slice(0, 120);
    }
    if (key === 'catno') return s.slice(0, 60);
    return s;
  }

  /* ---------- audio tag readers ---------- */
  function decodeTextBytes(b, start, end) {
    if (end <= start) return '';
    const enc = b[start];
    let p = start + 1;
    if (enc === 0) return latin1(b, p, end);
    if (enc === 3) return utf8Decode(b, p, end);
    let be = false;
    if (enc === 1) {
      if (p + 1 < end && b[p] === 0xFF && b[p + 1] === 0xFE) p += 2;
      else if (p + 1 < end && b[p] === 0xFE && b[p + 1] === 0xFF) { p += 2; be = true; }
    } else if (enc === 2) be = true;
    let out = '';
    for (let i = p; i + 1 < end; i += 2) {
      const c = be ? (b[i] << 8) | b[i + 1] : b[i] | (b[i + 1] << 8);
      if (c === 0) break;
      out += String.fromCharCode(c);
    }
    return out;
  }
  function syncSafe(b, o) { return ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f); }
  function id3v2(b, put) {
    if (b.length < 10 || b[0] !== 0x49 || b[1] !== 0x44 || b[2] !== 0x33) return;
    const ver = b[3];
    if (ver < 2 || ver > 4) return;
    const flags = b[5], size = syncSafe(b, 6);
    let p = 10;
    const end = Math.min(b.length, 10 + size);
    if (flags & 0x40) {
      if (ver === 4) p += syncSafe(b, p);
      else if (p + 4 <= end) p += 4 + (((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0);
    }
    const MAP = { TIT2: 'title', TT2: 'title', TPE1: 'artist', TP1: 'artist', TPE2: 'albumArtist', TP2: 'albumArtist', TALB: 'album', TAL: 'album', TDRC: 'year', TYER: 'year', TYE: 'year', TRCK: 'track', TRK: 'track', TPOS: 'disc', TPA: 'disc', TCON: 'genre', TCO: 'genre', TPUB: 'label', TCOP: 'copyright' };
    const idLen = ver === 2 ? 3 : 4, hdrLen = ver === 2 ? 6 : 10;
    let guard = 0;
    while (p + hdrLen <= end && guard++ < 4000) {
      let id = '';
      for (let i = 0; i < idLen; i++) id += String.fromCharCode(b[p + i]);
      if (!/^[A-Z0-9]{3,4}$/.test(id)) break;
      let fsize;
      if (ver === 2) fsize = (b[p + 3] << 16) | (b[p + 4] << 8) | b[p + 5];
      else if (ver === 4) fsize = syncSafe(b, p + 4);
      else fsize = ((b[p + 4] << 24) | (b[p + 5] << 16) | (b[p + 6] << 8) | b[p + 7]) >>> 0;
      const dstart = p + hdrLen, dend = Math.min(end, dstart + fsize);
      if (fsize <= 0 || dend <= dstart) { p = dstart; continue; }
      const key = MAP[id];
      if (key) put(key, decodeTextBytes(b, dstart, dend));
      p = dend;
    }
  }
  function id3v1(b, put) {
    const n = b.length;
    if (n < 128) return;
    const o = n - 128;
    if (b[o] !== 84 || b[o + 1] !== 65 || b[o + 2] !== 71) return;
    put('title', latin1(b, o + 3, o + 33));
    put('artist', latin1(b, o + 33, o + 63));
    put('album', latin1(b, o + 63, o + 93));
    put('year', latin1(b, o + 93, o + 97));
  }
  function mapVorbisKey(k, v, put) {
    const key = k.toUpperCase().replace(/[_ ]/g, '');
    if (key === 'TITLE') put('title', v);
    else if (key === 'ARTIST') put('artist', v);
    else if (key === 'ALBUMARTIST' || key === 'BAND') put('albumArtist', v);
    else if (key === 'ALBUM') put('album', v);
    else if (key === 'DATE' || key === 'YEAR' || key === 'ORIGINALDATE') put('year', v);
    else if (key === 'TRACKNUMBER') put('track', v);
    else if (key === 'DISCNUMBER') put('disc', v);
    else if (key === 'GENRE') put('genre', v);
    else if (key === 'LABEL' || key === 'ORGANIZATION' || key === 'PUBLISHER') put('label', v);
    else if (key === 'CATALOGNUMBER' || key === 'CATALOGID' || key === 'CATALOGNO') put('catno', v);
    else if (key === 'COPYRIGHT') put('copyright', v);
  }
  function vorbisComments(b, start, end, put) {
    let p = start;
    if (p + 4 > end) return;
    const vlen = (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24)) >>> 0;
    p += 4;
    if (p + vlen + 4 > end) return;
    p += vlen;
    const count = (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24)) >>> 0;
    p += 4;
    for (let i = 0; i < count && i < 200 && p + 4 <= end; i++) {
      const len = (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24)) >>> 0;
      p += 4;
      if (len > end - p) break;
      const s = utf8Decode(b, p, p + len);
      p += len;
      const eq = s.indexOf('=');
      if (eq > 0) mapVorbisKey(s.slice(0, eq), s.slice(eq + 1), put);
    }
  }
  function flacTags(b, put) {
    if (b.length < 8 || b[0] !== 0x66 || b[1] !== 0x4c || b[2] !== 0x61 || b[3] !== 0x43) return;
    let p = 4, guard = 0;
    while (p + 4 <= b.length && guard++ < 200) {
      const hdr = b[p], type = hdr & 0x7f;
      const len = (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3];
      p += 4;
      if (p + len > b.length) break;
      if (type === 4) vorbisComments(b, p, p + len, put);
      p += len;
      if (!(hdr & 0x80)) continue;
      break;
    }
  }
  function oggTags(b, put) {
    const lim = Math.min(b.length, 512 * 1024) - 12;
    for (let i = 0; i < lim; i++) {
      if (b[i] === 0x4f && b[i + 1] === 0x70 && b[i + 2] === 0x75 && b[i + 3] === 0x73 && b[i + 4] === 0x54 && b[i + 5] === 0x61 && b[i + 6] === 0x67 && b[i + 7] === 0x73) {
        vorbisComments(b, i + 8, Math.min(b.length, i + 8 + 512 * 1024), put);
        return;
      }
      if (b[i] === 0x03 && b[i + 1] === 0x76 && b[i + 2] === 0x6f && b[i + 3] === 0x72 && b[i + 4] === 0x62 && b[i + 5] === 0x69 && b[i + 6] === 0x73) {
        vorbisComments(b, i + 7, Math.min(b.length, i + 7 + 512 * 1024), put);
        return;
      }
    }
  }
  const MP4_KEYS = { '\u00A9nam': 'title', '\u00A9ART': 'artist', 'aART': 'albumArtist', '\u00A9alb': 'album', '\u00A9day': 'year', '\u00A9gen': 'genre', 'trkn': 'track', 'disk': 'disc', '\u00A9cpy': 'copyright' };
  function mp4Ilst(b, start, end, put) {
    let p = start, guard = 0;
    while (p + 8 <= end && guard++ < 300) {
      const size = ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;
      if (size < 8) break;
      const typ = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]);
      const key = MP4_KEYS[typ];
      const ce = Math.min(end, p + size);
      if (key) {
        let q = p + 8, g2 = 0;
        while (q + 16 <= ce && g2++ < 20) {
          const dsize = ((b[q] << 24) | (b[q + 1] << 16) | (b[q + 2] << 8) | b[q + 3]) >>> 0;
          const dtyp = String.fromCharCode(b[q + 4], b[q + 5], b[q + 6], b[q + 7]);
          if (dsize < 8) break;
          if (dtyp === 'data' && dsize >= 16) {
            const dstart = q + 16, dend = Math.min(ce, q + dsize);
            if (key === 'track' || key === 'disc') {
              if (dstart + 4 <= dend) put(key, String((b[dstart + 2] << 8) | b[dstart + 3]));
            } else put(key, utf8Decode(b, dstart, dend));
          }
          q += dsize;
        }
      }
      p += size;
    }
  }
  function mp4Walk(b, start, end, put, depth) {
    let p = start, guard = 0;
    while (p + 8 <= end && guard++ < 500) {
      const size = ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;
      if (size < 8) break;
      const typ = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]);
      const cs = p + 8, ce = Math.min(end, p + size);
      if (depth < 8) {
        if (typ === 'moov' || typ === 'udta' || typ === 'trak' || typ === 'mdia') mp4Walk(b, cs, ce, put, depth + 1);
        else if (typ === 'meta') { let q = cs; if (q + 4 <= ce && !b[q] && !b[q + 1] && !b[q + 2] && !b[q + 3]) q += 4; mp4Walk(b, q, ce, put, depth + 1); }
        else if (typ === 'ilst') mp4Ilst(b, cs, ce, put);
      }
      p = p + size;
    }
  }
  function mp4Tags(b, put) {
    if (b.length < 12) return;
    const typ0 = String.fromCharCode(b[4], b[5], b[6], b[7]);
    if (typ0 !== 'ftyp' && typ0 !== 'moov' && typ0 !== 'free' && typ0 !== 'wide' && typ0 !== 'skip') return;
    mp4Walk(b, 0, b.length, put, 0);
  }
  function riffTags(b, put) {
    if (b.length < 12) return;
    const hdr = String.fromCharCode(b[0], b[1], b[2], b[3]);
    if (hdr !== 'RIFF' && hdr !== 'FORM') return;
    let p = 12, guard = 0;
    while (p + 8 <= b.length && guard++ < 300) {
      const id = String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]);
      const sz = ((b[p + 4] | (b[p + 5] << 8) | (b[p + 6] << 16) | (b[p + 7] << 24)) >>> 0);
      const cs = p + 8, ce = Math.min(b.length, cs + sz);
      if (id === 'LIST' && cs + 4 <= ce) {
        const lt = String.fromCharCode(b[cs], b[cs + 1], b[cs + 2], b[cs + 3]);
        if (lt === 'INFO') {
          let q = cs + 4, g2 = 0;
          while (q + 8 <= ce && g2++ < 100) {
            const sid = String.fromCharCode(b[q], b[q + 1], b[q + 2], b[q + 3]);
            const ssz = ((b[q + 4] | (b[q + 5] << 8) | (b[q + 6] << 16) | (b[q + 7] << 24)) >>> 0);
            const ds = q + 8, de = Math.min(ce, ds + ssz);
            const val = latin1(b, ds, de).replace(/\u0000+$/, '');
            if (sid === 'INAM') put('title', val);
            else if (sid === 'IART') put('artist', val);
            else if (sid === 'IPRD') put('album', val);
            else if (sid === 'ICRD') put('year', val);
            else if (sid === 'IGNR') put('genre', val);
            else if (sid === 'ITRK' || sid === 'IPRT') put('track', val);
            else if (sid === 'ICOP') put('copyright', val);
            q = ds + ssz + (ssz & 1);
          }
        }
      }
      p = cs + sz + (sz & 1);
    }
  }
  function parseTags(input) {
    const b = bytesOf(input);
    const out = {};
    const put = (k, v) => {
      const key = k === 'albumartist' || k === 'album_artist' ? 'albumArtist' : k;
      if (FIELD_KEYS.indexOf(key) < 0 || out[key]) return;
      const val = cleanTagValue(key, v);
      if (val) out[key] = val;
    };
    if (!b.length) return out;
    try { id3v2(b, put); } catch (e) { /* not an ID3v2 tag */ }
    try { flacTags(b, put); } catch (e) { /* not a FLAC tag */ }
    try { oggTags(b, put); } catch (e) { /* not an Ogg tag */ }
    try { mp4Tags(b, put); } catch (e) { /* not an MP4 tag */ }
    try { riffTags(b, put); } catch (e) { /* not a RIFF tag */ }
    if (!out.title && !out.artist && !out.album) { try { id3v1(b, put); } catch (e) { /* no ID3v1 tag */ } }
    return out;
  }

  /* ---------- names: guess artist, album, title and year ---------- */
  function baseOf(s) {
    const t = str(s).replace(/\\/g, '/');
    const i = t.lastIndexOf('/');
    return i >= 0 ? t.slice(i + 1) : t;
  }
  function stripExt(s) { return str(s).replace(/\.[A-Za-z0-9]{1,5}$/, ''); }
  function yearOf(s) {
    const m = str(s).match(/(?:^|[\s._(\[{])((?:19|20)\d{2})(?=$|[\s._)\]}])/);
    return m ? m[1] : '';
  }
  function cleanPart(s) {
    let t = collapse(s);
    for (let i = 0; i < 8; i++) {
      const before = t;
      t = t.replace(/\s*[\[(]\s*(?:19|20)\d{2}\s*[\])]\s*$/, '');
      t = t.replace(/\s*[\[(]\s*([^\])]{1,40}?)\s*[\])]\s*$/, (m, inner) => {
        const x = inner.trim();
        return (JUNK.test(x) || /^(?:19|20)\d{2}$/.test(x) || /^(?:cd|disc|disk)\s*\d+$/i.test(x)) ? '' : m;
      });
      t = t.replace(/[\s._-]+(?:flac|mp3|wav|m4a|aac|ogg|opus|wma|320|256|192|128|v0|v2|web-dl|webrip|web|bluray|b-luray|bdrip|dvdrip|hdtv|rip|x264|x265|h264|h265|hevc|10bit|8bit)$/i, '');
      t = t.replace(/[\s._-]+(?:discography)$/i, '');
      t = t.replace(/\s*[-–—]\s*$/, '');
      if (t === before) break;
    }
    return t.replace(/^[\s._\-–—]+|[\s._\-–—]+$/g, '').replace(/\s+/g, ' ').trim();
  }
  function splitVersion(title) {
    const t = collapse(title || '');
    const m = t.match(/^(.*\S)\s*[\(\[]([^\)\]]{1,60})[\)\]]\s*$/);
    if (m && /\b(?:mix|remix|edit|version|instrumental|acoustic|live|demo|dub|mono|stereo|extended|radio|club|original|cover|karaoke|remaster|remastered|unplugged|reprise|short|long|vip|bootleg|rework|re-?edit)\b/i.test(m[2])) return { name: m[1].trim(), version: m[2].trim() };
    return { name: t, version: '' };
  }
  function parenPart(t) { const m = str(t).match(/^\(([^()]{1,60})\)$/); return m ? m[1].trim() : ''; }
  function isYearStr(x) { return /^(?:19|20)\d{2}$/.test(x); }
  function looksCatNo(x) { return !!x && x.length <= 24 && /\d/.test(x) && /^[A-Za-z0-9][A-Za-z0-9 ._\/-]*$/.test(x); }
  function trackPad(track, total) {
    const raw = collapse(track || '');
    const m = raw.match(/\d+/);
    const n = m ? String(Number(m[0]) || 0) : '';
    if (!n || n === '0') return '';
    const width = Math.max(2, Number(total) >= 100 ? 3 : 2, n.length);
    return n.padStart(width, '0');
  }
  function parseName(name, opts) {
    const o = opts || {};
    let raw = baseOf(name);
    if (!o.folder && !o.keepExt) raw = stripExt(raw);
    let s = raw.normalize ? raw.normalize('NFKC') : raw;
    s = s.replace(/[–—−]/g, '-').replace(/\u3000/g, ' ');
    const out = { artist: '', albumArtist: '', album: '', label: '', catno: '', title: '', version: '', year: yearOf(s), track: '', disc: '', raw: raw, discography: false, altArtist: '' };
    const isDisc = /\bdiscography\b/i.test(s);
    if (isDisc) {
      out.discography = true;
      s = s.replace(/[\s._-]*\bdiscography\b[\s._-]*/ig, ' ').trim();
      s = s.replace(/\s*[-]\s*$/, '').trim();
    }
    let m = s.match(/(?:^|[\s._\-(\[])(?:cd|disc|disk)\s*0?(\d+)(?=$|[\s._\-)\]])/i);
    if (m) { out.disc = String(Number(m[1])); s = s.replace(m[0], ' '); }
    m = s.match(/^\s*(\d{1,3})(?:\s*[._-]\s*|\s+)(?=\S)/);
    let lead = '';
    if (m && !o.folder) { lead = String(Number(m[1])); s = s.slice(m[0].length); }
    let parArtist = '';
    m = s.match(/^\s*[(\[]\s*([^)\]]{1,80})\s*[)\]]\s*(.+)$/);
    if (m) { parArtist = cleanPart(m[1]); s = m[2]; }
    s = cleanPart(s);
    if (out.discography && o.folder) {
      if (parArtist && s) { out.artist = s; out.altArtist = parArtist; }
      else out.artist = s || parArtist;
      return out;
    }
    let parts = s.split(/\s+-\s+/).map((x) => x.trim()).filter(Boolean);
    if (parts.length === 1 && o.folder && s.indexOf('-') >= 0) {
      const un = s.split('-').map((x) => x.trim()).filter(Boolean);
      if (un.length === 2 && un[0].length > 1 && un[1].length > 1) parts = un;
    }
    /* Record format: pull out parenthesised "(Record Number)" and "(Year)" parts, also combined "(CatNo) (Year)". */
    let metaPulled = false;
    const keep = [];
    for (const p of parts) {
      const gs = p.match(/\([^()]+\)/g);
      if (gs && p.replace(/\([^()]+\)/g, '').trim() === '') {
        let allMeta = true;
        for (const g of gs) {
          const inner = parenPart(g);
          if (isYearStr(inner)) { if (!out.year) out.year = inner; }
          else if (looksCatNo(inner)) { if (!out.catno) out.catno = inner; }
          else { allMeta = false; break; }
        }
        if (allMeta) { metaPulled = true; continue; }
      }
      keep.push(p);
    }
    parts = keep;
    const isNum = (t) => /^\d{1,3}$/.test(t);
    if (!o.folder && parts.length >= 4 && isNum(parts[parts.length - 2])) {
      out.artist = parts[0]; out.album = parts.slice(1, -2).join(' - '); out.track = String(Number(parts[parts.length - 2])); out.title = parts[parts.length - 1];
    } else if (!o.folder && parts.length >= 3 && isNum(parts[1])) {
      out.artist = parts[0]; out.track = String(Number(parts[1])); out.title = parts.slice(2).join(' - ');
    } else if (!o.folder && parts.length === 3) {
      const q = parts[2].match(/^(\d{1,3})\s*[._-]?\s+(.+)$/);
      if (q) { out.artist = parts[0]; out.album = parts[1]; out.track = String(Number(q[1])); out.title = q[2]; }
      else if (metaPulled || lead) { out.album = parts[0]; out.artist = parts[1]; out.albumArtist = parts[1]; out.title = parts[2]; }
    } else if (!o.folder && (metaPulled || lead) && parts.length === 4) {
      out.label = parts[0]; out.album = parts[1]; out.artist = parts[2]; out.albumArtist = parts[2]; out.title = parts[3];
    } else if (!o.folder && metaPulled && parts.length === 2) {
      out.album = parts[0]; out.artist = parts[1]; out.albumArtist = parts[1];
    }
    if (o.folder && metaPulled && !out.album && parts.length >= 1 && parts.length <= 3) {
      if (parts.length === 3) { out.label = parts[0]; out.album = parts[1]; out.artist = parts[2]; out.albumArtist = parts[2]; }
      else if (parts.length === 2) { out.album = parts[0]; out.artist = parts[1]; out.albumArtist = parts[1]; }
      else out.album = parts[0];
    } else if (!out.title && !out.album && parts.length === 2) {
      if (o.folder) { out.artist = parts[0]; out.album = parts[1]; out.albumArtist = parts[0]; }
      else { out.artist = parts[0]; out.title = parts[1]; }
    } else if (!out.title && !out.album && parts.length === 1) {
      if (o.folder) out.album = parts[0]; else out.title = parts[0];
    } else if (parts.length > 2 && !out.title && !out.album) {
      out.artist = parts[0];
      if (o.folder) { out.album = parts.slice(1).join(' - '); out.albumArtist = parts[0]; } else out.title = parts.slice(1).join(' - ');
    }
    if (lead && !out.track) out.track = lead;
    if (parArtist && !out.artist) out.artist = parArtist;
    if (out.title && !o.folder) { const sv = splitVersion(out.title); if (sv.version) { out.title = sv.name; out.version = sv.version; } }
    return out;
  }
  function folderHint(path) {
    const t = str(path).replace(/\\/g, '/').replace(/\/+$/, '');
    const parts = t.split('/').filter(Boolean);
    if (parts.length >= 2) return parts[parts.length - 2];
    if (parts.length === 1 && /\.[A-Za-z0-9]{1,5}$/.test(parts[0]) && AUDIO_EXT.test(parts[0])) return '';
    return parts.length === 1 ? parts[0] : '';
  }
  function guessHints(opts) {
    const o = opts || {};
    const tags = o.tags || {};
    const fileGuess = o.name ? parseName(o.name, { folder: false }) : {};
    const folderName = o.folder ? baseOf(o.folder) : '';
    const folderGuess = folderName ? parseName(folderName, { folder: true }) : {};
    const tagYear = cleanTagValue('year', tags.year || ''), tagTrack = cleanTagValue('track', tags.track || ''), tagDisc = cleanTagValue('disc', tags.disc || '');
    const tagTitle = collapse(tags.title || '');
    const tv = splitVersion(tagTitle || collapse(fileGuess.title || ''));
    const tagLabel = collapse(tags.label || ''), tagCopy = collapse(tags.copyright || '');
    /* A folder name only gives the album when it also names the artist, record number, label or year; a plain folder name does not. */
    const folderStrong = Boolean(folderGuess.album && (folderGuess.artist || folderGuess.catno || folderGuess.label || folderGuess.year || folderGuess.discography));
    const out = {
      artist: collapse(tags.artist || '') || collapse(fileGuess.artist || '') || collapse(folderGuess.artist || '') || '',
      albumArtist: collapse(tags.albumArtist || '') || collapse(fileGuess.albumArtist || '') || (folderStrong ? collapse(folderGuess.albumArtist || '') : '') || '',
      album: collapse(tags.album || '') || (folderStrong ? collapse(folderGuess.album || '') : '') || collapse(fileGuess.album || '') || collapse(folderGuess.album || '') || '',
      title: tv.name,
      version: tv.version || collapse(fileGuess.version || ''),
      year: tagYear || collapse(fileGuess.year || '') || collapse(folderGuess.year || '') || '',
      track: tagTrack || collapse(fileGuess.track || '') || '',
      disc: tagDisc || collapse(fileGuess.disc || '') || '',
      genre: collapse(tags.genre || '') || '',
      label: tagLabel || tagCopy || collapse(folderGuess.label || '') || collapse(fileGuess.label || '') || '',
      catno: collapse(tags.catno || '') || collapse(folderGuess.catno || '') || collapse(fileGuess.catno || '') || '',
      altArtist: collapse(folderGuess.altArtist || ''),
      sources: {},
    };
    out.sources.artist = tags.artist ? 'tag' : (fileGuess.artist ? 'file name' : (folderGuess.artist ? 'folder name' : ''));
    out.sources.album = tags.album ? 'tag' : (folderStrong ? 'folder name' : (fileGuess.album ? 'file name' : (folderGuess.album ? 'folder name' : '')));
    out.sources.year = tagYear ? 'tag' : (fileGuess.year ? 'file name' : (folderGuess.year ? 'folder name' : ''));
    out.sources.title = tags.title ? 'tag' : (fileGuess.title ? 'file name' : '');
    out.sources.label = (tagLabel || tagCopy) ? 'tag' : (folderGuess.label ? 'folder name' : (fileGuess.label ? 'file name' : ''));
    out.sources.catno = tags.catno ? 'tag' : (folderGuess.catno ? 'folder name' : (fileGuess.catno ? 'file name' : ''));
    return out;
  }
  function cleanName(s) { return collapse(s).replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim(); }
  function year4(v) { const m = collapse(v || '').match(/(?:19|20)\d{2}/); return m ? m[0] : ''; }
  function cleanCatNo(v) { return cleanName(v).replace(/^\((.*)\)$/, '$1'); }
  /* Original name with the English meaning added in brackets: "大遅刻 (Great lateness)". */
  function bilingual(orig, en) {
    const a = collapse(orig || ''), b = collapse(en || '');
    if (!a) return b;
    if (!b || normKey(a) === normKey(b)) return a;
    return a + ' (' + b + ')';
  }
  /* Local hints with the English meaning in place of non-English album, artist and title text (for lookup and compare). */
  function withEnglish(hints, en) {
    const src = hints || {}, h = Object.assign({}, src), e = en || {};
    if (e.artist) h.artist = e.artist;
    if (e.albumArtist) h.albumArtist = e.albumArtist;
    else if (e.artist && h.albumArtist && normKey(h.albumArtist) === normKey(src.artist)) h.albumArtist = e.artist;
    if (e.album) h.album = e.album;
    if (e.title) h.title = e.title;
    return h;
  }
  function formatRelease(r) {
    const x = r || {};
    const artist = collapse(x.artist || ''), album = collapse(x.album || x.title || '');
    let year = collapse(x.year || '');
    if (year && !/^\d{4}$/.test(year)) { const m = year.match(/(?:19|20)\d{2}/); year = m ? m[0] : ''; }
    let name;
    if (artist && album) name = artist + ' - ' + album;
    else name = album || artist || '';
    if (year) name += (name ? ' (' + year + ')' : year);
    return name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  /* Album (record) name: Label - Album - Artist - (Record Number) - (Year). Missing parts are left out. */
  function formatAlbumName(r) {
    const x = r || {};
    const label = cleanName(x.label || ''), album = cleanName(bilingual(x.album || x.title || '', x.albumEn || '')), artist = cleanName(bilingual(x.artist || '', x.artistEn || ''));
    const catno = cleanCatNo(x.catno || ''), year = year4(x.year || '');
    const parts = [];
    if (label) parts.push(label);
    if (album) parts.push(album);
    if (artist) parts.push(artist);
    if (catno) parts.push('(' + catno + ')');
    if (year) parts.push('(' + year + ')');
    return parts.join(' - ');
  }
  /* Track name: 01 - Album - Album Artist - (Record Number) (Year) - Track Name (Version Mix).
     The track number has 2 digits (01 - 99), or 3 digits (001 - 999) when the release has 100 or more tracks. */
  function formatTrackName(r, opts) {
    const x = r || {}, o = opts || {};
    const total = Number(x.tracks || o.tracks || 0);
    const num = trackPad(x.track, total);
    const album = cleanName(bilingual(x.album || '', x.albumEn || '')), artist = cleanName(bilingual(x.albumArtist || x.artist || '', x.albumArtistEn || x.artistEn || ''));
    const catno = cleanCatNo(x.catno || ''), year = year4(x.year || '');
    const tv = collapse(x.title || '');
    let main = tv, ver = collapse(x.version || '');
    if (tv) { const sv = splitVersion(tv); if (sv.version) { main = sv.name; ver = sv.version; } }
    const titlePart = cleanName(bilingual(main, x.titleEn || '')) + (ver ? ' (' + cleanName(ver) + ')' : '');
    const block = [catno ? '(' + catno + ')' : '', year ? '(' + year + ')' : ''].filter(Boolean).join(' ');
    const parts = [];
    if (num) parts.push(num);
    if (album) parts.push(album);
    if (artist) parts.push(artist);
    if (block) parts.push(block);
    if (titlePart) parts.push(titlePart);
    return parts.join(' - ');
  }

  /* ---------- compare a local guess with an online release ---------- */
  function normKey(s) {
    let t = str(s);
    if (t.normalize) t = t.normalize('NFKD');
    t = t.replace(/[\u0300-\u036f]/g, '').toLowerCase();
    t = t.replace(/&/g, ' and ').replace(/['\u2018\u2019`]/g, '').replace(/[^a-z0-9\u00c0-\u024f\u0370-\u1fff\u3040-\u9fff\uac00-\ud7af]+/g, ' ').replace(/\s+/g, ' ').trim();
    return t;
  }
  function stripSuffix(x) { return x.replace(/\s+(?:single|ep|album)$/i, '').trim(); }
  function sameText(a, b) {
    if (!a || !b) return null;
    const na = normKey(a), nb = normKey(b);
    if (na && nb && (na === nb || stripSuffix(na) === nb || na === stripSuffix(nb) || stripSuffix(na) === stripSuffix(nb))) return true;
    let ra = '', rb = '';
    try {
      let N = root.FileCraftNames;
      if (!N && typeof require === 'function') { try { N = require('./names.js'); } catch (e2) { N = null; } }
      if (N && typeof N.romanize === 'function') { ra = normKey(N.romanize(a)); rb = normKey(N.romanize(b)); }
    } catch (e) { /* romanize is optional */ }
    if (ra && rb && (ra === rb || stripSuffix(ra) === rb || ra === stripSuffix(rb))) return true;
    return false;
  }
  function compare(local, rel) {
    const L = local || {}, R = rel || {};
    const fields = [];
    const add = (key, label) => {
      const lv = collapse(L[key] || ''), rv = collapse(R[key] || (key === 'album' ? R.title : '') || '');
      const same = (lv && rv) ? sameText(lv, rv) : null;
      fields.push({ key: key, label: label, local: lv, remote: rv, same: same });
    };
    add('artist', 'Artist');
    add('album', 'Album');
    add('year', 'Year');
    add('label', 'Label');
    add('catno', 'Record number');
    const fa = fields[0], fl = fields[1], fy = fields[2], flb = fields[3], fc = fields[4];
    let st = 'new', label = 'Not in this file';
    if (fl.local || fa.local) {
      if (fl.same === false) { st = 'differ'; label = 'Album differs'; }
      else if (fa.same === false) { st = 'differ'; label = 'Artist differs'; }
      else if (fl.same === true && fy.same === false) { st = 'differ'; label = 'Year differs'; }
      else if (fl.same === true && fy.same !== false && (fa.same === true || fa.same === null) && flb.same === false) { st = 'differ'; label = 'Label differs'; }
      else if (fl.same === true && fy.same !== false && (fa.same === true || fa.same === null) && fc.same === false) { st = 'differ'; label = 'Record number differs'; }
      else if (fl.same === true && fa.same === true) { st = 'match'; label = 'Matches'; }
      else if (fl.same === true && fa.same === null) { st = 'match'; label = 'Album name matches'; }
      else if (fl.same === null && fa.same === true) { st = 'match'; label = 'Artist name matches'; }
      else { st = 'match'; label = 'Likely match'; }
    }
    return { state: st, label: label, same: st === 'match', fields: fields, diffs: fields.filter((f) => f.same === false) };
  }

  /* ---------- online lookup: MusicBrainz first, iTunes Search API as fallback ---------- */
  let mbNextAt = 0;
  function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
  function cleanQuery(s) { return collapse(s).replace(/["\\:]/g, ' ').replace(/\s+/g, ' ').trim(); }
  function musicbrainzQuery(q) {
    const x = q || {};
    const artist = cleanQuery(x.artist), album = cleanQuery(x.album), title = cleanQuery(x.title);
    const bits = [];
    if (album) bits.push('release:"' + album + '"');
    else if (!artist && title) bits.push('release:"' + title + '"');
    if (artist) bits.push('artist:"' + artist + '"');
    if (!bits.length && x.text) bits.push(cleanQuery(x.text));
    return bits.join(' AND ');
  }
  function mbCandidate(r) {
    const artist = (r['artist-credit'] || []).map((a) => (a.name || (a.artist && a.artist.name) || '') + (a.joinphrase || '')).join('').replace(/\s+/g, ' ').trim();
    const rg = r['release-group'] || {};
    const types = [rg['primary-type']].concat(rg['secondary-types'] || []).filter(Boolean);
    const labels = [], catnos = [], formats = [];
    for (const li of r['label-info'] || []) {
      const n = li && li.label && li.label.name; if (n && labels.indexOf(n) < 0) labels.push(n);
      const cn = li && li['catalog-number']; if (cn && catnos.indexOf(cn) < 0) catnos.push(cn);
    }
    for (const md of r.media || []) { if (md && md.format && formats.indexOf(md.format) < 0) formats.push(md.format); }
    return {
      id: str(r.id), title: collapse(r.title), artist: artist,
      year: (str(r.date).match(/(?:19|20)\d{2}/) || [''])[0], date: str(r.date),
      country: str(r.country), status: str(r.status), type: types.join(' + '),
      tracks: Number(r['track-count']) || 0, formats: formats.join(', '), label: labels.join(', '), catno: catnos.join(' / '),
      score: Number(r.score) || 0, source: 'MusicBrainz', url: r.id ? 'https://musicbrainz.org/release/' + r.id : '',
    };
  }
  function itLabel(s) {
    return cleanTagValue('label', str(s || '').replace(/^[\u2117\u00A9]\s*/g, '').replace(/^(?:19|20)\d{2}\s*/, ''));
  }
  function itCandidate(r) {
    return {
      id: r.collectionId ? 'itunes-' + r.collectionId : '', title: collapse(r.collectionName), artist: collapse(r.artistName),
      year: (str(r.releaseDate).match(/(?:19|20)\d{2}/) || [''])[0], date: str(r.releaseDate).slice(0, 10),
      country: str(r.country), status: '', type: collapse(r.collectionType || 'Album'),
      tracks: Number(r.trackCount) || 0, formats: '', label: itLabel(r.copyright || ''), catno: '', score: 0,
      source: 'iTunes', url: str(r.collectionViewUrl),
    };
  }
  async function lookup(q, opts) {
    const o = opts || {};
    const fetchFn = o.fetch || (typeof fetch !== 'undefined' ? fetch : null);
    if (!fetchFn) throw new Error('This browser cannot look up albums.');
    const x = typeof q === 'string' ? { text: q } : (q || {});
    const limit = Math.max(1, Math.min(12, Number(o.limit) || 6));
    let mbErr = '';
    if (o.source !== 'itunes') {
      const mq = musicbrainzQuery(x);
      if (mq) {
        try {
          const now = Date.now();
          if (now < mbNextAt) await sleep(mbNextAt - now);
          mbNextAt = Date.now() + 1100;
          const url = 'https://musicbrainz.org/ws/2/release/?query=' + encodeURIComponent(mq) + '&fmt=json&limit=' + limit;
          const res = await fetchFn(url, { headers: { Accept: 'application/json' } });
          if (!res.ok) throw new Error('MusicBrainz answered with HTTP ' + res.status + '.');
          const data = await res.json();
          const list = (data.releases || []).map(mbCandidate).filter((c) => c.title);
          if (list.length) return { source: 'MusicBrainz', query: mq, candidates: list, note: '' };
        } catch (e) { mbErr = (e && e.message) || String(e); }
      }
    }
    let itErr = '';
    if (o.source !== 'musicbrainz') {
      const term = collapse(x.artist && (x.album || x.title) ? x.artist + ' ' + (x.album || x.title) : (x.album || x.title || x.text || x.artist || ''));
      if (term) {
        try {
          const url = 'https://itunes.apple.com/search?term=' + encodeURIComponent(term) + '&media=music&entity=album&limit=' + limit;
          const res = await fetchFn(url);
          if (!res.ok) throw new Error('iTunes answered with HTTP ' + res.status + '.');
          const data = await res.json();
          const list = (data.results || []).filter((r) => r && (r.wrapperType === 'collection' || r.collectionName)).map(itCandidate).filter((c) => c.title);
          if (list.length) return { source: 'iTunes', query: term, candidates: list, note: mbErr ? 'MusicBrainz did not answer (' + mbErr + '). Results come from the iTunes Search API.' : '' };
        } catch (e) { itErr = (e && e.message) || String(e); }
      }
    }
    const msg = itErr || mbErr || 'No album was found.';
    return { source: '', query: '', candidates: [], note: msg };
  }

  /* ---------- rename preview and renaming on disk (File System Access handles) ---------- */
  function safeDiskName(name) {
    let s = collapse(String(name == null ? '' : name).normalize ? String(name).normalize('NFKC') : String(name == null ? '' : name));
    s = s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/^[. ]+/, '').replace(/[. ]+$/g, '').trim();
    if (!s || s === '.' || s === '..') return '';
    const ext = (s.match(/\.[A-Za-z0-9]{1,8}$/) || [''])[0];
    const room = 180 - ext.length;
    if (s.length - ext.length > room) {
      let stem = s.slice(0, s.length - ext.length).slice(0, room);
      const soft = Math.max(stem.lastIndexOf(' '), stem.lastIndexOf('-'));
      if (soft >= Math.floor(room * 0.6)) stem = stem.slice(0, soft);
      s = stem.replace(/[. ]+$/g, '') + ext;
    }
    return s;
  }
  /* New name for an Album names dialog row: folder = album name format, file = track name format + its extension.
     Returns '' when there is nothing to put in the name. */
  function renameNameFor(item) {
    const it = item || {}, g = it.guess || {}, en = it.en || null;
    const artist = g.albumArtist || g.artist;
    const artistEn = en && (en.albumArtist || en.artist);
    if (it.kind === 'folder') {
      const nm = formatAlbumName({ label: g.label, album: g.album || it.name, albumEn: en && en.album, artist: artist, artistEn: artistEn, catno: g.catno, year: g.year });
      return safeDiskName(nm);
    }
    const ext = (String(it.name || '').match(/\.[A-Za-z0-9]{1,8}$/) || [''])[0];
    const base = formatTrackName({ track: g.track, album: g.album, albumEn: en && en.album, albumArtist: artist, artistEn: artistEn, catno: g.catno, year: g.year, title: g.title, titleEn: en && en.title, version: g.version });
    if (!base) return safeDiskName(String(it.name || ''));
    return safeDiskName(/\.[A-Za-z0-9]{1,8}$/.test(base) ? base : base + ext);
  }
  async function entryMissing(dir, name) {
    for (const k of ['getFileHandle', 'getDirectoryHandle']) {
      if (typeof dir[k] !== 'function') continue;
      let ex = false;
      try { await dir[k](name); ex = true; } catch (e) { ex = false; }
      if (ex) return false;
    }
    return true;
  }
  async function renameOneEntry(dir, oldName, newName, kind) {
    if (!(await entryMissing(dir, newName))) throw new Error('a ' + (kind === 'folder' ? 'folder' : 'file') + ' named "' + newName + '" already exists there.');
    if (kind === 'folder') {
      const dh = await dir.getDirectoryHandle(oldName);
      let moved = false;
      if (typeof dh.move === 'function') { try { await dh.move(newName); moved = true; } catch (e) { moved = false; } }
      if (!moved) {
        const nd = await dir.getDirectoryHandle(newName, { create: true });
        const copyTree = async (src, dst) => {
          if (typeof src.entries !== 'function') throw new Error('this browser cannot copy a folder.');
          for await (const pair of src.entries()) {
            const n = Array.isArray(pair) ? pair[0] : pair.name, h = Array.isArray(pair) ? pair[1] : pair;
            if (!h) continue;
            if (h.kind === 'directory') await copyTree(h, await dst.getDirectoryHandle(n, { create: true }));
            else {
              const f = await h.getFile();
              const nh = await dst.getFileHandle(n, { create: true });
              const w = await nh.createWritable();
              try { await w.write(f); await w.close(); } catch (e) { try { await w.abort(); } catch (e2) { /* ignore */ } throw e; }
            }
          }
        };
        try { await copyTree(dh, nd); } catch (e) { try { await dir.removeEntry(newName, { recursive: true }); } catch (e2) { /* ignore */ } throw e; }
        await dir.removeEntry(oldName, { recursive: true });
      }
      return;
    }
    const fh = await dir.getFileHandle(oldName);
    let moved = false;
    if (typeof fh.move === 'function') { try { await fh.move(newName); moved = true; } catch (e) { moved = false; } }
    if (!moved) {
      const file = await fh.getFile();
      const out = await dir.getFileHandle(newName, { create: true });
      const w = await out.createWritable();
      try { await w.write(file); await w.close(); } catch (e) { try { await out.remove(); } catch (e2) { /* ignore */ } throw e; }
      await dir.removeEntry(oldName);
    }
  }
  /* Rename the ticked entries inside one folder handle. Uses move() when the browser has it, else copy then remove the old name.
     When a new name is already used (for example two names are swapped) the entries go to a temporary name first. */
  async function renameEntriesInDir(dir, rows) {
    const done = [], errors = [];
    const list = (Array.isArray(rows) ? rows : []).map((r) => ({
      oldName: String((r && r.oldName) || ''), newName: String((r && r.newName) || ''), kind: r && r.kind === 'folder' ? 'folder' : 'file',
    })).filter((r) => r.oldName && r.newName && r.oldName !== r.newName);
    if (!dir || !list.length) return { done: done, errors: errors };
    const existing = new Set();
    try { if (typeof dir.values === 'function') { for await (const h of dir.values()) { if (h && h.name) existing.add(String(h.name).toLowerCase()); } } } catch (e) { /* ignore */ }
    const tempRows = list.filter((r) => existing.has(r.newName.toLowerCase()) && r.newName.toLowerCase() !== r.oldName.toLowerCase());
    const direct = list.filter((r) => tempRows.indexOf(r) < 0);
    const stamp = Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e4).toString(36);
    const moving = [];
    for (let i = 0; i < tempRows.length; i++) {
      const r = tempRows[i], tmp = '.fc-rename-' + stamp + '-' + i;
      try { await renameOneEntry(dir, r.oldName, tmp, r.kind); moving.push({ row: r, tmp: tmp }); }
      catch (e) { errors.push(r.oldName + ': ' + ((e && e.message) || String(e))); }
    }
    for (const m of moving) {
      try { await renameOneEntry(dir, m.tmp, m.row.newName, m.row.kind); done.push({ oldName: m.row.oldName, newName: m.row.newName, kind: m.row.kind }); }
      catch (e) { errors.push(m.row.oldName + ': ' + ((e && e.message) || String(e))); try { await renameOneEntry(dir, m.tmp, m.row.oldName, m.row.kind); } catch (e2) { /* keep the temporary name */ } }
    }
    for (const r of direct) {
      try { await renameOneEntry(dir, r.oldName, r.newName, r.kind); done.push({ oldName: r.oldName, newName: r.newName, kind: r.kind }); }
      catch (e) { errors.push(r.oldName + ': ' + ((e && e.message) || String(e))); }
    }
    return { done: done, errors: errors };
  }

  const api = {
    AUDIO_EXT, parseTags, parseName, folderHint, guessHints, formatRelease, formatAlbumName, formatTrackName, splitVersion, trackPad,
    bilingual, withEnglish, compare, sameText, normKey, musicbrainzQuery, lookup,
    safeDiskName, renameNameFor, renameEntriesInDir,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FileCraftAlbums = api;
})(typeof window !== 'undefined' ? window : globalThis);
