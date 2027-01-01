'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../js/dupes');

const file = (over) => Object.assign({ name: 'wsj.pdf', size: 5000000, mtimeMs: 1000000, sha256: '', qhash: '' }, over);

test('equal content hashes are the same file under any name', () => {
  assert.ok(D.sameFile(file({ sha256: 'aa', name: 'a.txt' }), file({ sha256: 'aa', name: 'b.txt' })));
  assert.ok(!D.sameFile(file({ sha256: 'aa' }), file({ sha256: 'bb' })));
});

test('large files match on the quick hash with the same name or date', () => {
  assert.ok(D.sameFile(file({ qhash: 'q' }), file({ qhash: 'q', name: 'wsj (1).pdf' })));
  assert.ok(!D.sameFile(file({ qhash: 'q' }), file({ qhash: 'r' })));
  assert.ok(!D.sameFile(file({ qhash: 'q' }), file({ qhash: 'q', name: 'x.pdf', mtimeMs: 9000000 })));
});

test('without hashes the name, size and date must all agree', () => {
  assert.ok(D.sameFile(file(), file({ name: 'WSJ.pdf' })));
  assert.ok(!D.sameFile(file(), file({ mtimeMs: 9000000 })));
  assert.ok(!D.sameFile(file({ size: 0 }), file({ size: 0 })));
});

test('quickHash tells apart files that differ at the end', async () => {
  const a = new Uint8Array(200000), b = new Uint8Array(200000);
  b[b.length - 1] = 1;
  assert.notEqual(await D.quickHash(new Blob([a])), await D.quickHash(new Blob([b])));
  assert.equal(await D.quickHash(new Blob([a])), await D.quickHash(new Blob([a])));
});
