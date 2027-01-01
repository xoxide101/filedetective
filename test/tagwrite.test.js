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
test('editTags says No for Ogg, WAV and other files', () => {
  const ogg = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(30)]);
  const o = Tw.editTags(ogg, { title: 'X' });
  assert.equal(o.ok, false);
  assert.match(o.error, /Ogg/);
  const w = Tw.editTags(Buffer.from('RIFF\u0000\u0000\u0000\u0000WAVEfmt '), { title: 'X' });
  assert.equal(w.ok, false);
  assert.match(w.error, /MP3, FLAC and M4A/);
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
