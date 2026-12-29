/* FileCraft Hash — checksums, entropy, byte facts and text strings for any file.
   Browser and Node. API: window.FileCraftHash = { hex, crc32, crc32Hex, md5, md5Hex, sha1Hex, sha256Hex, entropy, strings, base64, size } */
(function (root) {
  'use strict';

  function hex(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
    return s;
  }
  function hex32(n) { return ('00000000' + (n >>> 0).toString(16)).slice(-8); }

  /* ---------- CRC32 ---------- */
  let CRC_TABLE = null;
  function crcTable() {
    if (CRC_TABLE) return CRC_TABLE;
    CRC_TABLE = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      CRC_TABLE[n] = c;
    }
    return CRC_TABLE;
  }
  function crc32(bytes, start, end) {
    const t = crcTable();
    let c = -1;
    const e = end === undefined ? bytes.length : Math.min(end, bytes.length);
    for (let i = start || 0; i < e; i++) c = t[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
  }
  function crc32Hex(bytes) { return hex32(crc32(bytes)); }

  /* ---------- MD5 (RFC 1321) ---------- */
  const MD5_S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const MD5_K = new Int32Array(64);
  for (let i = 0; i < 64; i++) MD5_K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0;
  function md5(bytes) {
    const len = bytes.length;
    const total = (((len + 8) >>> 6) + 1) << 6; // multiple of 64, at least len+9
    const buf = new Uint8Array(total);
    buf.set(bytes);
    buf[len] = 0x80;
    const dv = new DataView(buf.buffer);
    dv.setUint32(total - 8, (len << 3) >>> 0, true);
    dv.setUint32(total - 4, Math.floor(len / 0x20000000), true);
    let a0 = 0x67452301, b0 = 0xEFCDAB89 | 0, c0 = 0x98BADCFE | 0, d0 = 0x10325476;
    const M = new Int32Array(16);
    for (let off = 0; off < total; off += 64) {
      for (let j = 0; j < 16; j++) M[j] = dv.getInt32(off + j * 4, true);
      let A = a0, B = b0, C = c0, D = d0;
      for (let i = 0; i < 64; i++) {
        let F, g;
        if (i < 16) { F = (B & C) | (~B & D); g = i; }
        else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) & 15; }
        else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) & 15; }
        else { F = C ^ (B | ~D); g = (7 * i) & 15; }
        const s = MD5_S[(i >> 4) * 4 + (i & 3)];
        const sum = (A + F + MD5_K[i] + M[g]) | 0;
        A = D; D = C; C = B;
        B = (B + ((sum << s) | (sum >>> (32 - s)))) | 0;
      }
      a0 = (a0 + A) | 0; b0 = (b0 + B) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0;
    }
    const out = new Uint8Array(16);
    const ov = new DataView(out.buffer);
    ov.setInt32(0, a0, true); ov.setInt32(4, b0, true); ov.setInt32(8, c0, true); ov.setInt32(12, d0, true);
    return out;
  }
  function md5Hex(bytes) { return hex(md5(bytes)); }

  /* ---------- SHA via Web Crypto ---------- */
  async function shaHex(algo, bytes) {
    const sub = root.crypto && root.crypto.subtle;
    if (!sub) throw new Error('This browser has no crypto.subtle (open the page on https or localhost).');
    const buf = await sub.digest(algo, bytes);
    return hex(new Uint8Array(buf));
  }
  const sha1Hex = (bytes) => shaHex('SHA-1', bytes);
  const sha256Hex = (bytes) => shaHex('SHA-256', bytes);
  const sha512Hex = (bytes) => shaHex('SHA-512', bytes);

  /* ---------- entropy (Shannon, bits per byte) ---------- */
  function entropy(bytes) {
    if (!bytes || !bytes.length) return 0;
    const counts = new Uint32Array(256);
    const n = bytes.length;
    // sample evenly for big files, all bytes for small ones
    if (n <= 1048576) { for (let i = 0; i < n; i++) counts[bytes[i]]++; }
    else {
      const step = Math.floor(n / 262144); let seen = 0;
      for (let i = 0; i < n; i += step) { counts[bytes[i]]++; seen++; }
      return entropyOf(counts, seen);
    }
    return entropyOf(counts, n);
  }
  function entropyOf(counts, total) {
    let h = 0;
    for (let i = 0; i < 256; i++) {
      const c = counts[i];
      if (!c) continue;
      const p = c / total;
      h -= p * Math.log2(p);
    }
    return h;
  }

  /* ---------- readable strings ---------- */
  function strings(bytes, opts) {
    opts = opts || {};
    const min = opts.min || 4;
    const limit = opts.limit || 250;
    const maxLen = opts.max || 160;
    const out = [];
    const len = Math.min(bytes.length, opts.scan || 2097152);
    // ASCII runs
    let run = '', start = 0;
    for (let i = 0; i < len; i++) {
      const c = bytes[i];
      if (c >= 32 && c < 127) {
        if (!run.length) start = i;
        if (run.length < maxLen) run += String.fromCharCode(c);
      } else {
        if (run.length >= min) { out.push({ offset: start, text: run, enc: 'ascii' }); if (out.length >= limit) return out; }
        run = '';
      }
    }
    if (run.length >= min) out.push({ offset: start, text: run, enc: 'ascii' });
    if (out.length >= limit) return out.slice(0, limit);
    // UTF-16LE runs (each printable char followed by NUL), at any alignment
    const isChar = (i) => i + 1 < len && bytes[i] >= 32 && bytes[i] < 127 && bytes[i + 1] === 0;
    for (let i = 0; i + 1 < len;) {
      if (isChar(i) && !(i >= 2 && isChar(i - 2))) {
        start = i;
        run = '';
        let j = i;
        while (j + 1 < len && bytes[j] >= 32 && bytes[j] < 127 && bytes[j + 1] === 0) {
          if (run.length < maxLen) run += String.fromCharCode(bytes[j]);
          j += 2;
        }
        if (run.length >= min) { out.push({ offset: start, text: run, enc: 'utf16le' }); if (out.length >= limit) return out.sort((a, b) => a.offset - b.offset); }
        i = j;
        continue;
      }
      i++;
    }
    out.sort((a, b) => a.offset - b.offset);
    return out;
  }

  /* ---------- base64 of big arrays ---------- */
  function base64(bytes) {
    let out = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      out += btoa(String.fromCharCode.apply(null, bytes.subarray(i, Math.min(bytes.length, i + chunk))));
    }
    return out;
  }

  function size(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + ' bytes';
    if (n < 1048576) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
    if (n < 1073741824) return (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + ' MB';
    return (n / 1073741824).toFixed(2) + ' GB';
  }

  const api = { hex, hex32, crc32, crc32Hex, md5, md5Hex, sha1Hex, sha256Hex, sha512Hex, entropy, strings, base64, size };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FileCraftHash = api;
})(typeof window !== 'undefined' ? window : globalThis);
