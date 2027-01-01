/* FileCraft — album check. Reads audio tags from file bytes, guesses the artist, album,
   title, year and track from file and folder names, formats release names and compares
   them with online album databases (MusicBrainz first, then the iTunes Search API).
   Only text is sent to the lookup services; the file itself is never uploaded. */
(function (root) {
  'use strict';

  const JUNK = /^(?:flac|mp3|wav|m4a|aac|ogg|opus|wma|aiff?|alac|ape|wv|320|256|192|160|128|v0|v2|vbr|cbr|web|web-dl|webrip|web-rip|bluray|blu-ray|bdrip|brrip|dvdrip|hdtv|rip|x264|x265|h264|h265|hevc|10bit|8bit|discography|album|albums|single|singles|ep|ost|compilation|compilations|various artists|deluxe|edition|remaster|remastered|bonus|tracks?|cd\d*|disc\s*\d+|vinyl|lp|jpg|jpeg|png|scan|scans|cue|log|m3u|playlist|download|シングル|ミニアルバム|コンピレーション|ベストアルバム)$/i;
  /* TV tie-in names: TVアニメ「…」エンディングテーマ「途切れないで」 → the song is 途切れないで. */
  const THEME_RE = /(?:エンディングテーマ|オープニングテーマ|挿入歌|主題歌|イメージソング|エンディング|オープニング)\s*[「『]([^」』]{1,80})[」』]\s*$/;
  const THEME_EN_RE = /(?:ending|opening|insert)\s+theme(?:\s+[^"“]{0,60})?\s*["“]([^"”]{1,80})["”]\s*$/i;
  const FIELD_KEYS = ['title', 'artist', 'albumArtist', 'album', 'year', 'track', 'disc', 'genre', 'label', 'catno', 'copyright', 'comment', 'composer', 'bpm', 'musicbrainzTrackId', 'musicbrainzReleaseId', 'musicbrainzReleaseTrackId', 'musicbrainzReleaseGroupId', 'musicbrainzArtistId', 'musicbrainzAlbumArtistId', 'titleSort', 'artistSort', 'albumArtistSort', 'albumSort'];
  const AUDIO_EXT = /\.(mp3|flac|m4a|m4b|m4p|aac|ogg|oga|opus|wav|wma|aiff?|alac|ape|wv|mpc|dsf|dff|mid|midi|mka|tak|tta|ofr|spx)$/i;

  function str(v) { return v == null ? '' : String(v); }
  function collapse(s) {
    const t = str(s);
    const z = t.indexOf('\u0000');
    return (z >= 0 ? t.slice(0, z) : t).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  /* NFKC for fullwidth letters and digits (ＣＤ１ → CD1) while fullwidth punctuation stays as written
     (？ ！ ： ／ ＊ ＜ ＞ ｜ ＂ ＼): a fullwidth ？ is legal in a name and must not turn into ? and disappear. */
  const FW_KEEP = /[？！：／＊＜＞｜＂＼]/g;
  function normalizeName(s) {
    const t = str(s);
    if (!t.normalize) return t;
    const keep = [];
    const p = t.replace(FW_KEEP, (c) => { keep.push(c); return '\uE000' + (keep.length - 1) + '\uE001'; });
    return p.normalize('NFKC').replace(/\uE000(\d+)\uE001/g, (m, i) => (keep[Number(i)] !== undefined ? keep[Number(i)] : m));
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
  function numTotalOf(v) {
    const m = String(v == null ? '' : v).match(/(\d+)(?:\s*\/\s*(\d+))?/);
    if (!m) return null;
    const num = parseInt(m[1], 10), total = m[2] ? parseInt(m[2], 10) : 0;
    if (!(num > 0)) return null;
    return { num: num, total: total > 0 ? total : 0 };
  }
  /* Track: 01 to 99, or 001 to 999 when the number or the total has 3 digits; a total stays after a slash (03/12). */
  function formatTrack(v) {
    const p = numTotalOf(v);
    if (!p) return '';
    const width = p.num >= 100 || p.total >= 100 ? 3 : 2;
    const out = String(p.num).padStart(width, '0');
    return p.total ? out + '/' + String(p.total) : out;
  }
  /* Disc: always number/total, so single-disc albums show 1/1 and disc 1 of 2 shows 1/2. */
  function formatDisc(v) {
    const p = numTotalOf(v);
    if (!p) return '';
    return p.num + '/' + Math.max(p.num, p.total || p.num);
  }
  function cleanTagValue(key, v) {
    const s = tidyTag(v);
    if (!s) return '';
    if (key === 'year') { const m = s.match(/(?:19|20)\d{2}/); return m ? m[0] : ''; }
    if (key === 'track') return formatTrack(s);
    if (key === 'disc') return formatDisc(s);
    if (key === 'bpm') { const m = s.match(/\d+(?:\.\d+)?/); return m ? m[0] : ''; }
    if (key === 'label' || key === 'copyright') {
      return s.replace(/^[\u2117\u00A9]\s*/g, '').replace(/^(?:19|20)\d{2}\s*/, '').replace(/\s*\.\s*$/, '').trim().slice(0, 120);
    }
    if (key === 'catno') return s.slice(0, 60);
    return s;
  }

  /* ---------- audio tag readers ---------- */
  function decodeWithEnc(b, enc, p, end) {
    if (end <= p) return '';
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
  function decodeTextBytes(b, start, end) {
    if (end <= start) return '';
    return decodeWithEnc(b, b[start], start + 1, end);
  }
  /* COMM / COM frame: encoding byte, 3-byte language, a short description and then the comment text. */
  function decodeComment(b, start, end) {
    if (end <= start) return '';
    const enc = b[start];
    let p = start + 4;
    if (p >= end) return '';
    if (enc === 0 || enc === 3) {
      while (p < end && b[p] !== 0) p++;
      p += 1;
    } else {
      while (p + 1 < end && !(b[p] === 0 && b[p + 1] === 0)) p += 2;
      p += 2;
    }
    return p < end ? decodeWithEnc(b, enc, p, end) : '';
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
    const MAP = { TIT2: 'title', TT2: 'title', TPE1: 'artist', TP1: 'artist', TPE2: 'albumArtist', TP2: 'albumArtist', TALB: 'album', TAL: 'album', TDRC: 'year', TYER: 'year', TYE: 'year', TRCK: 'track', TRK: 'track', TPOS: 'disc', TPA: 'disc', TCON: 'genre', TCO: 'genre', TPUB: 'label', TCOP: 'copyright', TCOM: 'composer', TCM: 'composer', TBPM: 'bpm', TBP: 'bpm', TSOT: 'titleSort', TSOP: 'artistSort', TSO2: 'albumArtistSort', TSOA: 'albumSort' };
    const TXXX = { 'musicbrainz track id': 'musicbrainzTrackId', 'musicbrainz album id': 'musicbrainzReleaseId', 'musicbrainz release track id': 'musicbrainzReleaseTrackId', 'musicbrainz release group id': 'musicbrainzReleaseGroupId', 'musicbrainz artist id': 'musicbrainzArtistId', 'musicbrainz album artist id': 'musicbrainzAlbumArtistId' };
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
      if (id === 'COMM' || id === 'COM') put('comment', decodeComment(b, dstart, dend));
      else if (id === 'TXXX') {
        const enc = b[dstart], p0 = dstart + 1;
        let q = p0;
        if (enc === 0 || enc === 3) { while (q < dend && b[q] !== 0) q++; }
        else { while (q + 1 < dend && !(b[q] === 0 && b[q + 1] === 0)) q += 2; }
        const desc = decodeWithEnc(b, enc, p0, q).trim().toLowerCase();
        const val = q + (enc === 0 || enc === 3 ? 1 : 2);
        if (TXXX[desc] && val < dend) put(TXXX[desc], decodeWithEnc(b, enc, val, dend));
      }
      else if (key) put(key, decodeTextBytes(b, dstart, dend));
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
    put('comment', latin1(b, o + 97, o + 127));
  }
  function mapVorbisKey(k, v, put) {
    const key = k.toUpperCase().replace(/[_ ]/g, '');
    if (key === 'TITLE') put('title', v);
    else if (key === 'ARTIST') put('artist', v);
    else if (key === 'ALBUMARTIST' || key === 'BAND') put('albumArtist', v);
    else if (key === 'ALBUM') put('album', v);
    else if (key === 'DATE' || key === 'YEAR' || key === 'ORIGINALDATE') put('year', v);
    else if (key === 'TRACKNUMBER') put('track', v);
    else if (key === 'TRACKTOTAL' || key === 'TOTALTRACKS') put('trackTotal', v);
    else if (key === 'DISCNUMBER') put('disc', v);
    else if (key === 'DISCTOTAL' || key === 'TOTALDISCS') put('discTotal', v);
    else if (key === 'GENRE') put('genre', v);
    else if (key === 'LABEL' || key === 'ORGANIZATION' || key === 'PUBLISHER') put('label', v);
    else if (key === 'CATALOGNUMBER' || key === 'CATALOGID' || key === 'CATALOGNO') put('catno', v);
    else if (key === 'COPYRIGHT') put('copyright', v);
    else if (key === 'COMMENT' || key === 'DESCRIPTION') put('comment', v);
    else if (key === 'COMPOSER' || key === 'LYRICIST') put('composer', v);
    else if (key === 'BPM' || key === 'TEMPO') put('bpm', v);
    else if (key === 'MUSICBRAINZTRACKID') put('musicbrainzTrackId', v);
    else if (key === 'MUSICBRAINZALBUMID' || key === 'MUSICBRAINZRELEASEID') put('musicbrainzReleaseId', v);
    else if (key === 'MUSICBRAINZRELEASETRACKID') put('musicbrainzReleaseTrackId', v);
    else if (key === 'MUSICBRAINZRELEASEGROUPID') put('musicbrainzReleaseGroupId', v);
    else if (key === 'MUSICBRAINZARTISTID') put('musicbrainzArtistId', v);
    else if (key === 'MUSICBRAINZALBUMARTISTID') put('musicbrainzAlbumArtistId', v);
    else if (key === 'TITLESORT') put('titleSort', v);
    else if (key === 'ARTISTSORT') put('artistSort', v);
    else if (key === 'ALBUMARTISTSORT') put('albumArtistSort', v);
    else if (key === 'ALBUMSORT') put('albumSort', v);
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
  const MP4_KEYS = { '\u00A9nam': 'title', '\u00A9ART': 'artist', 'aART': 'albumArtist', '\u00A9alb': 'album', '\u00A9day': 'year', '\u00A9gen': 'genre', 'trkn': 'track', 'disk': 'disc', '\u00A9cpy': 'copyright', '\u00A9wrt': 'composer', '\u00A9cmt': 'comment', 'tmpo': 'bpm', 'sonm': 'titleSort', 'soar': 'artistSort', 'soaa': 'albumArtistSort', 'soal': 'albumSort' };
  const MP4_FREE = { 'LABEL': 'label', 'CATALOGNUMBER': 'catno', 'MUSICBRAINZ TRACK ID': 'musicbrainzTrackId', 'MUSICBRAINZ ALBUM ID': 'musicbrainzReleaseId', 'MUSICBRAINZ RELEASE TRACK ID': 'musicbrainzReleaseTrackId', 'MUSICBRAINZ RELEASE GROUP ID': 'musicbrainzReleaseGroupId', 'MUSICBRAINZ ARTIST ID': 'musicbrainzArtistId', 'MUSICBRAINZ ALBUM ARTIST ID': 'musicbrainzAlbumArtistId' };
  /* Freeform "----" atom: mean com.apple.iTunes, name LABEL / CATALOGNUMBER / MusicBrainz ... ID. */
  function mp4FreeTag(b, start, end, put) {
    let p = start, mean = '', name = '', value = '', guard = 0;
    while (p + 8 <= end && guard++ < 12) {
      const sz = ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;
      if (sz < 8) break;
      const typ = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]);
      const cs = p + 8, ce = Math.min(end, p + sz);
      if (typ === 'mean' && cs + 4 <= ce) mean = latin1(b, cs + 4, ce);
      else if (typ === 'name' && cs + 4 <= ce) name = latin1(b, cs + 4, ce);
      else if (typ === 'data' && cs + 8 <= ce) value = utf8Decode(b, cs + 8, ce);
      p += sz;
    }
    if (!/com\.apple\.iTunes/i.test(mean)) return;
    const key = MP4_FREE[name.toUpperCase()];
    if (key) put(key, value);
  }
  function mp4Ilst(b, start, end, put) {
    let p = start, guard = 0;
    while (p + 8 <= end && guard++ < 300) {
      const size = ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;
      if (size < 8) break;
      const typ = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]);
      const key = MP4_KEYS[typ];
      const ce = Math.min(end, p + size);
      if (typ === '----') { mp4FreeTag(b, p + 8, ce, put); p += size; continue; }
      if (key) {
        let q = p + 8, g2 = 0;
        while (q + 16 <= ce && g2++ < 20) {
          const dsize = ((b[q] << 24) | (b[q + 1] << 16) | (b[q + 2] << 8) | b[q + 3]) >>> 0;
          const dtyp = String.fromCharCode(b[q + 4], b[q + 5], b[q + 6], b[q + 7]);
          if (dsize < 8) break;
          if (dtyp === 'data' && dsize >= 16) {
            const dstart = q + 16, dend = Math.min(ce, q + dsize);
            if (key === 'track' || key === 'disc') {
              if (dstart + 4 <= dend) {
                const pnum = (b[dstart + 2] << 8) | b[dstart + 3];
                const ptot = dstart + 6 <= dend ? ((b[dstart + 4] << 8) | b[dstart + 5]) : 0;
                put(key, String(pnum) + (ptot ? '/' + ptot : ''));
              }
            } else if (key === 'bpm') {
              if (dstart + 2 <= dend) put(key, String((b[dstart] << 8) | b[dstart + 1]));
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
    const be = hdr === 'FORM';
    let p = 12, guard = 0;
    while (p + 8 <= b.length && guard++ < 300) {
      const id = String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]);
      const sz = be ? (((b[p + 4] << 24) | (b[p + 5] << 16) | (b[p + 6] << 8) | b[p + 7]) >>> 0) : (((b[p + 4] | (b[p + 5] << 8) | (b[p + 6] << 16) | (b[p + 7] << 24)) >>> 0));
      const cs = p + 8, ce = Math.min(b.length, cs + sz);
      if (/^ID3 $/i.test(id) && sz >= 10 && b[cs] === 0x49 && b[cs + 1] === 0x44 && b[cs + 2] === 0x33) {
        /* The ID3 chunk wins over an old LIST INFO chunk in the same WAV or AIFF file. */
        id3v2(b.subarray(cs, ce), (k, v) => put(k, v, true));
      }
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
            else if (sid === 'ICMT') put('comment', val);
            else if (sid === 'IMUS') put('composer', val);
            else if (sid === 'IBPM') put('bpm', val);
            q = ds + ssz + (ssz & 1);
          }
        }
      }
      p = cs + sz + (sz & 1);
    }
  }
  /* WMA (ASF): Content Description (title, author, copyright, description) and Extended Content Description. */
  const ASF_G_HEADER = [0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11, 0xa6, 0xd9, 0x00, 0xaa, 0x00, 0x62, 0xce, 0x6c];
  const ASF_G_CONTENT = [0x33, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11, 0xa6, 0xd9, 0x00, 0xaa, 0x00, 0x62, 0xce, 0x6c];
  const ASF_G_EXT = [0x40, 0xa4, 0xd0, 0xd2, 0x07, 0xe3, 0xd2, 0x11, 0x97, 0xf0, 0x00, 0xa0, 0xc9, 0x5e, 0xa8, 0x50];
  const ASF_KEYS = { 'WM/ALBUMTITLE': 'album', 'WM/ALBUMARTIST': 'albumArtist', 'WM/ALBUMARTISTSORTORDER': 'albumArtistSort', 'WM/ARTISTSORTORDER': 'artistSort', 'WM/TITLESORTORDER': 'titleSort', 'WM/ALBUMSORTORDER': 'albumSort', 'WM/YEAR': 'year', 'WM/GENRE': 'genre', 'WM/TRACKNUMBER': 'track', 'WM/PARTOFSET': 'disc', 'WM/COMPOSER': 'composer', 'WM/PUBLISHER': 'label', 'WM/CATALOGNO': 'catno', 'WM/BEATSPERMINUTE': 'bpm', 'MUSICBRAINZ/TRACK ID': 'musicbrainzTrackId', 'MUSICBRAINZ/ALBUM ID': 'musicbrainzReleaseId', 'MUSICBRAINZ/RELEASE TRACK ID': 'musicbrainzReleaseTrackId', 'MUSICBRAINZ/RELEASE GROUP ID': 'musicbrainzReleaseGroupId', 'MUSICBRAINZ/ARTIST ID': 'musicbrainzArtistId', 'MUSICBRAINZ/ALBUM ARTIST ID': 'musicbrainzAlbumArtistId' };
  function asfWStr(b, s, e) { let out = ''; for (let i = s; i + 1 < e; i += 2) { const c = b[i] | (b[i + 1] << 8); if (!c) break; out += String.fromCharCode(c); } return out; }
  function asfTags(b, put) {
    if (b.length < 30) return;
    for (let i = 0; i < 16; i++) if (b[i] !== ASF_G_HEADER[i]) return;
    const rd64 = (o) => { let v = 0, m = 1; for (let i = 0; i < 8; i++) { v += b[o + i] * m; m *= 256; } return v; };
    const size = rd64(16), count = (b[24] | (b[25] << 8) | (b[26] << 16) | (b[27] << 24)) >>> 0;
    if (size < 30 || size > b.length) return;
    let p = 30;
    for (let k = 0; k < count && p + 24 <= size; k++) {
      const osz = rd64(p + 16);
      if (osz < 24 || p + osz > b.length) return;
      const g = p, os = p + 24, oe = p + osz;
      let kind = '';
      let same = true;
      for (let i = 0; i < 16; i++) if (b[g + i] !== ASF_G_CONTENT[i]) { same = false; break; }
      if (same) kind = 'content';
      else { same = true; for (let i = 0; i < 16; i++) if (b[g + i] !== ASF_G_EXT[i]) { same = false; break; } if (same) kind = 'ext'; }
      if (kind === 'content' && os + 10 <= oe) {
        const names = ['title', 'artist', 'copyright', 'comment', ''];
        const lens = [];
        for (let i = 0; i < 5; i++) lens.push(b[os + i * 2] | (b[os + i * 2 + 1] << 8));
        let q = os + 10;
        for (let i = 0; i < 5; i++) {
          if (!lens[i]) continue;
          if (q + lens[i] > oe) break;
          if (names[i]) put(names[i], asfWStr(b, q, q + lens[i]));
          q += lens[i];
        }
      } else if (kind === 'ext' && os + 2 <= oe) {
        const n = b[os] | (b[os + 1] << 8);
        let q = os + 2;
        for (let i = 0; i < n && q + 2 <= oe; i++) {
          const nl = b[q] | (b[q + 1] << 8); q += 2;
          if (q + nl + 4 > oe) break;
          const name = asfWStr(b, q, q + nl); q += nl;
          const type = b[q] | (b[q + 1] << 8), vl = b[q + 2] | (b[q + 3] << 8); q += 4;
          if (q + vl > oe) break;
          let val = '';
          if (type === 0) val = asfWStr(b, q, q + vl);
          else if (type === 3 && vl >= 4) val = String(((b[q] | (b[q + 1] << 8) | (b[q + 2] << 16) | (b[q + 3] << 24)) >>> 0));
          else if (type === 5 && vl >= 2) val = String(b[q] | (b[q + 1] << 8));
          const key = ASF_KEYS[name.toUpperCase()];
          if (key && val !== '') put(key, val);
          q += vl;
        }
      }
      p += osz;
    }
  }
  /* Read tags of a File or Blob (Build 97): the first 512 KB first. When that finds no tags and the file is
     larger (M4A/MP4 with the tag block at the end), read the whole file, up to 256 MB. */
  const TAG_PREFIX = 512 * 1024, TAG_FULL_MAX = 256 * 1024 * 1024;
  async function readFileTags(file) {
    if (!file || typeof file.slice !== 'function') return {};
    const size = Number(file.size) || 0;
    let tags = {};
    try { tags = parseTags(await file.slice(0, Math.min(TAG_PREFIX, size || TAG_PREFIX)).arrayBuffer()); } catch (e) { tags = {}; }
    if (Object.keys(tags).length) return tags;
    if (size > TAG_PREFIX && size <= TAG_FULL_MAX) {
      try { tags = parseTags(await file.slice(0, size).arrayBuffer()); } catch (e) { tags = {}; }
    }
    return tags;
  }
  function parseTags(input) {
    const b = bytesOf(input);
    const raw = {}, totals = {};
    const put = (k, v, force) => {
      const key = k === 'albumartist' || k === 'album_artist' ? 'albumArtist' : k;
      if (key === 'trackTotal' || key === 'discTotal') { const m = String(v == null ? '' : v).match(/\d+/); if (m && (!totals[key] || force)) totals[key] = m[0]; return; }
      if (FIELD_KEYS.indexOf(key) < 0 || (raw[key] !== undefined && !force)) return;
      raw[key] = v;
    };
    if (!b.length) return {};
    try { id3v2(b, put); } catch (e) { /* not an ID3v2 tag */ }
    try { flacTags(b, put); } catch (e) { /* not a FLAC tag */ }
    try { oggTags(b, put); } catch (e) { /* not an Ogg tag */ }
    try { mp4Tags(b, put); } catch (e) { /* not an MP4 tag */ }
    try { riffTags(b, put); } catch (e) { /* not a RIFF tag */ }
    try { asfTags(b, put); } catch (e) { /* not an ASF tag */ }
    if (raw.title === undefined && raw.artist === undefined && raw.album === undefined) { try { id3v1(b, put); } catch (e) { /* no ID3v1 tag */ } }
    const out = {};
    for (const key of FIELD_KEYS) {
      if (raw[key] === undefined) continue;
      let v = raw[key];
      const hasSlash = /\d+\s*\/\s*\d+/.test(String(v));
      if (key === 'track' && totals.trackTotal && !hasSlash) v = String(v) + '/' + totals.trackTotal;
      if (key === 'disc' && totals.discTotal && !hasSlash) v = String(v) + '/' + totals.discTotal;
      const val = cleanTagValue(key, v);
      if (val) out[key] = val;
    }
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
    let s = normalizeName(raw);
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
    /* TV tie-in folder or file name: use the song title in the last quotes. */
    const theme = s.match(THEME_RE) || s.match(THEME_EN_RE);
    if (theme) { out.theme = theme[1].trim(); s = out.theme; }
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
    /* A release type after a dash ("Song - Single", "Hana - EP") is a type, not the artist or the album name. */
    if (parts.length >= 2 && /^(?:single|ep|compilation|mini[- ]?album|maxi[- ]?single|ost|soundtrack|シングル|ミニアルバム|コンピレーション)$/i.test(parts[parts.length - 1])) parts = parts.slice(0, -1);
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
  /* Album (record) name: Label - Album - Artist - (Record Number) - (Year). Missing parts are left out.
     A release type (EP, Single, Compilation) is written after the album name in brackets: Album (EP). */
  function formatAlbumName(r) {
    const x = r || {};
    const label = cleanName(bilingual(x.label || '', x.labelEn || '')), album = cleanName(bilingual(x.album || x.title || '', x.albumEn || '')), artist = cleanName(bilingual(x.artist || '', x.artistEn || ''));
    const type = cleanName(x.type || '');
    const catno = cleanCatNo(x.catno || ''), year = year4(x.year || '');
    const parts = [];
    if (label) parts.push(label);
    if (album) parts.push(album + (type ? ' (' + type + ')' : ''));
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
    const type = cleanName(x.type || '');
    const catno = cleanCatNo(x.catno || ''), year = year4(x.year || '');
    const tv = collapse(x.title || '');
    let main = tv, ver = collapse(x.version || '');
    if (tv) { const sv = splitVersion(tv); if (sv.version) { main = sv.name; ver = sv.version; } }
    const titlePart = cleanName(bilingual(main, x.titleEn || '')) + (ver ? ' (' + cleanName(ver) + ')' : '');
    const block = [catno ? '(' + catno + ')' : '', year ? '(' + year + ')' : ''].filter(Boolean).join(' ');
    const parts = [];
    if (num) parts.push(num);
    if (album) parts.push(album + (type ? ' (' + type + ')' : ''));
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
    /* Release type (EP, Single, Compilation) against a MusicBrainz type. The iTunes type is always Album, so it is not checked. */
    const lt = collapse(L.type || ''), rt = collapse(R.type || '');
    let typeCheck = null;
    if (lt && rt && R.source !== 'iTunes') {
      const words = rt.toLowerCase().split(/[^a-z]+/).filter(Boolean);
      typeCheck = { key: 'type', label: 'Type', local: lt, remote: rt, same: words.indexOf(lt.toLowerCase()) >= 0 };
    }
    if (typeCheck) fields.push(typeCheck);
    const fa = fields[0], fl = fields[1], fy = fields[2], flb = fields[3], fc = fields[4];
    let st = 'new', label = 'Not in this file';
    if (fl.local || fa.local) {
      if (fl.same === false) { st = 'differ'; label = 'Album differs'; }
      else if (fa.same === false) { st = 'differ'; label = 'Artist differs'; }
      else if (fl.same === true && fy.same === false) { st = 'differ'; label = 'Year differs'; }
      else if (fl.same === true && fy.same !== false && (fa.same === true || fa.same === null) && flb.same === false) { st = 'differ'; label = 'Label differs'; }
      else if (fl.same === true && fy.same !== false && (fa.same === true || fa.same === null) && fc.same === false) { st = 'differ'; label = 'Record number differs'; }
      else if ((fl.same === true || fa.same === true) && typeCheck && typeCheck.same === false) { st = 'differ'; label = 'Type differs'; }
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
    /* Amazon ASIN: MusicBrainz releases can hold the same ASIN as a barcode-like id. */
    if (x.asin) bits.push('asin:' + cleanQuery(x.asin).toUpperCase());
    if (album) bits.push('release:"' + album + '"');
    else if (!artist && title) bits.push('release:"' + title + '"');
    if (artist) bits.push('artist:"' + artist + '"');
    if (!bits.length && x.text) bits.push(cleanQuery(x.text));
    /* Level-aware lookup: the release type of the folder level (EP, Single, Compilation) limits MusicBrainz results. */
    if (x.type) bits.push('type:"' + cleanQuery(x.type) + '"');
    return bits.join(' AND ');
  }
  /* One MusicBrainz JSON request with the 1 request per second gate. MusicBrainz answers HTTP 503 or 429 with a
     "busy" message and a Retry-After header when its servers are under load; wait and try again (up to 6 tries, with a
     longer wait after each 503: max(Retry-After, 0.8 s, 1.6 s, 2.4 s, 3.2 s, 4 s), at most 6 seconds). A last 503 gives
     a clear "busy" message. */
  function mbRetryMs(res, attempt) {
    let ms = 0;
    try {
      const h = res && res.headers && typeof res.headers.get === 'function' ? res.headers.get('retry-after') : '';
      if (h != null && String(h).trim() !== '') {
        const n = Number(h);
        if (isFinite(n) && n >= 0) ms = n * 1000;
        else { const t = Date.parse(h); if (isFinite(t)) ms = Math.max(0, t - Date.now()); }
      }
    } catch (e) { ms = 0; }
    ms = Math.max(ms, 800 * (attempt + 1));
    if (!ms) ms = 900;
    return Math.min(6000, Math.max(300, ms));
  }
  /* Wait for a retry after a busy answer and tell the UI how many seconds are left, for a countdown. */
  async function waitRetry(res, attempt, source, onRetry) {
    const ms = mbRetryMs(res, attempt);
    const info = { source: source || '', status: res && res.status ? res.status : 0, retry: attempt + 1, of: 6, waitMs: ms };
    let left = ms;
    while (left > 0) {
      if (typeof onRetry === 'function') {
        try { onRetry(Object.assign({}, info, { remainingMs: left, seconds: Math.max(1, Math.ceil(left / 1000)), done: false })); } catch (e) { /* a UI error must not stop a retry */ }
      }
      const step = Math.min(left, 250);
      await sleep(step);
      left -= step;
    }
    if (typeof onRetry === 'function') { try { onRetry(Object.assign({}, info, { remainingMs: 0, seconds: 0, done: true })); } catch (e) { /* ignore */ } }
  }
  /* Text for the countdown: "MusicBrainz is busy (HTTP 503). Retry 2 of 6 in 3 s…" */
  function retryNote(info) {
    const x = info || {};
    const src = x.source || 'The server';
    if (x.done) return src + ' retry ' + (x.retry || 1) + ' of ' + (x.of || 6) + ' — trying again now…';
    return src + ' is ' + (x.status === 429 ? 'rate limited' : 'busy') + ' (HTTP ' + (x.status || 503) + '). Retry ' + (x.retry || 1) + ' of ' + (x.of || 6) + ' in ' + Math.max(1, Number(x.seconds) || 1) + ' s…';
  }
  async function mbFetchJson(fetchFn, url, onRetry) {
    let last = null;
    for (let attempt = 0; attempt < 6; attempt++) {
      const now = Date.now();
      if (now < mbNextAt) await sleep(mbNextAt - now);
      mbNextAt = Date.now() + 1100;
      let res = null;
      try { res = await fetchFn(url, { headers: { Accept: 'application/json' } }); }
      catch (e) { throw new Error('Could not reach MusicBrainz. Check the network connection and try again.'); }
      if (res && res.ok) return await res.json();
      last = res;
      const st = res ? res.status : 0;
      if ((st === 503 || st === 429 || st === 502 || st === 504) && attempt < 5) {
        await waitRetry(res, attempt, 'MusicBrainz', onRetry);
        continue;
      }
      break;
    }
    const st = last ? last.status : 0;
    if (st === 503 || st === 429) throw new Error('MusicBrainz is busy right now (HTTP ' + st + '). It usually works again after a short wait. Try again.');
    throw new Error('MusicBrainz answered with HTTP ' + st + '.');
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
      source: 'iTunes', url: str(r.collectionViewUrl), artwork: str(r.artworkUrl100),
    };
  }
  /* ---------- web search links, Discogs and cover art ---------- */
  /* Search pages of the sources Mp3tag also uses. FileCraft cannot read Amazon or AllMusic from a page, so these
     open the search in a new tab. gnudb.org runs the freedb database (freedb closed in 2020). */
  function webSearchLinks(text) {
    const q = collapse(text || '');
    if (!q) return [];
    const e = encodeURIComponent(q);
    return [
      { id: 'amazon', label: 'Amazon', url: 'https://www.amazon.com/s?k=' + e + '&i=digital-music' },
      { id: 'allmusic', label: 'AllMusic', url: 'https://www.allmusic.com/search/albums/' + e },
      { id: 'discogs', label: 'Discogs', url: 'https://www.discogs.com/search/?q=' + e + '&type=release' },
      { id: 'freedb', label: 'freedb (gnudb)', url: 'https://gnudb.org/search.php?query=' + e },
      { id: 'musicbrainz', label: 'MusicBrainz', url: 'https://musicbrainz.org/search?query=' + e + '&type=release&method=indexed' },
    ];
  }
  /* Amazon links: a web page cannot read Amazon pages (they need a sign-in and block other sites), so the user pastes
     the link from the Amazon page they have open. parseAmazon reads the ASIN, the product kind and the words of an
     Amazon product link slug (amazon.com/Artist-Album/dp/B0XXXXXXXX) or an Amazon image link
     (m.media-amazon.com/images/I/... or images-na.ssl-images-amazon.com/images/P/...). */
  const AMZ_ASIN = /^[A-Z0-9]{10}$/;
  function amazonSlugText(seg) {
    let s = '';
    try { s = decodeURIComponent(seg || ''); } catch (e) { s = String(seg || ''); }
    s = s.replace(/[+_]+/g, ' ').replace(/[-\u2013\u2014]+/g, ' ').replace(/\s+/g, ' ').trim();
    return s.length > 100 ? s.slice(0, 100).trim() : s;
  }
  function parseAmazon(input) {
    let raw = String(input == null ? '' : input).trim();
    if (!raw) return null;
    if (AMZ_ASIN.test(raw) && /\d/.test(raw)) {
      return { kind: 'product', asin: raw, host: 'www.amazon.com', url: 'https://www.amazon.com/dp/' + raw, productUrl: 'https://www.amazon.com/dp/' + raw, text: '', imageUrl: '' };
    }
    if (!/^https?:\/\//i.test(raw)) {
      if (!/^(?:[a-z0-9-]+\.)*(?:amazon\.[a-z.]+|media-amazon\.com|images-amazon\.com|ssl-images-amazon\.com)(?:\/|$)/i.test(raw)) return null;
      raw = 'https://' + raw;
    }
    let u;
    try { u = new URL(raw); } catch (e) { return null; }
    const host = String(u.hostname || '').toLowerCase();
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (/(?:^|\.)(?:media-amazon\.com|images-amazon\.com|ssl-images-amazon\.com)$/.test(host)) {
      if (!/^\/images\//.test(u.pathname)) return null;
      const imageUrl = 'https://' + host + u.pathname + u.search;
      return { kind: 'image', asin: '', host: host, url: imageUrl, productUrl: '', text: '', imageUrl: imageUrl };
    }
    if (!/(?:^|\.)amazon\.[a-z.]+$/.test(host)) return null;
    let segs = [];
    try { segs = u.pathname.split('/').filter(Boolean); } catch (e) { segs = []; }
    let asin = '', kind = '', ai = -1;
    for (let i = 0; i < segs.length; i++) {
      const m = segs[i].match(/^([A-Za-z0-9]{10})$/);
      if (!m) continue;
      const prev = (segs[i - 1] || '').toLowerCase();
      if (['dp', 'product', 'd', 'asin', 'albums', 'tracks'].indexOf(prev) >= 0) {
        asin = m[1].toUpperCase();
        kind = prev === 'albums' ? 'album' : (prev === 'tracks' ? 'track' : 'product');
        ai = i;
        break;
      }
    }
    if (!asin) {
      let qa = '';
      try { qa = u.searchParams.get('asin') || u.searchParams.get('ASIN') || ''; } catch (e) { qa = ''; }
      if (qa && AMZ_ASIN.test(qa.trim().toUpperCase())) { asin = qa.trim().toUpperCase(); kind = 'product';}
    }
    if (!asin) {
      const k = (u.searchParams && u.searchParams.get && (u.searchParams.get('k') || u.searchParams.get('field-keywords'))) || '';
      if (/^\/s(?:\/|$)/.test(u.pathname) || /search/i.test(u.pathname)) {
        return { kind: 'search', asin: '', host: host, url: u.href, productUrl: '', text: collapse(k).slice(0, 100), imageUrl: '' };
      }
      return { kind: 'other', asin: '', host: host, url: u.href, productUrl: '', text: '', imageUrl: '' };
    }
    let text = '';
    if (ai >= 2) {
      const prev = (segs[ai - 1] || '').toLowerCase();
      if (prev === 'dp' || prev === 'product' || prev === 'd') text = amazonSlugText(segs[ai - 2]);
    } else if (ai === 1) {
      const prev = (segs[0] || '').toLowerCase();
      if (prev !== 'dp' && prev !== 'product' && prev !== 'albums' && prev !== 'tracks' && prev !== 'd' && prev !== 'asin') text = amazonSlugText(segs[0]);
    }
    const base = host.replace(/^music\./, 'www.');
    return { kind: kind, asin: asin, host: host, url: u.href, productUrl: 'https://' + base + '/dp/' + asin, text: text, imageUrl: '' };
  }
  /* Cover Art Archive front cover of a MusicBrainz release (other sources have no MusicBrainz release id).
     Size can be 250, 500 or 1200; the default is 250. */
  function coverUrl(rel, size) {
    const r = rel || {};
    const id = str(r.id);
    if (r.source !== 'MusicBrainz' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return '';
    const sz = [250, 500, 1200].indexOf(Number(size)) >= 0 ? Number(size) : 250;
    return 'https://coverartarchive.org/release/' + id + '/front-' + sz;
  }
  /* iTunes artwork link at a larger size (the search gives 100x100bb, the cover can be 600x600bb or more). */
  function itunesArtwork(url, size) {
    const u = str(url || '');
    if (!/^https:\/\//i.test(u)) return '';
    const sz = Number(size) > 0 ? Number(size) : 600;
    return u.replace(/\/\d+x\d+bb\./, '/' + sz + 'x' + sz + 'bb.');
  }
  /* Cover link from a release found on the web: Cover Art Archive (MusicBrainz), iTunes artwork or the Discogs
     cover image that the Discogs search result gives (cover_image / thumb). */
  function webCoverUrl(rel, size) {
    const r = rel || {};
    const art = str(r.artwork);
    if (r.source === 'iTunes' || /mzstatic\.com/i.test(art)) return itunesArtwork(art, Number(size) || 600);
    if (art && /^https?:\/\//i.test(art)) return art.replace(/^http:\/\//i, 'https://');
    return coverUrl(r, [250, 500, 1200].indexOf(Number(size)) >= 0 ? Number(size) : 500);
  }
  /* Discogs database search needs a free personal token. Artist and release title go in separate fields when both
     are known, else one text search. */
  const DISCOGS_API = 'https://api.discogs.com';
  function discogsQuery(x) {
    const q = {};
    const s = x || {};
    const artist = collapse(s.artist || s.altArtist || '');
    const release = collapse(s.album || s.title || '');
    if (artist && release) { q.artist = artist; q.release_title = release; }
    else { const text = collapse(s.text || release || artist || ''); if (text) q.q = text; }
    return q;
  }
  function discogsCandidate(r) {
    const raw = collapse(r && r.title || '');
    const cut = raw.indexOf(' - ');
    const artist = cut > 0 ? raw.slice(0, cut).trim() : '';
    const title = cut > 0 ? raw.slice(cut + 3).trim() : raw;
    const formats = (Array.isArray(r.format) ? r.format : (r.format ? [r.format] : [])).map((f) => collapse(f)).filter(Boolean);
    const fl = (' ' + formats.join(' ') + ' ').toLowerCase();
    let type = '';
    if (/ compilation /.test(fl)) type = 'Compilation';
    else if (/ ep /.test(fl)) type = 'EP';
    else if (/ single /.test(fl)) type = 'Single';
    else if (/ album | lp /.test(fl)) type = 'Album';
    const labels = (Array.isArray(r.label) ? r.label : (r.label ? [r.label] : [])).map((l) => collapse(l)).filter(Boolean);
    const catnos = (Array.isArray(r.catno) ? r.catno : (r.catno ? [r.catno] : [])).map((c) => collapse(c)).filter(Boolean);
    const year = (str(r.year).match(/(?:19|20)\d{2}/) || [''])[0];
    return {
      id: r.id ? 'discogs-' + r.id : '', title: title, artist: artist,
      year: year, date: year, country: str(r.country), status: '',
      type: type, tracks: 0, formats: formats.join(', '),
      label: labels.join(', '), catno: catnos.join(' / '),
      score: 0, source: 'Discogs', url: r.id ? 'https://www.discogs.com/release/' + r.id : '',
      artwork: str(r.cover_image || r.thumb), thumb: str(r.thumb || r.cover_image),
    };
  }
  /* One MusicBrainz search, one iTunes search and one Discogs search. Each returns a list plus its query and its
     error or note, and never throws, so "all sources" can collect what every source gives. */
  async function mbSearch(x, limit, fetchFn, onRetry) {
    const mq = musicbrainzQuery(x);
    if (!mq) return { list: [], query: '', error: '' };
    try {
      const url = 'https://musicbrainz.org/ws/2/release/?query=' + encodeURIComponent(mq) + '&fmt=json&limit=' + limit;
      const data = await mbFetchJson(fetchFn, url, onRetry);
      return { list: (data.releases || []).map(mbCandidate).filter((c) => c.title), query: mq, error: '' };
    } catch (e) { return { list: [], query: mq, error: (e && e.message) || String(e) }; }
  }
  function itunesTerm(x) {
    return collapse(x.artist && (x.album || x.title) ? x.artist + ' ' + (x.album || x.title) : (x.album || x.title || x.text || x.artist || ''));
  }
  async function itunesSearch(x, limit, fetchFn) {
    const term = itunesTerm(x);
    if (!term) return { list: [], term: '', error: '' };
    try {
      const url = 'https://itunes.apple.com/search?term=' + encodeURIComponent(term) + '&media=music&entity=album&limit=' + limit;
      const res = await fetchFn(url);
      if (!res.ok) throw new Error('iTunes answered with HTTP ' + res.status + '.');
      const data = await res.json();
      return { list: (data.results || []).filter((r) => r && (r.wrapperType === 'collection' || r.collectionName)).map(itCandidate).filter((c) => c.title), term: term, error: '' };
    } catch (e) { return { list: [], term: term, error: (e && e.message) || String(e) }; }
  }
  async function discogsSearch(x, limit, fetchFn, token) {
    const dq = discogsQuery(x);
    const text = dq.q || [dq.artist, dq.release_title].filter(Boolean).join(' ');
    if (!Object.keys(dq).length) return { list: [], text: '', note: '', error: 'No album or artist text to look up on Discogs.' };
    if (!collapse(token || '')) return { list: [], text: text, note: 'Discogs needs your free personal token.', error: '' };
    const params = Object.assign({ type: 'release', per_page: String(limit) }, dq, { token: collapse(token) });
    const url = DISCOGS_API + '/database/search?' + Object.keys(params).map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(params[k])).join('&');
    try {
      const res = await fetchFn(url, { headers: { Accept: 'application/json' } });
      if (res.status === 401) return { list: [], text: text, note: 'Discogs refused the token (HTTP 401). Check the token in Source and try again.', error: '' };
      if (!res.ok) throw new Error('Discogs answered with HTTP ' + res.status + '.');
      const data = await res.json();
      const list = ((data && data.results) || []).filter((r) => r && (!r.type || r.type === 'release')).map(discogsCandidate).filter((c) => c.title);
      return { list: list, text: text, note: list.length ? '' : 'Discogs has no release for this search.', error: '' };
    } catch (e) {
      const msg = (e && e.message) || String(e);
      /* A bad token answer from Discogs has no browser-access header, so the browser reports a network error. */
      const note = /fetch|network|load/i.test(msg) ? 'Discogs did not answer with browser access. Check the token in Source, or the network blocked the request.' : msg;
      return { list: [], text: text, note: note, error: '' };
    }
  }
  /* Cover images of one Discogs release (primary image, back, media and others). Needs the user's free personal
     token, like the Discogs search. Images come as uri (full size) and uri150 (small thumb); the picker maps
     250 to uri150 and 500/1200 to the full image. */
  /* Release details from one Discogs release JSON: title, artists, labels and catalog numbers, formats, country,
     released date, genres, styles, notes and the tracklist (with heading rows). */
  function discogsDetails(d) {
    const m = d || {};
    const artists = (m.artists || []).map((a) => collapse((a && (a.name || a.anv)) || '')).filter(Boolean);
    const rawTitle = collapse(m.title || '');
    let title = rawTitle;
    if (artists.length) {
      const pre = artists[0] + ' - ';
      if (rawTitle.toLowerCase().indexOf(pre.toLowerCase()) === 0) title = rawTitle.slice(pre.length).trim();
    }
    const labels = [], catnos = [];
    for (const l of m.labels || []) {
      const n = collapse(l && l.name); if (n && labels.indexOf(n) < 0) labels.push(n);
      const c = collapse(l && l.catno); if (c && catnos.indexOf(c) < 0) catnos.push(c);
    }
    const formats = [];
    for (const f of m.formats || []) {
      if (!f) continue;
      const bits = [collapse(f.name || '')].concat((f.descriptions || []).map((x) => collapse(x))).filter(Boolean);
      const str1 = bits.join(', ');
      if (str1 && formats.indexOf(str1) < 0) formats.push(str1);
    }
    const tracks = [];
    for (const t of m.tracklist || []) {
      if (!t) continue;
      tracks.push({
        position: collapse(t.position || ''), title: collapse(t.title || ''), duration: collapse(t.duration || ''),
        heading: /heading/i.test(t.type_ || ''),
        artists: (t.artists || []).map((x) => collapse(x && x.name)).filter(Boolean),
      });
    }
    const genres = (m.genres || []).map((x) => collapse(x)).filter(Boolean);
    const styles = (m.styles || []).map((x) => collapse(x)).filter(Boolean);
    return {
      id: m.id == null ? '' : String(m.id), title: title || rawTitle, titleFull: rawTitle, artist: artists.join(', '), artists: artists,
      year: Number(m.year) || 0, released: collapse(m.released || ''), country: collapse(m.country || ''),
      label: labels.join('; '), labels: labels, catno: catnos.join(' / '), catnos: catnos,
      formats: formats, format: formats.join(' · '),
      genres: genres.join('; '), styles: styles.join('; '),
      notes: str(m.notes || '').trim(), dataQuality: collapse(m.data_quality || ''), status: collapse(m.status || ''),
      masterId: m.master_id == null ? '' : String(m.master_id),
      tracks: tracks, url: m.id ? 'https://www.discogs.com/release/' + m.id : '',
    };
  }
  async function discogsRelease(id, opts) {
    const o = opts || {};
    const fetchFn = o.fetch || (typeof fetch !== 'undefined' ? fetch : null);
    if (!fetchFn) return { ok: false, error: 'This browser cannot look up cover art.', images: [] };
    const rid = str(id).replace(/^discogs-/, '').trim();
    if (!/^\d+$/.test(rid)) return { ok: false, error: 'This is not a Discogs release id.', images: [] };
    const token = collapse(o.token || '');
    if (!token) return { ok: false, error: 'Discogs needs your free personal token. Set Source to Discogs, paste the token and look up again.', images: [] };
    const https = (u) => str(u).replace(/^http:\/\//i, 'https://');
    try {
      const url = DISCOGS_API + '/releases/' + rid + '?token=' + encodeURIComponent(token);
      let res = null;
      for (let attempt = 0; attempt < 6; attempt++) {
        res = await fetchFn(url, { headers: { Accept: 'application/json' } });
        if (res.status === 401) return { ok: false, error: 'Discogs refused the token (HTTP 401). Check the token in Source and try again.', images: [] };
        if (res.ok) break;
        const st1 = res.status;
        if ((st1 === 503 || st1 === 429 || st1 === 502 || st1 === 504) && attempt < 5) { await waitRetry(res, attempt, 'Discogs', o.onRetry); continue; }
        if (st1 === 503 || st1 === 429) return { ok: false, error: 'Discogs is busy right now (HTTP ' + st1 + '). It usually works again after a short wait. Try again.', images: [] };
        throw new Error('Discogs answered with HTTP ' + st1 + '.');
      }
      if (!res || !res.ok) return { ok: false, error: 'Discogs is busy right now (HTTP ' + (res ? res.status : 503) + '). It usually works again after a short wait. Try again.', images: [] };
      const data = await res.json();
      const images = [];
      for (const im of (data && data.images) || []) {
        if (!im) continue;
        const desc = collapse(im.description || '');
        const type = collapse(im.type || '');
        const full = https(im.uri || im.resource_url || '');
        if (!full) continue;
        const types = desc ? [desc] : (type ? [type.charAt(0).toUpperCase() + type.slice(1)] : ['Image']);
        const front = type === 'primary' && !/back|inside|booklet|media|disc/i.test(desc);
        images.push({
          id: im.id == null ? '' : String(im.id), front: front, back: /back/i.test(desc),
          types: types, comment: '',
          image: full,
          thumbs: { 250: https(im.uri150) || full, 500: full, 1200: full },
        });
      }
      return { ok: true, images: images, details: discogsDetails(data), note: images.length ? '' : 'Discogs has no cover images for this release.' };
    } catch (e) {
      const msg = (e && e.message) || String(e);
      const err = /fetch|network|load/i.test(msg) ? 'Discogs did not answer with browser access. Check the token in Source, or the network blocked the request.' : msg;
      return { ok: false, error: err, images: [] };
    }
  }
  /* Source "all": search MusicBrainz, iTunes and Discogs together and return what each one found, so the user can pick
     the result to use. A source that fails does not stop the others; its note is added. Discogs needs a free personal
     token: without a token Discogs is not searched and a note says so. */
  async function lookupAll(x, limit, fetchFn, token, onRetry) {
    const per = Math.max(3, Math.min(8, limit));
    const mb = await Promise.all([mbSearch(x, per, fetchFn, onRetry), itunesSearch(x, per, fetchFn)]);
    const mbr = mb[0], it = mb[1];
    const dg = await discogsSearch(x, per, fetchFn, token);
    const sources = [], notes = [], cands = [];
    const add = (name, list, noteOrError) => {
      if (list.length) { sources.push(name); for (const c of list) cands.push(c); }
      else if (noteOrError) notes.push(name + ': ' + noteOrError);
    };
    add('MusicBrainz', mbr.list, mbr.error);
    add('iTunes', it.list, it.error);
    add('Discogs', dg.list, dg.error || (dg.list.length ? '' : dg.note));
    const query = mbr.query || it.term || dg.text || '';
    if (!cands.length) return { source: '', query: query, candidates: [], note: notes.length ? notes.join(' ') : 'No album was found on MusicBrainz, iTunes or Discogs.' };
    return { source: sources.join(', '), sources: sources, query: query, candidates: cands, note: notes.join(' ') };
  }
  async function lookup(q, opts) {
    const o = opts || {};
    const fetchFn = o.fetch || (typeof fetch !== 'undefined' ? fetch : null);
    if (!fetchFn) throw new Error('This browser cannot look up albums.');
    const x = typeof q === 'string' ? { text: q } : (q || {});
    const limit = Math.max(1, Math.min(12, Number(o.limit) || 6));
    if (o.source === 'all') return lookupAll(x, limit, fetchFn, o.discogsToken || '', o.onRetry);
    if (o.source === 'discogs') {
      const dg = await discogsSearch(x, limit, fetchFn, o.discogsToken || '');
      if (!dg.text) return { source: '', query: '', candidates: [], note: dg.error || 'No album or artist text to look up on Discogs.' };
      if (dg.list.length) return { source: 'Discogs', query: dg.text, candidates: dg.list, note: '' };
      const needTok = dg.note === 'Discogs needs your free personal token.';
      const note = needTok ? 'Discogs needs your free personal token. Set Source to Discogs, paste the token and look up again.' : (dg.note || dg.error || 'Discogs has no release for this search.');
      return { source: needTok ? '' : 'Discogs', query: dg.text, candidates: [], note: note };
    }
    if (o.source === 'musicbrainz') {
      const mb = await mbSearch(x, limit, fetchFn, o.onRetry);
      if (mb.list.length) return { source: 'MusicBrainz', query: mb.query, candidates: mb.list, note: '' };
      return { source: '', query: '', candidates: [], note: mb.error || 'No album was found.' };
    }
    if (o.source === 'itunes') {
      const it = await itunesSearch(x, limit, fetchFn);
      if (it.list.length) return { source: 'iTunes', query: it.term, candidates: it.list, note: '' };
      return { source: '', query: '', candidates: [], note: it.error || 'No album was found.' };
    }
    let mbErr = '';
    {
      const mb = await mbSearch(x, limit, fetchFn, o.onRetry);
      if (mb.list.length) return { source: 'MusicBrainz', query: mb.query, candidates: mb.list, note: '' };
      if (mb.error) mbErr = mb.error;
    }
    let itErr = '';
    {
      const it = await itunesSearch(x, limit, fetchFn);
      if (it.list.length) return { source: 'iTunes', query: it.term, candidates: it.list, note: mbErr ? 'MusicBrainz did not answer (' + mbErr + '). Results come from the iTunes Search API.' : '' };
      if (it.error) itErr = it.error;
    }
    const msg = itErr || mbErr || 'No album was found.';
    return { source: '', query: '', candidates: [], note: msg };
  }

  /* ---------- MusicBrainz release details, track matching and Cover Art Archive images ---------- */
  const MB_API = 'https://musicbrainz.org/ws/2';
  const MID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  function creditName(ac) {
    return (Array.isArray(ac) ? ac : []).map((x) => str(x && x.name) + str(x && x.joinphrase)).join('').replace(/\s+/g, ' ').trim();
  }
  function creditIds(ac) {
    const out = [];
    for (const x of Array.isArray(ac) ? ac : []) { const id = x && x.artist && x.artist.id; if (id && out.indexOf(id) < 0) out.push(id); }
    return out.join(' / ');
  }
  function creditSorts(ac) {
    const out = [];
    for (const x of Array.isArray(ac) ? ac : []) { const sn = x && x.artist && x.artist['sort-name']; if (sn) out.push(collapse(sn)); }
    return out.join(' / ');
  }
  /* Sort name: a leading English article goes to the end ("The Weeknd" → "Weeknd, The"). */
  function sortName(s) {
    const t = collapse(s);
    const m = t.match(/^(The|A|An)\s+(.+)$/i);
    return m ? m[2] + ', ' + m[1] : t;
  }
  /* Turn the JSON of /ws/2/release/<id>?inc=recordings+artist-credits+labels+genres+release-groups+media into one flat object. */
  function normalizeRelease(d) {
    const m = d || {};
    const labels = [], catnos = [];
    for (const li of m['label-info'] || []) {
      const n = collapse(li && li.label && li.label.name);
      if (n && labels.indexOf(n) < 0) labels.push(n);
      const cn = collapse(li && li['catalog-number']);
      if (cn && catnos.indexOf(cn) < 0) catnos.push(cn);
    }
    const genres = [];
    for (const g of m.genres || []) { const n = collapse(g && g.name); if (n && genres.indexOf(n) < 0) genres.push(n); }
    const rg = m['release-group'] || {};
    for (const g of rg.genres || []) { const n = collapse(g && g.name); if (n && genres.indexOf(n) < 0) genres.push(n); }
    const tracks = [];
    for (const md of m.media || []) {
      const disc = Number(md && md.position) || 1;
      for (const t of (md && md.tracks) || []) {
        if (!t) continue;
        const rec = t.recording || {};
        const ac = (Array.isArray(t['artist-credit']) && t['artist-credit'].length) ? t['artist-credit'] : ((Array.isArray(rec['artist-credit']) && rec['artist-credit'].length) ? rec['artist-credit'] : (m['artist-credit'] || []));
        tracks.push({
          disc: disc, number: Number(t.number) || Number(t.position) || 0, numberText: collapse(t.number),
          title: collapse(t.title || rec.title), artist: creditName(ac), artistId: creditIds(ac), artistSort: creditSorts(ac),
          trackId: str(rec.id), releaseTrackId: str(t.id), length: Number(t.length || rec.length) || 0,
        });
      }
    }
    const date = collapse(m.date || rg['first-release-date'] || '');
    const year = (date.match(/(?:19|20)\d{2}/) || [''])[0];
    const types = [rg['primary-type']].concat(rg['secondary-types'] || []).filter(Boolean).map((x) => collapse(x));
    const tl = types.join(' ').toLowerCase();
    let type = '';
    if (/compilation/.test(tl)) type = 'Compilation';
    else if (/\bep\b/.test(tl)) type = 'EP';
    else if (/single/.test(tl)) type = 'Single';
    else if (/album/.test(tl)) type = 'Album';
    return {
      ok: true, id: str(m.id), title: collapse(m.title), artist: creditName(m['artist-credit']), artistId: creditIds(m['artist-credit']), artistSort: creditSorts(m['artist-credit']),
      date: date, year: year, country: str(m.country), label: labels.join('; '), catno: catnos.join(' / '), genres: genres.join('; '),
      releaseGroupId: str(rg.id), type: type, tracks: tracks,
    };
  }
  /* Full details of one MusicBrainz release (all tracks, label, catalog number, genres and sort names). */
  /* Check a Discogs personal token with one small search request. Uses the same endpoint as discogsSearch. */
  async function discogsTestToken(token, opts) {
    const o = opts || {};
    const fetchFn = o.fetch || (typeof fetch !== 'undefined' ? fetch : null);
    if (!fetchFn) return { ok: false, error: 'This browser cannot reach Discogs.' };
    const tok = collapse(token || '');
    if (!tok) return { ok: false, error: 'Paste your Discogs token first.' };
    try {
      const url = DISCOGS_API + '/database/search?type=release&per_page=1&q=test&token=' + encodeURIComponent(tok);
      const res = await fetchFn(url, { headers: { Accept: 'application/json' } });
      if (res.status === 401) return { ok: false, error: 'Discogs refused the token (HTTP 401). Check the token and try again.' };
      if (!res.ok) return { ok: false, error: 'Discogs answered with HTTP ' + res.status + '.' };
      return { ok: true, message: 'Token works. Discogs answered.' };
    } catch (e) {
      const msg = (e && e.message) || String(e);
      return { ok: false, error: /fetch|network|load/i.test(msg) ? 'Discogs did not answer with browser access. Check the token or the network.' : msg };
    }
  }
  async function mbRelease(id, opts) {
    const o = opts || {};
    const fetchFn = o.fetch || (typeof fetch !== 'undefined' ? fetch : null);
    if (!fetchFn) return { ok: false, error: 'This browser cannot look up releases.', tracks: [] };
    const rid = str(id).trim();
    if (!MID_RE.test(rid)) return { ok: false, error: 'This is not a MusicBrainz release id.', tracks: [] };
    try {
      const url = MB_API + '/release/' + encodeURIComponent(rid) + '?inc=recordings+artist-credits+labels+genres+release-groups+media&fmt=json';
      let data = null;
      try { data = await mbFetchJson(fetchFn, url, o.onRetry); }
      catch (e) {
        const msg = (e && e.message) || String(e);
        if (/HTTP 404\b/.test(msg)) return { ok: false, error: 'MusicBrainz has no release with this id.', tracks: [] };
        throw e;
      }
      if (!data || !data.id) throw new Error('MusicBrainz gave no release data.');
      return normalizeRelease(data);
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e), tracks: [] };
    }
  }
  /* Match each file (with its track and disc tags) to a release track. Tag matches go first, then the other tracks in release order. */
  function matchReleaseFiles(rel, files) {
    const tracks = (rel && rel.tracks) || [];
    const used = new Array(tracks.length).fill(false);
    const out = new Array(files.length).fill(null);
    const numOf = (v) => { const m = collapse(v).match(/\d+/); return m ? parseInt(m[0], 10) : 0; };
    files.forEach((f, i) => {
      const tn = numOf(f && f.track);
      if (!tn) return;
      const dn = numOf(f && f.disc) || 1;
      let k = tracks.findIndex((t, j) => !used[j] && t.number === tn && t.disc === dn);
      if (k < 0) k = tracks.findIndex((t, j) => !used[j] && t.number === tn);
      if (k >= 0) { used[k] = true; out[i] = tracks[k]; }
    });
    let next = 0;
    files.forEach((f, i) => {
      if (out[i]) return;
      while (next < tracks.length && used[next]) next++;
      if (next < tracks.length) { used[next] = true; out[i] = tracks[next]; }
    });
    return out;
  }
  /* All images of a release on the Cover Art Archive: front, back, booklet and others, with 250/500/1200 links. */
  async function caaRelease(mbid, opts) {
    const o = opts || {};
    const fetchFn = o.fetch || (typeof fetch !== 'undefined' ? fetch : null);
    if (!fetchFn) return { ok: false, error: 'This browser cannot look up cover art.', images: [] };
    const rid = str(mbid).trim();
    if (!MID_RE.test(rid)) return { ok: false, error: 'This is not a MusicBrainz release id.', images: [] };
    const https = (u) => str(u).replace(/^http:\/\//i, 'https://');
    try {
      const url = 'https://coverartarchive.org/release/' + encodeURIComponent(rid);
      let res = null, data = null;
      for (let attempt = 0; attempt < 6; attempt++) {
        try { res = await fetchFn(url, { headers: { Accept: 'application/json' } }); }
        catch (e1) { return { ok: false, error: 'Could not reach the Cover Art Archive. Check the network connection and try again.', images: [] }; }
        if (res.status === 404) return { ok: true, images: [], note: 'Cover Art Archive has no cover art for this release.' };
        if (res.ok) { data = await res.json(); break; }
        const st1 = res.status;
        if ((st1 === 503 || st1 === 429 || st1 === 502 || st1 === 504) && attempt < 5) { await waitRetry(res, attempt, 'Cover Art Archive', o.onRetry); continue; }
        if (st1 === 503 || st1 === 429) return { ok: false, error: 'Cover Art Archive is busy right now (HTTP ' + st1 + '). It usually works again after a short wait. Try again.', images: [] };
        return { ok: false, error: 'Cover Art Archive answered with HTTP ' + st1 + '.', images: [] };
      }
      if (!data) return { ok: false, error: 'Cover Art Archive is busy right now (HTTP ' + (res ? res.status : 503) + '). It usually works again after a short wait. Try again.', images: [] };
      const images = [];
      for (const im of (data && data.images) || []) {
        if (!im) continue;
        const th = im.thumbnails || {};
        images.push({
          id: im.id == null ? '' : String(im.id), front: !!im.front, back: !!im.back,
          types: (im.types || []).map((x) => collapse(x)).filter(Boolean), comment: collapse(im.comment || ''),
          image: https(im.image),
          thumbs: { 250: https(th['250'] || th.small || ''), 500: https(th['500'] || th.large || ''), 1200: https(th['1200'] || '') },
        });
      }
      return { ok: true, images: images, note: images.length ? '' : 'Cover Art Archive has no cover art for this release.' };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e), images: [] };
    }
  }
  /* Link of one Cover Art Archive image at 250, 500 or 1200 pixels (falls back to the full image). */
  function caaImageUrl(im, size) {
    const x = im || {};
    const th = x.thumbs || {};
    const s = Number(size);
    if (s === 250) return th['250'] || th['500'] || th['1200'] || x.image || '';
    if (s === 1200) return th['1200'] || x.image || th['500'] || '';
    return th['500'] || th['1200'] || x.image || '';
  }
  function caaTypeLabel(im) {
    const x = im || {};
    const types = (x.types || []).slice();
    if (x.front && !types.some((t) => /front/i.test(t))) types.unshift('Front');
    if (x.back && !types.some((t) => /back/i.test(t))) types.unshift('Back');
    return types.length ? types.join(', ') : 'Image';
  }

  /* ---------- rename preview and renaming on disk (File System Access handles) ---------- */
  function safeDiskName(name) {
    let s = collapse(normalizeName(name == null ? '' : name));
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
  /* ---------- folder levels (stages): what a folder is and what is under it ----------
     A level is set on a folder ("This folder is" / "Inside" in the Album names dialog) and is saved per folder in this
     browser. The level names the folder and gives the folders and track files below it the names from above (label,
     artist, album, record number, year) and the release type (EP, Single, Compilation). */
  const LEVELS = [
    { id: 'auto', label: 'Auto (guess)', short: 'Auto', group: '', under: 'guessed from the folder name', hint: 'Guess the level from the folder name.' },
    { id: 'structure', label: 'Layout folder (keep)', short: 'Keep', group: 'Structure', under: 'the folders and tracks to organize', keep: true, hint: 'A folder of your layout (Music, Lossless, Lossy, Discographies, Albums, Compilations, Soundtracks, Various Artists, Record Labels, Music Labels, Other, Live Recordings, Demos, Bootlegs, Radio Shows, Unsorted, or a name in your layout folder names). FileCraft keeps its name and sorts the music under it.' },
    { id: 'label', label: 'Record label', short: 'Label', group: 'Above the releases', under: 'discographies of artists and records', hint: 'A record label. Discographies (artists) or records are inside. The label fills the Label part of the names below.' },
    { id: 'discography', label: 'Discography (artist)', short: 'Discography', group: 'Above the releases', under: 'albums, EPs, compilations and singles of one artist', hint: 'One artist, also under a label. Albums, EPs, compilations and singles are inside. The artist fills the Artist part of the names below.' },
    { id: 'album', label: 'Album', short: 'Album', group: 'Releases', under: 'tracks or media folders (record, CD, 8-track)', hint: 'One album. Track files or media folders are inside. Album, artist, record number and year go into the track names below.' },
    { id: 'album-tracks', label: 'Album and tracks', short: 'Album + tracks', group: 'Releases', under: 'the tracks of this album', hint: 'One album with its track files directly inside.' },
    { id: 'compilation', label: 'Compilation', short: 'Compilation', group: 'Releases', under: 'tracks by different artists', tag: 'Compilation', hint: 'A compilation: one release with tracks by different artists. Each track keeps its own artist; the album artist is Various Artists.' },
    { id: 'ep', label: 'EP', short: 'EP', group: 'Releases', under: 'the tracks of this EP', tag: 'EP', hint: 'An EP: one release with a few tracks, named after its main song.' },
    { id: 'single', label: 'Single', short: 'Single', group: 'Releases', under: 'the song and its versions (remix, edit)', tag: 'Single', hint: 'A single: one song released with its versions and remixes.' },
    { id: 'tracks', label: 'Tracks', short: 'Tracks', group: 'Releases', under: 'individual tracks, no album', hint: 'A folder of individual tracks that do not belong to one album.' },
    { id: 'record', label: 'Record (vinyl)', short: 'Record', group: 'Media', under: 'the sides and tracks on a record', media: 'Record', hint: 'A record (vinyl or LP). Sides and tracks are inside; they use the album above.' },
    { id: 'cd', label: 'CD', short: 'CD', group: 'Media', under: 'the tracks on a CD', media: 'CD', hint: 'A CD. Its tracks are inside and use the album above.' },
    { id: '8track', label: '8-track', short: '8-track', group: 'Media', under: 'the programs and tracks on an 8-track cartridge', media: '8-track', hint: 'An 8-track cartridge. Its programs and tracks are inside and use the album above.' },
    { id: 'cassette', label: 'Cassette', short: 'Cassette', group: 'Media', under: 'the sides and tracks on a cassette', media: 'Cassette', hint: 'A cassette. Its sides and tracks are inside and use the album above.' },
    { id: 'media', label: 'Other media', short: 'Media', group: 'Media', under: 'the tracks on another media format', media: 'Media', hint: 'Another media format (for example MiniDisc or reel tape). Its tracks are inside and use the album above.' },
  ];
  const LEVEL_IDS = LEVELS.map((l) => l.id);
  const MEDIA_WORD = /\b(?:cd\s*\d*|disc\s*\d*|disk\s*\d*|record\s*\d*|vinyl|lp|side\s*[a-d]|8[-\s]?track\s*\d*|tape\s*\d*|cassette\s*\d*|program\s*\d*|part\s*\d*|volume\s*\d*|vol\.?\s*\d*|media\s*\d*)\b/i;
  function levelInfo(id) { for (const l of LEVELS) if (l.id === id) return l; return LEVELS[0]; }
  function levelTag(id) { return levelInfo(id).tag || ''; }
  function isReleaseLevel(id) { return id === 'album' || id === 'album-tracks' || id === 'compilation' || id === 'ep' || id === 'single'; }
  function isMediaLevel(id) { return id === 'record' || id === 'cd' || id === '8track' || id === 'cassette' || id === 'media'; }
  function levelHasRelease(id) { return id === 'auto' || isReleaseLevel(id); }
  function isStructureLevel(id) { return id === 'structure'; }
  function mediaLabel(id) { return levelInfo(id).media || ''; }
  /* Level guessed from a folder name alone: Discography, Compilation, EP, Single, or a media word (CD, vinyl, 8-track, cassette).
     Also Japanese words: シングル, ミニアルバム, コンピレーション, ベストアルバム, エンディングテーマ and 主題歌 (single), ディスク, アナログ, カセット. */
  const STRUCTURE_NAMES = ['Music', 'Lossless', 'Lossy', 'Discographies', 'Albums', 'Compilations', 'Soundtracks', 'Various Artists', 'Record Labels', 'Music Labels', 'Other', 'Live Recordings', 'Demos', 'Bootlegs', 'Radio Shows', 'Unsorted'];
  const STRUCTURE_RE = new RegExp('^(?:' + STRUCTURE_NAMES.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')$', 'i');
  /* Your own layout folder names: plain strings. Trim, collapse spaces, drop empty names, skip duplicate names (by case)
     and keep at most 60. */
  const MAX_LAYOUT_NAMES = 60;
  function cleanLayoutNames(list) {
    const out = [], seen = {};
    for (const x of Array.isArray(list) ? list : []) {
      const raw = x && typeof x === 'object' ? x.name : x;
      const s = collapse(raw).slice(0, 60);
      if (!s) continue;
      const key = s.toLowerCase();
      if (seen[key]) continue;
      seen[key] = true;
      out.push(s);
      if (out.length >= MAX_LAYOUT_NAMES) break;
    }
    return out;
  }
  function guessLevel(name, custom) {
    const s = collapse(name || '');
    if (!s) return 'auto';
    const low = s.toLowerCase();
    if (Array.isArray(custom) && custom.some((n) => collapse(n).toLowerCase() === low)) return 'structure';
    if (STRUCTURE_RE.test(s)) return 'structure';
    if (/\bdiscography\b|ディスコグラフィ/i.test(s)) return 'discography';
    if (/\b(?:compilation|compilations|various artists)\b|コンピレーション|オムニバス|ベストアルバム|ベスト盤/i.test(s) || /(?:^|[\s._\-(\[])v\.?\s?a\.?(?=$|[\s._\-)\]])/i.test(s)) return 'compilation';
    if (/\b8[-\s]?track\b|8トラック/i.test(s)) return '8track';
    if (/\bcd\s*\d*\b|ディスク\s*\d+/i.test(s) || /\b(?:disc|disk)\s*\d+\b/i.test(s)) return 'cd';
    if (/\b(?:vinyl|lp)\b|アナログ/i.test(s) || /\brecord\s*\d+\b/i.test(s)) return 'record';
    if (/\b(?:cassette|tape)\b|カセット/i.test(s)) return 'cassette';
    if (/\bep\b|\bmini[- ]?album\b|ミニアルバム/i.test(s)) return 'ep';
    if (/\bsingle\b(?!s)|シングル|エンディングテーマ|オープニングテーマ|挿入歌|主題歌|タイアップ/i.test(s)) return 'single';
    return 'auto';
  }
  /* Release type tag of an online release (MusicBrainz type): EP, Single, Compilation or '' (Album). */
  function releaseTypeOf(rel) {
    const t = collapse((rel && rel.type) || '').toLowerCase();
    if (!t) return '';
    if (/\bcompilation\b/.test(t)) return 'Compilation';
    if (/\bep\b/.test(t)) return 'EP';
    if (/\bsingle\b/.test(t)) return 'Single';
    return '';
  }
  function blankContext(level) { return { level: level || 'auto', label: '', artist: '', album: '', catno: '', year: '', type: '', media: '', disc: '' }; }
  /* Disc number of a media folder: CD1, Disc 2, Record 2, Side B, 8-track 1. */
  function mediaDiscOf(g, name) {
    const x = g || {};
    if (x.disc) return String(x.disc);
    const s = collapse(name || '');
    const side = s.match(/\bside\s*([a-d])\b/i);
    if (side) return String('abcd'.indexOf(side[1].toLowerCase()) + 1);
    const clean = s.replace(/\b8[-\s]?track\b/ig, ' ').replace(/\b(?:vinyl|lp|cd|record|tape|cassette|disc|disk)\b/ig, ' ');
    const m = clean.match(/\d+/);
    return m ? String(Number(m[0]) || 1) : '1';
  }
  /* What a folder at this level tells the names below it. above = context of the folder that holds it. */
  function levelContext(level, guess, above, name) {
    const g = guess || {}, up = above || {}, lv = level || 'auto';
    const out = blankContext(lv);
    if (lv === 'label') { out.label = g.label || g.artist || g.album || ''; return out; }
    if (lv === 'structure') {
      out.label = up.label || ''; out.artist = up.artist || ''; out.album = up.album || ''; out.catno = up.catno || '';
      out.year = up.year || ''; out.type = up.type || ''; out.media = up.media || ''; out.disc = up.disc || '';
      return out;
    }
    if (lv === 'discography') {
      out.label = g.label || up.label || '';
      out.artist = g.albumArtist || g.artist || g.album || up.artist || '';
      return out;
    }
    if (isReleaseLevel(lv)) {
      out.label = g.label || up.label || '';
      out.artist = lv === 'compilation' ? (g.artist || up.artist || 'Various Artists') : (g.albumArtist || g.artist || up.artist || '');
      out.album = g.album || up.album || '';
      out.catno = g.catno || up.catno || '';
      out.year = g.year || up.year || '';
      out.type = levelTag(lv);
      return out;
    }
    /* An auto folder whose name has an album and a year or record number in brackets ("四角運命 (2020)") is a release. */
    if (lv === 'auto' && g.album && (g.catno || g.year)) {
      out.label = g.label || up.label || '';
      out.artist = g.albumArtist || g.artist || up.artist || '';
      out.album = g.album || up.album || '';
      out.catno = g.catno || up.catno || '';
      out.year = g.year || up.year || '';
      out.type = up.type || '';
      return out;
    }
    out.label = up.label || ''; out.artist = up.artist || ''; out.album = up.album || '';
    out.catno = up.catno || ''; out.year = up.year || ''; out.type = up.type || '';
    if (isMediaLevel(lv)) { out.media = mediaLabel(lv); out.disc = mediaDiscOf(g, name); }
    else if (lv === 'auto' || lv === 'tracks') { out.media = up.media || ''; out.disc = up.disc || ''; }
    return out;
  }
  /* Resolve the levels and the context of a chain of folders from the root to the folder in view.
     chain: [{ name, guess }] (guess = parseName(name, { folder: true })). stored: map from path key to level id.
     A level that is not set is guessed from the folder name. */
  function resolveLevels(chain, stored, custom) {
    const out = [];
    let above = blankContext('auto');
    (Array.isArray(chain) ? chain : []).forEach((c) => {
      const name = c && c.name != null ? String(c.name) : '';
      if (!name) return;
      const prevKey = out.length ? out[out.length - 1].key : '';
      const key = prevKey ? prevKey + ' / ' + name : name;
      const raw = stored && typeof stored === 'object' ? stored[key] : '';
      const own = (typeof raw === 'string' && LEVEL_IDS.indexOf(raw) >= 0 && raw !== 'auto') ? raw : 'auto';
      const guessed = guessLevel(name, custom);
      const level = own !== 'auto' ? own : guessed;
      const g = c.guess || parseName(name, { folder: true });
      const context = levelContext(level, g, above, name);
      out.push({ key: key, name: name, level: level, stored: own, guessed: guessed, guess: g, above: above, context: context });
      above = context;
    });
    return out;
  }
  /* Fill the missing parts of a child folder guess from the context above it. */
  function folderGuessWithContext(g, ctx) {
    const c = ctx || {}, out = Object.assign({}, g || {});
    if (!out.label && c.label) out.label = c.label;
    if (!out.artist && c.artist) out.artist = c.artist;
    if (!out.albumArtist && c.artist) out.albumArtist = c.artist;
    if (!out.catno && c.catno) out.catno = c.catno;
    if (!out.year && c.year) out.year = c.year;
    if (!out.type && c.type) out.type = c.type;
    return out;
  }
  /* Fill a track guess from the folder context. Under a release or media level the folder gives the album, the album
     artist, the label, the record number, the year and the release type. A compilation keeps each track's own artist. */
  function fileGuessWithContext(g, ctx) {
    const c = ctx || {}, out = Object.assign({}, g || {});
    const lv = c.level || 'auto';
    const holds = isReleaseLevel(lv) || isMediaLevel(lv) || lv === 'tracks';
    if (holds) {
      if (c.album) out.album = c.album;
      if (c.artist) out.albumArtist = c.type === 'Compilation' ? (out.artist || c.artist) : c.artist;
      if (!out.albumArtist && c.artist) out.albumArtist = c.artist;
      out.type = c.type || '';
      if (c.label) out.label = c.label;
      if (c.catno) out.catno = c.catno;
      if (c.year) out.year = c.year;
    } else {
      if (!out.album && c.album) out.album = c.album;
      if (!out.albumArtist && c.artist) out.albumArtist = c.artist;
      if (!out.type && c.type) out.type = c.type;
      if (!out.label && c.label) out.label = c.label;
      if (!out.catno && c.catno) out.catno = c.catno;
      if (!out.year && c.year) out.year = c.year;
    }
    if (!out.disc && c.disc) out.disc = c.disc;
    return out;
  }
  /* Display name for a folder row with its level (not disk safe). */
  function folderLevelName(item) {
    const it = item || {}, g = it.guess || {}, en = it.en || null, lv = it.level || 'auto', above = it.context || {};
    if (lv === 'structure') return cleanName(it.name);
    if (lv === 'label') return cleanName(g.label || g.album || g.artist || it.name);
    if (lv === 'discography') {
      const ar = g.albumArtist || g.artist || g.album || above.artist || it.name;
      return cleanName(bilingual(ar, en && (en.artist || en.album)) + ' - Discography');
    }
    if (isMediaLevel(lv)) {
      const nm = cleanName(it.name);
      if (lv === 'media') return nm;
      if (MEDIA_WORD.test(nm)) return nm;
      return cleanName(mediaLabel(lv) + ' ' + (above.disc || g.disc || '1'));
    }
    if (lv === 'tracks') return cleanName(it.name);
    const artist = lv === 'compilation' ? (g.artist || above.artist || 'Various Artists') : (g.albumArtist || g.artist || above.artist || '');
    const artistEn = (en && (en.albumArtist || en.artist)) || '';
    return formatAlbumName({
      label: g.label || above.label || '', labelEn: en && en.label,
      album: g.album || it.name, albumEn: en && en.album,
      artist: artist, artistEn: artistEn,
      catno: g.catno || above.catno || '', year: g.year || above.year || '',
      type: isReleaseLevel(lv) ? levelTag(lv) : (g.type || ''),
    });
  }
  /* Display album name for a file row with the folder context. */
  function albumNameFor(item) {
    const it = item || {}, g = it.guess || {}, en = it.en || null, c = it.context || {};
    /* A compilation names the album with Various Artists; a track in it keeps its own artist in its track name. */
    const artist = c.level === 'compilation' ? (c.artist || 'Various Artists') : (g.albumArtist || g.artist || c.artist || '');
    return formatAlbumName({
      label: g.label || c.label || '', labelEn: en && en.label,
      album: g.album || c.album || '', albumEn: en && en.album,
      artist: artist, artistEn: en && (en.albumArtist || en.artist),
      catno: g.catno || c.catno || '', year: g.year || c.year || '', type: g.type || c.type || '',
    });
  }
  /* Display track name for a file row with the folder context (no extension). */
  function trackLevelName(item) {
    const it = item || {}, g = it.guess || {}, en = it.en || null, c = it.context || {};
    const artist = g.albumArtist || g.artist || c.artist || '';
    return formatTrackName({
      track: g.track, album: g.album || c.album || '', albumEn: en && en.album,
      albumArtist: artist, artistEn: en && (en.albumArtist || en.artist),
      catno: g.catno || c.catno || '', year: g.year || c.year || '',
      title: g.title || '', titleEn: en && en.title, version: g.version || '',
      type: g.type || c.type || '', tracks: g.tracks || 0,
    });
  }
  /* Mask values for a "Move into layout" path from an Album names file row: the values shown in the dialog (folder levels
     above, lookup result) fill the tokens and the tag cells read from the file fill the rest. */
  function layoutTagsFor(item) {
    const it = item || {}, g = it.guess || {}, c = it.context || {}, t = it.tags || {};
    const out = {};
    FIELD_KEYS.forEach((k) => { const v = collapse(t[k]); if (v) out[k] = v; });
    const put = (k, v) => { const s = collapse(v); if (s) out[k] = s; else delete out[k]; };
    put('title', g.title || t.title);
    put('artist', g.artist || t.artist);
    put('albumArtist', g.albumArtist || c.artist || t.albumArtist);
    put('album', g.album || c.album || t.album);
    put('track', g.track || t.track);
    put('disc', g.disc || c.disc || t.disc);
    put('year', g.year || c.year || t.year);
    put('label', g.label || c.label || t.label);
    put('catno', g.catno || c.catno || t.catno);
    put('genre', g.genre || t.genre);
    return out;
  }
  /* New name for an Album names dialog row: folder = folder name for its level (album name format for a release),
     file = track name format + its extension. Returns '' when there is nothing to put in the name. */
  function renameNameFor(item) {
    const it = item || {}, g = it.guess || {};
    if (it.kind === 'folder') return safeDiskName(folderLevelName(it));
    const ext = (String(it.name || '').match(/\.[A-Za-z0-9]{1,8}$/) || [''])[0];
    const base = trackLevelName(it);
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
  async function hasExactName(dir, name) {
    if (typeof dir.values !== 'function') return true;
    for await (const h of dir.values()) if (h && h.name === name) return true;
    return false;
  }
  async function renameOneEntry(dir, oldName, newName, kind) {
    if (!(await entryMissing(dir, newName))) {
      /* On Windows and macOS a name that differs only in capitals finds the entry itself: go through a temporary name. */
      if (oldName !== newName && oldName.toLowerCase() === newName.toLowerCase() && !(await hasExactName(dir, newName))) {
        const tmp = '.fc-case-' + Date.now().toString(36) + '-' + oldName.slice(-40);
        await renameOneEntry(dir, oldName, tmp, kind);
        try { await renameOneEntry(dir, tmp, newName, kind); }
        catch (e) { try { await renameOneEntry(dir, tmp, oldName, kind); } catch (e2) { /* the temporary name stays */ } throw e; }
        return;
      }
      throw new Error('a ' + (kind === 'folder' ? 'folder' : 'file') + ' named "' + newName + '" already exists there.');
    }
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

  /* Keep saved folder levels after a rename on disk: keys under baseKey move from oldName to newName for each renamed
     folder (with all keys below that folder). rows = the renamed rows ({ oldName, newName, kind }). */
  function renameLevels(stored, baseKey, rows) {
    const s = stored && typeof stored === 'object' ? stored : {};
    const map = new Map();
    (Array.isArray(rows) ? rows : []).forEach((r) => {
      if (!r || (r.kind && r.kind !== 'folder')) return;
      const a = collapse(r.oldName || ''), b = collapse(r.newName || '');
      if (a && b && a !== b) map.set(a, b);
    });
    if (!map.size) return Object.assign({}, s);
    const base = collapse(baseKey || '');
    const prefix = base ? base + ' / ' : '';
    const out = {};
    Object.keys(s).forEach((k) => {
      let nk = k;
      if (prefix && k.indexOf(prefix) === 0) {
        const seg = k.slice(prefix.length).split(' / ');
        if (seg[0] && map.has(seg[0])) { seg[0] = map.get(seg[0]); nk = prefix + seg.join(' / '); }
      } else if (!prefix) {
        const seg = k.split(' / ');
        if (seg[0] && map.has(seg[0])) { seg[0] = map.get(seg[0]); nk = seg.join(' / '); }
      }
      out[nk] = s[k];
    });
    return out;
  }

  const api = {
    AUDIO_EXT, parseTags, readFileTags, TAG_PREFIX, TAG_FULL_MAX, parseName, folderHint, guessHints, formatRelease, formatAlbumName, formatTrackName, splitVersion, trackPad, formatTrack, formatDisc,
    bilingual, withEnglish, compare, sameText, normKey, musicbrainzQuery, lookup,
    safeDiskName, renameNameFor, renameEntriesInDir, renameLevels, normalizeName, releaseTypeOf,
    webSearchLinks, coverUrl, itunesArtwork, webCoverUrl, discogsQuery, discogsCandidate, discogsRelease, discogsDetails, discogsTestToken, retryNote, parseAmazon,
    mbRelease, normalizeRelease, matchReleaseFiles, sortName, caaRelease, caaImageUrl, caaTypeLabel,
    LEVELS, levelInfo, levelTag, isReleaseLevel, isMediaLevel, levelHasRelease, isStructureLevel, guessLevel, levelContext, resolveLevels,
    folderGuessWithContext, fileGuessWithContext, folderLevelName, albumNameFor, trackLevelName, layoutTagsFor,
    STRUCTURE_NAMES, cleanLayoutNames,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FileCraftAlbums = api;
})(typeof window !== 'undefined' ? window : globalThis);
