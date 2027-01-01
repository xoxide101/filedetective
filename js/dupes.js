/* Is this file already here? Used by Add, so the same item is not kept twice. */
(function (root) {
  'use strict';

  const PART = 65536;

  async function hex(bytes) {
    const h = await root.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  /* A cheap fingerprint for files too large to hash whole: first and last 64 KB. */
  async function quickHash(file) {
    try {
      if (!file || !file.size) return '';
      const head = new Uint8Array(await file.slice(0, PART).arrayBuffer());
      const tail = new Uint8Array(await file.slice(Math.max(0, file.size - PART)).arrayBuffer());
      const both = new Uint8Array(head.length + tail.length);
      both.set(head); both.set(tail, head.length);
      return await hex(both);
    } catch (e) { return ''; }
  }

  /* a and b: { name, size, mtimeMs, sha256, qhash }. Empty files are never called duplicates. */
  function sameFile(a, b) {
    if (!a || !b || !a.size || a.size !== b.size) return false;
    if (a.sha256 && b.sha256) return a.sha256 === b.sha256;
    if (a.qhash && b.qhash && a.qhash !== b.qhash) return false;
    const sameName = String(a.name || '').toLowerCase() === String(b.name || '').toLowerCase();
    const sameTime = Math.abs((Number(a.mtimeMs) || 0) - (Number(b.mtimeMs) || 0)) <= 2000;
    return a.qhash && b.qhash ? sameName || sameTime : sameName && sameTime;
  }

  /* A folder's contents as one string: every file's path, size and date. */
  function folderSignature(files) {
    return (files || []).filter((f) => f && f.file)
      .map((f) => [f.rel, f.file.size, f.file.lastModified].join('|')).sort().join('\n');
  }

  const api = { quickHash, sameFile, folderSignature };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FileCraftDupes = api;
})(typeof window !== 'undefined' ? window : globalThis);
