'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Org = require('../js/organize/core.js');
const Tw = require('../js/tagwrite.js');

const track = (path, tags, lossless = true) => ({ path, tags, lossless });
const song = (artist, album, year, n, title) => ({ artist, album, year, track: String(n), title });
const to = (res, from) => res.rows.find((r) => r.from === from).to;

test('a discography collection: artist folders get the year range and covers move with their album', () => {
  const res = Org.plan({
    name: 'Discographies', type: 'discographies',
    files: [
      track('erasure/wild/a.flac', song('Erasure', 'Wild!', '1989', 1, 'Piano Song')),
      track('erasure/wild/cover.jpg', {}),
      track('erasure/wild/Scans/back.jpg', {}),
      track('erasure/chorus/b.flac', song('Erasure', 'Chorus', '1991', 2, 'Siren')),
      track('erasure/artist.jpg', {}),
    ],
  });
  assert.equal(to(res, 'erasure/wild/a.flac'), 'Erasure (1989-1991) - Discography/(1989) Wild!/01 - Piano Song.flac');
  assert.equal(to(res, 'erasure/wild/cover.jpg'), 'Erasure (1989-1991) - Discography/(1989) Wild!/cover.jpg');
  assert.equal(to(res, 'erasure/wild/Scans/back.jpg'), 'Erasure (1989-1991) - Discography/(1989) Wild!/Scans/back.jpg');
  assert.equal(to(res, 'erasure/artist.jpg'), 'Erasure (1989-1991) - Discography/artist.jpg');
});

test('sorting into the music root: codec group, new year range renames the folder already there', () => {
  const old = 'Lossless/Discographies/Erasure (1989) - Discography/(1989) Wild!/01 - Piano Song.flac';
  const res = Org.plan({
    name: 'incoming', type: 'mixed', into: true, outside: true, existing: [old],
    files: [track('x/01.flac', song('Erasure', 'Chorus', '1991', 1, 'Siren')), track('y/01.mp3', song('Yazoo', 'You and Me Both', '1983', 1, 'Nobody'), false), track('z/noise.mp3', {}, false)],
  });
  assert.equal(to(res, 'x/01.flac'), 'Lossless/Discographies/Erasure (1989-1991) - Discography/(1991) Chorus/01 - Siren.flac');
  assert.equal(to(res, old), 'Lossless/Discographies/Erasure (1989-1991) - Discography/(1989) Wild!/01 - Piano Song.flac');
  assert.equal(to(res, 'y/01.mp3'), 'Lossy/Albums/Yazoo - Albums/(1983) You and Me Both/01 - Nobody.mp3');
  assert.equal(to(res, 'z/noise.mp3'), 'Other/Unsorted/incoming/z/noise.mp3');
});

test('re-checking a sorted root keeps categories and moves only what is out of place', () => {
  const ok = 'Lossless/Compilations/(1992) Pop! - Compilations/01 - Erasure - Sometimes.flac';
  const wrong = 'Lossless/Albums/Yazoo - Albums/(1982) Upstairs/01 - Dont Go.mp3';
  const res = Org.plan({
    name: 'Music', type: 'root',
    files: [track(ok, song('Erasure', 'Pop!', '1992', 1, 'Sometimes')), track(wrong, song('Yazoo', 'Upstairs', '1982', 1, 'Dont Go'), false)],
  });
  assert.deepEqual(res.rows.map((r) => r.status), ['ok', 'move']);
  assert.equal(to(res, wrong), 'Lossy/Albums/Yazoo - Albums/(1982) Upstairs/01 - Dont Go.mp3');
  /* The same tree picked as "mixed" must not read Other/Unsorted as an artist and album. */
  const loose = Org.plan({ name: 'Music', type: 'mixed', files: [track('Other/Unsorted/noise.mp3', {}, false)] });
  assert.equal(loose.rows[0].to, 'Other/Unsorted/noise.mp3');
});

test('labels, overrides, disc folders and name clashes', () => {
  const files = [
    track('MGM/Judy/Hits/CD1/a.flac', song('Judy', 'Hits', '1950', 1, 'A')),
    track('MGM/Judy/Hits/CD2/b.flac', song('Judy', 'Hits', '1950', 1, 'A')),
  ];
  const res = Org.plan({ name: 'Labels', type: 'labels', files });
  assert.deepEqual(res.rows.map((r) => r.to), ['MGM - Music Labels/Judy/(1950) Hits/1-01 - A.flac', 'MGM - Music Labels/Judy/(1950) Hits/2-01 - A.flac']);
  const key = res.releases[0].key;
  assert.match(Org.plan({ name: 'Labels', type: 'mixed', files, categories: { [key]: 'live' } }).rows[0].to, /^Other\/Live Recordings\/Judy - Live Recordings\//);
  const clash = Org.plan({ name: 'A', type: 'albums', files: [track('p/1.flac', song('Q', 'R', '2000', 1, 'S')), track('o/1.flac', song('Q', 'R', '2000', 1, 'S'))] });
  assert.deepEqual(clash.rows.map((r) => r.status), ['move', 'conflict']);
});

test('one artist folder is tidied inside; name formats can change case and text', () => {
  const config = Org.defaultConfig();
  config.categories.discographies.mask = '%artist% - %suffix%/$upper(%album%) [%year%]/$num(%track%,2). $replace(%title%,_, )';
  const res = Org.plan({ name: 'Erasure', type: 'artist', config, files: [track('wild/a.flac', { album: 'Wild!', year: '1989', track: '3', title: 'Blue_Savannah' })] });
  assert.equal(res.rows[0].to, 'WILD! [1989]/03. Blue Savannah.flac');
  assert.equal(Tw.namesFromMask('$title(%artist%)/$left(%title%,3)', { artist: 'DEPECHE MODE', title: 'Shake' }, '.mp3'), 'Depeche Mode/Sha.mp3');
});

test('skeleton lists both codec groups and Other; imported settings are cleaned', () => {
  const dirs = Org.skeleton(Org.cleanConfig({ lossless: '../x/Hi', categories: { labels: { folder: 'Music Labels', mask: '' } } }));
  assert.ok(dirs.every((d) => d.split('/').every((s) => s && s !== '..')), 'no path traversal');
  assert.ok(dirs.includes('Lossy/Music Labels') && dirs.includes('Other/Unsorted'));
});

test('ALAC and AAC in .m4a are told apart by the sample description', async () => {
  const box = (type, ...kids) => { const body = Buffer.concat(kids); const h = Buffer.alloc(8); h.writeUInt32BE(8 + body.length, 0); h.write(type, 4, 'latin1'); return Buffer.concat([h, body]); };
  const m4a = (codec) => new Blob([box('ftyp', Buffer.alloc(8)), box('mdat', Buffer.alloc(100)), box('moov', box('trak', box('mdia', box('minf', box('stbl', box('stsd', Buffer.alloc(8), box(codec, Buffer.alloc(20))))))))]);
  assert.equal(await Org.isLossless(m4a('alac'), 'a.m4a'), true);
  assert.equal(await Org.isLossless(m4a('mp4a'), 'a.m4a'), false);
});
