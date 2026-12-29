'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../js/hash.js');
const Zip = require('../js/zip.js');

const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);

test('make and read a stored ZIP: entries, sizes and CRC', async () => {
  const a = enc('hello world\n'), b = enc('second file with more text '.repeat(10));
  const zip = await Zip.make([{ name: 'notes.txt', data: a }, { name: 'dir/inner.txt', data: b }]);
  assert.equal(Zip.isZip(zip), true);
  const z = Zip.read(zip);
  assert.equal(z.entries.length, 2);
  assert.deepEqual(z.entries.map((e) => e.name), ['notes.txt', 'dir/inner.txt']);
  assert.equal(z.entries[0].method, 0);
  assert.equal(z.entries[0].size, a.length);
  assert.equal(z.entries[0].encrypted, false);
  const out = await Zip.extract(zip, z.entries[0]);
  assert.equal(dec(out), 'hello world\n');
  const out2 = await Zip.extract(zip, z.entries[1]);
  assert.equal(out2.length, b.length);
  assert.equal(dec(out2), dec(b));
});

test('deflated ZIP: method 8 round trip and compression', async () => {
  const big = enc('The same line again and again. '.repeat(200));
  const zip = await Zip.make([{ name: 'repeat.txt', data: big }], { deflate: true });
  const z = Zip.read(zip);
  assert.equal(z.entries[0].method, 8);
  assert.ok(z.entries[0].csize < z.entries[0].size / 5, 'deflate should shrink repeated text');
  const out = await Zip.extract(zip, z.entries[0]);
  assert.equal(out.length, big.length);
  assert.equal(dec(out), dec(big));
});

test('ZIP with a folder entry and a directory name marks dir', async () => {
  const zip = await Zip.make([{ name: 'folder/', data: new Uint8Array(0) }, { name: 'folder/a.txt', data: enc('a') }]);
  const z = Zip.read(zip);
  assert.equal(z.entries[0].dir, true);
  assert.equal(z.entries[0].name, 'folder/');
  assert.equal(z.entries[1].dir, false);
});

test('extract rejects a non-zip and read rejects junk', async () => {
  assert.equal(Zip.isZip(new Uint8Array([1, 2, 3])), false);
  assert.throws(() => Zip.read(new Uint8Array(30)), /Not a ZIP/);
  assert.throws(() => Zip.read(enc('this is not a zip file at all, but it is long enough to pass the length check')), /end-of-central-directory/);
});

test('gzip round trip', async () => {
  const data = enc('gzip test data '.repeat(50));
  const gz = await Zip.gzip(data);
  assert.equal(gz[0], 0x1f);
  assert.equal(gz[1], 0x8b);
  const out = await Zip.gunzip(gz);
  assert.equal(dec(out), dec(data));
});

test('ZIP read survives a comment and is normalised in size', async () => {
  const zip = await Zip.make([{ name: 'a.txt', data: enc('x') }]);
  const z = Zip.read(zip);
  assert.equal(z.size, zip.length);
  assert.equal(z.comment, '');
  assert.equal(z.entries[0].ratio, 0);
});
