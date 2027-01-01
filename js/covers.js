/* FileCraftCovers: small helpers for folder cover thumbnails and the saved cover cache.
   Browser and Node. A folder cover candidate is a folder image file or an embedded audio cover.
   The person can pick one for a folder; the pick and the cache stay in this browser only. */
(function (root) {
  'use strict';
  const CAND_MAX = 8;      // most cover thumbnails shown for one folder
  const CACHE_MAX = 8;     // most candidates kept in the browser cache
  const BLOB_MAX = 2 * 1024 * 1024; // a cover image above this size is not kept in the cache

  function fnv(bytes, upto) {
    let h = 2166136261;
    const n = Math.min((bytes && bytes.length) || 0, upto || 512);
    for (let i = 0; i < n; i++) h = Math.imul(h ^ bytes[i], 16777619) >>> 0;
    return h.toString(16);
  }
  /* One key for one picture: mime type, byte length and a short hash of the first bytes. Same picture, same key. */
  function byteKey(bytes, mime) {
    const b = bytes || new Uint8Array(0);
    return String(mime || 'image/jpeg').toLowerCase() + ':' + b.length + ':' + fnv(b, 512);
  }
  /* True when the bytes look like a whole picture. A cut-off head read is not a whole picture. */
  function complete(bytes, mime) {
    const b = bytes || new Uint8Array(0), m = String(mime || '').toLowerCase();
    if (!b.length) return false;
    if (m === 'image/jpeg' || (b[0] === 0xff && b[1] === 0xd8)) {
      return b.length > 4 && b[0] === 0xff && b[1] === 0xd8 && b[b.length - 2] === 0xff && b[b.length - 1] === 0xd9;
    }
    if (m === 'image/png' || (b[0] === 0x89 && b[1] === 0x50)) {
      return b.length > 12 && b[b.length - 8] === 0x49 && b[b.length - 7] === 0x45 && b[b.length - 6] === 0x4e && b[b.length - 5] === 0x44;
    }
    if (m === 'image/gif' || (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46)) return b[b.length - 1] === 0x3b;
    if (m === 'image/bmp' || (b[0] === 0x42 && b[1] === 0x4d)) {
      if (b.length < 6) return false;
      const size = (b[2] | (b[3] << 8) | (b[4] << 16) | (b[5] << 24)) >>> 0;
      return size === 0 || size <= b.length;
    }
    if (m === 'image/webp' || (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46)) {
      if (b.length < 8) return false;
      const size = (b[4] | (b[5] << 8) | (b[6] << 16) | (b[7] << 24)) >>> 0;
      return size + 8 <= b.length;
    }
    return false;
  }
  /* Signature of a folder file list: names, sizes and dates. A changed folder gets a new signature. */
  function digest(files) {
    const list = Array.isArray(files) ? files : [];
    if (!list.length) return '';
    const s = list.map((f) => String((f && f.name) || '') + ':' + (Number(f && f.size) || 0) + ':' + (Number(f && f.mtime) || 0)).join('|');
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
    return list.length + '-' + h.toString(16);
  }
  /* Add a candidate once (same key = same picture), up to max. Returns true when it was added. */
  function add(list, cand, max) {
    const arr = list || [];
    const lim = Math.max(1, Number(max) || CAND_MAX);
    if (!cand || !cand.key || arr.length >= lim) return false;
    if (arr.some((x) => x && x.key === cand.key)) return false;
    arr.push(cand);
    return true;
  }
  /* The candidate the person picked, or the first one. */
  function pick(list, key) {
    const arr = Array.isArray(list) ? list : [];
    if (!arr.length) return null;
    return arr.find((x) => x && x.key === key) || arr[0];
  }

  const api = { CAND_MAX, CACHE_MAX, BLOB_MAX, byteKey, complete, digest, add, pick };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FileCraftCovers = api;
})(typeof window !== 'undefined' ? window : globalThis);
