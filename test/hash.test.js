'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../js/hash.js');

const bytes = (s) => new Uint8Array(Buffer.from(s, 'utf8'));

test('MD5 known vectors', () => {
  assert.equal(H.md5Hex(bytes('')), 'd41d8cd98f00b204e9800998ecf8427e');
  assert.equal(H.md5Hex(bytes('a')), '0cc175b9c0f1b6a831c399e269772661');
  assert.equal(H.md5Hex(bytes('abc')), '900150983cd24fb0d6963f7d28e17f72');
  assert.equal(H.md5Hex(bytes('message digest')), 'f96b697d7cb7938d525a2f31aaf161d0');
  assert.equal(H.md5Hex(bytes('The quick brown fox jumps over the lazy dog')), '9e107d9d372bb6826bd81d3542a419d6');
  // multi-block message (1000 a's)
  assert.equal(H.md5Hex(bytes('a'.repeat(1000))), 'cabe45dcc9ae5b66ba86600cca6b8ba8');
});

test('CRC32 known vector and incremental use', () => {
  assert.equal(H.crc32Hex(bytes('123456789')), 'cbf43926');
  assert.equal(H.crc32Hex(new Uint8Array(0)), '00000000');
  assert.equal(H.crc32Hex(bytes('The quick brown fox jumps over the lazy dog')), '414fa339');
});

test('SHA-256 and SHA-1 known vectors', async () => {
  assert.equal(await H.sha256Hex(bytes('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(await H.sha256Hex(bytes('')), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(await H.sha1Hex(bytes('abc')), 'a9993e364706816aba3e25717850c26c9cd0d89d');
});

test('entropy: empty, plain text, random', () => {
  assert.equal(H.entropy(new Uint8Array(0)), 0);
  assert.equal(H.entropy(bytes('aaaaaaaaaa')), 0);
  assert.ok(Math.abs(H.entropy(bytes('abababab')) - 1) < 1e-9);
  const rnd = new Uint8Array(4096);
  for (let i = 0; i < rnd.length; i++) rnd[i] = (i * 73 + (i >> 3) * 29 + (i % 251) * 13) & 255;
  assert.ok(H.entropy(rnd) > 6.5);
});

test('strings finds ASCII and UTF-16LE runs', () => {
  // 0,1,2 | ASCII "ABCD" | NUL,tab,tab | UTF-16LE "h i !" | NUL
  const b = new Uint8Array([0, 1, 2, 65, 66, 67, 68, 0, 9, 9, 104, 0, 105, 0, 33, 0, 0]);
  const s = H.strings(b, { min: 3 });
  assert.ok(s.some((x) => x.text === 'ABCD' && x.offset === 3));
  assert.ok(s.some((x) => x.enc === 'utf16le' && x.text === 'hi!' && x.offset === 10));
  // an odd-aligned UTF-16LE run is still found
  const odd = new Uint8Array([9, 104, 0, 105, 0, 0]);
  assert.ok(H.strings(odd, { min: 2 }).some((x) => x.enc === 'utf16le' && x.text === 'hi'));
  assert.equal(H.strings(new Uint8Array([1, 2, 3])).length, 0);
});

test('base64, hex and size', () => {
  assert.equal(H.base64(bytes('hello')), 'aGVsbG8=');
  assert.equal(H.hex(new Uint8Array([0, 15, 255])), '000fff');
  assert.equal(H.size(512), '512 bytes');
  assert.equal(H.size(2048), '2.0 KB');
  assert.equal(H.size(5 * 1048576), '5.0 MB');
});
