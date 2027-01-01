'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Counts = require('../js/counts.js');

function folder(name, files, dirs, extra) {
  return Object.assign({ name, loaded: true, files: (files || []).map((n) => ({ name: n })), dirs: dirs || [] }, extra || {});
}

test('counts one directory and its loaded tree', () => {
  const leaf = folder('Album', ['01.mp3', '02.mp3', 'cover.jpg']);
  const sub = folder('Disc 1', ['03.mp3'], [leaf]);
  const root = folder('Music', ['readme.txt'], [sub]);
  Counts.bump();
  const c = Counts.nodeCounts(root);
  assert.deepStrictEqual(c, { files: 1, folders: 1, items: 2, treeFiles: 5, treeFolders: 2, treeItems: 7, complete: true });
  const lc = Counts.nodeCounts(sub);
  assert.deepStrictEqual(lc, { files: 1, folders: 1, items: 2, treeFiles: 4, treeFolders: 1, treeItems: 5, complete: true });
  assert.strictEqual(Counts.describe(c), '2 items (1 file, 1 folder) · 7 items in tree');
  assert.strictEqual(Counts.describe(lc), '2 items (1 file, 1 folder) · 5 items in tree');
  assert.strictEqual(Counts.short(c), '2 items · 7 in tree');
  assert.strictEqual(Counts.treeOnly(c), '7 items in tree');
});

test('marks an unloaded subfolder as partial and counts it only when loaded', () => {
  const hidden = { name: 'Disc 2', loaded: false, loading: false, error: '', dirs: [], files: [] };
  const root = folder('Music', ['a.mp3', 'b.mp3'], [hidden]);
  Counts.bump();
  const c = Counts.nodeCounts(root);
  assert.strictEqual(Counts.nodeCounts(hidden), null);
  assert.strictEqual(c.complete, false);
  assert.strictEqual(c.items, 3);
  assert.strictEqual(c.treeItems, 3);
  assert.strictEqual(Counts.describe(c), '3 items (2 files, 1 folder) · 3+ items in tree');
  assert.strictEqual(Counts.short(c), '3 items · 3+ in tree');
  assert.strictEqual(Counts.treeOnly(c), '3+ items in tree');
  hidden.loaded = true; hidden.files = [{ name: 'c.mp3' }, { name: 'd.mp3' }];
  Counts.bump();
  const after = Counts.nodeCounts(root);
  assert.strictEqual(after.complete, true);
  assert.strictEqual(after.treeItems, 5);
  assert.strictEqual(Counts.describe(after), '3 items (2 files, 1 folder) · 5 items in tree');
});

test('uses known counts of a folder tree built from a picked folder', () => {
  const collapsed = { name: 'Disc 1', loaded: false, files: [], dirs: [], fcCounts: { files: 10, folders: 0, treeFiles: 10, treeFolders: 0, complete: true } };
  const root = folder('Album', ['cover.jpg'], [collapsed]);
  Counts.bump();
  const c = Counts.nodeCounts(root);
  assert.strictEqual(c.complete, true);
  assert.strictEqual(c.treeItems, 12);
  assert.strictEqual(Counts.describe(c), '2 items (1 file, 1 folder) · 12 items in tree');
  assert.strictEqual(Counts.describe(Counts.nodeCounts(collapsed)), '10 items (10 files)');
  assert.strictEqual(Counts.short(Counts.nodeCounts(collapsed)), '10 items');
});

test('counts a list of directories for a tree total and album lines', () => {
  const a = folder('Album A', ['1.mp3', '2.mp3', 'cover.jpg']);
  const b = folder('Album B', ['3.mp3']);
  Counts.bump();
  const s = Counts.sumCounts([a, b]);
  assert.strictEqual(s.files, 4);
  assert.strictEqual(s.treeItems, 4);
  assert.strictEqual(s.complete, true);
  const partial = Counts.sumCounts([a, { loaded: false }]);
  assert.strictEqual(partial.complete, false);
  assert.strictEqual(partial.treeItems, 3);
  assert.strictEqual(Counts.sumCounts([{ loaded: false }]), null);
  assert.strictEqual(Counts.albumCount(2, Counts.nodeCounts(a)), '2 tracks · 3 items');
  assert.strictEqual(Counts.albumCount(2, null), '2 tracks');
  assert.strictEqual(Counts.albumCount(1, { treeItems: 1, folders: 0 }), '1 track · 1 item');
  assert.strictEqual(Counts.describe(Counts.nodeCounts(folder('Empty', []))), 'empty');
  assert.strictEqual(Counts.count(1, 'item'), '1 item');
  assert.strictEqual(Counts.count(1200, 'file'), '1,200 files');
});
