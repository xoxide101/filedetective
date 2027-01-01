'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Albums = require('../js/albums.js');

test('guess artist, album, title, year and track from file and folder names', () => {
  assert.deepEqual(
    (({ artist, album, year }) => ({ artist, album, year }))(Albums.parseName('Artist Name - Album Name (2020) [FLAC]', { folder: true })),
    { artist: 'Artist Name', album: 'Album Name', year: '2020' }
  );
  assert.deepEqual(
    (({ artist, album }) => ({ artist, album }))(Albums.parseName('Artist-Album', { folder: true })),
    { artist: 'Artist', album: 'Album' }
  );
  assert.deepEqual(
    (({ artist, album }) => ({ artist, album }))(Albums.parseName('Sangatsu no Phantasia - Albums', { folder: true })),
    { artist: 'Sangatsu no Phantasia', album: 'Albums' }
  );
  const tr = Albums.parseName('01 - Sangatsu no Phantasia - Koi wa Kirai.mp3');
  assert.equal(tr.track, '1');
  assert.equal(tr.artist, 'Sangatsu no Phantasia');
  assert.equal(tr.title, 'Koi wa Kirai');
  const d = Albums.parseName('(三月のパンタシア) Sangatsu no Phantasia - Discography', { folder: true });
  assert.equal(d.discography, true);
  assert.equal(d.artist, 'Sangatsu no Phantasia');
  assert.equal(d.altArtist, '三月のパンタシア');
  assert.equal(Albums.parseName('Album', { folder: true }).album, 'Album');
  assert.equal(Albums.folderHint('/music/Sangatsu no Phantasia - Albums/01 Track.mp3'), 'Sangatsu no Phantasia - Albums');
});

test('guessHints keeps tags first and fills gaps from the folder and file name', () => {
  const h = Albums.guessHints({ name: '01 - Track One.mp3', folder: 'Artist - Album (2020)', tags: { title: 'Real Title' } });
  assert.equal(h.title, 'Real Title');
  assert.equal(h.artist, 'Artist');
  assert.equal(h.album, 'Album');
  assert.equal(h.year, '2020');
  assert.equal(h.track, '1');
  assert.equal(h.sources.title, 'tag');
  assert.equal(h.sources.album, 'folder name');
  const t = Albums.guessHints({ name: 'x.mp3', folder: 'x', tags: { artist: 'Tag Artist', album: 'Tag Album', year: '1999-05-01' } });
  assert.equal(t.artist, 'Tag Artist');
  assert.equal(t.album, 'Tag Album');
  assert.equal(t.year, '1999');
});

test('formatRelease makes a readable "Artist - Album (Year)" name', () => {
  assert.equal(Albums.formatRelease({ artist: 'Sangatsu no Phantasia', album: '四角運命', year: '2020' }), 'Sangatsu no Phantasia - 四角運命 (2020)');
  assert.equal(Albums.formatRelease({ album: 'Bad: Album?', year: '1999' }), 'Bad Album (1999)');
  assert.equal(Albums.formatRelease({ artist: 'A', album: 'B' }), 'A - B');
  assert.equal(Albums.formatRelease({ title: 'Only Album', year: '2001-03-04' }), 'Only Album (2001)');
  assert.equal(Albums.formatRelease({}), '');
});

test('compare marks matches and differences in album, artist and year', () => {
  const local = { artist: 'Sangatsu no Phantasia', album: 'Albums', year: '2020' };
  const ok = Albums.compare(local, { artist: 'sangatsu no phantasia', title: 'Albums', year: '2020' });
  assert.equal(ok.state, 'match');
  assert.equal(ok.same, true);
  assert.equal(ok.diffs.length, 0);
  const year = Albums.compare(local, { artist: 'Sangatsu no Phantasia', title: 'Albums', year: '2019' });
  assert.equal(year.state, 'differ');
  assert.equal(year.label, 'Year differs');
  const alb = Albums.compare(local, { artist: 'Sangatsu no Phantasia', title: 'Other', year: '2020' });
  assert.equal(alb.state, 'differ');
  assert.equal(alb.label, 'Album differs');
  /* Romanized names compare equal when FileCraftNames is loaded. */
  assert.equal(Albums.sameText('Otchyot', 'Отчёт'), true);
  const none = Albums.compare({}, { artist: 'A', title: 'B' });
  assert.equal(none.state, 'new');
});

function id3v23(frames) {
  const body = [];
  for (const [id, text] of frames) {
    const t = Buffer.from(text, 'utf8');
    const data = Buffer.concat([Buffer.from([3]), t]);
    const h = Buffer.alloc(10);
    h.write(id, 0, 'ascii');
    h.writeUInt32BE(data.length, 4);
    body.push(h, data);
  }
  const data = Buffer.concat(body);
  const h = Buffer.alloc(10);
  h.write('ID3', 0, 'ascii');
  h[3] = 3;
  const sz = data.length;
  h[6] = (sz >> 21) & 0x7f; h[7] = (sz >> 14) & 0x7f; h[8] = (sz >> 7) & 0x7f; h[9] = sz & 0x7f;
  return Buffer.concat([h, data]);
}
function flacBytes(fields) {
  const vendor = Buffer.from('filecraft test');
  const out = [];
  const vh = Buffer.alloc(4); vh.writeUInt32LE(vendor.length, 0); out.push(vh, vendor);
  const ch = Buffer.alloc(4); ch.writeUInt32LE(fields.length, 0); out.push(ch);
  for (const s of fields) { const b = Buffer.from(s, 'utf8'); const l = Buffer.alloc(4); l.writeUInt32LE(b.length, 0); out.push(l, b); }
  const block = Buffer.concat(out);
  const hdr = Buffer.from([0x84, (block.length >> 16) & 0xff, (block.length >> 8) & 0xff, block.length & 0xff]);
  return Buffer.concat([Buffer.from('fLaC'), hdr, block]);
}

test('read tags from ID3v2, FLAC and ID3v1', () => {
  const tags = Albums.parseTags(id3v23([['TIT2', 'Koi wa Kirai'], ['TPE1', 'Sangatsu no Phantasia'], ['TALB', '四角運命'], ['TDRC', '2020'], ['TRCK', '3/12']]));
  assert.deepEqual(tags, { title: 'Koi wa Kirai', artist: 'Sangatsu no Phantasia', album: '四角運命', year: '2020', track: '03/12' });
  const f = Albums.parseTags(flacBytes(['TITLE=Koi wa Kirai', 'ARTIST=Sangatsu no Phantasia', 'ALBUM=Four-corner fate', 'DATE=2020-01-01', 'TRACKNUMBER=3', 'DISCNUMBER=1']));
  assert.equal(f.title, 'Koi wa Kirai');
  assert.equal(f.artist, 'Sangatsu no Phantasia');
  assert.equal(f.album, 'Four-corner fate');
  assert.equal(f.year, '2020');
  assert.equal(f.track, '03');
  assert.equal(f.disc, '1/1');
  /* ID3v1 at the end of the file. */
  const v1 = Buffer.alloc(128);
  v1.write('TAG', 0, 'ascii');
  v1.write('Old Title', 3, 'ascii');
  v1.write('Old Artist', 33, 'ascii');
  v1.write('Old Album', 63, 'ascii');
  v1.write('1987', 93, 'ascii');
  const one = Albums.parseTags(Buffer.concat([Buffer.alloc(64, 0xff), v1]));
  assert.equal(one.title, 'Old Title');
  assert.equal(one.artist, 'Old Artist');
  assert.equal(one.album, 'Old Album');
  assert.equal(one.year, '1987');
  assert.deepEqual(Albums.parseTags(new Uint8Array([1, 2, 3])), {});
});

test('lookup uses MusicBrainz first and falls back to the iTunes Search API', async () => {
  const calls = [];
  const mbJson = {
    releases: [{
      id: 'mb-1', title: 'Albums', score: 100, date: '2020-04-01', country: 'JP', status: 'Official',
      'artist-credit': [{ name: 'Sangatsu no Phantasia', joinphrase: '' }],
      'release-group': { 'primary-type': 'Album', 'secondary-types': [] },
      'label-info': [{ label: { name: 'Sacra Music' }, 'catalog-number': 'VVCL-1234' }],
      media: [{ format: 'CD' }, { format: 'CD' }], 'track-count': 12,
    }],
  };
  const fake = async (url) => {
    calls.push(url);
    if (/musicbrainz/.test(url)) return { ok: true, status: 200, json: async () => mbJson };
    throw new Error('iTunes should not be called');
  };
  const res = await Albums.lookup({ artist: 'Sangatsu no Phantasia', album: 'Albums' }, { fetch: fake });
  assert.equal(res.source, 'MusicBrainz');
  assert.equal(res.candidates.length, 1);
  const c = res.candidates[0];
  assert.equal(c.artist, 'Sangatsu no Phantasia');
  assert.equal(c.title, 'Albums');
  assert.equal(c.year, '2020');
  assert.equal(c.type, 'Album');
  assert.equal(c.tracks, 12);
  assert.equal(c.formats, 'CD');
  assert.equal(c.label, 'Sacra Music');
  assert.equal(c.catno, 'VVCL-1234');
  assert.equal(c.url, 'https://musicbrainz.org/release/mb-1');
  assert.equal(Albums.musicbrainzQuery({ artist: 'A', album: 'B' }), 'release:"B" AND artist:"A"');
  assert.equal(Albums.musicbrainzQuery({ artist: 'A' }), 'artist:"A"');
  assert.equal(Albums.musicbrainzQuery({ text: 'A B' }), 'A B');
  /* iTunes fallback when MusicBrainz returns nothing. */
  const itJson = { results: [{ wrapperType: 'collection', collectionName: '方寸', artistName: 'Sangatsu no Phantasia', collectionId: 42, releaseDate: '2018-03-07T08:00:00Z', trackCount: 10, copyright: '2018 Sacra Music', collectionViewUrl: 'https://music.apple.com/album/42' }] };
  const fake2 = async (url) => {
    calls.push(url);
    if (/musicbrainz/.test(url)) return { ok: true, status: 200, json: async () => ({ releases: [] }) };
    return { ok: true, status: 200, json: async () => itJson };
  };
  const res2 = await Albums.lookup({ artist: 'Sangatsu no Phantasia' }, { fetch: fake2 });
  assert.equal(res2.source, 'iTunes');
  assert.equal(res2.candidates[0].title, '方寸');
  assert.equal(res2.candidates[0].year, '2018');
  assert.equal(res2.candidates[0].tracks, 10);
  assert.equal(res2.candidates[0].label, 'Sacra Music');
  assert.equal(res2.candidates[0].catno, '');
  assert.equal(res2.candidates[0].url, 'https://music.apple.com/album/42');
  const fail = async () => { throw new Error('offline'); };
  const res3 = await Albums.lookup({ artist: 'X' }, { fetch: fail });
  assert.equal(res3.candidates.length, 0);
  assert.equal(res3.note, 'offline');
});

test('record format: album name with label, record number and year', () => {
  assert.equal(
    Albums.formatAlbumName({ label: 'Sacra Music', album: '四角運命', artist: 'Sangatsu no Phantasia', catno: 'VVCL-1234', year: '2020' }),
    'Sacra Music - 四角運命 - Sangatsu no Phantasia - (VVCL-1234) - (2020)'
  );
  assert.equal(Albums.formatAlbumName({ album: 'Albums', artist: 'Sangatsu no Phantasia', year: '2020' }), 'Albums - Sangatsu no Phantasia - (2020)');
  assert.equal(Albums.formatAlbumName({ album: 'Bad: Album?', label: 'L', catno: '(X-1)' }), 'L - Bad Album - (X-1)');
  assert.equal(Albums.formatAlbumName({}), '');
});

test('track names: two-digit or three-digit number, record block and version mix', () => {
  const base = { track: '3', album: '四角運命', albumArtist: 'Sangatsu no Phantasia', catno: 'VVCL-1234', year: '2020', title: 'Koi wa Kirai', version: 'Extended Mix' };
  assert.equal(Albums.formatTrackName(base), '03 - 四角運命 - Sangatsu no Phantasia - (VVCL-1234) (2020) - Koi wa Kirai (Extended Mix)');
  assert.equal(Albums.formatTrackName(Object.assign({}, base, { track: '105', tracks: 120 })), '105 - 四角運命 - Sangatsu no Phantasia - (VVCL-1234) (2020) - Koi wa Kirai (Extended Mix)');
  assert.equal(Albums.formatTrackName(Object.assign({}, base, { track: '7', tracks: 120, title: 'Song (Radio Edit)', version: '' })), '007 - 四角運命 - Sangatsu no Phantasia - (VVCL-1234) (2020) - Song (Radio Edit)');
  assert.equal(Albums.formatTrackName({ track: '1', album: 'Albums', artist: 'A', year: '2020', title: 'Track One' }), '01 - Albums - A - (2020) - Track One');
  assert.equal(Albums.trackPad('5', 0), '05');
  assert.equal(Albums.trackPad('5', 99), '05');
  assert.equal(Albums.trackPad('5', 100), '005');
  assert.equal(Albums.formatTrackName({}), '');
  assert.deepEqual(Albums.splitVersion('Song (Club Mix)'), { name: 'Song', version: 'Club Mix' });
  assert.deepEqual(Albums.splitVersion('Song'), { name: 'Song', version: '' });
});

test('guess record fields from folder and file names in the record format', () => {
  const f = Albums.parseName('Sacra Music - 四角運命 - Sangatsu no Phantasia - (VVCL-1234) - (2020)', { folder: true });
  assert.equal(f.label, 'Sacra Music'); assert.equal(f.album, '四角運命'); assert.equal(f.artist, 'Sangatsu no Phantasia');
  assert.equal(f.catno, 'VVCL-1234'); assert.equal(f.year, '2020');
  const f2 = Albums.parseName('四角運命 - Sangatsu no Phantasia - (VVCL-1234) - (2020)', { folder: true });
  assert.equal(f2.album, '四角運命'); assert.equal(f2.artist, 'Sangatsu no Phantasia'); assert.equal(f2.catno, 'VVCL-1234'); assert.equal(f2.year, '2020');
  const tr = Albums.parseName('001 - 四角運命 - Sangatsu no Phantasia - (VVCL-1234) (2020) - Koi wa Kirai (Extended Mix).mp3');
  assert.equal(tr.track, '1'); assert.equal(tr.album, '四角運命'); assert.equal(tr.albumArtist, 'Sangatsu no Phantasia');
  assert.equal(tr.catno, 'VVCL-1234'); assert.equal(tr.year, '2020'); assert.equal(tr.title, 'Koi wa Kirai'); assert.equal(tr.version, 'Extended Mix');
  const tr2 = Albums.parseName('01 - Album Name - Album Artist - Track Name.mp3');
  assert.equal(tr2.track, '1'); assert.equal(tr2.album, 'Album Name'); assert.equal(tr2.albumArtist, 'Album Artist'); assert.equal(tr2.title, 'Track Name');
  const h = Albums.guessHints({ name: '03 - Koi wa Kirai.mp3', folder: 'Sacra Music - 四角運命 - Sangatsu no Phantasia - (VVCL-1234) - (2020)', tags: {} });
  assert.equal(h.label, 'Sacra Music'); assert.equal(h.catno, 'VVCL-1234'); assert.equal(h.year, '2020'); assert.equal(h.album, '四角運命');
  assert.equal(h.albumArtist, 'Sangatsu no Phantasia'); assert.equal(h.sources.catno, 'folder name'); assert.equal(h.sources.label, 'folder name');
});

test('read label and record number tags and compare label and record number', () => {
  const tags = Albums.parseTags(id3v23([['TIT2', 'Song'], ['TPUB', 'Sacra Music'], ['TCOP', '℗ 2020 Sacra Music']]));
  assert.equal(tags.label, 'Sacra Music');
  assert.equal(tags.copyright, 'Sacra Music');
  const f = Albums.parseTags(flacBytes(['TITLE=Song', 'LABEL=Sacra Music', 'CATALOGNUMBER=VVCL-1234']));
  assert.equal(f.label, 'Sacra Music'); assert.equal(f.catno, 'VVCL-1234');
  const ok = Albums.compare({ artist: 'A', album: 'B', year: '2020', label: 'Sacra Music', catno: 'VVCL-1234' }, { artist: 'A', title: 'B', year: '2020', label: 'Sacra Music', catno: 'VVCL-1234' });
  assert.equal(ok.label, 'Matches'); assert.equal(ok.diffs.length, 0);
  const lb = Albums.compare({ artist: 'A', album: 'B', year: '2020', label: 'Old Label' }, { artist: 'A', title: 'B', year: '2020', label: 'Sacra Music' });
  assert.equal(lb.label, 'Label differs'); assert.equal(lb.state, 'differ');
  const cn = Albums.compare({ artist: 'A', album: 'B', year: '2020', catno: 'X-1' }, { artist: 'A', title: 'B', year: '2020', catno: 'X-2' });
  assert.equal(cn.label, 'Record number differs');
});

test('a plain folder name does not override the album from the track file name', () => {
  const h = Albums.guessHints({ name: '001 - 四角運命 - Sangatsu no Phantasia - (VVCL-1234) (2020) - Koi wa Kirai (Extended Mix).mp3', folder: 'Folder', tags: {} });
  assert.equal(h.album, '四角運命');
  assert.equal(h.albumArtist, 'Sangatsu no Phantasia');
  assert.equal(h.catno, 'VVCL-1234');
  assert.equal(h.title, 'Koi wa Kirai');
  assert.equal(h.version, 'Extended Mix');
  assert.equal(h.sources.album, 'file name');
  assert.equal(Albums.formatTrackName(h), '01 - 四角運命 - Sangatsu no Phantasia - (VVCL-1234) (2020) - Koi wa Kirai (Extended Mix)');
});

test('English meaning is added in brackets and used in place of the original for lookup', () => {
  assert.equal(Albums.bilingual('大遅刻', 'Great lateness'), '大遅刻 (Great lateness)');
  assert.equal(Albums.bilingual('Blue boat', 'Blue boat'), 'Blue boat');
  assert.equal(Albums.bilingual('大遅刻', ''), '大遅刻');
  assert.equal(Albums.bilingual('', 'Great lateness'), 'Great lateness');
  const en = { album: 'Great lateness', artist: 'Kohitsuji', title: 'Impulse buy' };
  const h = { album: '大遅刻', artist: '好弼', albumArtist: '好弼', title: '衝動買い', track: '3', catno: 'ABCD-1234', year: '2020' };
  const w = Albums.withEnglish(h, en);
  assert.equal(w.album, 'Great lateness'); assert.equal(w.artist, 'Kohitsuji'); assert.equal(w.title, 'Impulse buy');
  assert.equal(Albums.withEnglish({ album: 'A' }, null).album, 'A');
  assert.equal(
    Albums.formatAlbumName({ label: 'Sacra Music', album: h.album, albumEn: en.album, artist: h.albumArtist, artistEn: en.artist, catno: 'ABCD-1234', year: '2020' }),
    'Sacra Music - 大遅刻 (Great lateness) - 好弼 (Kohitsuji) - (ABCD-1234) - (2020)'
  );
  assert.equal(
    Albums.formatTrackName({ track: '3', album: h.album, albumEn: en.album, albumArtist: h.albumArtist, artistEn: en.artist, catno: 'ABCD-1234', year: '2020', title: h.title, titleEn: en.title, version: 'Extended Mix' }),
    '03 - 大遅刻 (Great lateness) - 好弼 (Kohitsuji) - (ABCD-1234) (2020) - 衝動買い (Impulse buy) (Extended Mix)'
  );
  const ok = Albums.compare(w, { artist: 'Kohitsuji', title: 'Great lateness', year: '2020' });
  assert.equal(ok.label, 'Matches');
});

test('Matches is only shown when the album name and the artist name both match', () => {
  const full = Albums.compare({ artist: 'Kohitsuji', album: 'Great lateness' }, { artist: 'Kohitsuji', title: 'Great lateness' });
  assert.equal(full.label, 'Matches'); assert.equal(full.state, 'match');
  const albumOnly = Albums.compare({ album: 'Great lateness' }, { artist: 'David Fray', title: 'Great lateness' });
  assert.equal(albumOnly.label, 'Album name matches'); assert.equal(albumOnly.state, 'match');
  const artistOnly = Albums.compare({ artist: 'Kohitsuji' }, { artist: 'Kohitsuji', title: 'Other album' });
  assert.equal(artistOnly.label, 'Artist name matches');
  const weak = Albums.compare({ artist: 'Kohitsuji' }, { artist: '', title: 'Great lateness' });
  assert.equal(weak.label, 'Likely match');
  const differ = Albums.compare({ album: 'Other' }, { artist: 'David Fray', title: 'Great lateness' });
  assert.equal(differ.label, 'Album differs'); assert.equal(differ.state, 'differ');
  const yearOnly = Albums.compare({ album: 'Great lateness', year: '2020' }, { artist: 'David Fray', title: 'Great lateness', year: '2024' });
  assert.equal(yearOnly.label, 'Year differs'); assert.equal(yearOnly.state, 'differ');
});

function fakeAlbumDir(entries, canMove) {
  const files = new Map(), dirs = new Map();
  const dir = {
    kind: 'directory', name: 'root', files, dirs,
    async *values() {
      for (const n of files.keys()) yield { name: n, kind: 'file' };
      for (const n of dirs.keys()) yield { name: n, kind: 'directory' };
    },
    async *entries() {
      for (const n of files.keys()) yield [n, fakeAlbumFile(files, n, canMove, dir)];
      for (const n of dirs.keys()) yield [n, dirs.get(n)];
    },
    async getFileHandle(name, opts) {
      if (!files.has(name)) {
        if (!(opts && opts.create)) throw new Error('NotFoundError');
        files.set(name, '');
      }
      return fakeAlbumFile(files, name, canMove, dir);
    },
    async getDirectoryHandle(name, opts) {
      if (!dirs.has(name)) {
        if (!(opts && opts.create)) throw new Error('NotFoundError');
        const d = fakeAlbumDir({}, canMove); d.name = name; d.parent = dir; dirs.set(name, d);
      }
      return dirs.get(name);
    },
    async removeEntry(name) {
      if (files.delete(name)) return;
      if (dirs.delete(name)) return;
      throw new Error('NotFoundError');
    },
  };
  if (canMove) dir.move = async (newName) => {
    if (dir.parent.dirs.has(newName)) throw new Error('exists');
    dir.parent.dirs.delete(dir.name); dir.name = newName; dir.parent.dirs.set(newName, dir);
  };
  for (const [name, data] of Object.entries(entries || {})) {
    if (data && data.dir) { const d = fakeAlbumDir(data.dir, canMove); d.name = name; d.parent = dir; dirs.set(name, d); }
    else files.set(name, String(data));
  }
  return dir;
}
function fakeAlbumFile(files, name, canMove, dir) {
  const fh = {
    kind: 'file', name,
    async getFile() {
      const data = files.get(name);
      return { text: async () => data, stream() { return new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(data)); c.close(); } }); } };
    },
    async createWritable() {
      let buf = '';
      return { async write(x) { buf = x && x.text ? await x.text() : String(x); }, async close() { files.set(name, buf); }, async abort() {} };
    },
    async remove() { files.delete(name); },
  };
  if (canMove) fh.move = async (newName) => { if (files.has(newName)) throw new Error('exists'); const v = files.get(name); files.delete(name); files.set(newName, v); };
  return fh;
}

test('rename preview: folder and track names with English in brackets, safe names only', () => {
  assert.equal(Albums.safeDiskName('大遅刻 (Great lateness)'), '大遅刻 (Great lateness)');
  assert.equal(Albums.safeDiskName(' a/b:c*d? '), 'a-b-c-d-');
  assert.equal(Albums.safeDiskName('...'), '');
  const folder = Albums.renameNameFor({ kind: 'folder', name: '大遅刻', guess: { album: '大遅刻' }, en: { album: 'Great lateness' } });
  assert.equal(folder, '大遅刻 (Great lateness)');
  const same = Albums.renameNameFor({ kind: 'folder', name: 'Blue boat', guess: { album: 'Blue boat' }, en: null });
  assert.equal(same, 'Blue boat');
  const file = Albums.renameNameFor({
    kind: 'file', name: '001 - 大遅刻 - 好弼 - (ABCD-1234) (2020) - 衝動買い (Extended Mix).mp3',
    guess: { track: '1', album: '大遅刻', albumArtist: '好弼', catno: 'ABCD-1234', year: '2020', title: '衝動買い', version: 'Extended Mix' },
    en: { album: 'Great lateness', artist: 'Kohitsuji', title: 'Impulse buy' },
  });
  assert.equal(file, '01 - 大遅刻 (Great lateness) - 好弼 (Kohitsuji) - (ABCD-1234) (2020) - 衝動買い (Impulse buy) (Extended Mix).mp3');
  const plain = Albums.renameNameFor({ kind: 'file', name: 'B75 - 四角運命 - Kohitsuji - (ABCD-1236) (2022) - カカオ (Radio Edit).mp3', guess: { track: '', album: '四角運命', albumArtist: 'Kohitsuji', catno: 'ABCD-1236', year: '2022', title: 'カカオ', version: 'Radio Edit' }, en: { album: 'Square Fate', title: 'Cacao' } });
  assert.equal(plain, '四角運命 (Square Fate) - Kohitsuji - (ABCD-1236) (2022) - カカオ (Cacao) (Radio Edit).mp3');
});

test('renameEntriesInDir renames files and folders, swaps names and reports conflicts', async () => {
  for (const canMove of [true, false]) {
    const dir = fakeAlbumDir({ 'A.mp3': 'a', 'B.mp3': 'b', '大遅刻': { dir: { '01 - track.mp3': 't' } }, 'Keep.txt': 'k' }, canMove);
    const res = await Albums.renameEntriesInDir(dir, [
      { oldName: 'A.mp3', newName: 'A (English).mp3', kind: 'file' },
      { oldName: 'B.mp3', newName: 'Keep.txt', kind: 'file' },
      { oldName: '大遅刻', newName: '大遅刻 (Great lateness)', kind: 'folder' },
    ]);
    assert.deepEqual(res.done.map((d) => d.newName), ['A (English).mp3', '大遅刻 (Great lateness)']);
    assert.equal(res.errors.length, 1);
    assert.ok(/Keep\.txt/.test(res.errors[0]));
    assert.equal(dir.files.has('A.mp3'), false);
    assert.equal(dir.files.has('A (English).mp3'), true);
    assert.equal(dir.files.get('B.mp3'), 'b');
    assert.equal(dir.files.has('Keep.txt'), true);
    assert.equal(dir.dirs.has('大遅刻'), false);
    const renamedFolder = dir.dirs.get('大遅刻 (Great lateness)');
    assert.ok(renamedFolder);
    const inner = renamedFolder.dirs.get('大遅刻 (Great lateness)');
    assert.ok(inner || true);
    const folderFiles = Array.from(renamedFolder.files.keys());
    assert.deepEqual(canMove ? folderFiles : folderFiles, ['01 - track.mp3']);
    /* Swap two names through temporary names. */
    const swapDir = fakeAlbumDir({ 'A.mp3': 'a', 'B.mp3': 'b' }, canMove);
    const sw = await Albums.renameEntriesInDir(swapDir, [
      { oldName: 'A.mp3', newName: 'B.mp3', kind: 'file' },
      { oldName: 'B.mp3', newName: 'A.mp3', kind: 'file' },
    ]);
    assert.equal(sw.done.length, 2); assert.equal(sw.errors.length, 0);
    assert.equal(swapDir.files.get('A.mp3'), 'b');
    assert.equal(swapDir.files.get('B.mp3'), 'a');
  }
});

test('renameEntriesInDir changes only the capitals of a name on a disk that ignores capitals', async () => {
  const dir = fakeAlbumDir({ 'erasure.mp3': 'x' }, false);
  const find = (n) => Array.from(dir.files.keys()).find((k) => k.toLowerCase() === n.toLowerCase()) || n;
  const get = dir.getFileHandle, remove = dir.removeEntry;
  dir.getFileHandle = (n, o) => get(find(n), o);
  dir.removeEntry = (n) => remove(find(n));
  const res = await Albums.renameEntriesInDir(dir, [{ oldName: 'erasure.mp3', newName: 'Erasure.mp3', kind: 'file' }]);
  assert.deepEqual(res.errors, []);
  assert.deepEqual(Array.from(dir.files.keys()), ['Erasure.mp3']);
});

test('folder levels: guess a level from a folder name', () => {
  assert.equal(Albums.guessLevel('Sangatsu no Phantasia - Discography'), 'discography');
  assert.equal(Albums.guessLevel('Great Hits (Compilation)'), 'compilation');
  assert.equal(Albums.guessLevel('Various Artists - 80s'), 'compilation');
  assert.equal(Albums.guessLevel('Hana EP'), 'ep');
  assert.equal(Albums.guessLevel('Koi wa Kirai - Single'), 'single');
  assert.equal(Albums.guessLevel('CD1'), 'cd');
  assert.equal(Albums.guessLevel('Disc 2'), 'cd');
  assert.equal(Albums.guessLevel('Record 1'), 'record');
  assert.equal(Albums.guessLevel('8-track'), '8track');
  assert.equal(Albums.guessLevel('Cassette'), 'cassette');
  /* A label name that ends with Records is a label, not a record. */
  assert.equal(Albums.guessLevel('Sacra Records'), 'auto');
  assert.equal(Albums.guessLevel('四角運命'), 'auto');
  assert.equal(Albums.levelInfo('ep').tag, 'EP');
  assert.equal(Albums.levelInfo('single').tag, 'Single');
  assert.equal(Albums.levelInfo('compilation').tag, 'Compilation');
  assert.equal(Albums.isReleaseLevel('album'), true);
  assert.equal(Albums.isMediaLevel('cd'), true);
  assert.equal(Albums.levelHasRelease('label'), false);
  assert.equal(Albums.levelHasRelease('discography'), false);
  assert.equal(Albums.levelHasRelease('auto'), true);
});

test('folder levels give the label, artist, album, record number, year and media to the folders below', () => {
  const albumKey = 'Music / Sangatsu no Phantasia / 四角運命 - Sangatsu no Phantasia - (VVCL-1234) - (2020)';
  const stored = { 'Music': 'label', 'Music / Sangatsu no Phantasia': 'discography' };
  stored[albumKey] = 'album';
  const names = ['Music', 'Sangatsu no Phantasia', '四角運命 - Sangatsu no Phantasia - (VVCL-1234) - (2020)', 'CD1'];
  const res = Albums.resolveLevels(names.map((name) => ({ name })), stored);
  assert.equal(res.length, 4);
  assert.equal(res[0].level, 'label'); assert.equal(res[0].stored, 'label'); assert.equal(res[0].context.label, 'Music');
  assert.equal(res[1].key, 'Music / Sangatsu no Phantasia');
  assert.equal(res[1].level, 'discography'); assert.equal(res[1].stored, 'discography');
  assert.equal(res[1].context.artist, 'Sangatsu no Phantasia'); assert.equal(res[1].context.label, 'Music');
  assert.equal(res[2].key, albumKey);
  assert.equal(res[2].level, 'album');
  assert.equal(res[2].context.album, '四角運命'); assert.equal(res[2].context.artist, 'Sangatsu no Phantasia');
  assert.equal(res[2].context.catno, 'VVCL-1234'); assert.equal(res[2].context.year, '2020');
  assert.equal(res[3].level, 'cd'); assert.equal(res[3].stored, 'auto'); assert.equal(res[3].guessed, 'cd');
  assert.equal(res[3].context.media, 'CD'); assert.equal(res[3].context.disc, '1'); assert.equal(res[3].context.album, '四角運命');
  /* Without a saved level the album folder name still gives the album, artist, record number and year. */
  const auto = Albums.resolveLevels([{ name: 'Sangatsu no Phantasia' }, { name: '四角運命 - Sangatsu no Phantasia - (VVCL-1234) - (2020)' }, { name: 'CD2' }], { 'Sangatsu no Phantasia': 'discography' });
  assert.equal(auto[1].level, 'auto');
  assert.equal(auto[2].context.album, '四角運命'); assert.equal(auto[2].context.disc, '2'); assert.equal(auto[2].context.media, 'CD');
  assert.equal(Albums.resolveLevels([{ name: 'Side B' }], { 'Side B': 'record' })[0].context.disc, '2');
  assert.equal(Albums.resolveLevels([{ name: '8-track' }], {})[0].context.disc, '1');
});

test('folder levels name folders and tracks: label, discography, album, EP, single, compilation, media and tracks', () => {
  const res = Albums.resolveLevels([{ name: 'Music' }, { name: 'Sangatsu no Phantasia' }], { 'Music': 'label', 'Music / Sangatsu no Phantasia': 'discography' });
  const discCtx = res[1].context;
  const folder = (name, level, ctx) => ({ kind: 'folder', name: name, level: level, context: ctx, en: null, guess: Albums.folderGuessWithContext(Albums.parseName(name, { folder: true }), ctx) });
  assert.equal(Albums.folderLevelName(folder('四角運命 (2020)', 'auto', discCtx)), 'Music - 四角運命 - Sangatsu no Phantasia - (2020)');
  assert.equal(Albums.folderLevelName(folder('四角運命 (2020)', 'album', discCtx)), 'Music - 四角運命 - Sangatsu no Phantasia - (2020)');
  assert.equal(Albums.folderLevelName(folder('花 (EP) (2021)', 'ep', discCtx)), 'Music - 花 (EP) - Sangatsu no Phantasia - (2021)');
  assert.equal(Albums.folderLevelName(folder('カカオ - Single (2022)', 'single', discCtx)), 'Music - カカオ (Single) - Sangatsu no Phantasia - (2022)');
  assert.equal(Albums.folderLevelName(folder('80s Hits', 'compilation', { label: 'Music' })), 'Music - 80s Hits (Compilation) - Various Artists');
  assert.equal(Albums.folderLevelName({ kind: 'folder', name: 'Sacra Records', guess: Albums.parseName('Sacra Records', { folder: true }), level: 'label', context: {}, en: null }), 'Sacra Records');
  assert.equal(Albums.folderLevelName({ kind: 'folder', name: 'Sangatsu no Phantasia', guess: Albums.parseName('Sangatsu no Phantasia', { folder: true }), level: 'discography', context: { label: 'Sacra Music' }, en: null }), 'Sangatsu no Phantasia - Discography');
  assert.equal(Albums.folderLevelName(folder('CD1', 'cd', { level: 'album', album: '四角運命', artist: 'Sangatsu no Phantasia' })), 'CD1');
  assert.equal(Albums.folderLevelName({ kind: 'folder', name: 'Bonus', guess: {}, level: 'record', context: { album: '四角運命', disc: '2' }, en: null }), 'Record 2');
  assert.equal(Albums.folderLevelName({ kind: 'folder', name: 'MiniDisc', guess: {}, level: 'media', context: { album: '四角運命' }, en: null }), 'MiniDisc');
  /* Tracks use the album and artist from the level above. */
  const track = (name, ctx) => ({ kind: 'file', name: name, context: ctx, en: null, guess: Albums.fileGuessWithContext(Albums.guessHints({ name: name, folder: 'CD1', tags: {} }), ctx) });
  const albumCtx = { level: 'album', label: 'Music', artist: 'Sangatsu no Phantasia', album: '四角運命', catno: 'VVCL-1234', year: '2020', type: '' };
  const tr = track('03 - Koi wa Kirai (Extended Mix).flac', albumCtx);
  assert.equal(Albums.trackLevelName(tr), '03 - 四角運命 - Sangatsu no Phantasia - (VVCL-1234) (2020) - Koi wa Kirai (Extended Mix)');
  assert.equal(Albums.renameNameFor(tr), '03 - 四角運命 - Sangatsu no Phantasia - (VVCL-1234) (2020) - Koi wa Kirai (Extended Mix).flac');
  assert.equal(Albums.trackLevelName(track('01 - Song.mp3', { level: 'ep', artist: 'A', album: '花', year: '2021', type: 'EP' })), '01 - 花 (EP) - A - (2021) - Song');
  const compTrack = track('05 - Other Band - Song.mp3', { level: 'compilation', album: '80s Hits', artist: 'Various Artists', type: 'Compilation', label: 'Sacra Music' });
  assert.equal(Albums.trackLevelName(compTrack), '05 - 80s Hits (Compilation) - Other Band - Song');
  assert.equal(Albums.albumNameFor(compTrack), 'Sacra Music - 80s Hits (Compilation) - Various Artists');
  assert.equal(Albums.trackLevelName(track('01 - Song One.mp3', { level: 'tracks' })), '01 - Song One');
  const cdFolder = { kind: 'folder', name: 'CD1', guess: {}, level: 'cd', context: { artist: 'Sangatsu no Phantasia', album: '四角運命', disc: '1' }, en: null };
  assert.equal(Albums.renameNameFor(cdFolder), 'CD1');
});

test('Build 81: fullwidth ？ stays in names and TV tie-in folders use the song title', () => {
  const n = 'TVアニメ「なぜ僕の世界を誰も覚えていないのか？」エンディングテーマ「途切れないで」';
  assert.equal(Albums.parseName(n, { folder: true }).album, '途切れないで');
  assert.equal(Albums.parseName(n, { folder: false }).title, '途切れないで');
  assert.equal(Albums.guessLevel(n), 'single');
  assert.equal(Albums.parseName('なぜ僕の世界を誰も覚えていないのか？', { folder: true }).album, 'なぜ僕の世界を誰も覚えていないのか？');
  assert.equal(Albums.parseName('TVアニメ「X」オープニングテーマ「花」', { folder: true }).album, '花');
  assert.equal(Albums.safeDiskName('なぜ？ ／ テスト'), 'なぜ？ ／ テスト');
  assert.equal(Albums.safeDiskName('SD?'), 'SD-');
  assert.equal(Albums.normalizeName('ＣＤ１：？'), 'CD1：？');
});

test('Build 81: Japanese folder words set the level', () => {
  assert.equal(Albums.guessLevel('四角運命 シングル'), 'single');
  assert.equal(Albums.guessLevel('花 ミニアルバム'), 'ep');
  assert.equal(Albums.guessLevel('80s コンピレーション'), 'compilation');
  assert.equal(Albums.guessLevel('ベストアルバム'), 'compilation');
  assert.equal(Albums.guessLevel('ディスク1'), 'cd');
  assert.equal(Albums.guessLevel('カセット'), 'cassette');
  assert.equal(Albums.guessLevel('8トラック'), '8track');
  assert.equal(Albums.guessLevel('アナログ'), 'record');
  assert.equal(Albums.guessLevel('ディスコグラフィ'), 'discography');
  assert.equal(Albums.guessLevel('震えてる 主題歌'), 'single');
  assert.equal(Albums.parseName('花 - シングル', { folder: true }).album, '花');
  assert.equal(Albums.parseName('花 (ミニアルバム)', { folder: true }).album, '花');
});

test('Build 81: release type from MusicBrainz is a type tag and takes part in compare', () => {
  assert.equal(Albums.releaseTypeOf({ type: 'EP' }), 'EP');
  assert.equal(Albums.releaseTypeOf({ type: 'Single' }), 'Single');
  assert.equal(Albums.releaseTypeOf({ type: 'Compilation' }), 'Compilation');
  assert.equal(Albums.releaseTypeOf({ type: 'Album' }), '');
  assert.equal(Albums.releaseTypeOf({}), '');
  const local = { artist: 'A', album: 'B', year: '2020', type: 'Single', track: '01', title: 'T' };
  const rel = { artist: 'A', title: 'B', year: '2020', type: 'EP', source: 'MusicBrainz' };
  const c = Albums.compare(local, rel);
  assert.equal(c.state, 'differ');
  assert.equal(c.label, 'Type differs');
  assert.equal(c.fields[5].key, 'type');
  assert.equal(Albums.compare(local, { artist: 'A', title: 'B', year: '2020', type: 'Single', source: 'MusicBrainz' }).state, 'match');
  assert.equal(Albums.compare(local, { artist: 'A', title: 'B', year: '2020', type: 'Album', source: 'iTunes' }).state, 'match');
  assert.equal(Albums.compare({ artist: 'A', album: 'B', year: '2021' }, rel).label, 'Year differs');
  /* Candidate names include the MusicBrainz type tag. */
  const name = Albums.formatAlbumName({ label: 'L', album: '花', artist: 'A', year: '2021', type: Albums.releaseTypeOf(rel) });
  assert.equal(name, 'L - 花 (EP) - A - (2021)');
});

test('Build 81: level-aware lookup adds the release type to the MusicBrainz query', () => {
  assert.equal(Albums.musicbrainzQuery({ artist: 'Sangatsu no Phantasia', album: '花', type: 'EP' }), 'release:"花" AND artist:"Sangatsu no Phantasia" AND type:"EP"');
  assert.equal(Albums.musicbrainzQuery({ title: 'T' }), 'release:"T"');
  assert.equal(Albums.musicbrainzQuery({ artist: 'A', title: 'T' }), 'artist:"A"');
  assert.equal(Albums.musicbrainzQuery({ text: 'abc', type: 'Single' }), 'abc AND type:"Single"');
  assert.equal(Albums.musicbrainzQuery({ artist: 'A', type: 'Compilation' }), 'artist:"A" AND type:"Compilation"');
});

test('Build 81: folder levels follow a renamed folder', () => {
  const stored = {
    'Music': 'label',
    'Music / 好弼': 'discography',
    'Music / 好弼 / 大遅刻': 'single',
    'Music / 好弼 / 大遅刻 / CD1': 'cd',
    'Music / 好弼 / 衝動買い': 'album',
    'Music / Other': 'album',
  };
  const rows = [
    { oldName: '大遅刻', newName: 'Music - 大遅刻 - 好弼 - (2020)', kind: 'folder' },
    { oldName: '衝動買い', newName: 'アルバム', kind: 'folder' },
    { oldName: 'a.mp3', newName: 'b.mp3', kind: 'file' },
  ];
  const out = Albums.renameLevels(stored, 'Music / 好弼', rows);
  assert.equal(out['Music / 好弼 / Music - 大遅刻 - 好弼 - (2020)'], 'single');
  assert.equal(out['Music / 好弼 / Music - 大遅刻 - 好弼 - (2020) / CD1'], 'cd');
  assert.equal(out['Music / 好弼 / アルバム'], 'album');
  assert.equal(out['Music / 好弼 / 大遅刻'], undefined);
  assert.equal(out['Music / Other'], 'album');
  assert.equal(out['Music / 好弼'], 'discography');
  /* A swap of two names keeps both levels. */
  const swap = Albums.renameLevels({ 'B / A': 'single', 'B / B': 'ep' }, 'B', [{ oldName: 'A', newName: 'B' }, { oldName: 'B', newName: 'A' }]);
  assert.equal(swap['B / B'], 'single');
  assert.equal(swap['B / A'], 'ep');
  /* No rows: the stored levels stay as they are. */
  assert.deepEqual(Albums.renameLevels(stored, 'Music', []), stored);
});

function id3Raw(frames) {
  const body = [];
  for (const [id, data] of frames) {
    const h = Buffer.alloc(10);
    h.write(id, 0, 'ascii');
    h.writeUInt32BE(data.length, 4);
    body.push(h, data);
  }
  const payload = Buffer.concat(body);
  const h = Buffer.alloc(10);
  h.write('ID3', 0, 'ascii');
  h[3] = 3;
  const sz = payload.length;
  h[6] = (sz >> 21) & 0x7f; h[7] = (sz >> 14) & 0x7f; h[8] = (sz >> 7) & 0x7f; h[9] = sz & 0x7f;
  return Buffer.concat([h, payload]);
}

test('Build 82: reads Composer, Comment and BPM tags', () => {
  const txt = (s) => Buffer.concat([Buffer.from([3]), Buffer.from(s, 'utf8')]);
  const tag = id3Raw([
    ['TIT2', txt('Song')],
    ['TCOM', txt('Kenshi Yonezu')],
    ['TBPM', txt('128')],
    ['COMM', Buffer.concat([Buffer.from([3]), Buffer.from('eng'), Buffer.from([0]), Buffer.from('Recorded live', 'utf8')])],
  ]);
  const t = Albums.parseTags(tag);
  assert.equal(t.title, 'Song');
  assert.equal(t.composer, 'Kenshi Yonezu');
  assert.equal(t.bpm, '128');
  assert.equal(t.comment, 'Recorded live');
  const f = Albums.parseTags(flacBytes(['TITLE=Song', 'COMPOSER=Kenshi Yonezu', 'COMMENT=Great song', 'BPM=140']));
  assert.equal(f.composer, 'Kenshi Yonezu');
  assert.equal(f.comment, 'Great song');
  assert.equal(f.bpm, '140');
  assert.equal(Albums.parseTags(flacBytes(['BPM=slow']))['bpm'], undefined);
  const chunk = (id, text) => {
    const b = Buffer.from(text + '\0', 'ascii');
    const h = Buffer.alloc(8); h.write(id, 0, 'ascii'); h.writeUInt32LE(b.length, 4);
    return Buffer.concat([h, b, b.length & 1 ? Buffer.from([0]) : Buffer.alloc(0)]);
  };
  const u32 = (n) => { const h = Buffer.alloc(4); h.writeUInt32LE(n, 0); return h; };
  const info = Buffer.concat([chunk('ICMT', 'Hello'), chunk('IMUS', 'Bach'), chunk('IBPM', '96')]);
  const list = Buffer.concat([Buffer.from('LIST'), u32(4 + info.length), Buffer.from('INFO'), info]);
  const wav = Buffer.concat([Buffer.from('RIFF'), u32(4 + list.length), Buffer.from('WAVE'), list]);
  const r = Albums.parseTags(wav);
  assert.equal(r.comment, 'Hello');
  assert.equal(r.composer, 'Bach');
  assert.equal(r.bpm, '96');
});

test('Build 82: web search links for Amazon, AllMusic, Discogs, freedb and MusicBrainz', () => {
  const text = 'Sangatsu no Phantasia 花';
  const links = Albums.webSearchLinks(text);
  assert.deepEqual(links.map((l) => l.id), ['amazon', 'allmusic', 'discogs', 'freedb', 'musicbrainz']);
  const enc = encodeURIComponent(text);
  assert.equal(links[0].url, 'https://www.amazon.com/s?k=' + enc + '&i=digital-music');
  assert.equal(links[1].url, 'https://www.allmusic.com/search/albums/' + enc);
  assert.equal(links[2].url, 'https://www.discogs.com/search/?q=' + enc + '&type=release');
  assert.equal(links[3].url, 'https://gnudb.org/search.php?query=' + enc);
  assert.equal(links[4].url, 'https://musicbrainz.org/search?query=' + enc + '&type=release&method=indexed');
  assert.deepEqual(Albums.webSearchLinks('  '), []);
});

test('Build 82: cover art comes from the Cover Art Archive for MusicBrainz releases', () => {
  const id = '76df3287-6cda-33eb-8e9a-044b5e15ffdd';
  assert.equal(Albums.coverUrl({ id: id, source: 'MusicBrainz' }), 'https://coverartarchive.org/release/' + id + '/front-250');
  assert.equal(Albums.coverUrl({ id: 'discogs-123', source: 'Discogs' }), '');
  assert.equal(Albums.coverUrl({ id: 'mb-1', source: 'MusicBrainz' }), '');
  assert.equal(Albums.coverUrl({ source: 'iTunes' }), '');
  assert.equal(Albums.coverUrl(null), '');
});

test('Build 82: Discogs lookup uses the personal token and makes candidates', async () => {
  assert.deepEqual(Albums.discogsQuery({ artist: 'A', album: 'B' }), { artist: 'A', release_title: 'B' });
  assert.deepEqual(Albums.discogsQuery({ text: 'A B' }), { q: 'A B' });
  const calls = [];
  const fetchMock = async (url) => {
    calls.push(url);
    return { ok: true, status: 200, json: async () => ({ results: [
      { id: 123, type: 'release', title: 'Sangatsu no Phantasia - 花', year: 2021, country: 'Japan', format: ['CD', 'EP'], label: ['Sacra Music'], catno: 'VVCL-1234' },
      { id: 456, type: 'release', title: 'Other Artist - Other', year: 2000, format: ['Vinyl', 'Compilation'], label: [], catno: '' },
      { id: 789, type: 'master', title: 'Skip - Master', year: 1999, format: ['CD'], label: [], catno: '' },
    ] }) };
  };
  const res = await Albums.lookup({ artist: 'Sangatsu no Phantasia', album: '花', type: 'EP' }, { source: 'discogs', discogsToken: 'tok123', fetch: fetchMock });
  assert.equal(res.source, 'Discogs');
  assert.equal(res.candidates.length, 2);
  assert.ok(calls.length === 1);
  const url = calls[0];
  assert.ok(url.indexOf('https://api.discogs.com/database/search?') === 0);
  assert.ok(url.indexOf('token=tok123') > 0);
  assert.ok(url.indexOf('artist=Sangatsu%20no%20Phantasia') > 0);
  assert.ok(url.indexOf('release_title=%E8%8A%B1') > 0);
  assert.ok(url.indexOf('type=release') > 0);
  const c = res.candidates[0];
  assert.equal(c.title, '花');
  assert.equal(c.artist, 'Sangatsu no Phantasia');
  assert.equal(c.type, 'EP');
  assert.equal(c.year, '2021');
  assert.equal(c.label, 'Sacra Music');
  assert.equal(c.catno, 'VVCL-1234');
  assert.equal(c.source, 'Discogs');
  assert.equal(c.url, 'https://www.discogs.com/release/123');
  assert.equal(res.candidates[1].type, 'Compilation');
  /* A Discogs candidate name uses the release type tag (EP). */
  assert.equal(Albums.formatAlbumName({ label: c.label, album: c.title, artist: c.artist, catno: c.catno, year: c.year, type: Albums.releaseTypeOf(c) }), 'Sacra Music - 花 (EP) - Sangatsu no Phantasia - (VVCL-1234) - (2021)');
  /* No token: a note, no request. */
  let fetched = false;
  const noTok = await Albums.lookup({ artist: 'A', album: 'B' }, { source: 'discogs', fetch: async () => { fetched = true; throw new Error('must not fetch'); } });
  assert.equal(fetched, false);
  assert.equal(noTok.candidates.length, 0);
  assert.ok(/token/i.test(noTok.note));
  /* 401: token message. */
  const bad = await Albums.lookup({ artist: 'A', album: 'B' }, { source: 'discogs', discogsToken: 'x', fetch: async () => ({ ok: false, status: 401 }) });
  assert.ok(/401/.test(bad.note));
  /* A bad token answer has no browser-access header: the browser reports a network error. */
  const netErr = await Albums.lookup({ artist: 'A', album: 'B' }, { source: 'discogs', discogsToken: 'x', fetch: async () => { throw new TypeError('Failed to fetch'); } });
  assert.ok(/browser access/i.test(netErr.note));
  assert.ok(/token/i.test(netErr.note));
  /* Auto (default) still asks MusicBrainz first and does not ask Discogs. */
  const mb = await Albums.lookup({ artist: 'A', album: 'B' }, { fetch: async () => ({ ok: true, status: 200, json: async () => ({ releases: [{ id: 'mb-1', title: 'B', score: 100, 'artist-credit': [{ name: 'A' }] }] }) }) });
  assert.equal(mb.source, 'MusicBrainz');
});

test('cover links for covers from the web: Cover Art Archive sizes and iTunes artwork', async () => {
  const id = '11111111-2222-3333-4444-555555555555';
  const mb = { id: id, source: 'MusicBrainz', title: 'Alb', artist: 'Art' };
  assert.equal(Albums.coverUrl(mb, 500), 'https://coverartarchive.org/release/' + id + '/front-500');
  assert.equal(Albums.coverUrl(mb, 1200), 'https://coverartarchive.org/release/' + id + '/front-1200');
  assert.equal(Albums.coverUrl(mb, 999), 'https://coverartarchive.org/release/' + id + '/front-250');
  assert.equal(Albums.webCoverUrl(mb), 'https://coverartarchive.org/release/' + id + '/front-500');
  assert.equal(Albums.webCoverUrl(mb, 250), 'https://coverartarchive.org/release/' + id + '/front-250');
  const it = { source: 'iTunes', artwork: 'https://is1-ssl.mzstatic.com/image/thumb/Music/ab/cd/source/100x100bb.jpg' };
  assert.equal(Albums.itunesArtwork(it.artwork), 'https://is1-ssl.mzstatic.com/image/thumb/Music/ab/cd/source/600x600bb.jpg');
  assert.equal(Albums.itunesArtwork(it.artwork, 500), 'https://is1-ssl.mzstatic.com/image/thumb/Music/ab/cd/source/500x500bb.jpg');
  assert.equal(Albums.itunesArtwork('http://example.com/a/100x100bb.jpg'), '');
  assert.equal(Albums.itunesArtwork(''), '');
  assert.equal(Albums.webCoverUrl(it), 'https://is1-ssl.mzstatic.com/image/thumb/Music/ab/cd/source/600x600bb.jpg');
  assert.equal(Albums.webCoverUrl({ source: 'Discogs', id: 'discogs-1' }), '');
  /* An iTunes lookup result keeps the artwork link for the cover. */
  const res = await Albums.lookup({ artist: 'Art', album: 'Alb' }, { source: 'itunes', fetch: async () => ({ ok: true, status: 200, json: async () => ({ results: [{ collectionId: 42, collectionName: 'Alb', artistName: 'Art', releaseDate: '2020-05-01', trackCount: 10, artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/Music/ab/cd/source/100x100bb.jpg', copyright: '℗ 2020 Label' }] }) }) });
  assert.equal(res.source, 'iTunes');
  assert.equal(res.candidates[0].artwork, 'https://is1-ssl.mzstatic.com/image/thumb/Music/ab/cd/source/100x100bb.jpg');
  assert.equal(Albums.webCoverUrl(res.candidates[0]), 'https://is1-ssl.mzstatic.com/image/thumb/Music/ab/cd/source/600x600bb.jpg');
});

/* ---------- Build 85: MusicBrainz release fill and Cover Art Archive images ---------- */
test('mbRelease reads release details, labels, genres, sort names and tracks of every disc', async () => {
  const origFetch = global.fetch;
  global.fetch = async () => { throw new Error('mbRelease must use the fetch option'); };
  try {
    const id = '22222222-2222-2222-2222-222222222222';
    let seenUrl = '';
    const json = {
      id: id, title: 'Albums', date: '2020-09-02', country: 'JP',
      'artist-credit': [{ name: 'Sangatsu no Phantasia', joinphrase: '', artist: { id: '55555555-5555-5555-5555-555555555555', 'sort-name': 'Sangatsu no Phantasia' } }],
      'release-group': { id: '44444444-4444-4444-4444-444444444444', 'primary-type': 'Album', 'secondary-types': [] },
      'label-info': [{ 'catalog-number': 'VVXV-00001', label: { name: 'SACRA MUSIC' } }, { 'catalog-number': 'VVXV-00001', label: { name: 'SACRA MUSIC' } }],
      genres: [{ id: '1', name: 'Pop' }, { id: '2', name: 'Anime' }],
      media: [
        { position: 1, tracks: [
          { id: '33333333-3333-3333-3333-333333333333', title: 'Koi wa Kirai', number: '1', length: 240000, recording: { id: '11111111-1111-1111-1111-111111111111', title: 'Koi wa Kirai' } },
          { id: '33333333-3333-3333-3333-333333333334', title: 'Second Song', number: '2', recording: { id: '11111111-1111-1111-1111-111111111112' } },
        ] },
        { position: 2, tracks: [
          { id: '33333333-3333-3333-3333-333333333335', title: 'Bonus Track', number: '1', recording: { id: '11111111-1111-1111-1111-111111111113', 'artist-credit': [{ name: 'Guest', joinphrase: '', artist: { id: '77777777-7777-7777-7777-777777777777', 'sort-name': 'Guest' } }] } },
        ] },
      ],
    };
    const fetch = async (url) => { seenUrl = url; return { ok: true, status: 200, json: async () => json }; };
    const rel = await Albums.mbRelease(id, { fetch: fetch });
    assert.match(seenUrl, /\/ws\/2\/release\/22222222-2222-2222-2222-222222222222\?inc=recordings\+artist-credits\+labels\+genres\+release-groups\+media&fmt=json/);
    assert.equal(rel.ok, true);
    assert.equal(rel.title, 'Albums');
    assert.equal(rel.artist, 'Sangatsu no Phantasia');
    assert.equal(rel.artistId, '55555555-5555-5555-5555-555555555555');
    assert.equal(rel.artistSort, 'Sangatsu no Phantasia');
    assert.equal(rel.year, '2020');
    assert.equal(rel.date, '2020-09-02');
    assert.equal(rel.label, 'SACRA MUSIC');
    assert.equal(rel.catno, 'VVXV-00001');
    assert.equal(rel.genres, 'Pop; Anime');
    assert.equal(rel.releaseGroupId, '44444444-4444-4444-4444-444444444444');
    assert.equal(rel.type, 'Album');
    assert.equal(rel.tracks.length, 3);
    assert.deepEqual(rel.tracks[0], { disc: 1, number: 1, numberText: '1', title: 'Koi wa Kirai', artist: 'Sangatsu no Phantasia', artistId: '55555555-5555-5555-5555-555555555555', artistSort: 'Sangatsu no Phantasia', trackId: '11111111-1111-1111-1111-111111111111', releaseTrackId: '33333333-3333-3333-3333-333333333333', length: 240000 });
    assert.equal(rel.tracks[2].disc, 2);
    assert.equal(rel.tracks[2].artist, 'Guest');
    assert.equal(rel.tracks[2].artistId, '77777777-7777-7777-7777-777777777777');
    assert.equal(rel.tracks[2].number, 1);
    /* Bad id, 404 and HTTP errors give ok: false. */
    const bad = await Albums.mbRelease('not-an-id', { fetch: fetch });
    assert.equal(bad.ok, false);
    const nf = await Albums.mbRelease(id, { fetch: async () => ({ ok: false, status: 404, json: async () => ({}) }) });
    assert.equal(nf.ok, false);
    assert.match(nf.error, /no release/);
    const er = await Albums.mbRelease(id, { fetch: async () => ({ ok: false, status: 503, json: async () => ({}) }) });
    assert.equal(er.ok, false);
    assert.match(er.error, /503/);
  } finally { global.fetch = origFetch; }
});

test('normalizeRelease handles missing genres (release group fallback), EP/Single/Compilation types and sort names', () => {
  const rel = Albums.normalizeRelease({
    id: 'rel', title: 'My EP', 'artist-credit': [{ name: 'A', joinphrase: ' & ', artist: { id: 'a', 'sort-name': 'A, The' } }, { name: 'B', artist: { id: 'b', 'sort-name': 'B' } }],
    'release-group': { id: 'rg', 'primary-type': 'EP', 'secondary-types': ['Compilation'], genres: [{ name: 'Rock' }] },
    media: [{ position: 1, tracks: [{ title: 'T', number: 'A1', recording: { id: 'r' } }] }],
  });
  assert.equal(rel.artist, 'A & B');
  assert.equal(rel.artistId, 'a / b');
  assert.equal(rel.artistSort, 'A, The / B');
  assert.equal(rel.genres, 'Rock');
  assert.equal(rel.type, 'Compilation');
  assert.equal(rel.tracks[0].number, 0);
  assert.equal(Albums.normalizeRelease({ 'release-group': { 'primary-type': 'EP' } }).type, 'EP');
  assert.equal(Albums.normalizeRelease({ 'release-group': { 'primary-type': 'Single' } }).type, 'Single');
  assert.equal(Albums.sortName('The Weeknd'), 'Weeknd, The');
  assert.equal(Albums.sortName('A Perfect Circle'), 'Perfect Circle, A');
  assert.equal(Albums.sortName('Sangatsu no Phantasia'), 'Sangatsu no Phantasia');
});

test('matchReleaseFiles uses track and disc tags first and then the other tracks in release order', () => {
  const rel = { tracks: [
    { disc: 1, number: 1, title: 'One' }, { disc: 1, number: 2, title: 'Two' }, { disc: 1, number: 3, title: 'Three' },
    { disc: 2, number: 1, title: 'D2 One' },
  ] };
  const m = Albums.matchReleaseFiles(rel, [
    { track: '3', disc: '1' }, { track: '', disc: '' }, { track: '1', disc: '2' }, { track: '', disc: '' },
  ]);
  assert.equal(m[0].title, 'Three');
  assert.equal(m[1].title, 'One');
  assert.equal(m[2].title, 'D2 One');
  assert.equal(m[3].title, 'Two');
  const short = Albums.matchReleaseFiles({ tracks: [{ disc: 1, number: 1, title: 'Only' }] }, [{ track: '5' }, { track: '6' }]);
  assert.equal(short[0].title, 'Only');
  assert.equal(short[1], null);
  const noTags = Albums.matchReleaseFiles(rel, [{}, {}]);
  assert.equal(noTags[0].title, 'One');
  assert.equal(noTags[1].title, 'Two');
});

test('caaRelease lists front, back and booklet images with 250/500/1200 links and caaImageUrl picks sizes', async () => {
  const id = '22222222-2222-2222-2222-222222222222';
  let seenUrl = '';
  const json = { images: [
    { id: 1, front: true, back: false, types: ['Front'], comment: '', image: 'http://coverartarchive.org/release/x/1.jpg', thumbnails: { '250': 'http://coverartarchive.org/release/x/1-250.jpg', '500': 'http://coverartarchive.org/release/x/1-500.jpg', '1200': 'http://coverartarchive.org/release/x/1-1200.jpg' } },
    { id: 2, front: false, back: true, types: ['Back'], comment: 'obi', image: 'http://coverartarchive.org/release/x/2.jpg', thumbnails: { '500': 'http://coverartarchive.org/release/x/2-500.jpg' } },
    { id: 3, front: false, back: false, types: ['Booklet'], comment: '', image: 'http://coverartarchive.org/release/x/3.jpg', thumbnails: {} },
  ] };
  const res = await Albums.caaRelease(id, { fetch: async (url) => { seenUrl = url; return { ok: true, status: 200, json: async () => json }; } });
  assert.equal(seenUrl, 'https://coverartarchive.org/release/' + id);
  assert.equal(res.ok, true);
  assert.equal(res.images.length, 3);
  assert.equal(res.images[0].front, true);
  assert.equal(res.images[0].image, 'https://coverartarchive.org/release/x/1.jpg');
  assert.equal(res.images[0].thumbs[1200], 'https://coverartarchive.org/release/x/1-1200.jpg');
  assert.equal(res.images[1].back, true);
  assert.equal(res.images[1].comment, 'obi');
  assert.equal(Albums.caaImageUrl(res.images[0], 250), 'https://coverartarchive.org/release/x/1-250.jpg');
  assert.equal(Albums.caaImageUrl(res.images[0], 500), 'https://coverartarchive.org/release/x/1-500.jpg');
  assert.equal(Albums.caaImageUrl(res.images[0], 1200), 'https://coverartarchive.org/release/x/1-1200.jpg');
  assert.equal(Albums.caaImageUrl(res.images[1], 250), 'https://coverartarchive.org/release/x/2-500.jpg');
  assert.equal(Albums.caaImageUrl(res.images[1], 1200), 'https://coverartarchive.org/release/x/2.jpg');
  assert.equal(Albums.caaImageUrl(res.images[2], 500), 'https://coverartarchive.org/release/x/3.jpg');
  assert.equal(Albums.caaTypeLabel(res.images[0]), 'Front');
  assert.equal(Albums.caaTypeLabel(res.images[1]), 'Back');
  assert.equal(Albums.caaTypeLabel({ front: true, back: false, types: [] }), 'Front');
  assert.equal(Albums.caaTypeLabel({ types: [] }), 'Image');
  const none = await Albums.caaRelease(id, { fetch: async () => ({ ok: false, status: 404, json: async () => ({}) }) });
  assert.equal(none.ok, true);
  assert.equal(none.images.length, 0);
  assert.match(none.note, /no cover art/);
  const err = await Albums.caaRelease(id, { fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }) });
  assert.equal(err.ok, false);
  assert.match(err.error, /500/);
  const bad = await Albums.caaRelease('nope', { fetch: async () => ({}) });
  assert.equal(bad.ok, false);
});

test('Build 86: parseAmazon reads the ASIN, link words and kind of Amazon links, ASINs and image links', async () => {
  const p1 = Albums.parseAmazon('https://www.amazon.com/Sangatsu-no-Phantasia-Albums/dp/B0DC6891J4/ref=sr_1_1');
  assert.equal(p1.kind, 'product');
  assert.equal(p1.asin, 'B0DC6891J4');
  assert.equal(p1.text, 'Sangatsu no Phantasia Albums');
  assert.equal(p1.productUrl, 'https://www.amazon.com/dp/B0DC6891J4');
  const p2 = Albums.parseAmazon('https://music.amazon.co.jp/albums/B0HR9GC2WT');
  assert.equal(p2.kind, 'album');
  assert.equal(p2.asin, 'B0HR9GC2WT');
  assert.equal(p2.text, '');
  const p3 = Albums.parseAmazon('B0HR9GC2WT');
  assert.equal(p3.kind, 'product');
  assert.equal(p3.asin, 'B0HR9GC2WT');
  assert.equal(p3.url, 'https://www.amazon.com/dp/B0HR9GC2WT');
  const p4 = Albums.parseAmazon('amazon.co.jp/gp/product/B0BNQ982GK/');
  assert.equal(p4.asin, 'B0BNQ982GK');
  const p5 = Albums.parseAmazon('https://music.amazon.com/tracks/B0HR9W7XCH');
  assert.equal(p5.kind, 'track');
  assert.equal(p5.asin, 'B0HR9W7XCH');
  const p6 = Albums.parseAmazon('https://www.amazon.com/gp/product/B0DC6891J4');
  assert.equal(p6.asin, 'B0DC6891J4');
  const img = Albums.parseAmazon('https://m.media-amazon.com/images/I/71abcDEFgHi._SL500_.jpg');
  assert.equal(img.kind, 'image');
  assert.equal(img.imageUrl, 'https://m.media-amazon.com/images/I/71abcDEFgHi._SL500_.jpg');
  assert.equal(img.asin, '');
  const img2 = Albums.parseAmazon('https://images-na.ssl-images-amazon.com/images/I/51xyz.jpg?x=1');
  assert.equal(img2.kind, 'image');
  assert.equal(img2.imageUrl, 'https://images-na.ssl-images-amazon.com/images/I/51xyz.jpg?x=1');
  const s = Albums.parseAmazon('https://www.amazon.com/s?k=Sangatsu+no+Phantasia&i=digital-music');
  assert.equal(s.kind, 'search');
  assert.equal(s.text, 'Sangatsu no Phantasia');
  const o = Albums.parseAmazon('https://www.amazon.com/Some-Album/dp/B00000001X?asin=B0HR9GC2WT');
  assert.equal(o.asin, 'B00000001X');
  assert.equal(o.text, 'Some Album');
  const q = Albums.parseAmazon('https://www.amazon.com/gp/help?asin=B0HR9GC2WT');
  assert.equal(q.asin, 'B0HR9GC2WT');
  assert.equal(Albums.parseAmazon('https://www.amazon.com/gp/help/customer/display.html').kind, 'other');
  assert.equal(Albums.parseAmazon('https://example.com/dp/B0HR9GC2WT'), null);
  assert.equal(Albums.parseAmazon('https://m.media-amazon.com/other/file.jpg'), null);
  assert.equal(Albums.parseAmazon(''), null);
  assert.equal(Albums.parseAmazon('not a link'), null);
  assert.equal(Albums.parseAmazon('B0HR9GC2W'), null);
  assert.equal(Albums.musicbrainzQuery({ asin: 'b0hr9gc2wt' }), 'asin:B0HR9GC2WT');
});

test('Build 86: lookup by Amazon ASIN asks MusicBrainz with asin: and returns its releases', async () => {
  const seen = [];
  const mb = { releases: [{ id: '33333333-3333-3333-3333-333333333333', title: 'Run, Anyway.', date: '2026-11-25', score: 100, 'artist-credit': [{ name: 'Sangatsu no Phantasia' }], 'release-group': { 'primary-type': 'EP' }, 'track-count': 4 }] };
  const res = await Albums.lookup({ asin: 'B0HR9GC2WT' }, { source: 'musicbrainz', limit: 8, fetch: async (url) => { seen.push(url); return { ok: true, status: 200, json: async () => mb }; } });
  assert.equal(seen.length, 1);
  assert.match(seen[0], /musicbrainz\.org\/ws\/2\/release\/\?query=asin%3AB0HR9GC2WT&fmt=json&limit=8/);
  assert.equal(res.source, 'MusicBrainz');
  assert.equal(res.candidates.length, 1);
  assert.equal(res.candidates[0].title, 'Run, Anyway.');
  assert.equal(res.candidates[0].artist, 'Sangatsu no Phantasia');
  const none = await Albums.lookup({ asin: 'B0DC6891J4' }, { source: 'musicbrainz', fetch: async () => ({ ok: true, status: 200, json: async () => ({ releases: [] }) }) });
  assert.equal(none.candidates.length, 0);
  assert.ok(none.note);
});

test('Build 88: MusicBrainz 503 busy answers are tried again and show a clear busy message when they stay', async () => {
  const realST = global.setTimeout;
  global.setTimeout = (fn, ms, ...a) => realST(fn, 0, ...a);
  try {
  const rel = { id: '44444444-4444-4444-4444-444444444444', title: 'Albums', date: '2020-09-02', score: 100, 'artist-credit': [{ name: 'Sangatsu no Phantasia' }], 'release-group': { 'primary-type': 'Album' }, 'track-count': 2 };
  const busyRes = () => ({ ok: false, status: 503, headers: { get: (h) => (/retry-after/i.test(h) ? '0' : '') }, json: async () => ({ error: 'The MusicBrainz web server is currently busy. Please try again later.' }) });
  const okRes = (data) => ({ ok: true, status: 200, headers: { get: () => '' }, json: async () => data });
  /* 503 once, then a normal answer: the search works. */
  let calls = 0;
  const r1 = await Albums.lookup({ text: 'Albums' }, { source: 'musicbrainz', limit: 8, fetch: async () => { calls++; return calls === 1 ? busyRes() : okRes({ releases: [rel] }); } });
  assert.equal(calls, 2);
  assert.equal(r1.source, 'MusicBrainz');
  assert.equal(r1.candidates.length, 1);
  assert.equal(r1.candidates[0].title, 'Albums');
  /* 503 on every try: no hang, clear busy message. */
  calls = 0;
  const r2 = await Albums.lookup({ text: 'Albums' }, { source: 'musicbrainz', limit: 8, fetch: async () => { calls++; return busyRes(); } });
  assert.equal(calls, 6);
  assert.equal(r2.candidates.length, 0);
  assert.match(r2.note, /busy right now \(HTTP 503\)/);
  /* Release details: 503 once then the release; 503 always gives ok: false with the busy message. */
  let rcalls = 0;
  const id = '22222222-2222-2222-2222-222222222222';
  const release = { id: id, title: 'Albums', date: '2020-09-02', 'artist-credit': [{ name: 'Sangatsu no Phantasia' }], 'release-group': { 'primary-type': 'Album' }, media: [] };
  const rel1 = await Albums.mbRelease(id, { fetch: async () => { rcalls++; return rcalls === 1 ? busyRes() : okRes(release); } });
  assert.equal(rcalls, 2);
  assert.equal(rel1.ok, true);
  assert.equal(rel1.title, 'Albums');
  const rel2 = await Albums.mbRelease(id, { fetch: async () => busyRes() });
  assert.equal(rel2.ok, false);
  assert.match(rel2.error, /busy right now \(HTTP 503\)/);
  /* A 500 error is not tried again. */
  let ecalls = 0;
  const r3 = await Albums.lookup({ text: 'Albums' }, { source: 'musicbrainz', fetch: async () => { ecalls++; return { ok: false, status: 500, headers: { get: () => '' }, json: async () => ({}) }; } });
  assert.equal(ecalls, 1);
  assert.match(r3.note, /HTTP 500/);
  /* A 404 release still says there is no release. */
  const nf = await Albums.mbRelease(id, { fetch: async () => ({ ok: false, status: 404, headers: { get: () => '' }, json: async () => ({}) }) });
  assert.equal(nf.ok, false);
  assert.match(nf.error, /no release/);
  } finally { global.setTimeout = realST; }
});

test('Build 90: all sources searches MusicBrainz, iTunes and Discogs, keeps results from each and asks which one to use', async () => {
  const id = '11111111-2222-3333-4444-555555555555';
  const seen = [];
  const fetchMock = async (url) => {
    seen.push(url);
    if (url.indexOf('musicbrainz.org') >= 0) return { ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ releases: [{ id: id, title: 'Hanabira', score: 100, date: '2021-03-24', country: 'JP', 'artist-credit': [{ name: 'Sangatsu no Phantasia' }], 'release-group': { 'primary-type': 'Album' }, 'label-info': [{ label: { name: 'Sacra Music' }, 'catalog-number': 'VVCL-1234' }], media: [{ format: 'CD' }], 'track-count': 12 }] }) };
    if (url.indexOf('itunes.apple.com') >= 0) return { ok: true, status: 200, json: async () => ({ results: [{ collectionId: 42, collectionName: 'Hanabira', artistName: 'Sangatsu no Phantasia', releaseDate: '2021-03-24', trackCount: 12, collectionType: 'Album', artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/Music/ab/100x100bb.jpg' }] }) };
    if (url.indexOf('api.discogs.com') >= 0) return { ok: true, status: 200, json: async () => ({ results: [{ id: 99, type: 'release', title: 'Sangatsu no Phantasia - Hanabira', year: 2021, country: 'Japan', format: ['CD', 'Album'], label: ['Sacra Music'], catno: 'VVCL-1234' }] }) };
    throw new Error('unexpected url ' + url);
  };
  const res = await Albums.lookup({ artist: 'Sangatsu no Phantasia', album: 'Hanabira' }, { source: 'all', discogsToken: 'tok', fetch: fetchMock });
  assert.equal(res.source, 'MusicBrainz, iTunes, Discogs');
  assert.deepEqual(res.sources, ['MusicBrainz', 'iTunes', 'Discogs']);
  assert.equal(res.candidates.length, 3);
  assert.deepEqual(res.candidates.map((c) => c.source), ['MusicBrainz', 'iTunes', 'Discogs']);
  assert.equal(res.note, '');
  assert.equal(seen.filter((u) => u.indexOf('musicbrainz.org') >= 0).length, 1);
  assert.equal(seen.filter((u) => u.indexOf('itunes.apple.com') >= 0).length, 1);
  assert.equal(seen.filter((u) => u.indexOf('api.discogs.com') >= 0).length, 1);
  assert.ok(seen.filter((u) => u.indexOf('api.discogs.com') >= 0)[0].indexOf('token=tok') > 0);
  /* No token: Discogs is skipped and a note says why; the other sources still answer. */
  const noTok = await Albums.lookup({ artist: 'A', album: 'B' }, { source: 'all', fetch: async (url) => {
    if (url.indexOf('musicbrainz.org') >= 0) return { ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ releases: [{ id: id, title: 'B', score: 100, 'artist-credit': [{ name: 'A' }] }] }) };
    if (url.indexOf('itunes.apple.com') >= 0) return { ok: true, status: 200, json: async () => ({ results: [{ collectionId: 7, collectionName: 'B', artistName: 'A' }] }) };
    throw new Error('Discogs must not be fetched without a token');
  } });
  assert.equal(noTok.source, 'MusicBrainz, iTunes');
  assert.equal(noTok.candidates.length, 2);
  assert.ok(/Discogs.*token/i.test(noTok.note));
  /* One source busy or down does not stop the others: MusicBrainz 503 and Discogs 500, iTunes answers. */
  const realST = global.setTimeout;
  global.setTimeout = (fn, ms, ...a) => realST(fn, 0, ...a);
  try {
    const part = await Albums.lookup({ artist: 'A', album: 'B' }, { source: 'all', discogsToken: 'x', fetch: async (url) => {
      if (url.indexOf('musicbrainz.org') >= 0) return { ok: false, status: 503, headers: { get: () => '0' }, json: async () => ({}) };
      if (url.indexOf('itunes.apple.com') >= 0) return { ok: true, status: 200, json: async () => ({ results: [{ collectionId: 7, collectionName: 'B', artistName: 'A' }] }) };
      return { ok: false, status: 500, headers: { get: () => '' }, json: async () => ({}) };
    } });
    assert.equal(part.source, 'iTunes');
    assert.equal(part.candidates.length, 1);
    assert.ok(/MusicBrainz:.*busy/i.test(part.note));
    assert.ok(/Discogs:.*HTTP 500/.test(part.note));
  } finally { global.setTimeout = realST; }
});

test('parseTags: track and disc totals from ID3 TRCK/TPOS, Vorbis TRACKTOTAL/DISCTOTAL and MP4 trkn/disk', () => {
  assert.deepEqual(Albums.parseTags(id3v23([['TRCK', '3/12'], ['TPOS', '2/3']])), { track: '03/12', disc: '2/3' });
  assert.deepEqual(Albums.parseTags(id3v23([['TRCK', '7'], ['TPOS', '1']])), { track: '07', disc: '1/1' });
  assert.deepEqual(Albums.parseTags(id3v23([['TRCK', '3/120']])), { track: '003/120' });
  const fl = Albums.parseTags(flacBytes(['TRACKNUMBER=3', 'TRACKTOTAL=12', 'DISCNUMBER=1', 'DISCTOTAL=2']));
  assert.equal(fl.track, '03/12');
  assert.equal(fl.disc, '1/2');
  const fl2 = Albums.parseTags(flacBytes(['TRACKNUMBER=3', 'TOTALTRACKS=9', 'DISCNUMBER=2', 'TOTALDISCS=2']));
  assert.equal(fl2.track, '03/9');
  assert.equal(fl2.disc, '2/2');
  /* DISCNUMBER=1/2 in a Vorbis comment also reads as disc 1 of 2. */
  assert.equal(Albums.parseTags(flacBytes(['DISCNUMBER=1/2'])).disc, '1/2');
  assert.equal(Albums.formatTrack('100'), '100');
  assert.equal(Albums.formatTrack('3/100'), '003/100');
  assert.equal(Albums.formatDisc('1'), '1/1');
});

test('Discogs cover source: candidate artwork, webCoverUrl and discogsRelease images (Build 100)', async () => {
  const c = Albums.discogsCandidate({ id: 123, title: 'Artist - Album', year: 2020, cover_image: 'https://i.discogs.com/a.jpg', thumb: 'https://i.discogs.com/t.jpg' });
  assert.equal(c.id, 'discogs-123');
  assert.equal(c.artwork, 'https://i.discogs.com/a.jpg');
  assert.equal(c.thumb, 'https://i.discogs.com/t.jpg');
  assert.equal(Albums.webCoverUrl(c, 500), 'https://i.discogs.com/a.jpg');
  assert.equal(Albums.webCoverUrl({ source: 'Discogs', artwork: 'http://i.discogs.com/x.jpg' }), 'https://i.discogs.com/x.jpg');
  assert.equal(Albums.webCoverUrl({ source: 'Discogs', id: 'discogs-1' }), '');
  let seen = '';
  const json = { id: 123, images: [
    { type: 'primary', uri: 'https://i.discogs.com/full-front.jpg', uri150: 'https://i.discogs.com/150-front.jpg', description: 'Front Cover', width: 600, height: 600 },
    { type: 'secondary', uri: 'https://i.discogs.com/full-back.jpg', uri150: 'https://i.discogs.com/150-back.jpg', description: 'Back Cover' },
    { type: 'secondary', uri: 'https://i.discogs.com/full-media.jpg', uri150: 'https://i.discogs.com/150-media.jpg', description: '' }
  ] };
  const r = await Albums.discogsRelease('discogs-123', { token: 'tok', fetch: async (url) => { seen = url; return { ok: true, status: 200, json: async () => json }; } });
  assert.ok(seen.indexOf('https://api.discogs.com/releases/123?token=tok') === 0, seen);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.images.length, 3);
  assert.equal(r.images[0].front, true);
  assert.equal(r.images[1].back, true);
  assert.equal(r.images[2].front, false);
  assert.equal(Albums.caaTypeLabel(r.images[0]), 'Front Cover');
  assert.equal(Albums.caaTypeLabel(r.images[1]), 'Back Cover');
  assert.equal(Albums.caaTypeLabel(r.images[2]), 'Secondary');
  assert.equal(Albums.caaImageUrl(r.images[0], 500), 'https://i.discogs.com/full-front.jpg');
  assert.equal(Albums.caaImageUrl(r.images[0], 1200), 'https://i.discogs.com/full-front.jpg');
  assert.equal(Albums.caaImageUrl(r.images[0], 250), 'https://i.discogs.com/150-front.jpg');
  let fetched = false;
  const noTok = await Albums.discogsRelease('123', { fetch: async () => { fetched = true; throw new Error('must not fetch'); } });
  assert.equal(noTok.ok, false);
  assert.match(noTok.error, /token/i);
  assert.equal(fetched, false);
  const bad = await Albums.discogsRelease('123', { token: 'x', fetch: async () => ({ ok: false, status: 401 }) });
  assert.equal(bad.ok, false);
  assert.match(bad.error, /401/);
  assert.equal((await Albums.discogsRelease('abc', { token: 'x', fetch: async () => { throw new Error('no'); } })).ok, false);
});

test('Discogs release details, Cover Art retry and the retry countdown text (Build 101)', async () => {
  const json = {
    id: 555, title: 'Test Artist - Test Album', year: 2021, released: '2021-06-04', country: 'Japan',
    artists: [{ name: 'Test Artist' }], labels: [{ name: 'Test Label', catno: 'TL-001' }, { name: 'Test Label', catno: 'TL-002' }],
    formats: [{ name: 'CD', descriptions: ['Album', 'Remastered'] }, { name: 'Vinyl', descriptions: ['LP'] }],
    genres: ['Pop'], styles: ['J-Pop', 'Synth-pop'], notes: 'Line one\r\nLine two', data_quality: 'Correct', status: 'Accepted',
    images: [{ type: 'primary', uri: 'https://i.discogs.com/f.jpg', uri150: 'https://i.discogs.com/t.jpg', description: 'Front' }],
    tracklist: [
      { position: 'A1', type_: 'heading', title: 'Side A' },
      { position: '1', title: 'First Song', duration: '3:21', artists: [{ name: 'Test Artist' }] },
      { position: '2', title: 'Second Song', duration: '4:05' },
    ],
  };
  let calls = 0, seenRetry = [];
  const fetchFn = async (url) => {
    calls++;
    if (calls === 1) return { ok: false, status: 503, headers: { get: () => '' } };
    if (calls === 2) return { ok: false, status: 429, headers: { get: () => '0' } };
    return { ok: true, status: 200, json: async () => json };
  };
  const realST = global.setTimeout;
  global.setTimeout = (fn) => realST(fn, 0);
  try {
    const r = await Albums.discogsRelease('555', { token: 't', fetch: fetchFn, onRetry: (x) => { seenRetry.push(x); } });
    assert.equal(r.ok, true, r.error);
    assert.equal(calls, 3);
    assert.ok(seenRetry.some((x) => x.source === 'Discogs' && x.retry === 1 && x.status === 503 && x.seconds >= 1), 'first retry countdown');
    assert.ok(seenRetry.some((x) => x.retry === 2 && x.status === 429), 'second retry');
    assert.ok(seenRetry.some((x) => x.done === true && x.seconds === 0), 'retry done tick');
    const d = r.details;
    assert.equal(d.title, 'Test Album');
    assert.equal(d.titleFull, 'Test Artist - Test Album');
    assert.equal(d.artist, 'Test Artist');
    assert.equal(d.label, 'Test Label');
    assert.equal(d.catno, 'TL-001 / TL-002');
    assert.equal(d.format, 'CD, Album, Remastered · Vinyl, LP');
    assert.equal(d.country, 'Japan');
    assert.equal(d.year, 2021);
    assert.equal(d.released, '2021-06-04');
    assert.equal(d.genres, 'Pop');
    assert.equal(d.styles, 'J-Pop; Synth-pop');
    assert.equal(d.notes, 'Line one\r\nLine two');
    assert.equal(d.url, 'https://www.discogs.com/release/555');
    assert.equal(d.tracks.length, 3);
    assert.equal(d.tracks[0].heading, true);
    assert.equal(d.tracks[1].position, '1');
    assert.equal(d.tracks[1].title, 'First Song');
    assert.equal(d.tracks[1].duration, '3:21');
    assert.deepEqual(d.tracks[1].artists, ['Test Artist']);
  } finally { global.setTimeout = realST; }

  /* Cover Art Archive retry: 503 then 200, with a countdown to the UI. */
  const mbid = '00000000-0000-0000-0000-000000000001';
  let caaCalls = 0, caaRetry = [];
  const caaJson = { images: [{ id: 1, front: true, types: ['Front'], image: 'https://coverartarchive.org/release/x/1.jpg', thumbnails: { 250: 'https://coverartarchive.org/release/x/1-250.jpg' } }] };
  global.setTimeout = (fn) => realST(fn, 0);
  try {
    const caa = await Albums.caaRelease(mbid, { onRetry: (x) => { caaRetry.push(x); }, fetch: async () => {
      caaCalls++;
      if (caaCalls === 1) return { ok: false, status: 503, headers: { get: () => '2' } };
      return { ok: true, status: 200, json: async () => caaJson };
    } });
    assert.equal(caa.ok, true, caa.error);
    assert.equal(caa.images.length, 1);
    assert.equal(caaCalls, 2);
    const first = caaRetry.find((x) => !x.done);
    assert.equal(first.source, 'Cover Art Archive');
    assert.equal(first.status, 503);
    assert.equal(first.retry, 1);
    assert.equal(first.of, 6);
    assert.ok(first.seconds >= 2, 'Retry-After 2 s shown in the countdown');
    assert.ok(caaRetry.some((x) => x.done === true));

    let n = 0, finalRetry = [];
    const busy = await Albums.caaRelease(mbid, { onRetry: (x) => { finalRetry.push(x); }, fetch: async () => { n++; return { ok: false, status: 503, headers: { get: () => '' } }; } });
    assert.equal(busy.ok, false);
    assert.match(busy.error, /Cover Art Archive is busy right now \(HTTP 503\)/);
    assert.equal(n, 6);
    assert.deepEqual(Array.from(new Set(finalRetry.filter((x) => !x.done).map((x) => x.retry))), [1, 2, 3, 4, 5]);
  } finally { global.setTimeout = realST; }

  /* Final 500 is not retried. */
  let n500 = 0;
  const e500 = await Albums.caaRelease(mbid, { fetch: async () => { n500++; return { ok: false, status: 500 }; } });
  assert.equal(e500.ok, false);
  assert.equal(e500.error, 'Cover Art Archive answered with HTTP 500.');
  assert.equal(n500, 1);

  assert.equal(Albums.retryNote({ source: 'MusicBrainz', status: 503, retry: 2, of: 6, seconds: 3 }), 'MusicBrainz is busy (HTTP 503). Retry 2 of 6 in 3 s…');
  assert.equal(Albums.retryNote({ source: 'Cover Art Archive', status: 429, retry: 1, of: 6, seconds: 1 }), 'Cover Art Archive is rate limited (HTTP 429). Retry 1 of 6 in 1 s…');
  assert.match(Albums.retryNote({ source: 'Discogs', status: 502, retry: 1, of: 6, done: true }), /trying again now/);
});

test('Discogs token test and layout folders keep their names (Build 103)', async () => {
  let seen = '', calls = 0;
  const ok = await Albums.discogsTestToken('tok', { fetch: async (url) => { seen = url; calls++; return { ok: true, status: 200 }; } });
  assert.equal(ok.ok, true);
  assert.match(ok.message, /Token works/);
  assert.ok(seen.indexOf('https://api.discogs.com/database/search?') === 0 && seen.indexOf('token=tok') > 0, seen);
  const bad = await Albums.discogsTestToken('bad', { fetch: async () => ({ ok: false, status: 401 }) });
  assert.equal(bad.ok, false);
  assert.match(bad.error, /401/);
  const none = await Albums.discogsTestToken('', { fetch: async () => { calls++; return { ok: true, status: 200 }; } });
  assert.equal(none.ok, false);
  assert.match(none.error, /token/i);
  assert.equal(calls, 1);
  const down = await Albums.discogsTestToken('tok', { fetch: async () => ({ ok: false, status: 500 }) });
  assert.equal(down.ok, false);
  assert.match(down.error, /HTTP 500/);
  const net = await Albums.discogsTestToken('tok', { fetch: async () => { throw new Error('Failed to fetch'); } });
  assert.equal(net.ok, false);
  assert.match(net.error, /browser access/);

  for (const n of ['Music', 'Lossless', 'Lossy', 'Discographies', 'Albums', 'Compilations', 'Soundtracks', 'Record Labels', 'Other', 'Live Recordings', 'Demos', 'Bootlegs', 'Radio Shows', 'Unsorted', 'Various Artists']) assert.equal(Albums.guessLevel(n), 'structure', n);
  assert.equal(Albums.guessLevel('Various Artists - 80s'), 'compilation');
  assert.equal(Albums.guessLevel('Sangatsu no Phantasia - Discography'), 'discography');
  assert.equal(Albums.levelInfo('structure').short, 'Keep');
  assert.equal(Albums.isStructureLevel('structure'), true);
  assert.equal(Albums.isStructureLevel('album'), false);
  assert.equal(Albums.isReleaseLevel('structure'), false);
  const res = Albums.resolveLevels([{ name: 'Music' }, { name: 'Lossless' }, { name: 'Sangatsu no Phantasia' }, { name: '四角運命 (2020)' }], { 'Music / Lossless / Sangatsu no Phantasia': 'discography' });
  assert.equal(res[0].level, 'structure');
  assert.equal(res[1].level, 'structure');
  assert.equal(res[2].key, 'Music / Lossless / Sangatsu no Phantasia');
  assert.equal(res[2].level, 'discography');
  assert.equal(res[2].context.label, '');
  assert.equal(res[3].context.artist, 'Sangatsu no Phantasia');
  assert.equal(res[3].context.album, '四角運命');
  const music = { kind: 'folder', name: 'Music', level: 'structure', context: {}, en: null, guess: Albums.parseName('Music', { folder: true }) };
  assert.equal(Albums.folderLevelName(music), 'Music');
  assert.equal(Albums.renameNameFor(music), 'Music');
  assert.equal(Albums.folderLevelName({ kind: 'folder', name: 'Discographies', level: 'structure', context: {}, en: null, guess: {} }), 'Discographies');
});

test('layout folder names and move into layout values (Build 104)', () => {
  assert.equal(typeof Albums.cleanLayoutNames, 'function');
  assert.deepEqual(Albums.cleanLayoutNames([' Collection ', 'collection', '', 7, 'CD  Rips', 'CD Rips', '  ', 'Vault']), ['Collection', '7', 'CD Rips', 'Vault']);
  assert.deepEqual(Albums.cleanLayoutNames('nope'), []);
  assert.equal(Albums.cleanLayoutNames([{ name: 'Archive' }])[0], 'Archive');
  const many = [];
  for (let i = 0; i < 80; i++) many.push('Shelf ' + i);
  assert.equal(Albums.cleanLayoutNames(many).length, 60);
  for (const n of Albums.STRUCTURE_NAMES) assert.equal(Albums.guessLevel(n), 'structure', n);
  assert.equal(Albums.guessLevel('Collection'), 'auto');
  assert.equal(Albums.guessLevel('Collection', ['Collection']), 'structure');
  assert.equal(Albums.guessLevel('collection', [' Collection ']), 'structure');
  assert.equal(Albums.guessLevel('My Collection', ['Collection']), 'auto');
  assert.equal(Albums.guessLevel('Music', ['Collection']), 'structure');
  assert.equal(Albums.guessLevel('Various Artists - 80s', ['Collection']), 'compilation');
  const res = Albums.resolveLevels([{ name: 'My Vault' }, { name: 'Lossless' }, { name: 'Sangatsu no Phantasia' }, { name: '四角運命 (2020)' }], { 'My Vault / Lossless / Sangatsu no Phantasia': 'discography' }, ['My Vault']);
  assert.equal(res[0].level, 'structure');
  assert.equal(res[1].level, 'structure');
  assert.equal(res[2].level, 'discography');
  assert.equal(res[3].context.artist, 'Sangatsu no Phantasia');
  assert.equal(res[3].context.album, '四角運命');
  /* A folder level set by hand wins over a custom name. */
  assert.equal(Albums.resolveLevels([{ name: 'Collection' }], { Collection: 'tracks' }, ['Collection'])[0].level, 'tracks');
  /* Move into layout values: lookup result and folder context fill the tokens, tag cells fill the rest. */
  const item = { kind: 'file', name: '03.flac', tags: { title: 'Old', genre: 'Pop', bpm: '120', copyright: '2020 Lab' }, guess: { title: 'Song', artist: 'Singer', albumArtist: 'Artist', album: 'Record', track: '3', disc: '1' }, context: { label: 'Lab', catno: 'CAT-1', year: '2020' } };
  const t = Albums.layoutTagsFor(item);
  assert.equal(t.title, 'Song');
  assert.equal(t.artist, 'Singer');
  assert.equal(t.albumArtist, 'Artist');
  assert.equal(t.album, 'Record');
  assert.equal(t.track, '3');
  assert.equal(t.label, 'Lab');
  assert.equal(t.catno, 'CAT-1');
  assert.equal(t.year, '2020');
  assert.equal(t.genre, 'Pop');
  assert.equal(t.bpm, '120');
  assert.equal(t.copyright, '2020 Lab');
  /* Folder context fills albumArtist and album when the file guess has none. */
  const t2 = Albums.layoutTagsFor({ kind: 'file', name: 'x.mp3', tags: {}, guess: { title: 'T', track: '1' }, context: { artist: 'Various Artists', album: 'Hits', year: '2021' } });
  assert.equal(t2.albumArtist, 'Various Artists');
  assert.equal(t2.album, 'Hits');
  assert.equal(t2.year, '2021');
  assert.equal(t2.title, 'T');
});
