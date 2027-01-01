'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

require('../js/zip');
require('../js/tagwrite');
require('../js/albums');
const Undo = require('../js/undolog');

/* A folder handle over a Map; Node has no IndexedDB, so the history stays in memory. */
function folder(files) {
  const map = new Map(Object.entries(files));
  const handle = (name) => ({
    kind: 'file', name,
    async getFile() { return new File([map.get(name)], name); },
    async createWritable() {
      const parts = [];
      return { async write(x) { parts.push(x); }, async close() { map.set(name, await new Blob(parts).text()); }, async abort() {} };
    },
    async move(dir, next) { map.set(next, map.get(name)); map.delete(name); },
  });
  return {
    map, name: 'Music', kind: 'directory',
    async getFileHandle(name, opts) {
      if (!map.has(name)) {
        if (!(opts && opts.create)) throw Object.assign(new Error('not found'), { name: 'NotFoundError' });
        map.set(name, '');
      }
      return handle(name);
    },
    async getDirectoryHandle() { throw Object.assign(new Error('not found'), { name: 'NotFoundError' }); },
    async removeEntry(name) { map.delete(name); },
  };
}

test('a move is listed, undone once, and never overwrites a file that has the old name', async () => {
  const dir = folder({ 'new-a.mp3': 'A', 'new-b.mp3': 'B', 'b.mp3': 'other' });
  const { id, saved } = await Undo.record({ kind: 'move', label: 'Rename', dirName: 'Music', dirHandle: dir },
    [{ oldName: 'a.mp3', newName: 'new-a.mp3' }, { oldName: 'b.mp3', newName: 'new-b.mp3' }]);
  assert.equal(saved, false);
  assert.match(Undo.note(), /until you reload/);
  assert.equal((await Undo.list())[0].id, id);

  const first = await Undo.undo(id);
  assert.equal(first.done.length, 1);
  assert.equal(first.errors.length, 1);
  assert.equal(first.left, 1);
  assert.deepEqual([dir.map.get('a.mp3'), dir.map.get('b.mp3'), dir.map.get('new-b.mp3')], ['A', 'other', 'B']);

  dir.map.delete('b.mp3');
  const second = await Undo.undo(id);
  assert.equal(second.left, 0);
  assert.equal(dir.map.get('b.mp3'), 'B');
  assert.deepEqual((await Undo.undo(id)).errors, ['This change was already undone.']);
});

test('a run that stopped half way keeps the planned items, and an empty run is dropped', async () => {
  const dir = folder({});
  const run = await Undo.begin({ kind: 'move', label: 'Rename', dirName: 'Music', dirHandle: dir }, [{ oldName: 'x', newName: 'y' }]);
  assert.equal(Undo.count((await Undo.get(run.id))), 1);
  await run.end([]);
  assert.equal(await Undo.get(run.id), null);
});

test('no undo without edit access', async () => {
  const dir = folder({ 'y.txt': '1' });
  dir.queryPermission = async () => 'prompt';
  dir.requestPermission = async () => 'denied';
  const { id } = await Undo.record({ kind: 'move', label: 'Rename', dirName: 'Music', dirHandle: dir }, [{ oldName: 'x.txt', newName: 'y.txt' }]);
  const res = await Undo.undo(id);
  assert.equal(res.ok, false);
  assert.match(res.errors[0], /edit access/);
  assert.ok(dir.map.has('y.txt'));
});
