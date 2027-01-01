'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const TF = require('../js/testfiles.js');
const Types = require('../js/types.js');
const I = require('../js/identify.js');
const Zip = require('../js/zip.js');
const Tw = require('../js/tagwrite.js');
const Albums = require('../js/albums.js');
const Midi = require('../js/midi.js');
const Bpm = require('../js/bpm.js');

let cached = null;
const all = async () => { if (!cached) cached = await TF.makeAll(); return cached; };
const sample = async (ext, how) => (await all()).find((s) => s.ext === ext && (!how || s.how === how));
const ab = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const text = (b) => new TextDecoder().decode(b);

function riffChunks(bytes) {
  const out = {};
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = 12;
  while (p + 8 <= bytes.length) {
    const id = String.fromCharCode(bytes[p], bytes[p + 1], bytes[p + 2], bytes[p + 3]);
    const size = dv.getUint32(p + 4, true);
    if (!out[id]) out[id] = { off: p + 8, size };
    p += 8 + size + (size & 1);
  }
  return out;
}

test('test files cover every supported extension and pass the detector', async () => {
  const list = await all();
  assert.equal(list.length, 610);
  assert.equal(list.length, TF.count(Types.types));
  const names = list.map((s) => s.name);
  assert.equal(new Set(names).size, names.length, 'file names are unique');
  for (const s of list) {
    assert.ok(s.size > 0 && s.bytes.length === s.size, s.name + ' has bytes');
    assert.ok(s.mime, s.name + ' has a MIME type');
    const v = I.identify(s.bytes, s.name);
    if (s.how === 'alias') {
      const t = Types.types.find((x) => x.ext === s.ext && x.how === 'alias');
      assert.equal(I.canonExt(v.ext), I.canonExt(t.aliasOf), s.name + ' alias');
    } else {
      assert.equal(v.ext, s.ext, s.name + ' is found as ' + v.ext + ' (' + v.evidence + ')');
    }
    assert.equal(v.nameMatches, true, s.name + ' name agrees');
  }
  assert.equal((await sample('ts', 'bytes')).name, 'test-bytes.ts');
  assert.equal((await sample('ts', 'text')).name, 'test-text.ts');
  assert.equal((await sample('bmp')).name, 'test.bmp');
  assert.equal((await sample('txt')).name, 'test.txt');
  const once = await TF.build(Types.types.find((x) => x.ext === 'bmp' && x.how === 'bytes'));
  assert.deepEqual(Array.from(once.bytes), Array.from((await sample('bmp')).bytes), 'building is repeatable');
  assert.equal(TF.has({ ext: 'tga', how: 'name' }), false);
  assert.equal(await TF.build({ ext: 'tga', how: 'name' }), null);
});

test('BMP test file is a real 64 x 40 picture', async () => {
  const s = await sample('bmp');
  assert.equal(s.size, 7734);
  assert.equal(text(s.bytes.subarray(0, 2)), 'BM');
  const dv = new DataView(ab(s.bytes));
  assert.equal(dv.getUint32(2, true), 7734, 'file size in header');
  assert.equal(dv.getUint32(10, true), 54, 'pixel data offset');
  assert.equal(dv.getUint32(14, true), 40, 'BITMAPINFOHEADER');
  assert.equal(dv.getInt32(18, true), 64, 'width');
  assert.equal(dv.getInt32(22, true), 40, 'height');
  assert.equal(dv.getUint16(26, true), 1, 'planes');
  assert.equal(dv.getUint16(28, true), 24, 'bits per pixel');
  const row = Math.ceil(64 * 3 / 4) * 4;
  assert.equal(dv.getUint32(34, true), row * 40, 'pixel bytes');
  assert.equal(54 + row * 40, s.size, 'no bytes after the pixels');
  const info = Tw.imageInfo(s.bytes, 'image/bmp');
  assert.deepEqual([info.width, info.height, info.depth, info.mime], [64, 40, 24, 'image/bmp']);
  /* Positive height = bottom row first: hills at the start, sky at the end. */
  const bottom = s.bytes.subarray(54, 57);
  const top = s.bytes.subarray(54 + row * 39, 54 + row * 39 + 3);
  assert.ok(bottom[1] > bottom[0] && bottom[1] > bottom[2], 'bottom-left is a green hill');
  assert.ok(top[0] > top[1] && top[0] > top[2], 'top-left is blue sky');
});

test('PNG and GIF test files are real pictures', async () => {
  const p = await sample('png');
  assert.deepEqual(Array.from(p.bytes.subarray(0, 8)), [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
  const dv = new DataView(ab(p.bytes));
  assert.equal(dv.getUint32(16), 64, 'PNG width');
  assert.equal(dv.getUint32(20), 40, 'PNG height');
  assert.equal(p.bytes[25], 2, '8-bit RGB');
  assert.equal(text(p.bytes.subarray(p.size - 8, p.size - 4)), 'IEND');
  const pi = Tw.imageInfo(p.bytes, 'image/png');
  assert.deepEqual([pi.width, pi.height, pi.mime], [64, 40, 'image/png']);
  const g = await sample('gif');
  assert.equal(text(g.bytes.subarray(0, 6)), 'GIF89a');
  const gi = Tw.imageInfo(g.bytes, 'image/gif');
  assert.deepEqual([gi.width, gi.height, gi.mime], [1, 1, 'image/gif']);
});

test('WAV test file is real 120 BPM music with tags and a BMP cover', async () => {
  const s = await sample('wav');
  assert.equal(text(s.bytes.subarray(0, 4)), 'RIFF');
  assert.equal(text(s.bytes.subarray(8, 12)), 'WAVE');
  assert.equal(new DataView(ab(s.bytes)).getUint32(4, true) + 8, s.size, 'RIFF size matches the file');
  const chunks = riffChunks(s.bytes);
  const fmt = chunks['fmt '];
  assert.ok(fmt && chunks.data, 'fmt and data chunks');
  const dv = new DataView(ab(s.bytes));
  assert.equal(dv.getUint16(fmt.off, true), 1, 'PCM');
  assert.equal(dv.getUint16(fmt.off + 2, true), 1, 'mono');
  assert.equal(dv.getUint32(fmt.off + 4, true), 11025, 'sample rate');
  assert.equal(dv.getUint16(fmt.off + 14, true), 16, '16-bit samples');
  assert.equal(chunks.data.size, 8 * 11025 * 2, '8 seconds of PCM data');
  const pcm = new Float32Array(chunks.data.size / 2);
  for (let i = 0; i < pcm.length; i++) pcm[i] = dv.getInt16(chunks.data.off + i * 2, true) / 32768;
  assert.ok(pcm.some((v) => v !== 0), 'audio is not silent');
  const bpm = Bpm.analyze(pcm, 11025);
  assert.equal(bpm.ok, true);
  assert.equal(bpm.bpm, 120);
  const tags = Albums.parseTags(ab(s.bytes));
  assert.equal(tags.title, 'FileCraft test tone');
  assert.equal(tags.artist, 'FileCraft');
  assert.equal(tags.album, 'Test signals');
  assert.equal(tags.year, '2027');
  assert.equal(tags.bpm, '120');
  const cov = Tw.readCover(s.bytes);
  assert.equal(cov.ok, true);
  assert.equal(cov.format, 'WAV (ID3v2)');
  assert.equal(cov.cover.mime, 'image/bmp');
  assert.equal(cov.cover.width, 64);
  assert.equal(cov.cover.height, 40);
  assert.equal(cov.cover.bytes.length, 7734);
});

test('AIFF test file is real music with tags and a BMP cover', async () => {
  const s = await sample('aiff');
  assert.equal(text(s.bytes.subarray(0, 4)), 'FORM');
  assert.equal(text(s.bytes.subarray(8, 12)), 'AIFF');
  const dv = new DataView(ab(s.bytes));
  assert.equal(dv.getUint32(4, false) + 8, s.size, 'FORM size matches the file');
  assert.equal(text(s.bytes.subarray(12, 16)), 'COMM');
  assert.equal(dv.getUint16(20, false), 1, 'mono');
  assert.equal(dv.getUint32(22, false), 8 * 11025, 'frames');
  assert.equal(dv.getUint16(26, false), 16, '16-bit samples');
  const tags = Albums.parseTags(ab(s.bytes));
  assert.equal(tags.title, 'FileCraft test tone');
  assert.equal(tags.artist, 'FileCraft');
  assert.equal(tags.bpm, '120');
  const cov = Tw.readCover(s.bytes);
  assert.equal(cov.ok, true);
  assert.equal(cov.format, 'AIFF (ID3v2)');
  assert.equal(cov.cover.mime, 'image/bmp');
  assert.equal(cov.cover.width, 64);
  assert.equal(cov.cover.height, 40);
});

test('MIDI test file is a real format 1 music file at 120 BPM in 4/4', async () => {
  const s = await sample('mid');
  assert.equal(text(s.bytes.subarray(0, 4)), 'MThd');
  const r = Midi.parse(s.bytes);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.format, 1);
  assert.equal(r.tracks.length, 3);
  assert.equal(r.bpm, 120);
  assert.deepEqual(r.timeSignature, { num: 4, den: 4 });
  assert.equal(r.notes.length, 24);
  assert.deepEqual(r.programs, [0, 32]);
});

test('MP3 test file is a real file with ID3 tags and a BMP cover', async () => {
  const s = await sample('mp3');
  assert.ok(s.size > 2114, 'tags and cover were added to the real MP3');
  const tags = Albums.parseTags(ab(s.bytes));
  assert.equal(tags.title, 'FileCraft test tone');
  assert.equal(tags.artist, 'FileCraft');
  assert.equal(tags.album, 'Test signals');
  assert.equal(tags.year, '2027');
  assert.equal(tags.bpm, '120');
  const cov = Tw.readCover(s.bytes);
  assert.equal(cov.ok, true);
  assert.equal(cov.format, 'MP3 (ID3v2)');
  assert.equal(cov.cover.mime, 'image/bmp');
  assert.equal(cov.cover.width, 64);
  assert.equal(cov.cover.height, 40);
});

test('ZIP package test files are real ZIP archives', async () => {
  const list = await all();
  const pkgs = list.filter((s) => s.how === 'bytes' && Types.types.find((t) => t.ext === s.ext && t.how === 'bytes').how === 'bytes');
  const zips = [];
  for (const t of Types.types) {
    if (t.how !== 'bytes') continue;
    const s = pkgs.find((x) => x.ext === t.ext);
    if (!s) continue;
    if (s.bytes[0] === 0x50 && s.bytes[1] === 0x4B && s.bytes[2] === 0x03 && s.bytes[3] === 0x04) zips.push(s);
  }
  assert.ok(zips.length >= 31, 'at least 31 ZIP packages, got ' + zips.length);
  for (const s of zips) {
    const z = Zip.read(s.bytes);
    assert.ok(z.count > 0, s.name + ' has entries');
  }
  const pick = async (ext) => zips.find((s) => s.ext === ext);
  const docx = await pick('docx');
  const dz = Zip.read(docx.bytes);
  const docEntry = dz.entries.find((e) => e.name === 'word/document.xml');
  assert.ok(docEntry, 'docx holds word/document.xml');
  assert.ok(text(await Zip.extract(docx.bytes, docEntry)).includes('FileCraft test document'));
  const odt = await pick('odt');
  const oz = Zip.read(odt.bytes);
  const oEntry = oz.entries.find((e) => e.name === 'content.xml');
  assert.ok(text(await Zip.extract(odt.bytes, oEntry)).includes('FileCraft test document'));
  const epub = await pick('epub');
  const ez = Zip.read(epub.bytes);
  const opf = ez.entries.find((e) => e.name === 'OEBPS/content.opf');
  assert.ok(text(await Zip.extract(epub.bytes, opf)).includes('FileCraft test book'));
  const cbz = await pick('cbz');
  const cz = Zip.read(cbz.bytes);
  const page = cz.entries.find((e) => e.name === 'p1.png');
  const png = await Zip.extract(cbz.bytes, page);
  assert.deepEqual(Array.from(png.subarray(0, 4)), [0x89, 0x50, 0x4E, 0x47], 'comic page is a real PNG');
  const zip = await pick('zip');
  const zz = Zip.read(zip.bytes);
  const readme = zz.entries.find((e) => e.name === 'readme.txt');
  assert.ok(text(await Zip.extract(zip.bytes, readme)).includes('FileCraft test archive'));
  const kra = await pick('kra');
  const kz = Zip.read(kra.bytes);
  assert.equal(text(await Zip.extract(kra.bytes, kz.entries.find((e) => e.name === 'mimetype'))), 'application/x-krita');
  const ora = await pick('ora');
  const rz = Zip.read(ora.bytes);
  assert.equal(text(await Zip.extract(ora.bytes, rz.entries.find((e) => e.name === 'mimetype'))), 'image/openraster');
});
