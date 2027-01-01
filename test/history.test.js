'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../js/history.js');

test('history: text file names and search words', () => {
  assert.equal(H.isTextName('notes.txt'), true);
  assert.equal(H.isTextName('Report.MD'), true);
  assert.equal(H.isTextName('photo.jpg'), false);
  assert.equal(H.isTextName('archive.zip'), false);
  assert.deepEqual(H.tokens('  Invoice   2026-0042 '), ['invoice', '2026', '0042']);
  assert.deepEqual(H.tokens(''), []);
  const dirs = H.dirsFromRels(['a/b/c.txt', 'a/d.md', 'top.txt', 'x\\y\\z.log']);
  assert.deepEqual(dirs, ['a', 'a/b', 'x', 'x/y']);
});

test('history: search documents by name, path and content', () => {
  const docs = [
    { key: '1', folderId: 'f1', folderName: 'Docs', rel: 'bills/invoice 2026.txt', name: 'invoice 2026.txt', size: 100, mtimeMs: 2000, text: 'Paper 12 reams total 84 dollars' },
    { key: '2', folderId: 'f1', folderName: 'Docs', rel: 'notes/meeting.md', name: 'meeting.md', size: 50, mtimeMs: 1000, text: 'Talk about the invoice for the paper order' },
    { key: '3', folderId: 'f2', folderName: 'Pictures', rel: 'paper.jpg', name: 'paper.jpg', size: 900, mtimeMs: 3000, text: '' },
    { key: '4', folderId: 'f2', folderName: 'Pictures', rel: 'scan.txt', name: 'scan.txt', size: 20, mtimeMs: 1500, text: '', noAccess: true },
  ];
  const all = H.searchDocs(docs, 'paper invoice', { limit: 10 });
  assert.equal(all.total, 2);
  assert.equal(all.rows[0].name, 'invoice 2026.txt');
  assert.ok(/\u0001(paper|invoice)\u0002/.test(all.rows[1].snippet));
  const byName = H.searchDocs(docs, 'paper', { mode: 'name' });
  assert.deepEqual(byName.rows.map((r) => r.name), ['paper.jpg']);
  const phrase = H.searchDocs(docs, 'invoice 2026');
  assert.equal(phrase.rows[0].name, 'invoice 2026.txt');
  assert.equal(phrase.rows[0].inName, true);
  const content = H.searchDocs(docs, '84 dollars');
  assert.deepEqual(content.rows.map((r) => r.name), ['invoice 2026.txt']);
  assert.equal(content.rows[0].inText, true);
  const none = H.searchDocs(docs, 'nothing here');
  assert.equal(none.total, 0);
  const empty = H.searchDocs(docs, '   ');
  assert.equal(empty.total, 0);
  /* A name match in a folder without access is found, but ranks below a full match. */
  const noAcc = H.searchDocs(docs, 'scan');
  assert.equal(noAcc.rows[0].name, 'scan.txt');
  assert.equal(noAcc.rows[0].noAccess, true);
});

test('history: snippet and view list merge', () => {
  const long = 'x'.repeat(80) + ' The Invoice number is 42 and more text follows here ' + 'y'.repeat(150);
  const sn = H.snippet(long, 'invoice');
  assert.ok(sn.startsWith('…'));
  assert.ok(sn.includes('\u0001Invoice\u0002'));
  assert.ok(sn.endsWith('…'));
  assert.equal(H.snippet('short text', 'zzz'), 'short text');
  const list = [
    { id: 'a', name: 'a.txt', lastViewedAt: 100 },
    { id: 'b', name: 'b.txt', lastViewedAt: 300 },
    { id: 'c', name: 'c.txt', lastViewedAt: 200 },
  ];
  const merged = H.mergeViews(list, { id: 'c', name: 'c.txt', lastViewedAt: 400, count: 2 }, 2);
  assert.deepEqual(merged.map((x) => x.id), ['c', 'b']);
  assert.equal(merged[0].count, 2);
  assert.equal(H.mergeViews(list, { id: 'd', lastViewedAt: 500 }, 10)[0].id, 'd');
});

test('history: counts of one remembered folder and its tree', () => {
  const files = [
    { rel: 'readme.txt' },
    { rel: 'Disc 1/01.mp3' },
    { rel: 'Disc 1/02.mp3' },
    { rel: 'Disc 2/03.mp3' },
    { rel: 'Disc 2/Extras/cover.jpg' },
  ];
  const dirs = ['Disc 1', 'Disc 2', 'Disc 2/Extras'];
  assert.deepStrictEqual(H.dirCounts(files, dirs, ''), { files: 1, folders: 2, items: 3, treeFiles: 5, treeFolders: 3, treeItems: 8, complete: true });
  assert.deepStrictEqual(H.dirCounts(files, dirs, 'Disc 1'), { files: 2, folders: 0, items: 2, treeFiles: 2, treeFolders: 0, treeItems: 2, complete: true });
  assert.deepStrictEqual(H.dirCounts(files, dirs, 'Disc 2'), { files: 1, folders: 1, items: 2, treeFiles: 2, treeFolders: 1, treeItems: 3, complete: true });
  assert.deepStrictEqual(H.dirCounts(files, [], 'Disc 2/Extras'), { files: 1, folders: 0, items: 1, treeFiles: 1, treeFolders: 0, treeItems: 1, complete: true });
  assert.deepStrictEqual(H.dirCounts([], dirs, ''), { files: 0, folders: 2, items: 2, treeFiles: 0, treeFolders: 3, treeItems: 3, complete: true });
  assert.deepStrictEqual(H.dirCounts([], [], ''), { files: 0, folders: 0, items: 0, treeFiles: 0, treeFolders: 0, treeItems: 0, complete: true });
  assert.strictEqual(H.dirCounts(['a/b/x.txt'], [], 'a').treeItems, 2);
});

test('history: folder hits by name and path', () => {
  const rows = [
    { folderId: 'f1', folderName: 'Music', rel: '', name: 'Music' },
    { folderId: 'f1', folderName: 'Music', rel: 'Disc 1', name: 'Disc 1' },
    { folderId: 'f1', folderName: 'Music', rel: 'Disc 2', name: 'Disc 2' },
    { folderId: 'f1', folderName: 'Music', rel: 'Disc 2/Extras', name: 'Extras' },
    { folderId: 'f2', folderName: 'Docs', rel: 'invoice', name: 'invoice' },
  ];
  const disc = H.folderHits(rows, 'disc', { limit: 10 });
  assert.equal(disc.total, 3);
  assert.deepEqual(disc.rows.map((r) => r.name), ['Disc 1', 'Disc 2', 'Extras']);
  assert.equal(disc.rows[0].inName, true);
  const ex = H.folderHits(rows, 'music extras');
  assert.deepEqual(ex.rows.map((r) => r.rel), ['Disc 2/Extras']);
  assert.equal(H.folderHits(rows, 'invoice').rows[0].folderId, 'f2');
  assert.equal(H.folderHits(rows, 'zzz').total, 0);
  assert.equal(H.folderHits(rows, '').total, 0);
  assert.equal(H.folderHits(rows, 'disc', { limit: 2 }).rows.length, 2);
  assert.equal(H.folderHits(rows, 'disc 1', { mode: 'phrase' }).total, 1);
});

test('history: name-only file hits match by name and path, not by content', () => {
  const docs = [
    { key: '1', folderId: 'f1', folderName: 'Music', rel: 'Alpha/01.mp3', name: '01.mp3', size: 900, mtimeMs: 2000, text: '', nameOnly: true },
    { key: '2', folderId: 'f1', folderName: 'Music', rel: 'Beta/Sub/cover.jpg', name: 'cover.jpg', size: 500, mtimeMs: 1000, text: '', nameOnly: true },
    { key: '3', folderId: 'f1', folderName: 'Music', rel: 'notes.txt', name: 'notes.txt', size: 20, mtimeMs: 1500, text: 'paper invoice total' },
  ];
  const alpha = H.searchDocs(docs, 'alpha', { limit: 10 });
  assert.deepEqual(alpha.rows.map((r) => r.name), ['01.mp3']);
  assert.equal(alpha.rows[0].inText, false);
  assert.equal(alpha.rows[0].nameOnly, true);
  assert.equal(H.searchDocs(docs, 'invoice').rows[0].name, 'notes.txt');
  assert.equal(H.searchDocs(docs, 'cover').rows[0].name, 'cover.jpg');
  assert.equal(H.searchDocs(docs, 'mp3').total, 1);
  assert.equal(H.searchDocs(docs, 'zzz').total, 0);
});

test('history: when labels', () => {
  const now = 1767225600000; /* 2026-01-01 00:00 UTC */
  assert.equal(H.when(now - 10000, now), 'just now');
  assert.equal(H.when(now - 5 * 60000, now), '5 min ago');
  assert.equal(H.when(now - 3 * 3600000, now), '3 h ago');
  assert.equal(H.when(now - 30 * 3600000, now), 'yesterday');
  assert.equal(H.when(now - 3 * 86400000, now), '3 days ago');
  assert.ok(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(H.when(now - 30 * 86400000, now)));
  assert.equal(H.when(0, now), 'unknown time');
});
