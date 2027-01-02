'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { buildTree } = require('../js/treesize.js');

test('Tree size adds every file to its folder and every folder above, biggest first', () => {
  const folders = [{ relPath: 'A' }, { relPath: 'A/Deep' }, { relPath: 'B' }, { relPath: 'Empty' }];
  const files = [
    { name: 'top.txt', relPath: 'top.txt', folderRel: '', size: 5 },
    { name: 'a1.pdf', relPath: 'A/a1.pdf', folderRel: 'A', size: 100 },
    { name: 'd1.epub', relPath: 'A/Deep/d1.epub', folderRel: 'A/Deep', size: 300 },
    { name: 'b1.cbz', relPath: 'B/b1.cbz', folderRel: 'B', size: 50 },
  ];
  const root = buildTree({ name: 'Books' }, folders, files);
  assert.strictEqual(root.bytes, 455);
  assert.strictEqual(root.files, 4);
  assert.deepStrictEqual(root.kids.map((k) => k.name), ['A', 'B', 'Empty']);
  const a = root.kids[0];
  assert.strictEqual(a.bytes, 400);
  assert.strictEqual(a.files, 2);
  assert.strictEqual(a.kids[0].name, 'Deep');
  assert.strictEqual(a.kids[0].bytes, 300);
  assert.strictEqual(root.kids[2].bytes, 0, 'an empty folder is kept (every folder, used or unused)');
  assert.strictEqual(root.own[0].name, 'top.txt');
});
