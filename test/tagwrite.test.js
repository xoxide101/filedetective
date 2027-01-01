'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Tw = require('../js/tagwrite.js');
const Albums = require('../js/albums.js');

/* ---------- made test files ---------- */
function syncsafe(n) { return Buffer.from([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f]); }
function id3Frame(id, data, ver) {
  const h = Buffer.alloc(10);
  h.write(id, 0, 'ascii');
  if (ver === 4) syncsafe(data.length).copy(h, 4); else h.writeUInt32BE(data.length, 4);
  return Buffer.concat([h, data]);
}
function id3v2Tag(ver, frames) {
  const body = Buffer.concat(frames.map(([id, data]) => id3Frame(id, data, ver)));
  const h = Buffer.alloc(10);
  h.write('ID3', 0, 'ascii');
  h[3] = ver;
  syncsafe(body.length).copy(h, 6);
  return Buffer.concat([h, body]);
}
function flacFile(blocks, audio) {
  const out = [Buffer.from('fLaC')];
  blocks.forEach((b, i) => {
    const h = Buffer.from([b.type | (i === blocks.length - 1 ? 0x80 : 0), (b.data.length >> 16) & 255, (b.data.length >> 8) & 255, b.data.length & 255]);
    out.push(h, b.data);
  });
  if (audio) out.push(audio);
  return Buffer.concat(out);
}
function vorbisBlock(vendor, comments) {
  const p = [];
  const v = Buffer.from(vendor, 'utf8');
  const vl = Buffer.alloc(4); vl.writeUInt32LE(v.length, 0); p.push(vl, v);
  const cl = Buffer.alloc(4); cl.writeUInt32LE(comments.length, 0); p.push(cl);
  for (const c of comments) { const b = Buffer.from(c, 'utf8'); const l = Buffer.alloc(4); l.writeUInt32LE(b.length, 0); p.push(l, b); }
  return { type: 4, data: Buffer.concat(p) };
}
function atom(type, payload) {
  const h = Buffer.alloc(8);
  h.writeUInt32BE(8 + payload.length, 0);
  h.write(type, 4, 'latin1');
  return Buffer.concat([h, payload]);
}
function dataAtom(kind, payload) { return atom('data', Buffer.concat([Buffer.from([0, 0, 0, kind, 0, 0, 0, 0]), payload])); }
function textEntry(key, value) { return atom(key, dataAtom(1, Buffer.from(value, 'utf8'))); }
function ilstOf(entries) { return atom('ilst', Buffer.concat(entries)); }
function metaOf(ilst) { return atom('meta', Buffer.concat([Buffer.alloc(4), atom('hdlr', Buffer.alloc(25)), ilst])); }
function stcoAtom(offset) { return atom('stco', Buffer.concat([Buffer.alloc(4), Buffer.from([0, 0, 0, 1]), Buffer.from([(offset >>> 24) & 255, (offset >>> 16) & 255, (offset >>> 8) & 255, offset & 255])])); }
function mp4File(parts) { return Buffer.concat(parts); }
function ftyp() { return atom('ftyp', Buffer.concat([Buffer.from('M4A ', 'latin1'), Buffer.alloc(4), Buffer.from('M4A isom', 'latin1')])); }

/* ---------- ID3v2 ---------- */
test('editTags writes ID3v2.3 frames into an MP3 and keeps other frames and the audio', () => {
  const apic = Buffer.from([0, 1, 2, 3, 4, 5]);
  const old = Buffer.concat([
    id3v2Tag(3, [['TIT2', Buffer.concat([Buffer.from([3]), Buffer.from('Old Title')])], ['APIC', apic]]),
    Buffer.from([0xff, 0xfb, 0x90, 0x00, 1, 2, 3, 4, 5, 6, 7, 8]),
  ]);
  const res = Tw.editTags(old, { title: 'Koi wa Kirai', artist: 'Sangatsu no Phantasia', album: '四角運命', year: '2020', track: '3', comment: 'A note', composer: 'Composer', bpm: '128' });
  assert.equal(res.ok, true);
  assert.equal(res.format, 'MP3 (ID3v2)');
  const out = Buffer.from(res.bytes);
  const tags = Albums.parseTags(out);
  assert.deepEqual(tags, { title: 'Koi wa Kirai', artist: 'Sangatsu no Phantasia', album: '四角運命', year: '2020', track: '03', comment: 'A note', composer: 'Composer', bpm: '128' });
  /* The audio and the cover frame are still there. */
  assert.deepEqual(out.subarray(out.length - 12), old.subarray(old.length - 12));
  assert.ok(out.includes(Buffer.from('\u0000\u0001\u0002\u0003\u0004\u0005', 'latin1')), 'APIC frame kept');
  assert.ok(out.includes(Buffer.from('APIC', 'ascii')));
  /* The old title frame is gone. */
  assert.equal(out.includes(Buffer.from('Old Title', 'utf8')), false);
});

test('ID3v2.3 saves year in TYER and ID3v2.4 saves year in TDRC (Build 97)', () => {
  const audio = Buffer.from([0xff, 0xfb, 0x90, 0x00, 1, 2, 3, 4]);
  const r3 = Tw.editTags(audio, { title: 'T', year: '2024' });
  const b3 = Buffer.from(r3.bytes);
  assert.equal(b3[3], 3, 'new tag is ID3v2.3');
  assert.ok(b3.includes(Buffer.from('TYER', 'ascii')), 'ID3v2.3 year frame is TYER');
  assert.equal(b3.includes(Buffer.from('TDRC', 'ascii')), false, 'ID3v2.3 has no TDRC frame');
  assert.equal(Albums.parseTags(b3).year, '2024');
  const oldV4 = Buffer.concat([
    id3v2Tag(4, [['TIT2', Buffer.concat([Buffer.from([3]), Buffer.from('Old')])], ['TYER', Buffer.from([0].concat(Array.from(Buffer.from('1999'))))]]),
    audio,
  ]);
  const r4 = Tw.editTags(oldV4, { title: 'T', year: '2024' });
  const b4 = Buffer.from(r4.bytes);
  assert.equal(b4[3], 4, 'ID3v2.4 stays ID3v2.4');
  assert.ok(b4.includes(Buffer.from('TDRC', 'ascii')), 'ID3v2.4 year frame is TDRC');
  assert.equal(b4.includes(Buffer.from('TYER', 'ascii')), false, 'old TYER is removed in ID3v2.4');
  assert.equal(Albums.parseTags(b4).year, '2024');
  /* A full date keeps only the 4-digit year in the ID3v2.3 TYER frame. */
  const d = Buffer.from(Tw.editTags(audio, { title: 'T', year: '2021-05-03' }).bytes);
  assert.equal(Albums.parseTags(d).year, '2021');
});

test('editTags removes a field when its value is empty and writes a new tag to a bare MP3', () => {
  const bare = Buffer.from([0xff, 0xfb, 0x90, 0x00, 9, 8, 7, 6]);
  const res = Tw.editTags(bare, { title: 'T', artist: 'A' });
  assert.equal(res.ok, true);
  assert.equal(Tw.formatOf(res.bytes), 'id3');
  assert.deepEqual(Albums.parseTags(res.bytes), { title: 'T', artist: 'A' });
  assert.deepEqual(Buffer.from(res.bytes).subarray(res.bytes.length - 8), bare);
  /* Remove the artist. */
  const off = Buffer.from(Tw.editTags(res.bytes, { title: 'T', artist: '' }).bytes);
  assert.equal(Albums.parseTags(off).artist, undefined);
  assert.equal(Albums.parseTags(off).title, 'T');
  assert.ok(off.includes(bare), 'audio kept when tags get shorter');
});

test('editTags keeps ID3v2.4 and reads back values written to it', () => {
  const old = Buffer.concat([id3v2Tag(4, [['TIT2', Buffer.concat([Buffer.from([3]), Buffer.from('Before')])]]), Buffer.from([0xff, 0xfb, 0, 0])]);
  const res = Tw.editTags(old, { title: 'After', albumArtist: 'Various', genre: 'Pop' });
  assert.equal(res.ok, true);
  assert.equal(res.bytes[3], 4);
  const tags = Albums.parseTags(res.bytes);
  assert.equal(tags.title, 'After');
  assert.equal(tags.albumArtist, 'Various');
  assert.equal(tags.genre, 'Pop');
});

/* ---------- FLAC ---------- */
test('editTags rewrites FLAC Vorbis comments, keeps other blocks and the audio', () => {
  const streaminfo = { type: 0, data: Buffer.alloc(34, 1) };
  const picture = { type: 6, data: Buffer.from('PICTURE-DATA') };
  const old = flacFile([streaminfo, vorbisBlock('puddletag test', ['TITLE=Old', 'ARTIST=Old Artist', 'CUSTOMTAG=abc', 'REPLAYGAIN_TRACK_GAIN=-6.0 dB']), picture], Buffer.from('AUDIO-FRAMES'));
  const res = Tw.editTags(old, { title: 'New Title', artist: 'New Artist', albumArtist: 'VA', album: '四角運命', track: '3', disc: '1', year: '2020', genre: 'Pop', comment: 'Hi', composer: 'C', bpm: '96' });
  assert.equal(res.ok, true);
  assert.equal(res.format, 'FLAC (Vorbis comments)');
  const out = Buffer.from(res.bytes);
  assert.equal(out.subarray(0, 4).toString('latin1'), 'fLaC');
  assert.deepEqual(Albums.parseTags(out), { title: 'New Title', artist: 'New Artist', albumArtist: 'VA', album: '四角運命', year: '2020', track: '03', disc: '1/1', genre: 'Pop', comment: 'Hi', composer: 'C', bpm: '96' });
  assert.ok(out.includes(Buffer.from('TRACKNUMBER=03')) && out.includes(Buffer.from('DISCNUMBER=1')) && out.includes(Buffer.from('DISCTOTAL=1')), 'track 03 and disc 1/1 as Vorbis comments');
  /* Unmanaged comments, the vendor, the picture and the audio stay. */
  assert.ok(out.includes(Buffer.from('CUSTOMTAG=abc')));
  assert.ok(out.includes(Buffer.from('REPLAYGAIN_TRACK_GAIN=-6.0 dB')));
  assert.ok(out.includes(Buffer.from('puddletag test')));
  assert.ok(out.includes(Buffer.from('PICTURE-DATA')));
  assert.ok(out.subarray(out.length - 12).equals(Buffer.from('AUDIO-FRAMES')));
  /* No duplicate TITLE and the block is valid: the last block has the last flag. */
  const count = out.toString('utf8').split('TITLE=New Title').length - 1;
  assert.equal(count, 1);
  assert.equal(out.includes(Buffer.from('TITLE=Old')), false);
});

test('editTags adds a Vorbis comment block to a FLAC file that has none', () => {
  const flac = flacFile([{ type: 0, data: Buffer.alloc(34, 2) }], Buffer.from('AUDIO'));
  const res = Tw.editTags(flac, { title: 'Added' });
  assert.equal(res.ok, true);
  assert.deepEqual(Albums.parseTags(res.bytes), { title: 'Added' });
  assert.ok(Buffer.from(res.bytes).subarray(res.bytes.length - 5).equals(Buffer.from('AUDIO')));
});

/* ---------- MP4 ---------- */
test('editTags writes MP4 iTunes atoms and keeps other entries and the mdat', () => {
  const ilst = ilstOf([
    textEntry('\u00A9nam', 'Old Name'),
    textEntry('\u00A9too', 'Encoder X'),
    atom('trkn', dataAtom(0, Buffer.from([0, 0, 0, 1, 0, 10, 0, 0]))),
    atom('tmpo', dataAtom(21, Buffer.from([0, 100]))),
  ]);
  const moov = atom('moov', atom('udta', metaOf(ilst)));
  const mdatBody = Buffer.from('M4A-AUDIO-DATA');
  const mdat = atom('mdat', mdatBody);
  const file = mp4File([ftyp(), mdat, moov]);
  const res = Tw.editTags(file, { title: 'New Name', artist: 'Artist', albumArtist: 'Album Artist', album: '四角運命', track: '7', disc: '2/2', year: '2020', genre: 'Pop', comment: 'Hi', composer: 'C', bpm: '120' });
  assert.equal(res.ok, true);
  assert.equal(res.format, 'MP4 (iTunes tags)');
  const out = Buffer.from(res.bytes);
  const tags = Albums.parseTags(out);
  assert.equal(tags.title, 'New Name');
  assert.equal(tags.artist, 'Artist');
  assert.equal(tags.albumArtist, 'Album Artist');
  assert.equal(tags.album, '四角運命');
  assert.equal(tags.track, '07/10');
  assert.equal(tags.disc, '2/2');
  assert.equal(tags.year, '2020');
  assert.equal(tags.genre, 'Pop');
  assert.equal(tags.comment, 'Hi');
  assert.equal(tags.composer, 'C');
  assert.equal(tags.bpm, '120');
  assert.ok(out.includes(Buffer.from('Encoder X')), 'unmanaged atom kept');
  assert.ok(out.includes(mdat), 'mdat unchanged');
  /* The old track total is kept when the new value has no total. */
  const trkn = out.indexOf(Buffer.from('trkn', 'latin1'));
  assert.equal(out[trkn + 22], 0); assert.equal(out[trkn + 23], 7);
  assert.equal(out[trkn + 24], 0); assert.equal(out[trkn + 25], 10);
});

test('editTags creates the ilst tree in an MP4 that has no tags, and fixes stco offsets when moov is before mdat', () => {
  const oldOffset = ftyp().length + 60 + 8; /* moov is 60 bytes below: ftyp + moov + mdat header */
  const moov = atom('moov', Buffer.concat([
    atom('trak', atom('mdia', atom('minf', atom('stbl', stcoAtom(oldOffset))))),
  ]));
  const mdat = atom('mdat', Buffer.from('DATA'));
  const file = mp4File([ftyp(), moov, mdat]);
  assert.equal(moov.length, 60);
  const res = Tw.editTags(file, { title: 'First Tag', artist: 'A' });
  assert.equal(res.ok, true);
  const out = Buffer.from(res.bytes);
  assert.deepEqual(Albums.parseTags(out), { title: 'First Tag', artist: 'A' });
  /* Find the new moov size and the stco offset. */
  function topAtoms(b) {
    const out = []; let p = 0;
    while (p + 8 <= b.length) { const sz = b.readUInt32BE(p); const t = b.subarray(p + 4, p + 8).toString('latin1'); out.push({ t, p, sz }); p += sz; }
    return out;
  }
  const top = topAtoms(out);
  const newMoov = top.find((a) => a.t === 'moov');
  const newMdat = top.find((a) => a.t === 'mdat');
  assert.ok(newMoov && newMdat, 'moov and mdat still there');
  assert.ok(out.subarray(newMdat.p + 8, newMdat.p + newMdat.sz).equals(Buffer.from('DATA')));
  const stco = out.indexOf(Buffer.from('stco', 'latin1'));
  const offset = out.readUInt32BE(stco + 4 + 8);
  assert.equal(offset, oldOffset + (newMoov.sz - moov.length), 'chunk offset moved by the moov size delta');
  assert.equal(offset, newMdat.p + 8);
});

/* ---------- unsupported formats ---------- */
test('editTags says No for an Ogg file it cannot read and unknown files', () => {
  const ogg = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(30)]);
  const o = Tw.editTags(ogg, { title: 'X' });
  assert.equal(o.ok, false);
  assert.match(o.error, /Ogg/);
  const w = Buffer.from('MZ\u0090\u0000\u0003\u0000\u0000\u0000', 'latin1');
  const u = Tw.editTags(w, { title: 'X' });
  assert.equal(u.ok, false);
  assert.match(u.error, /MP3, FLAC, M4A\/MP4, Ogg Vorbis\/Opus, WAV, AIFF and WMA/);
  assert.equal(Tw.setCover(w, null).ok, false);
});

/* ---------- functions and Actions ---------- */
test('applyFunction runs Replace, RegExp, Trim, Case, Prefix and Suffix', () => {
  assert.equal(Tw.applyFunction('Hello World', { fn: 'replace', find: 'world', with: 'there' }), 'Hello there');
  assert.equal(Tw.applyFunction('Hello World', { fn: 'replace', find: 'world', with: 'there', cs: true }), 'Hello World');
  assert.equal(Tw.applyFunction('track 03', { fn: 'regex', pattern: '(\\d+)', with: '[$1]' }), 'track [03]');
  assert.equal(Tw.applyFunction('a  b  ', { fn: 'trim' }), 'a b');
  assert.equal(Tw.applyFunction('hello world', { fn: 'case', mode: 'upper' }), 'HELLO WORLD');
  assert.equal(Tw.applyFunction('HELLO World', { fn: 'case', mode: 'lower' }), 'hello world');
  assert.equal(Tw.applyFunction('hello world', { fn: 'case', mode: 'title' }), 'Hello World');
  assert.equal(Tw.applyFunction('HELLO WORLD', { fn: 'case', mode: 'sentence' }), 'Hello world');
  assert.equal(Tw.applyFunction('Title', { fn: 'prefix', text: '01 - ' }), '01 - Title');
  assert.equal(Tw.applyFunction('Title', { fn: 'suffix', text: ' (Live)' }), 'Title (Live)');
  assert.throws(() => Tw.applyFunction('x', { fn: 'regex', pattern: '(', with: '' }), /Bad regular expression/);
});

test('applySteps runs an Action on the chosen fields and skips empty fields', () => {
  const tags = { title: '  hello   world ', artist: 'hello', album: '' };
  const out = Tw.applySteps(tags, [
    { fn: 'trim', field: 'all' },
    { fn: 'case', mode: 'title', field: 'title' },
    { fn: 'replace', find: 'hello', with: 'bye', field: 'artist' },
  ], ['title', 'artist']);
  assert.equal(out.title, 'Hello World');
  assert.equal(out.artist, 'bye');
  assert.equal(out.album, undefined);
  /* A step that removes all text removes the field. */
  const gone = Tw.applySteps({ title: 'abc', artist: 'keep' }, [{ fn: 'regex', pattern: '.*', with: '', field: 'title' }], ['title', 'artist']);
  assert.equal(gone.title, undefined);
  assert.equal(gone.artist, 'keep');
});

/* ---------- masks ---------- */
test('namesFromMask makes file names from tags with tokens, $num and safe characters', () => {
  const tags = { albumArtist: 'Sangatsu no Phantasia', artist: 'A/B', album: 'Four: Corners?', track: '3', title: 'Koi wa Kirai', year: '2020' };
  assert.equal(Tw.namesFromMask('%albumartist% - %track% - %title%', tags, '.mp3'), 'Sangatsu no Phantasia - 3 - Koi wa Kirai.mp3');
  assert.equal(Tw.namesFromMask('%albumartist% - $num(%track%,2) - %title%', tags, 'flac'), 'Sangatsu no Phantasia - 03 - Koi wa Kirai.flac');
  assert.equal(Tw.namesFromMask('%artist% - %album% (%year%)', tags, '.mp3'), 'A-B - Four- Corners- (2020).mp3');
  assert.equal(Tw.namesFromMask('%album% - %missing% - %title%', tags, '.mp3'), 'Four- Corners - Koi wa Kirai.mp3');
  assert.equal(Tw.namesFromMask('%title%', { title: '..' }, '.mp3'), '');
  assert.equal(Tw.namesFromMask('', tags, '.mp3'), '');
});

test('tagsFromMask fills tag values from a file name and says No for a name that does not match', () => {
  assert.deepEqual(
    Tw.tagsFromMask('%artist% - %album% - %track% - %title%', 'Sangatsu no Phantasia - Albums - 03 - Koi wa Kirai.mp3'),
    { artist: 'Sangatsu no Phantasia', album: 'Albums', track: '03', title: 'Koi wa Kirai' }
  );
  assert.deepEqual(
    Tw.tagsFromMask('%albumartist% - $num(%track%,2) - %title%', 'Various - 07 - Song.flac'),
    { albumArtist: 'Various', track: '07', title: 'Song' }
  );
  assert.deepEqual(
    Tw.tagsFromMask('%year% - %title%', '2020 - Some: Title.mp3'),
    { year: '2020', title: 'Some: Title' }
  );
  assert.equal(Tw.tagsFromMask('%artist% - %track% - %title%', 'no separators here.mp3'), null);
  assert.equal(Tw.tagsFromMask('', 'x.mp3'), null);
  /* The title token takes the rest, so a dash inside the title stays. */
  assert.deepEqual(Tw.tagsFromMask('%track% - %title%', '01 - Part 1 - Part 2.mp3'), { track: '01', title: 'Part 1 - Part 2' });
});

/* ---------- Ogg Vorbis and Opus ---------- */
function testOggCrc(bytes) {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let r = i << 24;
    for (let k = 0; k < 8; k++) r = (r & 0x80000000) ? ((r << 1) ^ 0x04c11db7) : (r << 1);
    t[i] = r >>> 0;
  }
  let c = 0;
  for (let i = 0; i < bytes.length; i++) c = ((c << 8) ^ t[((c >>> 24) & 0xff) ^ bytes[i]]) >>> 0;
  return c >>> 0;
}
/* One Ogg page. packets = [{ data, continue }] are fit on the page; here each test page holds whole packets. */
function tOggPage(serial, seq, flags, granuleLo, granuleHi, packets) {
  const segs = [];
  const chunks = [];
  for (const pkt of packets) {
    let off = 0;
    while (true) {
      const take = Math.min(255, pkt.length - off);
      segs.push(take);
      chunks.push(pkt.subarray(off, off + take));
      off += take;
      if (take < 255) break;
      if (off >= pkt.length) { segs.push(0); break; }
    }
  }
  const data = Buffer.concat(chunks);
  const h = Buffer.alloc(27 + segs.length);
  h.write('OggS', 0, 'ascii');
  h[5] = flags;
  h.writeUInt32LE(granuleLo >>> 0, 6);
  h.writeUInt32LE(granuleHi >>> 0, 10);
  h.writeUInt32LE(serial >>> 0, 14);
  h.writeUInt32LE(seq >>> 0, 18);
  h[26] = segs.length;
  for (let i = 0; i < segs.length; i++) h[27 + i] = segs[i];
  const page = Buffer.concat([h, data]);
  page.writeUInt32LE(testOggCrc(page), 22);
  return page;
}
function refPages(buf) {
  const pages = [];
  let p = 0;
  while (p + 27 <= buf.length) {
    assert.equal(buf.subarray(p, p + 4).toString('latin1'), 'OggS');
    assert.equal(buf[p + 4], 0);
    const nseg = buf[p + 26];
    let dlen = 0;
    for (let i = 0; i < nseg; i++) dlen += buf[p + 27 + i];
    const ds = p + 27 + nseg;
    const pageBytes = Buffer.from(buf.subarray(p, ds + dlen));
    const stored = pageBytes.readUInt32LE(22);
    pageBytes.writeUInt32LE(0, 22);
    const calc = testOggCrc(pageBytes);
    pages.push({ flags: buf[p + 5], granule: Buffer.from(buf.subarray(p + 6, p + 14)), serial: buf.readUInt32LE(p + 14), seq: buf.readUInt32LE(p + 18), crcOk: stored === calc, segs: buf.subarray(p + 27, ds), data: buf.subarray(ds, ds + dlen) });
    p = ds + dlen;
  }
  return { pages, end: p };
}
function refPackets(pages) {
  const out = [];
  let cur = [];
  for (const pg of pages) {
    let off = 0;
    for (let i = 0; i < pg.segs.length; i++) {
      const len = pg.segs[i];
      cur.push(pg.data.subarray(off, off + len));
      off += len;
      if (len < 255) { out.push(Buffer.concat(cur)); cur = []; }
    }
  }
  return out;
}
function vorbisCommentPacket(vendor, comments) {
  const p = [Buffer.from([3]), Buffer.from('vorbis', 'latin1')];
  const v = Buffer.from(vendor, 'utf8');
  const vl = Buffer.alloc(4); vl.writeUInt32LE(v.length, 0); p.push(vl, v);
  const cl = Buffer.alloc(4); cl.writeUInt32LE(comments.length, 0); p.push(cl);
  for (const s of comments) { const b = Buffer.from(s, 'utf8'); const l = Buffer.alloc(4); l.writeUInt32LE(b.length, 0); p.push(l, b); }
  p.push(Buffer.from([1]));
  return Buffer.concat(p);
}
function opusTagsPacket(vendor, comments) {
  const p = [Buffer.from('OpusTags', 'latin1')];
  const v = Buffer.from(vendor, 'utf8');
  const vl = Buffer.alloc(4); vl.writeUInt32LE(v.length, 0); p.push(vl, v);
  const cl = Buffer.alloc(4); cl.writeUInt32LE(comments.length, 0); p.push(cl);
  for (const s of comments) { const b = Buffer.from(s, 'utf8'); const l = Buffer.alloc(4); l.writeUInt32LE(b.length, 0); p.push(l, b); }
  return Buffer.concat(p);
}
function vorbisOgg() {
  const ident = Buffer.concat([Buffer.from([1]), Buffer.from('vorbis', 'latin1'), Buffer.alloc(23, 7)]);
  const setup = Buffer.concat([Buffer.from([5]), Buffer.from('vorbis', 'latin1'), Buffer.alloc(340, 9)]);
  const audio = Buffer.concat([Buffer.from([0x00]), Buffer.from('AUDIO-DATA-1', 'latin1')]);
  return Buffer.concat([
    tOggPage(0x11223344, 0, 0x02, 0, 0, [ident]),
    tOggPage(0x11223344, 1, 0x00, 0, 0, [vorbisCommentPacket('test vendor', ['TITLE=Old', 'CUSTOMTAG=abc']), setup]),
    tOggPage(0x11223344, 2, 0x04, 0x00abcdef, 0x00123456, [audio]),
  ]);
}
function opusOgg() {
  const head = Buffer.concat([Buffer.from('OpusHead', 'latin1'), Buffer.from([1, 2, 0x38, 0x01, 0x80, 0xbb, 0, 0, 0, 0, 0])]);
  const audio = Buffer.from('OPUS-AUDIO-DATA', 'latin1');
  return Buffer.concat([
    tOggPage(0x55667788, 0, 0x02, 0, 0, [head]),
    tOggPage(0x55667788, 1, 0x00, 0, 0, [opusTagsPacket('opus vendor', ['TITLE=Opus Old'])]),
    tOggPage(0x55667788, 2, 0x04, 960, 0, [audio]),
  ]);
}
test('editTags writes Vorbis comments in an Ogg Vorbis file and keeps the audio pages valid', () => {
  const old = vorbisOgg();
  const res = Tw.editTags(old, { title: 'New Title', artist: 'Artist Name', album: '四角運命', track: '3' });
  assert.equal(res.ok, true);
  assert.equal(res.format, 'Ogg (Vorbis comments)');
  const out = Buffer.from(res.bytes);
  const rp = refPages(out);
  assert.equal(rp.end, out.length, 'the whole file is made of Ogg pages');
  assert.ok(rp.pages.every((p) => p.crcOk), 'every page CRC is correct');
  rp.pages.forEach((p, i) => { assert.equal(p.seq, i, 'page sequence numbers count up'); assert.equal(p.serial, 0x11223344); });
  assert.equal(rp.pages[0].flags & 0x02, 0x02, 'BOS flag on the first page');
  assert.equal(rp.pages[rp.pages.length - 1].flags & 0x04, 0x04, 'EOS flag on the last page');
  const pk = refPackets(rp.pages);
  assert.ok(pk[0].subarray(0, 7).equals(Buffer.from([1, 0x76, 0x6f, 0x72, 0x62, 0x69, 0x73])));
  assert.ok(pk[1].subarray(0, 7).equals(Buffer.from([3, 0x76, 0x6f, 0x72, 0x62, 0x69, 0x73])));
  assert.equal(pk[1][pk[1].length - 1], 1, 'Vorbis framing byte');
  const text = pk[1].toString('utf8');
  assert.ok(text.includes('test vendor'), 'vendor kept');
  assert.ok(text.includes('TITLE=New Title') && text.includes('ARTIST=Artist Name') && text.includes('ALBUM=四角運命') && text.includes('TRACKNUMBER=03'));
  assert.ok(text.includes('CUSTOMTAG=abc'), 'unmanaged comment kept');
  assert.equal(text.includes('TITLE=Old'), false);
  assert.ok(Buffer.from(pk[2]).equals(Buffer.concat([Buffer.from([5]), Buffer.from('vorbis', 'latin1'), Buffer.alloc(340, 9)])), 'setup header kept');
  assert.ok(Buffer.from(pk[3]).equals(Buffer.concat([Buffer.from([0x00]), Buffer.from('AUDIO-DATA-1', 'latin1')])), 'audio packet kept');
  const last = rp.pages[rp.pages.length - 1];
  assert.equal(last.granule.readUInt32LE(0), 0x00abcdef, 'audio granule position kept');
  assert.equal(last.granule.readUInt32LE(4), 0x00123456);
  const tags = Albums.parseTags(out);
  assert.equal(tags.title, 'New Title');
  assert.equal(tags.artist, 'Artist Name');
  assert.equal(tags.album, '四角運命');
  assert.equal(tags.track, '03');
});

test('editTags writes OpusTags in an Ogg Opus file', () => {
  const old = opusOgg();
  const res = Tw.editTags(old, { title: 'Opus New', artist: 'Opus Artist' });
  assert.equal(res.ok, true);
  const out = Buffer.from(res.bytes);
  const rp = refPages(out);
  assert.ok(rp.pages.every((p) => p.crcOk));
  rp.pages.forEach((p, i) => assert.equal(p.seq, i));
  const pk = refPackets(rp.pages);
  assert.ok(pk[0].subarray(0, 8).equals(Buffer.from('OpusHead', 'latin1')));
  assert.ok(pk[1].subarray(0, 8).equals(Buffer.from('OpusTags', 'latin1')));
  const text = pk[1].toString('utf8');
  assert.ok(text.includes('opus vendor') && text.includes('TITLE=Opus New') && text.includes('ARTIST=Opus Artist'));
  assert.equal(text.includes('TITLE=Opus Old'), false);
  {
    const pkt = Buffer.from(pk[1]);
    let o = 8;
    const vlen = pkt.readUInt32LE(o); o += 4 + vlen;
    const n = pkt.readUInt32LE(o); o += 4;
    for (let i = 0; i < n; i++) { const l = pkt.readUInt32LE(o); o += 4 + l; }
    assert.equal(o, pkt.length, 'OpusTags ends after the last comment (no Vorbis framing byte)');
  }
  assert.equal(pk[2].toString('latin1'), 'OPUS-AUDIO-DATA');
  const tags = Albums.parseTags(out);
  assert.equal(tags.title, 'Opus New');
  assert.equal(tags.artist, 'Opus Artist');
  assert.equal(rp.pages[rp.pages.length - 1].granule.readUInt32LE(0), 960);
});

/* ---------- cover pictures ---------- */
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x10, 0x00, 0x20, 0x03]), Buffer.alloc(28, 0x22), Buffer.from([0xff, 0xd9])]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]), Buffer.from('IHDR', 'latin1'), Buffer.from([0x00, 0x00, 0x00, 0x28, 0x00, 0x00, 0x00, 0x1e, 8, 2]), Buffer.alloc(16, 0x33)]);
const COVER_JPG = { bytes: JPG, mime: 'image/jpeg' };
const COVER_PNG = { bytes: PNG, mime: 'image/png' };

test('imageInfo reads JPEG and PNG size and type', () => {
  assert.deepEqual(Tw.imageInfo(JPG, ''), { mime: 'image/jpeg', width: 32, height: 16, depth: 24 });
  assert.deepEqual(Tw.imageInfo(PNG, ''), { mime: 'image/png', width: 40, height: 30, depth: 24 });
});

test('setCover and readCover work for MP3 ID3v2 and keep the other tags and frames', () => {
  const mp3 = Buffer.concat([id3v2Tag(3, [['TIT2', Buffer.concat([Buffer.from([3]), Buffer.from('Song')])], ['TPE1', Buffer.concat([Buffer.from([3]), Buffer.from('Artist')])]]), Buffer.from([0xff, 0xfb, 0x90, 0x00, 7, 7, 7])]);
  const a = Tw.setCover(mp3, COVER_JPG);
  assert.equal(a.ok, true);
  const got = Tw.readCover(a.bytes);
  assert.equal(got.ok, true);
  assert.equal(got.cover.mime, 'image/jpeg');
  assert.equal(got.cover.width, 32);
  assert.equal(got.cover.height, 16);
  assert.ok(Buffer.from(got.cover.bytes).equals(JPG));
  assert.deepEqual(Albums.parseTags(a.bytes), { title: 'Song', artist: 'Artist' });
  assert.ok(Buffer.from(a.bytes).subarray(a.bytes.length - 7).equals(Buffer.from([0xff, 0xfb, 0x90, 0x00, 7, 7, 7])), 'audio kept');
  /* A new cover replaces the old one; saving tags later keeps the cover. */
  const b = Tw.setCover(a.bytes, COVER_PNG);
  const text = Buffer.from(b.bytes);
  assert.equal(text.toString('latin1').split('APIC').length - 1, 1, 'one APIC frame');
  assert.equal(Tw.readCover(b.bytes).cover.mime, 'image/png');
  const c = Tw.editTags(b.bytes, { title: 'New Song', artist: 'Artist' });
  assert.equal(Tw.readCover(c.bytes).cover.mime, 'image/png', 'editTags keeps the cover');
  assert.equal(Albums.parseTags(c.bytes).title, 'New Song');
  /* Remove the cover. */
  const d = Tw.setCover(c.bytes, null);
  assert.equal(d.ok, true);
  assert.equal(Tw.readCover(d.bytes).cover, null);
  assert.equal(Buffer.from(d.bytes).includes(Buffer.from('APIC')), false);
  assert.equal(Albums.parseTags(d.bytes).title, 'New Song');
});

test('setCover and readCover work for FLAC and keep comments and audio', () => {
  const flac = flacFile([{ type: 0, data: Buffer.alloc(34, 1) }, vorbisBlock('vendor', ['TITLE=Flac Song']), { type: 6, data: Buffer.alloc(30, 5) }], Buffer.from('FLAC-AUDIO'));
  const a = Tw.setCover(flac, COVER_JPG);
  assert.equal(a.ok, true);
  const got = Tw.readCover(a.bytes);
  assert.equal(got.cover.mime, 'image/jpeg');
  assert.equal(got.cover.width, 32);
  assert.ok(Buffer.from(got.cover.bytes).equals(JPG));
  assert.equal(Albums.parseTags(a.bytes).title, 'Flac Song');
  assert.ok(Buffer.from(a.bytes).subarray(a.bytes.length - 10).equals(Buffer.from('FLAC-AUDIO')));
  /* Only one PICTURE block is there after a replace. */
  const b = Tw.setCover(a.bytes, COVER_PNG);
  const blocks = [];
  let p = 4;
  while (p + 4 <= b.bytes.length) {
    const hdr = b.bytes[p], t = hdr & 0x7f, len = (b.bytes[p + 1] << 16) | (b.bytes[p + 2] << 8) | b.bytes[p + 3];
    blocks.push(t);
    p += 4 + len;
    if (hdr & 0x80) break;
  }
  assert.equal(blocks.filter((t) => t === 6).length, 1);
  assert.equal(Tw.readCover(b.bytes).cover.mime, 'image/png');
  const c = Tw.editTags(b.bytes, { title: 'Flac New' });
  assert.equal(Tw.readCover(c.bytes).cover.mime, 'image/png', 'editTags keeps the FLAC picture');
  const d = Tw.setCover(c.bytes, null);
  assert.equal(Tw.readCover(d.bytes).cover, null);
  assert.equal(Albums.parseTags(d.bytes).title, 'Flac New');
});

test('setCover and readCover work for MP4 and keep other atoms and mdat', () => {
  const ilst = ilstOf([textEntry('\u00A9nam', 'MP4 Song'), atom('trkn', dataAtom(0, Buffer.from([0, 0, 0, 3, 0, 9, 0, 0])))]);
  const moov = atom('moov', atom('udta', metaOf(ilst)));
  const mdat = atom('mdat', Buffer.from('MP4-AUDIO'));
  const file = mp4File([ftyp(), mdat, moov]);
  const a = Tw.setCover(file, COVER_JPG);
  assert.equal(a.ok, true);
  const got = Tw.readCover(a.bytes);
  assert.equal(got.cover.mime, 'image/jpeg');
  assert.equal(got.cover.width, 32);
  assert.ok(Buffer.from(got.cover.bytes).equals(JPG));
  const tags = Albums.parseTags(a.bytes);
  assert.equal(tags.title, 'MP4 Song');
  assert.equal(tags.track, '03/9');
  assert.ok(Buffer.from(a.bytes).includes(mdat), 'mdat unchanged');
  const b = Tw.setCover(a.bytes, COVER_PNG);
  assert.equal(Buffer.from(b.bytes).toString('latin1').split('covr').length - 1, 1, 'one covr atom');
  assert.equal(Tw.readCover(b.bytes).cover.mime, 'image/png');
  const c = Tw.editTags(b.bytes, { title: 'MP4 New' });
  assert.equal(Tw.readCover(c.bytes).cover.mime, 'image/png', 'editTags keeps covr');
  const d = Tw.setCover(c.bytes, null);
  assert.equal(Tw.readCover(d.bytes).cover, null);
  assert.equal(Albums.parseTags(d.bytes).title, 'MP4 New');
});

test('setCover works on Ogg Vorbis with METADATA_BLOCK_PICTURE and readCover reads it back', () => {
  const ogg = vorbisOgg();
  const a = Tw.setCover(ogg, COVER_JPG);
  assert.equal(a.ok, true);
  assert.equal(a.format, 'Ogg Vorbis');
  const got = Tw.readCover(a.bytes);
  assert.equal(got.cover.mime, 'image/jpeg');
  assert.equal(got.cover.width, 32);
  assert.ok(Buffer.from(got.cover.bytes).equals(JPG));
  const rp = refPages(Buffer.from(a.bytes));
  assert.ok(rp.pages.every((p) => p.crcOk));
  const pk = refPackets(rp.pages);
  assert.ok(pk[1].toString('utf8').includes('METADATA_BLOCK_PICTURE='));
  assert.equal(Albums.parseTags(a.bytes).title, 'Old', 'tags kept');
  /* Saving tags keeps the picture; removing the cover removes the comment. */
  const b = Tw.editTags(a.bytes, { title: 'Kept' });
  assert.equal(Tw.readCover(b.bytes).cover.mime, 'image/jpeg');
  const c = Tw.setCover(b.bytes, null);
  assert.equal(Tw.readCover(c.bytes).cover, null);
  assert.equal(refPackets(refPages(Buffer.from(c.bytes)).pages)[1].toString('utf8').includes('METADATA_BLOCK_PICTURE'), false);
  assert.equal(Albums.parseTags(c.bytes).title, 'Kept');
});

test('setCover and readCover say No for unknown files', () => {
  const unk = Buffer.from('MZ\u0090\u0000\u0003\u0000\u0000\u0000', 'latin1');
  assert.equal(Tw.setCover(unk, COVER_JPG).ok, false);
  assert.equal(Tw.readCover(unk).ok, false);
});

/* ---------- masks with folders, audio bytes for duplicate checks ---------- */
test('namesFromMask makes subfolders when the mask has / and drops empty parts', () => {
  const tags = { albumArtist: 'Sangatsu no Phantasia', album: 'Albums', track: '3', title: 'Koi wa Kirai' };
  assert.equal(Tw.namesFromMask('%albumartist%/%album%/$num(%track%,2) - %title%', tags, '.mp3'), 'Sangatsu no Phantasia/Albums/03 - Koi wa Kirai.mp3');
  assert.equal(Tw.namesFromMask('%missing%/%album%/%title%', tags, '.flac'), 'Albums/Koi wa Kirai.flac');
  assert.equal(Tw.namesFromMask('%albumartist%/../%title%', tags, '.mp3'), 'Sangatsu no Phantasia/Koi wa Kirai.mp3');
  assert.equal(Tw.namesFromMask('%albumartist%/%album%', tags, ''), 'Sangatsu no Phantasia/Albums');
  assert.equal(Tw.namesFromMask('/%title%/', tags, '.mp3'), 'Koi wa Kirai.mp3');
  assert.equal(Tw.namesFromMask('%quality%/%albumartist%/(%year%) - %album%/%disc%-$num(%track%,2) %title%', { albumArtist: 'Sangatsu no Phantasia', album: '四角運命', year: '2020', track: '1', disc: '1', title: 'Koi wa Kirai' }, '.flac'), 'Lossless/Sangatsu no Phantasia/(2020) - 四角運命/1-01 Koi wa Kirai.flac');
  assert.equal(Tw.namesFromMask('%quality%/%albumartist%/(%year%) - %album%/%title%', { albumArtist: 'A', album: 'B', year: '2020', title: 'C' }, 'mp3'), 'Lossy/A/(2020) - B/C.mp3');
  assert.equal(Tw.namesFromMask('%format%/%label%/%album%/%title%', { label: 'Label Co', album: 'Alb', title: 'T' }, '.ogg'), 'OGG/Label Co/Alb/T.ogg');
  assert.equal(Tw.namesFromMask('Music/%quality%/%albumartist%/(%year%) - %album%/%disc%-$num(%track%,2) %title%', { albumArtist: 'Sangatsu no Phantasia', album: '四角運命', year: '2020', track: '1', disc: '1', title: 'Koi wa Kirai' }, '.flac'), 'Music/Lossless/Sangatsu no Phantasia/(2020) - 四角運命/1-01 Koi wa Kirai.flac');
  assert.equal(Tw.namesFromMask('Music/%quality%/%albumartist%/(%year%) - %album%/%disc%-$num(%track%,2) %title%', { albumArtist: 'The Weeknd', album: 'Beauty Behind the Madness', year: '2015', track: '7', disc: '1', title: 'Often' }, '.mp3'), 'Music/Lossy/The Weeknd/(2015) - Beauty Behind the Madness/1-07 Often.mp3');
  assert.equal(Tw.namesFromMask('Music/%quality%/Discographies/%albumartist%/(%year%) %album%/$num(%track%,2) - %title%', { albumArtist: 'Sangatsu no Phantasia', album: '四角運命', year: '2020', track: '1', title: 'Koi wa Kirai' }, '.flac'), 'Music/Lossless/Discographies/Sangatsu no Phantasia/(2020) 四角運命/01 - Koi wa Kirai.flac');
  assert.equal(Tw.namesFromMask('Music/%quality%/Albums/%albumartist%/(%year%) %album%/$num(%track%,2) - %title%', { albumArtist: 'The Weeknd', album: 'Beauty Behind the Madness', year: '2015', track: '7', title: 'Often' }, '.mp3'), 'Music/Lossy/Albums/The Weeknd/(2015) Beauty Behind the Madness/07 - Often.mp3');
  assert.equal(Tw.namesFromMask('Music/%quality%/Various Artists/(%year%) %album%/$num(%track%,2) - %title%', { album: 'Live Album', year: '2020', track: '3', title: 'Song' }, '.mp3'), 'Music/Lossy/Various Artists/(2020) Live Album/03 - Song.mp3');
  assert.equal(Tw.namesFromMask('Music/%quality%/Record Labels/%label%/(%year%) %album%/$num(%track%,2) - %title%', { label: 'Ki/oon', album: 'Albums', year: '2017', track: '4', title: 'T' }, '.flac'), 'Music/Lossless/Record Labels/Ki-oon/(2017) Albums/04 - T.flac');
  assert.equal(Tw.namesFromMask('Music/Other/Live Recordings/%albumartist%/(%year%) %album%/$num(%track%,2) - %title%', { albumArtist: 'A', album: 'B', year: '2021', track: '9', title: 'C' }, '.mp3'), 'Music/Other/Live Recordings/A/(2021) B/09 - C.mp3');
  assert.equal(Tw.qualityOf('.FLAC'), 'Lossless');
  assert.equal(Tw.qualityOf('m4a'), 'Lossy');
  assert.equal(Tw.qualityOf('opus'), 'Lossy');
});

/* A folder that ignores capitals in names, as on Windows and macOS. */
function caseBlindDir(entries, failWrite) {
  const files = new Map(Object.entries(entries));
  const find = (n) => Array.from(files.keys()).find((k) => k.toLowerCase() === n.toLowerCase());
  const dir = {
    files,
    async *values() { for (const n of files.keys()) yield { name: n, kind: 'file' }; },
    async getDirectoryHandle() { throw new Error('NotFoundError'); },
    async getFileHandle(name, opts) {
      let key = find(name);
      if (key === undefined) {
        if (!(opts && opts.create)) throw new Error('NotFoundError');
        files.set(name, ''); key = name;
      }
      return {
        async getFile() { const data = files.get(key); return { arrayBuffer: async () => data }; },
        async createWritable() { return { async write(x) { if (failWrite) throw new Error('disk full'); files.set(key, x); }, async close() {} }; },
      };
    },
    async removeEntry(name) { const key = find(name); if (key === undefined) throw new Error('NotFoundError'); files.delete(key); },
  };
  return dir;
}

test('moveFileInDir renames a file when only the capitals change, and leaves no half copy when a copy fails', async () => {
  const dir = caseBlindDir({ 'song.mp3': 'data' });
  await Tw.moveFileInDir(dir, 'song.mp3', 'Song.mp3');
  assert.deepEqual(Array.from(dir.files), [['Song.mp3', 'data']]);
  const full = caseBlindDir({ 'a.mp3': 'data' }, true);
  await assert.rejects(Tw.moveFileInDir(full, 'a.mp3', 'b.mp3'), /disk full/);
  assert.deepEqual(Array.from(full.files), [['a.mp3', 'data']]);
});

test('namesFromMask gives no name when the tags leave the file name empty', () => {
  assert.equal(Tw.namesFromMask('%quality%/%genre%/%title%', { genre: 'Synthpop' }, '.aiff'), '');
  assert.equal(Tw.namesFromMask('%title%', {}, '.mp3'), '');
  assert.equal(Tw.namesFromMask('%albumartist%/%title%', { artist: 'Erasure', title: 'Song' }, '.mp3'), 'Erasure/Song.mp3');
});

test('cleanLayouts keeps saved layouts clean and namesFromMask makes file names safe (Build 103)', () => {
  const list = Tw.cleanLayouts([
    { name: '  My   Tree ', mask: ' Music/%quality%/%albumartist%/%album%/$num(%track%,2) - %title% ' },
    { name: 'my tree', mask: 'other' },
    { name: '', mask: 'x' },
    { name: 'No mask', mask: '  ' },
    null,
  ]);
  assert.deepEqual(list, [{ name: 'My Tree', mask: 'Music/%quality%/%albumartist%/%album%/$num(%track%,2) - %title%' }]);
  assert.deepEqual(Tw.cleanLayouts(null), []);
  const many = [];
  for (let i = 0; i < 50; i++) many.push({ name: 'L' + i, mask: '%title%' });
  assert.equal(Tw.cleanLayouts(many).length, 40);
  assert.equal(Tw.namesFromMask('Music/%albumartist%/%album%/$num(%track%,2) - %title%', { albumArtist: 'A:B*C?"D<E>F|G', album: 'Alb/um', track: '1', title: 'Hi: there?' }, '.mp3'), 'Music/A-B-C - D-E-F-G/Alb-um/01 - Hi- there.mp3');
  assert.equal(Tw.namesFromMask('Music/%albumartist%/%album%/$num(%track%,2) - %title%', { albumArtist: 'A_B (C) & D', album: 'X, Y!', track: '1', title: 'Song - Mix' }, '.flac'), 'Music/A_B (C) & D/X, Y!/01 - Song - Mix.flac');
});

test('audioBytesForHash leaves out ID3v2 and FLAC metadata, so copies with other tags hash the same', () => {
  const audio = Buffer.from([0xff, 0xfb, 0x90, 0x00, 1, 2, 3, 4]);
  const a = Buffer.concat([id3v2Tag(3, [['TIT2', Buffer.concat([Buffer.from([3]), Buffer.from('One')])]]), audio]);
  const b = Buffer.concat([id3v2Tag(3, [['TIT2', Buffer.concat([Buffer.from([3]), Buffer.from('Two')])], ['TPE1', Buffer.concat([Buffer.from([3]), Buffer.from('Other')])]]), audio]);
  assert.deepEqual(Buffer.from(Tw.audioBytesForHash(a)), audio);
  assert.deepEqual(Buffer.from(Tw.audioBytesForHash(b)), audio);
  const f1 = flacFile([{ type: 0, data: Buffer.alloc(34, 1) }, vorbisBlock('v', ['TITLE=One'])], Buffer.from('FLAC-AUDIO'));
  const f2 = flacFile([{ type: 0, data: Buffer.alloc(34, 2) }, vorbisBlock('v', ['TITLE=Two', 'ARTIST=X'])], Buffer.from('FLAC-AUDIO'));
  assert.deepEqual(Buffer.from(Tw.audioBytesForHash(f1)), Buffer.from('FLAC-AUDIO'));
  assert.deepEqual(Buffer.from(Tw.audioBytesForHash(f2)), Buffer.from('FLAC-AUDIO'));
});

test('namesFromMask drops empty brackets from an empty token such as a missing year or disc', () => {
  assert.equal(Tw.namesFromMask('%quality%/%albumartist%/(%year%) - %album%/%disc%-$num(%track%,2) %title%', { albumArtist: 'A', album: 'B', track: '4', title: 'G' }, '.flac'), 'Lossless/A/B/04 G.flac');
  assert.equal(Tw.namesFromMask('%disc%-$num(%track%,2) %title%', { disc: '', track: '4', title: 'G' }, '.flac'), '04 G.flac');
  assert.equal(Tw.namesFromMask('%albumartist%/(%year%) - %album%', { albumArtist: 'A', album: 'B' }, ''), 'A/B');
  assert.equal(Tw.namesFromMask('%albumartist%/(%year%) - %album%', { albumArtist: 'A', album: 'B', year: '2020' }, ''), 'A/(2020) - B');
});

/* ---------- Build 85: MusicBrainz IDs, sort names, new formats and mask functions ---------- */
const MB_TAGS = {
  title: 'Koi wa Kirai', artist: 'Sangatsu no Phantasia', albumArtist: 'Sangatsu no Phantasia', album: 'Albums', track: '3', disc: '1', year: '2020',
  genre: 'Pop', label: 'SACRA MUSIC', catno: 'VVXV-00001', comment: 'Hi', composer: 'C', bpm: '96', copyright: '2020 Label',
  musicbrainzTrackId: '11111111-1111-1111-1111-111111111111', musicbrainzReleaseId: '22222222-2222-2222-2222-222222222222',
  musicbrainzReleaseTrackId: '33333333-3333-3333-3333-333333333333', musicbrainzReleaseGroupId: '44444444-4444-4444-4444-444444444444',
  musicbrainzArtistId: '55555555-5555-5555-5555-555555555555', musicbrainzAlbumArtistId: '66666666-6666-6666-6666-666666666666',
  titleSort: 'Koi wa Kirai', artistSort: 'Sangatsu no Phantasia', albumArtistSort: 'Sangatsu no Phantasia', albumSort: 'Albums',
};
function u32le(n) { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0, 0); return b; }
function u32be(n) { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0, 0); return b; }
function freeAtom(name, value, mean) {
  return atom('----', Buffer.concat([
    atom('mean', Buffer.concat([Buffer.alloc(4), Buffer.from(mean || 'com.apple.iTunes', 'latin1')])),
    atom('name', Buffer.concat([Buffer.alloc(4), Buffer.from(name, 'latin1')])),
    dataAtom(1, Buffer.from(value, 'utf8')),
  ]));
}
function wavFile() {
  const fmt = Buffer.concat([Buffer.from('fmt '), u32le(16), Buffer.from([1, 0, 1, 0, 0x44, 0xac, 0, 0, 0x10, 0xb1, 2, 0, 2, 0, 16, 0])]);
  const data = Buffer.concat([Buffer.from('data'), u32le(5), Buffer.from('HELLO'), Buffer.from([0])]);
  const body = Buffer.concat([Buffer.from('WAVE'), fmt, data]);
  return Buffer.concat([Buffer.from('RIFF'), u32le(body.length), body]);
}
function aiffFile() {
  const comm = Buffer.concat([Buffer.from('COMM'), u32be(18), Buffer.alloc(18, 0)]);
  const ssnd = Buffer.concat([Buffer.from('SSND'), u32be(4), Buffer.from('AUDI')]);
  const body = Buffer.concat([Buffer.from('AIFF'), comm, ssnd]);
  return Buffer.concat([Buffer.from('FORM'), u32be(body.length), body]);
}
const ASF_G = {
  header: [0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11, 0xa6, 0xd9, 0x00, 0xaa, 0x00, 0x62, 0xce, 0x6c],
  fileprop: [0xa1, 0xdc, 0xab, 0x8c, 0x47, 0xa9, 0xcf, 0x11, 0x8e, 0xe4, 0x00, 0xc0, 0x0c, 0x20, 0x53, 0x65],
  stream: [0x91, 0x07, 0xdc, 0xb7, 0xb7, 0xa9, 0xcf, 0x11, 0x8e, 0xe6, 0x00, 0xc0, 0x0c, 0x20, 0x53, 0x65],
  content: [0x33, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11, 0xa6, 0xd9, 0x00, 0xaa, 0x00, 0x62, 0xce, 0x6c],
  ext: [0x40, 0xa4, 0xd0, 0xd2, 0x07, 0xe3, 0xd2, 0x11, 0x97, 0xf0, 0x00, 0xa0, 0xc9, 0x5e, 0xa8, 0x50],
  data: [0x36, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11, 0xa6, 0xd9, 0x00, 0xaa, 0x00, 0x62, 0xce, 0x6c],
};
function asfObjT(guid, payload) {
  const h = Buffer.alloc(24); Buffer.from(guid).copy(h, 0); h.writeUInt32LE(24 + payload.length, 16); return Buffer.concat([h, payload]);
}
function asfW(s) { return Buffer.concat([Buffer.from(s, 'utf16le'), Buffer.from([0, 0])]); }
function asfDescT(name, type, value) {
  const nm = asfW(name);
  let v;
  if (type === 0) v = asfW(value);
  else if (type === 3) v = u32le(value);
  else { const b = Buffer.alloc(2); b.writeUInt16LE(value, 0); v = b; }
  const h = Buffer.alloc(2); h.writeUInt16LE(nm.length, 0);
  const t = Buffer.alloc(4); t.writeUInt16LE(type, 0); t.writeUInt16LE(v.length, 2);
  return Buffer.concat([h, nm, t, v]);
}
function asfFile() {
  const fp = asfObjT(ASF_G.fileprop, Buffer.alloc(80, 0));
  const stream = asfObjT(ASF_G.stream, Buffer.from('STREAM-PROP', 'latin1'));
  const len = (s) => { const b = Buffer.alloc(2); b.writeUInt16LE(s ? 2 * s.length + 2 : 0, 0); return b; };
  const content = asfObjT(ASF_G.content, Buffer.concat([len('Old Title'), len('Old Artist'), len(''), len(''), len(''), asfW('Old Title'), asfW('Old Artist')]));
  const descs = [asfDescT('WM/AlbumTitle', 0, 'Old Album'), asfDescT('Custom/Thing', 0, 'Keep me')];
  const count = Buffer.alloc(2); count.writeUInt16LE(descs.length, 0);
  const ext = asfObjT(ASF_G.ext, Buffer.concat([count].concat(descs)));
  const dataObj = asfObjT(ASF_G.data, Buffer.from('ASF-DATA', 'latin1'));
  const kids = [fp, stream, content, ext];
  const hdrSize = 30 + kids.reduce((n, k) => n + k.length, 0);
  const total = hdrSize + dataObj.length;
  fp.writeUInt32LE(total, 40);
  const hdr = Buffer.alloc(30); Buffer.from(ASF_G.header).copy(hdr, 0); hdr.writeUInt32LE(hdrSize, 16); hdr.writeUInt32LE(kids.length, 24); hdr[28] = 1; hdr[29] = 2;
  return Buffer.concat([hdr].concat(kids, [dataObj]));
}
function countBytes(buf, needle) { let n = 0, p = 0; while ((p = buf.indexOf(needle, p)) >= 0) { n++; p += 1; } return n; }

test('editTags writes MusicBrainz IDs (TXXX) and sort frames into MP3 and keeps other TXXX frames', () => {
  const custom = Buffer.concat([Buffer.from([0]), Buffer.from('CUSTOM'), Buffer.from([0]), Buffer.from('keep me')]);
  const oldMb = Buffer.concat([Buffer.from([0]), Buffer.from('MusicBrainz Track Id'), Buffer.from([0]), Buffer.from('old-id')]);
  const old = Buffer.concat([id3v2Tag(3, [['TIT2', Buffer.concat([Buffer.from([3]), Buffer.from('Old')])], ['TSOT', Buffer.concat([Buffer.from([3]), Buffer.from('Old Sort')])], ['TXXX', custom], ['TXXX', oldMb]]), Buffer.from([0xff, 0xfb, 0x90, 0x00, 1, 2, 3, 4])]);
  const res = Tw.editTags(old, MB_TAGS);
  assert.equal(res.ok, true);
  const out = Buffer.from(res.bytes);
  assert.deepEqual(Albums.parseTags(out), {
    title: 'Koi wa Kirai', artist: 'Sangatsu no Phantasia', albumArtist: 'Sangatsu no Phantasia', album: 'Albums', year: '2020', track: '03', disc: '1/1', genre: 'Pop',
    label: 'SACRA MUSIC', copyright: 'Label', comment: 'Hi', composer: 'C', bpm: '96',
    musicbrainzTrackId: MB_TAGS.musicbrainzTrackId, musicbrainzReleaseId: MB_TAGS.musicbrainzReleaseId, musicbrainzReleaseTrackId: MB_TAGS.musicbrainzReleaseTrackId,
    musicbrainzReleaseGroupId: MB_TAGS.musicbrainzReleaseGroupId, musicbrainzArtistId: MB_TAGS.musicbrainzArtistId, musicbrainzAlbumArtistId: MB_TAGS.musicbrainzAlbumArtistId,
    titleSort: 'Koi wa Kirai', artistSort: 'Sangatsu no Phantasia', albumArtistSort: 'Sangatsu no Phantasia', albumSort: 'Albums',
  });
  assert.equal(countBytes(out, Buffer.from('MusicBrainz Track Id')), 1, 'old MusicBrainz TXXX frame is replaced, not doubled');
  assert.ok(out.includes(Buffer.from('CUSTOM')), 'other TXXX frame kept');
  assert.equal(out.includes(Buffer.from('old-id')), false);
  /* A write without the MB IDs removes the managed TXXX and sort frames. */
  const plain = Tw.editTags(out, { title: 'Only Title' });
  assert.equal(Albums.parseTags(plain.bytes).musicbrainzTrackId, undefined);
  assert.equal(Albums.parseTags(plain.bytes).titleSort, undefined);
  assert.ok(Buffer.from(plain.bytes).includes(Buffer.from('CUSTOM')));
});

test('editTags writes MusicBrainz IDs and sort names into FLAC and Ogg Vorbis comments', () => {
  const flac = flacFile([{ type: 0, data: Buffer.alloc(34, 1) }]);
  const res = Tw.editTags(flac, MB_TAGS);
  assert.equal(res.ok, true);
  const out = Buffer.from(res.bytes);
  const t = Albums.parseTags(out);
  assert.equal(t.musicbrainzTrackId, MB_TAGS.musicbrainzTrackId);
  assert.equal(t.musicbrainzReleaseGroupId, MB_TAGS.musicbrainzReleaseGroupId);
  assert.equal(t.musicbrainzAlbumArtistId, MB_TAGS.musicbrainzAlbumArtistId);
  assert.equal(t.artistSort, 'Sangatsu no Phantasia');
  assert.equal(t.albumSort, 'Albums');
  assert.ok(out.includes(Buffer.from('MUSICBRAINZ_TRACKID=' + MB_TAGS.musicbrainzTrackId)));
  assert.ok(out.includes(Buffer.from('TITLESORT=')));
  const o = Tw.editTags(vorbisOgg(), MB_TAGS);
  assert.equal(o.ok, true);
  const text = refPackets(refPages(Buffer.from(o.bytes)).pages)[1].toString('utf8');
  assert.ok(text.includes('MUSICBRAINZ_TRACKID=' + MB_TAGS.musicbrainzTrackId));
  assert.ok(text.includes('ALBUMARTISTSORT=Sangatsu no Phantasia'));
  assert.equal(Albums.parseTags(o.bytes).musicbrainzReleaseTrackId, MB_TAGS.musicbrainzReleaseTrackId);
});

test('editTags writes label, catalog number, MusicBrainz IDs and sort atoms into MP4 as freeform and sort atoms', () => {
  const unknown = freeAtom('CUSTOM', 'keep me');
  const old = Buffer.concat([ftyp(), atom('moov', atom('udta', metaOf(ilstOf([textEntry('\u00A9nam', 'Old'), freeAtom('MusicBrainz Track Id', 'old-id'), freeAtom('LABEL', 'Old Label'), unknown]))))]);
  const res = Tw.editTags(old, MB_TAGS);
  assert.equal(res.ok, true);
  const out = Buffer.from(res.bytes);
  const t = Albums.parseTags(out);
  assert.equal(t.title, 'Koi wa Kirai');
  assert.equal(t.label, 'SACRA MUSIC');
  assert.equal(t.catno, 'VVXV-00001');
  assert.equal(t.musicbrainzTrackId, MB_TAGS.musicbrainzTrackId);
  assert.equal(t.musicbrainzReleaseId, MB_TAGS.musicbrainzReleaseId);
  assert.equal(t.musicbrainzAlbumArtistId, MB_TAGS.musicbrainzAlbumArtistId);
  assert.equal(t.artistSort, 'Sangatsu no Phantasia');
  assert.equal(t.albumSort, 'Albums');
  assert.equal(countBytes(out, Buffer.from('MusicBrainz Track Id')), 1, 'old freeform MB atom replaced');
  assert.equal(countBytes(out, Buffer.from('LABEL')), 1, 'old freeform LABEL replaced');
  assert.ok(out.includes(Buffer.from('keep me')), 'unknown freeform atom kept');
  assert.ok(out.includes(Buffer.from('sonm')) && out.includes(Buffer.from('soaa')));
  const noLabel = Tw.editTags(out, { title: 'Koi wa Kirai' });
  assert.equal(Albums.parseTags(noLabel.bytes).label, undefined);
  assert.equal(Albums.parseTags(noLabel.bytes).musicbrainzTrackId, undefined);
  assert.ok(Buffer.from(noLabel.bytes).includes(Buffer.from('keep me')));
});

test('editTags, readCover and setCover work for WAV with an id3 chunk', () => {
  const wav = wavFile();
  assert.equal(Tw.formatOf(wav), 'wav');
  const res = Tw.editTags(wav, MB_TAGS);
  assert.equal(res.ok, true);
  assert.equal(res.format, 'WAV (ID3v2)');
  const out = Buffer.from(res.bytes);
  assert.equal(out.subarray(0, 4).toString('latin1'), 'RIFF');
  assert.equal(out.readUInt32LE(4), out.length - 8, 'RIFF size covers the whole file');
  assert.equal(out.subarray(8, 12).toString('latin1'), 'WAVE');
  assert.ok(out.includes(Buffer.from('HELLO')), 'audio data kept');
  assert.ok(out.includes(Buffer.from('id3 ')));
  const t = Albums.parseTags(out);
  assert.equal(t.title, 'Koi wa Kirai');
  assert.equal(t.musicbrainzTrackId, MB_TAGS.musicbrainzTrackId);
  assert.equal(t.titleSort, 'Koi wa Kirai');
  /* Second write replaces the chunk and does not double it. */
  const res2 = Tw.editTags(out, { title: 'New Title', artist: 'New Artist' });
  const out2 = Buffer.from(res2.bytes);
  assert.equal(countBytes(out2, Buffer.from('id3 ')), 1, 'one id3 chunk');
  assert.equal(out2.readUInt32LE(4), out2.length - 8);
  assert.equal(Albums.parseTags(out2).title, 'New Title');
  assert.equal(Albums.parseTags(out2).musicbrainzTrackId, undefined);
  /* Cover set, read and remove. */
  const withCover = Tw.setCover(out2, COVER_PNG);
  assert.equal(withCover.ok, true);
  const rc = Tw.readCover(withCover.bytes);
  assert.equal(rc.ok, true);
  assert.equal(rc.format, 'WAV (ID3v2)');
  assert.ok(Buffer.from(rc.cover.bytes).equals(PNG));
  assert.equal(Albums.parseTags(withCover.bytes).title, 'New Title');
  const noCover = Tw.setCover(withCover.bytes, null);
  assert.equal(Tw.readCover(noCover.bytes).cover, null);
  assert.equal(Albums.parseTags(noCover.bytes).title, 'New Title');
  /* Cover on a WAV that has no tag yet. */
  const fresh = Tw.setCover(wav, COVER_JPG);
  assert.ok(Buffer.from(Tw.readCover(fresh.bytes).cover.bytes).equals(JPG));
  assert.equal(Buffer.from(fresh.bytes).readUInt32LE(4), fresh.bytes.length - 8);
});

test('editTags, readCover and setCover work for AIFF with an ID3 chunk', () => {
  const aiff = aiffFile();
  assert.equal(Tw.formatOf(aiff), 'aiff');
  const res = Tw.editTags(aiff, { title: 'Aiff Title', artist: 'Aiff Artist', musicbrainzTrackId: MB_TAGS.musicbrainzTrackId, albumSort: 'Albums' });
  assert.equal(res.ok, true);
  assert.equal(res.format, 'AIFF (ID3v2)');
  const out = Buffer.from(res.bytes);
  assert.equal(out.subarray(0, 4).toString('latin1'), 'FORM');
  assert.equal(out.readUInt32BE(4), out.length - 8, 'FORM size covers the whole file');
  assert.equal(out.subarray(8, 12).toString('latin1'), 'AIFF');
  assert.ok(out.includes(Buffer.from('AUDI')) && out.includes(Buffer.from('COMM')), 'audio and COMM chunks kept');
  assert.ok(out.includes(Buffer.from('ID3 ')));
  const t = Albums.parseTags(out);
  assert.equal(t.title, 'Aiff Title');
  assert.equal(t.musicbrainzTrackId, MB_TAGS.musicbrainzTrackId);
  const withCover = Tw.setCover(out, COVER_JPG);
  assert.ok(Buffer.from(Tw.readCover(withCover.bytes).cover.bytes).equals(JPG));
  assert.equal(Albums.parseTags(withCover.bytes).title, 'Aiff Title');
  const noCover = Tw.setCover(withCover.bytes, null);
  assert.equal(Tw.readCover(noCover.bytes).cover, null);
  assert.equal(Buffer.from(noCover.bytes).readUInt32BE(4), noCover.bytes.length - 8);
  const res2 = Tw.editTags(out, { title: 'Other' });
  assert.equal(countBytes(Buffer.from(res2.bytes), Buffer.from('ID3 ')), 1);
});

test('editTags, readCover and setCover work for WMA (ASF) and keep unknown objects and descriptors', () => {
  const asf = asfFile();
  assert.equal(Tw.formatOf(asf), 'asf');
  assert.equal(Albums.parseTags(asf).title, 'Old Title');
  assert.equal(Albums.parseTags(asf).artist, 'Old Artist');
  assert.equal(Albums.parseTags(asf).album, 'Old Album');
  const res = Tw.editTags(asf, MB_TAGS);
  assert.equal(res.ok, true);
  assert.equal(res.format, 'WMA (ASF tags)');
  const out = Buffer.from(res.bytes);
  assert.ok(out.includes(Buffer.from('STREAM-PROP')), 'stream properties object kept');
  assert.ok(out.includes(Buffer.from('ASF-DATA')), 'data object kept');
  assert.ok(out.includes(Buffer.from('Keep me', 'utf16le')), 'unknown descriptor kept');
  const t = Albums.parseTags(out);
  assert.equal(t.title, 'Koi wa Kirai');
  assert.equal(t.artist, 'Sangatsu no Phantasia');
  assert.equal(t.albumArtist, 'Sangatsu no Phantasia');
  assert.equal(t.album, 'Albums');
  assert.equal(t.year, '2020');
  assert.equal(t.track, '03');
  assert.equal(t.disc, '1/1');
  assert.equal(t.genre, 'Pop');
  assert.equal(t.label, 'SACRA MUSIC');
  assert.equal(t.catno, 'VVXV-00001');
  assert.equal(t.comment, 'Hi');
  assert.equal(t.composer, 'C');
  assert.equal(t.bpm, '96');
  assert.equal(t.copyright, 'Label');
  assert.equal(t.musicbrainzTrackId, MB_TAGS.musicbrainzTrackId);
  assert.equal(t.musicbrainzReleaseId, MB_TAGS.musicbrainzReleaseId);
  assert.equal(t.musicbrainzReleaseTrackId, MB_TAGS.musicbrainzReleaseTrackId);
  assert.equal(t.musicbrainzReleaseGroupId, MB_TAGS.musicbrainzReleaseGroupId);
  assert.equal(t.musicbrainzArtistId, MB_TAGS.musicbrainzArtistId);
  assert.equal(t.musicbrainzAlbumArtistId, MB_TAGS.musicbrainzAlbumArtistId);
  assert.equal(t.artistSort, 'Sangatsu no Phantasia');
  assert.equal(t.albumArtistSort, 'Sangatsu no Phantasia');
  assert.equal(t.titleSort, 'Koi wa Kirai');
  assert.equal(t.albumSort, 'Albums');
  /* File Properties file size and header size match the new file. */
  assert.equal(out.readUInt32LE(30 + 40), out.length, 'file size in File Properties = file length');
  const hdrSize = out.readUInt32LE(16);
  assert.equal(out.length - hdrSize, Buffer.from('ASF-DATA').length + 24, 'data object sits after the header');
  /* A second write replaces the values without doubling descriptors. */
  const res2 = Tw.editTags(out, { title: 'Only', artist: 'One' });
  const out2 = Buffer.from(res2.bytes);
  assert.equal(Albums.parseTags(out2).title, 'Only');
  assert.equal(Albums.parseTags(out2).album, undefined);
  assert.equal(Albums.parseTags(out2).musicbrainzTrackId, undefined);
  assert.equal(countBytes(out2, Buffer.from('WM/AlbumTitle', 'utf16le')), 0);
  assert.ok(out2.includes(Buffer.from('Keep me', 'utf16le')));
  assert.equal(out2.readUInt32LE(30 + 40), out2.length);
  /* Cover set, read and remove. */
  const withCover = Tw.setCover(out2, COVER_PNG);
  assert.equal(withCover.ok, true);
  const rc = Tw.readCover(withCover.bytes);
  assert.equal(rc.ok, true);
  assert.equal(rc.format, 'WMA (ASF tags)');
  assert.ok(Buffer.from(rc.cover.bytes).equals(PNG));
  assert.equal(Albums.parseTags(withCover.bytes).title, 'Only');
  const noCover = Tw.setCover(withCover.bytes, null);
  assert.equal(Tw.readCover(noCover.bytes).cover, null);
  assert.equal(Albums.parseTags(noCover.bytes).title, 'Only');
  assert.equal(countBytes(Buffer.from(noCover.bytes), Buffer.from('WM/Picture', 'utf16le')), 0);
  assert.equal(Tw.setCover(asf, null).ok, true);
  assert.equal(Tw.readCover(asf).cover, null);
});

test('namesFromMask runs $if2, $if, $ifnot, $ifgt and $ifeq functions with nested tokens', () => {
  const t = { artist: 'Sangatsu no Phantasia', albumArtist: 'Sangatsu no Phantasia', album: 'Albums', year: '2020', genre: 'Pop', disc: '2', track: '3', title: 'Koi wa Kirai', format: 'flac' };
  assert.equal(Tw.namesFromMask('%albumartist%/(%year%) - %album%/$ifgt(%disc%,1,Disc %disc%/,)$num(%track%,2) - %title%', t, '.flac'), 'Sangatsu no Phantasia/(2020) - Albums/Disc 2/03 - Koi wa Kirai.flac');
  assert.equal(Tw.namesFromMask('%albumartist%/(%year%) - %album%/$ifgt(%disc%,1,Disc %disc%/,)$num(%track%,2) - %title%', Object.assign({}, t, { disc: '1' }), '.flac'), 'Sangatsu no Phantasia/(2020) - Albums/03 - Koi wa Kirai.flac');
  assert.equal(Tw.namesFromMask('%albumartist%/(%year%) - %album%/$ifgt(%disc%,1,Disc %disc%/,)$num(%track%,2) - %title%', Object.assign({}, t, { disc: '' }), '.flac'), 'Sangatsu no Phantasia/(2020) - Albums/03 - Koi wa Kirai.flac');
  assert.equal(Tw.namesFromMask('$if2(%year%,%date%,Unknown Year)/%title%', t, '.mp3'), '2020/Koi wa Kirai.mp3');
  assert.equal(Tw.namesFromMask('$if2(%year%,%date%,Unknown Year)/%title%', { title: 'T' }, '.mp3'), 'Unknown Year/T.mp3');
  assert.equal(Tw.namesFromMask('$if2(%missing%,,$if(%genre%,%genre%/%album%,No Genre))/%title%', t, '.mp3'), 'Pop/Albums/Koi wa Kirai.mp3');
  assert.equal(Tw.namesFromMask('$if(%genre%,%genre%/,_none_/)$ifnot(%album%,No Album,%album%)/%title%', t, '.mp3'), 'Pop/Albums/Koi wa Kirai.mp3');
  assert.equal(Tw.namesFromMask('$if(%genre%,%genre%/,none/)$ifnot(%album%,No Album,%album%)/%title%', { title: 'T' }, '.mp3'), 'none/No Album/T.mp3');
  assert.equal(Tw.namesFromMask('$ifeq(%genre%,Pop,pop-folder,other-folder)/%title%', t, '.mp3'), 'pop-folder/Koi wa Kirai.mp3');
  assert.equal(Tw.namesFromMask('$ifeq(%genre%,Rock,pop-folder,other-folder)/%title%', t, '.mp3'), 'other-folder/Koi wa Kirai.mp3');
  /* A literal $ that is not a function stays. */
  assert.equal(Tw.namesFromMask('%title% $5', { title: 'Cost' }, '.mp3'), 'Cost $5.mp3');
  assert.equal(Tw.namesFromMask('$ifgt(%disc%,1,Disc %disc%/,)', t, ''), 'Disc 2');
});

/* ---------- Build 94: track 01..99 / 001..999, disc number/total, own BPM analyzer ---------- */
test('track and disc values: 2-digit track, 3-digit track, and disc number/total', () => {
  assert.equal(Tw.formatTrack('1'), '01');
  assert.equal(Tw.formatTrack('9'), '09');
  assert.equal(Tw.formatTrack('10'), '10');
  assert.equal(Tw.formatTrack('99'), '99');
  assert.equal(Tw.formatTrack('3/12'), '03/12');
  assert.equal(Tw.formatTrack('100'), '100');
  assert.equal(Tw.formatTrack('7'), '07');
  assert.equal(Tw.formatTrack('3/120'), '003/120');
  assert.equal(Tw.formatTrack('so what'), '');
  assert.equal(Tw.formatDisc('1'), '1/1');
  assert.equal(Tw.formatDisc('2'), '2/2');
  assert.equal(Tw.formatDisc('1/2'), '1/2');
  assert.equal(Tw.formatDisc('2/2'), '2/2');
  assert.equal(Tw.formatDisc('1 / 3'), '1/3');
  assert.equal(Tw.formatDisc('4'), '4/4');
  assert.equal(Tw.formatDisc('x'), '');
  /* Masks keep the plain number, so the Music folder presets still give 01 - Title and Disc 2 only for disc 2 and up. */
  const tags = { albumArtist: 'A', album: 'B', track: '03/12', disc: '2/2', title: 'G', year: '2020' };
  assert.equal(Tw.namesFromMask('%albumartist%/(%year%) - %album%/%disc%-$num(%track%,2) %title%', tags, '.flac'), 'A/(2020) - B/2-03 G.flac');
  assert.equal(Tw.namesFromMask('%albumartist%/(%year%) - %album%/$ifgt(%disc%,1,Disc %disc%/,)$num(%track%,2) - %title%', tags, '.flac'), 'A/(2020) - B/Disc 2/03 - G.flac');
  assert.equal(Tw.namesFromMask('%albumartist%/(%year%) - %album%/$ifgt(%disc%,1,Disc %disc%/,)$num(%track%,2) - %title%', Object.assign({}, tags, { disc: '1/1' }), '.flac'), 'A/(2020) - B/03 - G.flac');
  assert.deepEqual(Tw.tagsFromMask('%track% - %disc% - %title%', '01 - 2 - Song.mp3'), { track: '01', disc: '2/2', title: 'Song' });
});

test('editTags writes track totals and disc totals in Vorbis comments and reads them back', () => {
  const streaminfo = { type: 0, data: Buffer.alloc(34, 1) };
  const old = flacFile([streaminfo, vorbisBlock('FileCraft', ['TITLE=Old'])], Buffer.from('AUDIO-FRAMES'));
  const res = Tw.editTags(old, { title: 'T', track: '3/12', disc: '1/2' });
  assert.equal(res.ok, true);
  const out = Buffer.from(res.bytes);
  const text = out.toString('utf8');
  assert.ok(text.includes('TRACKNUMBER=03'));
  assert.ok(text.includes('TRACKTOTAL=12'));
  assert.ok(text.includes('DISCNUMBER=1'));
  assert.ok(text.includes('DISCTOTAL=2'));
  const tags = Albums.parseTags(out);
  assert.equal(tags.track, '03/12');
  assert.equal(tags.disc, '1/2');
  /* The old totals are replaced, not kept beside the new ones. */
  const res2 = Tw.editTags(out, { title: 'T', track: '4/9', disc: '2/2' });
  const out2 = Buffer.from(res2.bytes);
  assert.equal(out2.toString('utf8').includes('TRACKTOTAL=12'), false);
  assert.equal(out2.toString('utf8').includes('DISCTOTAL=1'), false);
  assert.equal(Albums.parseTags(out2).track, '04/9');
  assert.equal(Albums.parseTags(out2).disc, '2/2');
});
