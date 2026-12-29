'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');

test('every type with a byte or text test passes the checker', () => {
  // --no-write: run the checker without touching files. It exits non-zero on any failure.
  const out = execFileSync(process.execPath, [path.join(root, 'tools/check-types.js'), '--no-write'], { cwd: root, encoding: 'utf8' });
  assert.match(out, /0 failing\./);
});

test('catalog has no duplicate extensions and ticks match the checker', () => {
  const Types = require('../js/types.js');
  const I = require('../js/identify.js');
  const seen = new Set();
  const extCounts = {};
  for (const t of Types.types) {
    assert.ok(t.ext && /^[a-z0-9]+$/.test(t.ext), 'bad extension: ' + t.ext);
    const key = t.ext + '|' + t.how;
    assert.ok(!seen.has(key), 'duplicate extension and source: ' + key);
    seen.add(key);
    extCounts[t.ext] = (extCounts[t.ext] || 0) + 1;
    assert.ok(['bytes', 'text', 'alias', 'name'].includes(t.how), 'bad how for ' + t.ext);
    if (t.how === 'alias') assert.ok(Types.byExt[t.aliasOf], 'alias target missing for ' + t.ext);
    if (t.v) assert.notEqual(t.how, 'name', 'name-only entry must not be ticked: ' + t.ext);
  }
  // .ts is both TypeScript (text) and MPEG transport stream (bytes); no other extension repeats
  for (const [ext, n] of Object.entries(extCounts)) {
    if (n > 1) assert.equal(ext, 'ts', 'extension used twice: ' + ext);
  }
  const c = Types.counts();
  assert.equal(c.total, Types.types.length);
  assert.equal(c.checked + c.name, c.total);
  assert.ok(c.checked > 250, 'expected a large checked list');
  // A name-only entry gives a guess with "via: extension"
  const guess = I.identify(new Uint8Array([0, 1, 2, 3, 250, 251, 0, 0, 77, 0]), 'pic.tga');
  assert.equal(guess.ext, 'tga');
  assert.equal(guess.confidence, 'guess');
  assert.equal(guess.nameMatches, true);
  const alias = I.identify(new Uint8Array([0, 1, 2, 3, 250, 251, 0, 0, 77, 0]), 'pic.jpeg');
  assert.equal(alias.ext, 'jpg');
  assert.equal(alias.confidence, 'guess');
});
