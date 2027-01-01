'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Covers = require('../js/covers.js');

function jpeg(len) {
  const b = new Uint8Array(len || 16);
  b[0] = 0xff; b[1] = 0xd8; b[b.length - 2] = 0xff; b[b.length - 1] = 0xd9;
  return b;
}

test('covers: one picture has one key, a cut-off picture is not complete', () => {
  const a = jpeg(40);
  assert.strictEqual(Covers.byteKey(a, 'image/jpeg'), Covers.byteKey(a, 'IMAGE/JPEG'));
  assert.notStrictEqual(Covers.byteKey(a, 'image/jpeg'), Covers.byteKey(jpeg(44), 'image/jpeg'));
  assert.equal(Covers.complete(a, 'image/jpeg'), true);
  assert.equal(Covers.complete(a.subarray(0, 12), 'image/jpeg'), false);
  const png = new Uint8Array(20); png[0] = 0x89; png[1] = 0x50; png[12] = 0x49; png[13] = 0x45; png[14] = 0x4e; png[15] = 0x44;
  assert.equal(Covers.complete(png, 'image/png'), true);
  assert.equal(Covers.complete(png.subarray(0, 10), 'image/png'), false);
  assert.equal(Covers.complete(new Uint8Array(0), 'image/jpeg'), false);
});

test('covers: candidates stay distinct and stop at the maximum', () => {
  const list = [];
  assert.equal(Covers.add(list, { key: 'k1', label: 'cover.jpg' }), true);
  assert.equal(Covers.add(list, { key: 'k1', label: 'again' }), false);
  assert.equal(Covers.add(list, { key: 'k2', label: 'back.jpg' }), true);
  assert.equal(Covers.add(list, { key: '' }), false);
  for (let i = 0; i < 20; i++) Covers.add(list, { key: 'x' + i });
  assert.equal(list.length, Covers.CAND_MAX);
  assert.equal(list[0].label, 'cover.jpg');
  assert.equal(list[1].label, 'back.jpg');
});

test('covers: a pick wins, else the first candidate, else null', () => {
  const list = [{ key: 'k1' }, { key: 'k2' }];
  assert.equal(Covers.pick(list, 'k2').key, 'k2');
  assert.equal(Covers.pick(list, 'gone').key, 'k1');
  assert.equal(Covers.pick(list, '').key, 'k1');
  assert.equal(Covers.pick([], 'k1'), null);
  assert.equal(Covers.pick(null, 'k1'), null);
});

test('covers: folder signature changes with the file list', () => {
  const files = [{ name: 'cover.jpg', size: 100, mtime: 5 }, { name: '01.mp3', size: 900, mtime: 6 }];
  const d = Covers.digest(files);
  assert.ok(d && d.includes('-'));
  assert.equal(d, Covers.digest(files.slice()));
  assert.notEqual(d, Covers.digest([{ name: 'cover.jpg', size: 100, mtime: 5 }]));
  assert.notEqual(d, Covers.digest([{ name: 'cover.jpg', size: 101, mtime: 5 }, files[1]]));
  assert.notEqual(d, Covers.digest([{ name: 'cover.jpg', size: 100, mtime: 7 }, files[1]]));
  assert.equal(Covers.digest([]), '');
});
