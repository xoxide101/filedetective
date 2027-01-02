/* Reader containers: ZIP (read by slices, so large comics are not loaded whole),
   TAR, and unprotected MOBI (PalmDOC). Browser and Node 18+.
   API: window.FileCraftArchive */
(function (root) {
  'use strict';

  const MAX_ENTRY = 100 * 1024 * 1024;
  const u16 = (b, o) => b[o] | (b[o + 1] << 8);
  const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
  const be16 = (b, o) => (b[o] << 8) | b[o + 1];
  const be32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  const slice = async (blob, a, b) => new Uint8Array(await blob.slice(a, b).arrayBuffer());
  const ascii = (b, o, n) => String.fromCharCode.apply(null, b.subarray(o, o + n));

  class DrmError extends Error {
    constructor() { super('This file is DRM-protected. FileCraft does not open protected files.'); this.name = 'DrmError'; }
  }

  async function inflateRaw(data, max) {
    const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > max) { await reader.cancel(); throw new Error('An entry is over the safety size limit.'); }
      chunks.push(value);
    }
    const out = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) { out.set(c, off); off += c.byteLength; }
    return out;
  }

  const u64 = (b, o) => u32(b, o) + u32(b, o + 4) * 4294967296;
  const MAX_DIRECTORY = 64 * 1024 * 1024;

  /* ZIP and ZIP64 central directory. */
  async function zip(blob) {
    const tailStart = Math.max(0, blob.size - 65577);
    const tail = await slice(blob, tailStart, blob.size);
    let e = -1;
    for (let i = tail.length - 22; i >= 0; i--) if (u32(tail, i) === 0x06054b50) { e = i; break; }
    if (e < 0) return zipByLocalHeaders(blob);   // cut short (unfinished download or copy): read what is there
    let count = u16(tail, e + 10), size = u32(tail, e + 12), off = u32(tail, e + 16);
    if (e >= 20 && u32(tail, e - 20) === 0x07064b50) {
      const at = u64(tail, e - 12);
      const end = await slice(blob, at, at + 56);
      if (end.length < 56 || u32(end, 0) !== 0x06064b50) throw new Error('This ZIP64 archive is damaged.');
      count = u64(end, 32); size = u64(end, 40); off = u64(end, 48);
    }
    if (size > MAX_DIRECTORY) throw new Error('This archive has too many entries to open.');
    const cd = await slice(blob, off, off + size);
    const dec = new TextDecoder();
    const entries = [];
    let p = 0;
    for (let i = 0; i < count && p + 46 <= cd.length && u32(cd, p) === 0x02014b50; i++) {
      const nl = u16(cd, p + 28), el = u16(cd, p + 30), cl = u16(cd, p + 32);
      const name = dec.decode(cd.subarray(p + 46, p + 46 + nl));
      const entry = { name, method: u16(cd, p + 10), encrypted: !!(u16(cd, p + 8) & 1), csize: u32(cd, p + 20), size: u32(cd, p + 24), offset: u32(cd, p + 42) };
      /* ZIP64 extra field: holds, in this order, only the values that overflowed. */
      for (let x = p + 46 + nl; x + 4 <= p + 46 + nl + el; x += 4 + u16(cd, x + 2)) {
        if (u16(cd, x) !== 1) continue;
        let v = x + 4;
        for (const key of ['size', 'csize', 'offset']) if (entry[key] === 0xffffffff) { entry[key] = u64(cd, v); v += 8; }
      }
      if (!name.endsWith('/')) entries.push(entry);
      p += 46 + nl + el + cl;
    }
    return {
      entries,
      async read(entry) {
        if (entry.encrypted) throw new Error('This archive is password protected.');
        if (entry.csize > MAX_ENTRY) throw new Error('An entry is over the safety size limit.');
        const head = await slice(blob, entry.offset, entry.offset + 30);
        const start = entry.offset + 30 + u16(head, 26) + u16(head, 28);
        const raw = await slice(blob, start, start + entry.csize);
        if (entry.method === 0) return raw;
        if (entry.method === 8) return inflateRaw(raw, MAX_ENTRY);
        throw new Error('Unsupported ZIP compression method ' + entry.method + '.');
      },
    };
  }

  /* A ZIP without its directory at the end: walk the entries from the front, as other readers do. */
  async function zipByLocalHeaders(blob) {
    if (blob.size > 400 * 1024 * 1024) throw new Error('This is not a readable ZIP archive.');
    const all = new Uint8Array(await blob.arrayBuffer());
    if (u32(all, 0) !== 0x04034b50) throw new Error('This is not a readable ZIP archive.');
    const dec = new TextDecoder();
    const entries = [];
    const next = (from) => { for (let i = from; i + 4 <= all.length; i++) if (all[i] === 0x50 && all[i + 1] === 0x4b && all[i + 2] === 3 && all[i + 3] === 4) return i; return -1; };
    let p = 0;
    while (p >= 0 && p + 30 <= all.length && u32(all, p) === 0x04034b50 && entries.length < 100000) {
      const flags = u16(all, p + 6), method = u16(all, p + 8), nl = u16(all, p + 26), el = u16(all, p + 28);
      const start = p + 30 + nl + el;
      const name = dec.decode(all.subarray(p + 30, p + 30 + nl));
      let csize = u32(all, p + 18);
      const after = next(start + ((flags & 8) || !csize ? 0 : csize));
      if ((flags & 8) || !csize) csize = Math.max(0, (after < 0 ? all.length : after) - start - ((flags & 8) && after >= 0 ? 16 : 0));
      if (start + csize > all.length) break;   // the cut-off last entry
      if (!name.endsWith('/')) entries.push({ name, method, encrypted: !!(flags & 1), csize, size: u32(all, p + 22), offset: p, start });
      p = after;
    }
    if (!entries.length) throw new Error('This is not a readable ZIP archive.');
    return {
      entries, partial: true,
      async read(entry) {
        if (entry.encrypted) throw new Error('This archive is password protected.');
        const raw = all.subarray(entry.start, entry.start + entry.csize);
        if (entry.method === 0) return raw;
        if (entry.method === 8) return inflateRaw(raw, MAX_ENTRY);
        throw new Error('Unsupported ZIP compression method ' + entry.method + '.');
      },
    };
  }

  async function tar(blob) {
    const entries = [];
    const dec = new TextDecoder();
    const str = (b, o, n) => dec.decode(b.subarray(o, o + n)).replace(/\0[\s\S]*$/, '');
    let p = 0, longName = '';
    while (p + 512 <= blob.size && entries.length < 20000) {
      const h = await slice(blob, p, p + 512);
      if (!h[0]) break;
      const size = parseInt(str(h, 124, 12).trim() || '0', 8);
      if (!(size >= 0)) throw new Error('This TAR archive is damaged.');
      const type = String.fromCharCode(h[156] || 48);
      const prefix = ascii(h, 257, 5) === 'ustar' ? str(h, 345, 155) : '';
      if (type === 'L') longName = str(await slice(blob, p + 512, p + 512 + size), 0, size);
      else {
        if (type === '0') entries.push({ name: longName || (prefix ? prefix + '/' : '') + str(h, 0, 100), size, offset: p + 512 });
        longName = '';
      }
      p += 512 + Math.ceil(size / 512) * 512;
    }
    return {
      entries,
      async read(entry) {
        if (entry.size > MAX_ENTRY) throw new Error('An entry is over the safety size limit.');
        return slice(blob, entry.offset, entry.offset + entry.size);
      },
    };
  }

  function palmDocDecompress(data) {
    const out = [];
    for (let i = 0; i < data.length;) {
      const c = data[i++];
      if (c >= 1 && c <= 8) { for (let j = 0; j < c && i < data.length; j++) out.push(data[i++]); }
      else if (c < 0x80) out.push(c);
      else if (c >= 0xc0) out.push(32, c ^ 0x80);
      else {
        const v = (c << 8) | data[i++];
        const dist = (v >> 3) & 0x7ff;
        const len = (v & 7) + 3;
        if (!dist || dist > out.length) continue;
        for (let j = 0; j < len; j++) out.push(out[out.length - dist]);
      }
    }
    return Uint8Array.from(out);
  }

  /* Number of extra bytes that trail a MOBI text record (flags from the MOBI header). */
  function trailingSize(rec, flags) {
    let end = rec.length;
    for (let bit = 15; bit > 0; bit--) {
      if (!(flags & (1 << bit))) continue;
      let size = 0;
      for (let i = Math.max(0, end - 4); i < end; i++) { if (rec[i] & 0x80) size = 0; size = (size << 7) | (rec[i] & 0x7f); }
      end -= size;
    }
    if (flags & 1) end -= (rec[end - 1] & 3) + 1;
    return rec.length - Math.max(0, end);
  }

  /* Classic MOBI / AZW / PRC and the KF7 part of AZW3 hybrids.
     Returns { html, title, images: [Uint8Array|null] }. */
  async function mobi(blob) {
    if (blob.size > 150 * 1024 * 1024) throw new Error('This MOBI file is too large to open.');
    const b = await slice(blob, 0, blob.size);
    const type = ascii(b, 60, 8);
    if (type !== 'BOOKMOBI' && type !== 'TEXtREAd') throw new Error('This is not a MOBI or Kindle book.');
    const n = be16(b, 76);
    const offs = [];
    for (let i = 0; i < n; i++) offs.push(be32(b, 78 + i * 8));
    const record = (i) => b.subarray(offs[i], i + 1 < n ? offs[i + 1] : b.length);
    const r0 = record(0);
    const compression = be16(r0, 0), textCount = be16(r0, 8);
    if (be16(r0, 12) !== 0) throw new DrmError();
    let encoding = 1252, version = 0, firstImage = 0, flags = 0, title = '';
    if (r0.length > 132 && ascii(r0, 16, 4) === 'MOBI') {
      const headerLen = be32(r0, 20);
      encoding = be32(r0, 28);
      version = be32(r0, 36);
      title = new TextDecoder().decode(r0.subarray(be32(r0, 84), be32(r0, 84) + be32(r0, 88)));
      firstImage = be32(r0, 108);
      if (headerLen >= 228 && r0.length > 243) flags = be16(r0, 242);
    }
    /* DRM is ruled out above; these two layouts are read by FileCraftKindle instead. */
    if (version >= 8 || compression === 17480) throw Object.assign(new Error('This Kindle layout needs the KF8 reader.'), { needsKindle: true });
    if (compression !== 1 && compression !== 2) throw new Error('Unknown MOBI compression.');
    const parts = [];
    let total = 0;
    for (let i = 1; i <= textCount && i < n; i++) {
      let rec = record(i);
      rec = rec.subarray(0, rec.length - trailingSize(rec, flags));
      const text = compression === 2 ? palmDocDecompress(rec) : rec;
      parts.push(text);
      total += text.length;
      if (total > MAX_ENTRY) throw new Error('This book is over the safety size limit.');
    }
    const bytes = new Uint8Array(total);
    let o = 0;
    for (const part of parts) { bytes.set(part, o); o += part.length; }
    const html = new TextDecoder(encoding === 65001 ? 'utf-8' : 'windows-1252').decode(bytes);
    const images = [];
    if (firstImage && firstImage < n) {
      for (let i = firstImage; i < n; i++) {
        const r = record(i);
        const isImage = (r[0] === 0xff && r[1] === 0xd8) || (r[0] === 0x89 && r[1] === 0x50) || (r[0] === 0x47 && r[1] === 0x49);
        images.push(isImage ? r : null);
      }
    }
    return { html, title, images };
  }

  const api = { zip, tar, mobi, palmDocDecompress, DrmError };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FileCraftArchive = api;
})(typeof window !== 'undefined' ? window : globalThis);
