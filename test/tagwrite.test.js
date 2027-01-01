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
  assert.deepEqual(tags, { title: 'Koi wa Kirai', artist: 'Sangatsu no Phantasia', album: '四角運命', year: '2020', track: '3', comment: 'A note', composer: 'Composer', bpm: '128' });
  /* The audio and the cover frame are still there. */
  assert.deepEqual(out.subarray(out.length - 12), old.subarray(old.length - 12));
  assert.ok(out.includes(Buffer.from('\u0000\u0001\u0002\u0003\u0004\u0005', 'latin1')), 'APIC frame kept');
  assert.ok(out.includes(Buffer.from('APIC', 'ascii')));
  /* The old title frame is gone. */
  assert.equal(out.includes(Buffer.from('Old Title', 'utf8')), false);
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
  const old = flacFile([streaminfo, vorbisBlock('puddletag test', ['TITLE=Old', 'ARTIST=Old Artist', 'MUSICBRAINZ_TRACKID=abc', 'REPLAYGAIN_TRACK_GAIN=-6.0 dB']), picture], Buffer.from('AUDIO-FRAMES'));
  const res = Tw.editTags(old, { title: 'New Title', artist: 'New Artist', albumArtist: 'VA', album: '四角運命', track: '3', disc: '1', year: '2020', genre: 'Pop', comment: 'Hi', composer: 'C', bpm: '96' });
  assert.equal(res.ok, true);
  assert.equal(res.format, 'FLAC (Vorbis comments)');
  const out = Buffer.from(res.bytes);
  assert.equal(out.subarray(0, 4).toString('latin1'), 'fLaC');
  assert.deepEqual(Albums.parseTags(out), { title: 'New Title', artist: 'New Artist', albumArtist: 'VA', album: '四角運命', year: '2020', track: '3', disc: '1', genre: 'Pop', comment: 'Hi', composer: 'C', bpm: '96' });
  /* Unmanaged comments, the vendor, the picture and the audio stay. */
  assert.ok(out.includes(Buffer.from('MUSICBRAINZ_TRACKID=abc')));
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
  assert.equal(tags.track, '7');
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
test('editTags says No for an Ogg file it cannot read, WAV and other files', () => {
  const ogg = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(30)]);
  const o = Tw.editTags(ogg, { title: 'X' });
  assert.equal(o.ok, false);
  assert.match(o.error, /Ogg/);
  const w = Tw.editTags(Buffer.from('RIFF\u0000\u0000\u0000\u0000WAVEfmt '), { title: 'X' });
  assert.equal(w.ok, false);
  assert.match(w.error, /MP3, FLAC, M4A\/MP4 and Ogg/);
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
    { artist: 'Sangatsu no Phantasia', album: 'Albums', track: '3', title: 'Koi wa Kirai' }
  );
  assert.deepEqual(
    Tw.tagsFromMask('%albumartist% - $num(%track%,2) - %title%', 'Various - 07 - Song.flac'),
    { albumArtist: 'Various', track: '7', title: 'Song' }
  );
  assert.deepEqual(
    Tw.tagsFromMask('%year% - %title%', '2020 - Some: Title.mp3'),
    { year: '2020', title: 'Some: Title' }
  );
  assert.equal(Tw.tagsFromMask('%artist% - %track% - %title%', 'no separators here.mp3'), null);
  assert.equal(Tw.tagsFromMask('', 'x.mp3'), null);
  /* The title token takes the rest, so a dash inside the title stays. */
  assert.deepEqual(Tw.tagsFromMask('%track% - %title%', '01 - Part 1 - Part 2.mp3'), { track: '1', title: 'Part 1 - Part 2' });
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
    tOggPage(0x11223344, 1, 0x00, 0, 0, [vorbisCommentPacket('test vendor', ['TITLE=Old', 'MUSICBRAINZ_TRACKID=abc']), setup]),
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
  assert.ok(text.includes('TITLE=New Title') && text.includes('ARTIST=Artist Name') && text.includes('ALBUM=四角運命') && text.includes('TRACKNUMBER=3'));
  assert.ok(text.includes('MUSICBRAINZ_TRACKID=abc'), 'unmanaged comment kept');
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
  assert.equal(tags.track, '3');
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
  assert.equal(tags.track, '3');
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

test('setCover says No for unknown files and readCover says No for WAV', () => {
  assert.equal(Tw.setCover(Buffer.from('RIFF\u0000\u0000\u0000\u0000WAVEfmt '), COVER_JPG).ok, false);
  assert.equal(Tw.readCover(Buffer.from('RIFF\u0000\u0000\u0000\u0000WAVEfmt ')).ok, false);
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
  assert.equal(Tw.qualityOf('.FLAC'), 'Lossless');
  assert.equal(Tw.qualityOf('m4a'), 'Lossy');
  assert.equal(Tw.qualityOf('opus'), 'Lossy');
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
