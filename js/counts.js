/* FileCraftCounts: count items per directory, per folder tree and per album.
   Browser and Node. A folder node has loaded, files and dirs. A folder tree built
   from a picked folder can also carry known counts in node.fcCounts. */
(function (root) {
  'use strict';
  let version = 0;
  const memo = new WeakMap();
  function bump() { version++; }
  function int(v) { v = Number(v); return v > 0 ? Math.floor(v) : 0; }
  function finish(files, folders, treeFiles, treeFolders, complete) {
    files = int(files); folders = int(folders);
    treeFiles = Math.max(int(treeFiles), files);
    treeFolders = Math.max(int(treeFolders), folders);
    return { files, folders, items: files + folders, treeFiles, treeFolders, treeItems: treeFiles + treeFolders, complete: complete !== false };
  }
  function known(node) {
    const k = node && node.fcCounts;
    if (!k || typeof k !== 'object') return null;
    return finish(k.files, k.folders, k.treeFiles == null ? k.files : k.treeFiles, k.treeFolders == null ? k.folders : k.treeFolders, k.complete !== false);
  }
  /* Immediate counts and loaded-tree counts of one directory, or null when it is not counted yet. */
  function nodeCounts(node) {
    if (!node) return null;
    const hit = memo.get(node);
    if (hit && hit.version === version) return hit.counts;
    let out = known(node);
    if (!out && node.loaded) {
      const files = Array.isArray(node.files) ? node.files.length : 0;
      const dirs = Array.isArray(node.dirs) ? node.dirs : [];
      let treeFiles = files, treeFolders = dirs.length, complete = true;
      for (const d of dirs) {
        const c = nodeCounts(d);
        if (!c) { complete = false; continue; }
        treeFiles += c.treeFiles; treeFolders += c.treeFolders;
        if (!c.complete) complete = false;
      }
      out = finish(files, dirs.length, treeFiles, treeFolders, complete);
    }
    memo.set(node, { version, counts: out });
    return out;
  }
  /* Counts of a list of directories. complete is false when a directory has no count yet. */
  function sumCounts(nodes) {
    const list = Array.isArray(nodes) ? nodes : [];
    let files = 0, folders = 0, treeFiles = 0, treeFolders = 0, complete = true, seen = false;
    for (const n of list) {
      const c = nodeCounts(n);
      if (!c) { complete = false; continue; }
      seen = true; files += c.files; folders += c.folders; treeFiles += c.treeFiles; treeFolders += c.treeFolders;
      if (!c.complete) complete = false;
    }
    return seen ? finish(files, folders, treeFiles, treeFolders, complete) : null;
  }
  function num(n) { return int(n).toLocaleString('en-US'); }
  function count(n, word) { n = int(n); return num(n) + ' ' + word + (n === 1 ? '' : 's'); }
  /* Full line: "15 items (12 files, 3 folders) · 40 items in tree" or "empty". A "+" marks an unknown part. */
  function describe(c) {
    if (!c) return '';
    if (!c.items && !c.treeItems) return 'empty';
    const bits = [count(c.items, 'item')];
    const sub = [];
    if (c.files) sub.push(count(c.files, 'file'));
    if (c.folders) sub.push(count(c.folders, 'folder'));
    if (sub.length) bits[0] += ' (' + sub.join(', ') + ')';
    if (c.folders) bits.push(c.complete ? count(c.treeItems, 'item') + ' in tree' : num(c.treeItems) + '+ items in tree');
    return bits.join(' · ');
  }
  /* Short line: "15 items · 40 in tree" or "empty". */
  function short(c, opts) {
    if (!c) return '';
    if (!c.items && !c.treeItems) return 'empty';
    let s = count(c.items, 'item');
    if ((!opts || opts.tree !== false) && c.folders) s += c.complete ? ' · ' + num(c.treeItems) + ' in tree' : ' · ' + num(c.treeItems) + '+ in tree';
    return s;
  }
  /* Tree count of a folder card or library folder: "40 items in tree", "40+ items in tree" or "12 items". */
  function treeOnly(c) {
    if (!c) return '';
    if (!c.items && !c.treeItems) return 'empty';
    if (c.folders) return c.complete ? count(c.treeItems, 'item') + ' in tree' : num(c.treeItems) + '+ items in tree';
    return count(c.items, 'item');
  }
  /* Album line: tracks directly in the folder and all items in the album folder tree. */
  function albumCount(tracks, c) {
    const n = Array.isArray(tracks) ? tracks.length : int(tracks);
    const bits = [count(n, 'track')];
    if (c) bits.push(count(c.treeItems, 'item') + (c.folders ? ' in tree' : ''));
    return bits.join(' · ');
  }
  const api = { bump, nodeCounts, sumCounts, count, describe, short, treeOnly, albumCount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FileCraftCounts = api;
})(typeof window !== 'undefined' ? window : globalThis);
