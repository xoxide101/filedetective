'use strict';
/* Real-file test (Build 96): files made by a real encoder (ffmpeg 61.1.100, libmp3lame, flac,
   libvorbis, aac, pcm_s16le), not made up bytes. See test/fixtures/real/README.md for the
   commands. The test reads the real tags, writes new tags through FileCraftTagWrite.editTags
   and reads the new tags back with FileCraftAlbums.parseTags. When ffprobe is found, it also
   checks the edited files with that separate reader. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const cp = require('node:child_process');
const A = require('../js/albums.js');
const Tw = require('../js/tagwrite.js');

const DIR = path.join(__dirname, 'fixtures', 'real');
const FILES = {
  'real-id3.mp3': { title: 'Real One', artist: 'Test Artist', album: 'Real Album', year: '2020', track: '01/2', genre: 'Test' },
  'real.flac': { title: 'Real FLAC', artist: 'Test Artist', album: 'Real Album', year: '2020', track: '02/2' },
  'real.ogg': { title: 'Real Ogg', artist: 'Test Artist', album: 'Real Album', year: '2020', track: '01/2' },
  'real.m4a': { title: 'Real M4A', artist: 'Test Artist', album: 'Real Album', year: '2020', track: '01/2' },
  'real.wav': { title: 'Real WAV', artist: 'Test Artist', album: 'Real Album', year: '2020', track: '01/2' },
  'real.opus': { title: 'Real Opus', artist: 'Test Artist', album: 'Real Album', year: '2020', track: '01/2' },
};
/* Track 7 of 12 is stored as 07/12 (Build 94 track format). */
const NEW = { title: 'New Title', artist: 'New Artist', album: 'New Album', albumArtist: 'New AA', track: '07/12', disc: '2/3', year: '2024', genre: 'Rock', bpm: '128', comment: 'note' };
const bytes = (f) => new Uint8Array(fs.readFileSync(path.join(DIR, f)));

test('real encoder files: parseTags reads the tags ffmpeg wrote', () => {
  for (const f of Object.keys(FILES)) {
    const got = A.parseTags(bytes(f));
    for (const k of Object.keys(FILES[f])) assert.equal(got[k], FILES[f][k], f + ' ' + k);
  }
});

test('real encoder files: editTags round trip keeps the audio and changes every field', () => {
  for (const f of Object.keys(FILES)) {
    const old = bytes(f);
    const res = Tw.editTags(old, NEW);
    assert.equal(res.ok, true, f + ' edit ok ' + (res.error || ''));
    assert.ok(res.format, f + ' reports the format');
    const got = A.parseTags(res.bytes);
    for (const k of Object.keys(NEW)) assert.equal(got[k], NEW[k], f + ' new ' + k);
    assert.ok(res.bytes.length > 0, f + ' has bytes');
    if (f === 'real-id3.mp3') {
      /* Build 97: ID3v2.3 carries the year in TYER, not in the ID3v2.4 frame TDRC. */
      const b = Buffer.from(res.bytes);
      assert.ok(b.includes(Buffer.from('TYER', 'ascii')), 'MP3 ID3v2.3 year frame is TYER');
      assert.equal(b.includes(Buffer.from('TDRC', 'ascii')), false, 'MP3 ID3v2.3 has no TDRC frame');
    }
    if (f === 'real.ogg' || f === 'real.opus') assert.equal(res.format, 'Ogg (Vorbis comments)', f + ' uses Ogg comment writing');
  }
});

test('real files keep the audio data after the tag write', () => {
  /* MP3: the audio frames after the ID3v2 tag are the same bytes. */
  const mp3 = bytes('real-id3.mp3');
  const id3End = (b) => {
    if (b[0] !== 0x49 || b[1] !== 0x44 || b[2] !== 0x33) return 0;
    const sz = ((b[6] & 0x7f) << 21) | ((b[7] & 0x7f) << 14) | ((b[8] & 0x7f) << 7) | (b[9] & 0x7f);
    return 10 + sz + (b[5] & 0x10 ? 10 : 0);
  };
  const mp3New = new Uint8Array(Tw.editTags(mp3, NEW).bytes);
  assert.deepEqual(Buffer.from(mp3New.subarray(id3End(mp3New))), Buffer.from(mp3.subarray(id3End(mp3))), 'MP3 audio frames unchanged');
  /* WAV: the data chunk is the same PCM bytes. */
  const chunk = (b, id) => {
    let p = 12, g = 0;
    while (p + 8 <= b.length && g++ < 300) {
      const sz = (b[p + 4] | (b[p + 5] << 8) | (b[p + 6] << 16) | (b[p + 7] << 24)) >>> 0;
      if (String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]) === id) return Buffer.from(b.subarray(p + 8, Math.min(b.length, p + 8 + sz)));
      p += 8 + sz + (sz & 1);
    }
    return null;
  };
  const wav = bytes('real.wav');
  const wavNew = new Uint8Array(Tw.editTags(wav, NEW).bytes);
  assert.ok(chunk(wav, 'data').length > 1000, 'real WAV has PCM data');
  assert.deepEqual(chunk(wavNew, 'data'), chunk(wav, 'data'), 'WAV data chunk unchanged');
  /* FLAC: the STREAMINFO audio payload after the metadata blocks is the same bytes. */
  const flacAudio = (b) => {
    let p = 4; const last = 0;
    while (p + 4 <= b.length) {
      const hdr = b[p];
      const len = (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3];
      p += 4 + len;
      if (hdr & 0x80) return { last, off: p };
    }
    return { last, off: p };
  };
  const fl = bytes('real.flac');
  const flNew = new Uint8Array(Tw.editTags(fl, NEW).bytes);
  assert.deepEqual(Buffer.from(flNew.subarray(flacAudio(flNew).off)), Buffer.from(fl.subarray(flacAudio(fl).off)), 'FLAC audio frames unchanged');
});

test('ffprobe (a separate reader) accepts the edited real files', (t) => {
  const cands = [process.env.FFPROBE, 'ffprobe', '/opt/freebuff/ffmpeg/bin/ffprobe'].filter(Boolean);
  let bin = '';
  for (const c of cands) {
    const r = cp.spawnSync(c, ['-version'], { encoding: 'utf8' });
    if (r && r.status === 0) { bin = c; break; }
  }
  if (!bin) { t.skip('ffprobe is not on this machine'); return; }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-real-'));
  try {
    for (const f of Object.keys(FILES)) {
      const out = path.join(tmp, f);
      fs.writeFileSync(out, Buffer.from(Tw.editTags(bytes(f), NEW).bytes));
      const r = cp.spawnSync(bin, ['-v', 'error', '-show_entries', 'format_tags:stream_tags', '-of', 'json', out], { encoding: 'utf8' });
      assert.equal(r.status, 0, f + ' ffprobe reads the file: ' + r.stderr);
      /* MP3, M4A and WAV tags sit on the format; FLAC and Ogg Vorbis comments sit on the stream. */
      const info = JSON.parse(r.stdout);
      const lower = {};
      const add = (tags) => { for (const k of Object.keys(tags || {})) lower[k.toLowerCase()] = tags[k]; };
      add(info.format && info.format.tags);
      for (const s of info.streams || []) add(s.tags);
      assert.equal(lower.title, NEW.title, f + ' title by ffprobe');
      assert.equal(lower.artist, NEW.artist, f + ' artist by ffprobe');
      assert.equal(lower.album, NEW.album, f + ' album by ffprobe');
      assert.equal(String(lower.date || lower.year || '').slice(0, 4), NEW.year, f + ' year by ffprobe');
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('readFileTags reads a real M4A with the tag block after 512 KB (moov at end)', async () => {
  const b = bytes('real-tail.m4a');
  assert.ok(b.length > 512 * 1024, 'fixture is larger than 512 KB');
  const fileLike = (str) => ({ size: str.length, slice: (a, c) => ({ arrayBuffer: async () => str.slice(a, c) }) });
  assert.deepEqual(A.parseTags(b.subarray(0, 512 * 1024)), {}, 'the first 512 KB holds no tags');
  const got = await A.readFileTags(fileLike(b));
  assert.equal(got.title, 'Real M4A Tail');
  assert.equal(got.artist, 'Test Artist');
  assert.equal(got.album, 'Real Album');
  assert.equal(got.year, '2020');
  assert.equal(got.track, '01/2');
  assert.equal(A.TAG_PREFIX, 512 * 1024);
  assert.equal(A.TAG_FULL_MAX, 256 * 1024 * 1024);
  assert.equal((await A.readFileTags(fileLike(bytes('real.flac')))).title, 'Real FLAC');
  const edited = A.parseTags(Tw.editTags(b, { title: 'New Title', track: '7/12' }).bytes);
  assert.equal(edited.title, 'New Title');
  assert.equal(edited.track, '07/12');
});
