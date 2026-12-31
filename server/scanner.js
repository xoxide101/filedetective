/* FileCraft library — walk a folder, keep its tree, extract text and run OCR. */
'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { extractText, classifyFile, cleanText, IMAGE_EXTS } = require('./extract');

function envNumber(name, fallback) {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}
const READ_FULL_MAX = () => envNumber('FILECRAFT_READ_FULL_MAX', 64 * 1024 * 1024);
const HASH_MAX = () => envNumber('FILECRAFT_HASH_MAX', 16 * 1024 * 1024 * 1024);
const HEAD_MAX = () => envNumber('FILECRAFT_HEAD_MAX', 1024 * 1024);
const OCR_MAX = () => envNumber('FILECRAFT_OCR_MAX_BYTES', 25 * 1024 * 1024);

function folderOf(relPath) {
  const i = relPath.lastIndexOf('/');
  return i >= 0 ? relPath.slice(0, i) : '';
}

async function walkFolder(root) {
  const dirs = [];
  const files = [];
  const errors = [];
  let skipped = 0;
  async function visit(absDir, relDir, depth) {
    let entries;
    try { entries = await fsp.readdir(absDir, { withFileTypes: true }); }
    catch (e) { errors.push({ path: relDir || '.', error: e.message || String(e) }); return; }
    entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
    for (const ent of entries) {
      const abs = path.join(absDir, ent.name);
      const rel = relDir ? relDir + '/' + ent.name : ent.name;
      if (ent.isSymbolicLink()) { skipped++; continue; }
      if (ent.isDirectory()) {
        dirs.push({ relPath: rel, parentRel: relDir, name: ent.name, depth: depth + 1 });
        await visit(abs, rel, depth + 1);
      } else if (ent.isFile()) {
        try {
          const st = await fsp.stat(abs);
          files.push({ relPath: rel, name: ent.name, absPath: abs, size: st.size, mtimeMs: Math.round(st.mtimeMs) });
        } catch (e) { errors.push({ path: rel, error: e.message || String(e) }); }
      } else {
        skipped++;
      }
    }
  }
  await visit(path.resolve(root), '', 0);
  return { dirs, files, errors, skipped };
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const n = Math.max(1, Math.min(limit, items.length));
  const workers = [];
  for (let w = 0; w < n; w++) {
    workers.push((async () => {
      for (;;) {
        const i = next++;
        if (i >= items.length) return;
        out[i] = await fn(items[i], i);
      }
    })());
  }
  await Promise.all(workers);
  return out;
}

async function hashFile(absPath) {
  return new Promise((resolve) => {
    const h = crypto.createHash('sha256');
    const s = fs.createReadStream(absPath);
    s.on('data', (d) => h.update(d));
    s.on('error', () => resolve(null));
    s.on('end', () => resolve(h.digest('hex')));
  });
}

/* Read the first bytes of a file without loading all of it (files over READ_FULL_MAX). */
async function readHead(absPath, n) {
  let fh = null;
  try {
    fh = await fsp.open(absPath, 'r');
    const buf = Buffer.alloc(Math.max(0, Math.min(n, 1024 * 1024)));
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
    return new Uint8Array(buf.buffer, buf.byteOffset, bytesRead);
  } catch (e) { return null; } finally { if (fh) await fh.close().catch(() => {}); }
}

async function processFile(lib, file, folderId, opts) {
  const extIn = (file.name.match(/\.([A-Za-z0-9_+-]{1,12})$/) || ['', ''])[1].toLowerCase();
  const base = {
    folderId, name: file.name, relPath: file.relPath, ext: extIn, kind: 'other', mime: 'application/octet-stream',
    size: file.size, mtimeMs: file.mtimeMs, sha256: null, text: '', textSource: 'none', textState: 'none', textNote: '', ocr: false,
  };
  let bytes = null;
  let head = null;
  try {
    if (file.size <= READ_FULL_MAX()) {
      const buf = await fsp.readFile(file.absPath);
      bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    } else {
      head = await readHead(file.absPath, Math.min(file.size, HEAD_MAX()));
    }
  } catch (e) {
    base.textState = 'error';
    base.textNote = 'Could not read the file: ' + (e.message || e);
    return base;
  }
  const cls = classifyFile(file.name, bytes || head);
  base.ext = cls.ext || extIn;
  base.kind = cls.kind || 'other';
  base.mime = cls.mime || 'application/octet-stream';

  if (bytes) {
    base.sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    if (bytes.length <= opts.extractMax) {
      const ex = await extractText({ bytes, name: file.name, ext: base.ext });
      base.text = ex.text || '';
      base.textSource = ex.source || 'none';
      base.textState = ex.state || 'none';
      base.textNote = ex.note || '';
    } else {
      base.textState = 'skipped';
      base.textNote = 'File is larger than the ' + Math.round(opts.extractMax / (1024 * 1024)) + ' MB text limit.';
    }
  } else {
    if (file.size <= HASH_MAX()) base.sha256 = await hashFile(file.absPath);
    base.textState = 'skipped';
    base.textNote = 'File is larger than the ' + Math.round(opts.extractMax / (1024 * 1024)) + ' MB text read limit.';
    if (IMAGE_EXTS.has(base.ext)) { base.textState = 'none'; base.textNote = 'OCR can read text from this image.'; }
  }
  return base;
}

async function runOcrPass({ store, ocr, lib, opts, onProgress }) {
  const st = ocr.status();
  if (!st.available) return { processed: 0, ok: 0, empty: 0, skipped: 0, failed: 0, available: false };
  const candidates = store.filesNeedingOcr(lib.id, { force: Boolean(opts.forceOcr) });
  const stats = { processed: 0, ok: 0, empty: 0, skipped: 0, failed: 0, available: true };
  const maxBytes = OCR_MAX();
  for (const f of candidates) {
    stats.processed++;
    if (onProgress) onProgress({ phase: 'ocr', processed: stats.processed, total: candidates.length, current: f.relPath });
    const abs = path.join(f.rootPath, f.relPath);
    if (f.size > maxBytes) {
      store.updateFileText(f.id, { text: '', source: f.textSource === 'pdf' ? 'pdf' : 'ocr', state: 'skipped', note: 'File is larger than the ' + Math.round(maxBytes / (1024 * 1024)) + ' MB OCR limit.', ocr: 1 });
      stats.skipped++;
      continue;
    }
    try {
      let text = '';
      let note = '';
      if (IMAGE_EXTS.has(f.ext)) {
        text = cleanText(await ocr.recognizeImage(abs, f.ext));
        note = text ? 'OCR text from the image.' : 'OCR found no words in the image.';
      } else if (f.ext === 'pdf') {
        const res = await ocr.recognizePdf(abs, opts.ocrMaxPages || 25);
        if (res.skipped) {
          store.updateFileText(f.id, { text: '', source: 'pdf', state: 'no_engine', note: res.reason || '', ocr: 0 });
          stats.skipped++;
          continue;
        }
        text = cleanText(res.text || '');
        note = text ? 'OCR text from ' + res.pages + ' PDF page' + (res.pages === 1 ? '' : 's') + '.' : 'OCR found no words in the PDF pages.';
      }
      text = text.slice(0, envNumber('FILECRAFT_MAX_TEXT_CHARS', 1000000));
      store.updateFileText(f.id, { text, source: 'ocr', state: text ? 'ok' : 'empty', note, ocr: 1 });
      if (text) stats.ok++; else stats.empty++;
    } catch (e) {
      store.updateFileText(f.id, { text: '', source: f.textSource === 'pdf' ? 'pdf' : 'ocr', state: 'error', note: 'OCR failed: ' + (e.message || e), ocr: 0 });
      stats.failed++;
    }
  }
  return stats;
}

async function scanLibrary({ store, ocr, libId, opts = {}, onProgress = null }) {
  const lib = store.getLibrary(libId);
  if (!lib) throw new Error('Source not found.');
  store.setStatus(libId, 'scanning', null);
  const progress = (p) => { if (onProgress) { try { onProgress(p); } catch (e) { /* ignore */ } } };
  try {
    if (!lib.rootPath || !fs.existsSync(lib.rootPath) || !fs.statSync(lib.rootPath).isDirectory()) {
      throw new Error('Folder not found: ' + lib.rootPath);
    }
    progress({ phase: 'scan', processed: 0, total: 0, current: 'Reading the folder tree…' });
    const walked = await walkFolder(lib.rootPath);
    const rootErr = walked.errors.find((e) => e.path === '.');
    if (rootErr && !walked.files.length) throw new Error('Could not read the folder: ' + rootErr.error);
    const folderIds = store.transaction(() => store.ensureFolders(libId, lib.name, walked.dirs));
    const existing = store.existingFiles(libId);
    const seen = new Set(walked.files.map((f) => f.relPath));
    const gone = [];
    for (const [rel, ex] of existing) if (!seen.has(rel)) gone.push(ex.id);
    if (gone.length) store.transaction(() => { for (const id of gone) store.deleteFileRecord(id); });

    const pending = [];
    let unchanged = 0;
    for (const f of walked.files) {
      const ex = existing.get(f.relPath);
      if (!opts.force && ex && ex.size === f.size && ex.mtimeMs === f.mtimeMs) { unchanged++; continue; }
      pending.push(f);
    }
    const runOpts = {
      extractMax: envNumber('FILECRAFT_EXTRACT_MAX_BYTES', 64 * 1024 * 1024),
      forceOcr: Boolean(opts.forceOcr),
      ocrMaxPages: opts.ocrMaxPages,
    };
    const batchSize = 20;
    let done = 0;
    progress({ phase: 'scan', processed: 0, total: pending.length, current: '' });
    for (let i = 0; i < pending.length; i += batchSize) {
      const batch = pending.slice(i, i + batchSize);
      progress({ phase: 'scan', processed: done, total: pending.length, current: batch[0] ? batch[0].relPath : '' });
      const results = await mapLimit(batch, 4, (f) => processFile(lib, f, folderIds.get(folderOf(f.relPath)) || folderIds.get(''), runOpts));
      store.transaction(() => {
        for (const rec of results) store.replaceFile(libId, lib.name, rec);
      });
      done += batch.length;
    }
    let ocrStats = null;
    if (lib.ocr && ocr.status().available) {
      progress({ phase: 'ocr', processed: 0, total: 0, current: 'Looking for pictures and scanned PDFs…' });
      ocrStats = await runOcrPass({ store, ocr, lib, opts: runOpts, onProgress: progress });
    }
    store.finishScan(libId, Date.now());
    return { files: walked.files.length, folders: walked.dirs.length, read: pending.length, unchanged, removed: gone.length, walkErrors: walked.errors.length, skipped: walked.skipped, ocr: ocrStats };
  } catch (e) {
    store.setStatus(libId, 'error', e.message || String(e));
    throw e;
  }
}

async function ocrLibrary({ store, ocr, libId, opts = {}, onProgress = null }) {
  const lib = store.getLibrary(libId);
  if (!lib) throw new Error('Source not found.');
  if (!ocr.status().available) throw new Error('No OCR engine is available. Install Tesseract, or run npm install to add the optional tesseract.js package.');
  store.setStatus(libId, 'ocr', null);
  const progress = (p) => { if (onProgress) { try { onProgress(p); } catch (e) { /* ignore */ } } };
  try {
    progress({ phase: 'ocr', processed: 0, total: 0, current: 'Looking for pictures and scanned PDFs…' });
    const stats = await runOcrPass({ store, ocr, lib, opts, onProgress: progress });
    store.transaction(() => {
      store.recomputeLibrary(libId);
      store.setStatus(libId, 'ready', null);
    });
    return stats;
  } catch (e) {
    store.setStatus(libId, 'error', e.message || String(e));
    throw e;
  }
}

module.exports = { scanLibrary, ocrLibrary, walkFolder, runOcrPass, folderOf };
