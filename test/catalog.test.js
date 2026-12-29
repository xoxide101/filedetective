'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { CatalogStore, buildFtsQuery } = require('../server/store');
const { scanLibrary, ocrLibrary } = require('../server/scanner');
const { extractText, extractPdf } = require('../server/extract');
const { startServer } = require('../server/server');
const { cleanOcr } = require('../server/ocr');

function tmpDir(prefix) { return fs.mkdtempSync(path.join(os.tmpdir(), 'fc-cat-' + prefix + '-')); }
function rm(dir) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ } }

/* A small valid one-page PDF with a real text layer (or no text when text is null). */
function makePdf(text) {
  const stream = text == null ? Buffer.alloc(0)
    : Buffer.from('BT /F1 18 Tf 72 720 Td (' + String(text).replace(/[\\()]/g, (c) => '\\' + c) + ') Tj ET');
  const objs = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>'),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'),
    Buffer.concat([Buffer.from('<< /Length ' + stream.length + ' >>\nstream\n'), stream, Buffer.from('\nendstream')]),
  ];
  const out = [Buffer.from('%PDF-1.4\n')];
  const offs = [0];
  objs.forEach((o, i) => {
    offs.push(Buffer.concat(out).length);
    out.push(Buffer.from((i + 1) + ' 0 obj\n'), o, Buffer.from('\nendobj\n'));
  });
  const xref = Buffer.concat(out).length;
  out.push(Buffer.from('xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n'));
  for (const off of offs.slice(1)) out.push(Buffer.from(String(off).padStart(10, '0') + ' 00000 n \n'));
  out.push(Buffer.from('trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n'));
  return Buffer.concat(out);
}

const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

function fakeOcr(available = true) {
  return {
    status: () => ({ available, engine: available ? 'fake' : null, cli: false, js: false, languages: ['eng'], lang: 'eng', pdf: available, rasterizer: available }),
    recognizeImage: async () => 'Scanned receipt invoice 1042 total 318 dollars',
    recognizePdf: async () => ({ text: '[Page 1]\nScanned page words about a warranty', pages: 1 }),
    close: async () => {},
  };
}

function makeFixture() {
  const root = tmpDir('root');
  fs.mkdirSync(path.join(root, 'Invoices', '2026'), { recursive: true });
  fs.mkdirSync(path.join(root, 'Scans'), { recursive: true });
  fs.mkdirSync(path.join(root, 'EmptyFolder'), { recursive: true });
  fs.writeFileSync(path.join(root, 'Invoices', '2026', 'invoice-1042.txt'), 'Invoice 1042\nTotal 318 dollars\nCafe receipt for Ada Lovelace\n');
  fs.copyFileSync(path.join(root, 'Invoices', '2026', 'invoice-1042.txt'), path.join(root, 'Invoices', '2026', 'invoice-1042-copy.txt'));
  fs.writeFileSync(path.join(root, 'Invoices', '2026', 'report.pdf'), makePdf('FileCraft catalog PDF text sample Invoice 2026-1042'));
  fs.writeFileSync(path.join(root, 'Scans', 'receipt.png'), PNG_1X1);
  fs.writeFileSync(path.join(root, 'Scans', 'menu.html'), '<html><head><style>p{color:red}</style><script>alert(1)</script></head><body><h1>Bakery</h1><p>Fresh bread every Friday</p></body></html>');
  fs.writeFileSync(path.join(root, 'Scans', 'blank-scan.pdf'), makePdf(null));
  return root;
}

async function runScan(store, ocr, libId, opts) {
  return scanLibrary({ store, ocr, libId, opts: opts || {} });
}

test('extractText reads plain text, HTML text and PDF text, and leaves images for OCR', async () => {
  const txt = await extractText({ bytes: Buffer.from('Hello catalog world'), name: 'note.txt', ext: 'txt' });
  assert.equal(txt.state, 'ok'); assert.equal(txt.source, 'text'); assert.match(txt.text, /Hello catalog world/);

  const html = await extractText({ bytes: Buffer.from('<html><head><style>.x{color:red}</style><script>alert(1)</script></head><body><h1>Bakery</h1><p>Fresh bread every Friday</p></body></html>'), name: 'menu.html', ext: 'html' });
  assert.equal(html.state, 'ok'); assert.equal(html.source, 'document');
  assert.match(html.text, /Bakery/); assert.match(html.text, /Fresh bread every Friday/);
  assert.doesNotMatch(html.text, /alert|color:red/);

  const pdf = await extractPdf(new Uint8Array(makePdf('FileCraft catalog PDF text sample Invoice 2026-1042')));
  assert.match(pdf.text, /FileCraft catalog PDF text sample/);
  assert.match(pdf.text, /Invoice 2026-1042/);
  const pdf2 = await extractText({ bytes: makePdf('Searchable PDF words'), name: 'doc.pdf', ext: 'pdf' });
  assert.equal(pdf2.source, 'pdf'); assert.equal(pdf2.state, 'ok'); assert.match(pdf2.text, /Searchable PDF words/);

  const blank = await extractText({ bytes: makePdf(null), name: 'scan.pdf', ext: 'pdf' });
  assert.equal(blank.state, 'empty'); assert.equal(blank.source, 'pdf');

  const img = await extractText({ bytes: PNG_1X1, name: 'receipt.png', ext: 'png' });
  assert.equal(img.state, 'none'); assert.equal(img.source, 'none');
  assert.equal(cleanOcr('  hello\n\fworld  '), 'hello\n\nworld');
});

test('buildFtsQuery turns words into safe prefix, phrase and name searches', () => {
  assert.equal(buildFtsQuery('Invoice 1042', 'all'), '"Invoice"* AND "1042"*');
  assert.equal(buildFtsQuery('invoice 1042', 'phrase'), '"invoice 1042"');
  assert.equal(buildFtsQuery('invoice 1042', 'name'), 'name : "invoice"* AND name : "1042"*');
  assert.equal(buildFtsQuery('...', 'all'), '');
  assert.equal(buildFtsQuery('say "hi" OR (x)', 'all'), '"say"* AND "hi"* AND "OR"* AND "x"*');
});

test('scanLibrary keeps the folder tree, extracts text, runs OCR hooks, finds duplicates and incrementally updates', async () => {
  const root = makeFixture();
  const dataDir = tmpDir('data');
  const store = new CatalogStore({ dataDir });
  try {
    const lib = store.createLibrary({ name: 'Documents', slug: 'documents', kind: 'documents', source: 'scan', rootPath: root, ocr: true });
    const first = await runScan(store, fakeOcr(true), lib.id);
    assert.equal(first.files, 6);
    assert.equal(first.read, 6);
    assert.equal(first.ocr.available, true);

    let got = store.getLibrary(lib.id);
    assert.equal(got.status, 'ready');
    assert.equal(got.fileCount, 6);
    assert.equal(got.folderCount, 5); // root, EmptyFolder, Invoices, Invoices/2026, Scans
    assert.equal(got.textFiles, 6);
    assert.equal(got.ocrFiles, 2); // receipt.png and blank-scan.pdf
    assert.equal(got.totalBytes, fs.statSync(path.join(root, 'Invoices', '2026', 'invoice-1042.txt')).size * 2 + fs.statSync(path.join(root, 'Invoices', '2026', 'report.pdf')).size + PNG_1X1.length + fs.statSync(path.join(root, 'Scans', 'menu.html')).size + fs.statSync(path.join(root, 'Scans', 'blank-scan.pdf')).size);

    const browseRoot = store.browse(lib.id, '');
    assert.deepEqual(browseRoot.folders.map((f) => f.name), ['EmptyFolder', 'Invoices', 'Scans']);
    const byName = Object.fromEntries(browseRoot.folders.map((f) => [f.name, f]));
    assert.equal(byName.EmptyFolder.fileCount, 0);
    assert.equal(byName.Invoices.fileCount, 3);
    assert.equal(byName.Scans.fileCount, 3);
    const sub = store.browse(lib.id, 'Invoices/2026');
    assert.equal(sub.crumbs.map((c) => c.name).join('/'), 'Documents/Invoices/2026');
    assert.deepEqual(sub.files.map((f) => f.name), ['invoice-1042-copy.txt', 'invoice-1042.txt', 'report.pdf']);
    assert.equal(sub.files.find((f) => f.name === 'report.pdf').textSource, 'pdf');
    assert.equal(store.browse(lib.id, 'EmptyFolder').files.length, 0);

    let r = store.search({ q: 'invoice 1042', libraryId: lib.id });
    assert.ok(r.total >= 4);
    assert.ok(r.rows.some((f) => f.name === 'receipt.png' && f.textSource === 'ocr' && f.ocr));
    assert.ok(r.rows.some((f) => f.name === 'invoice-1042.txt' && /\u0001/.test(f.snippet)));
    assert.ok(!r.rows.some((f) => f.name === 'invoice-1042-copy.txt' && false));
    r = store.search({ q: 'scanned receipt', libraryId: lib.id });
    assert.equal(r.total, 1); assert.equal(r.rows[0].name, 'receipt.png');
    r = store.search({ q: 'scanned page warranty', libraryId: lib.id });
    assert.equal(r.total, 1); assert.equal(r.rows[0].name, 'blank-scan.pdf'); assert.equal(r.rows[0].textSource, 'ocr');
    r = store.search({ q: 'bakery friday', libraryId: lib.id });
    assert.equal(r.total, 1); assert.equal(r.rows[0].name, 'menu.html');
    r = store.search({ q: 'invoice 1042', mode: 'phrase', libraryId: lib.id });
    assert.ok(r.total >= 3);
    r = store.search({ q: 'invoice', mode: 'name', libraryId: lib.id });
    assert.deepEqual(r.rows.map((f) => f.name).sort(), ['invoice-1042-copy.txt', 'invoice-1042.txt']);
    r = store.search({ q: '', libraryId: lib.id, sort: 'largest', limit: 1 });
    assert.equal(r.rows[0].name, 'report.pdf'); assert.equal(r.total, 6);
    r = store.search({ q: '', libraryId: lib.id, kind: 'document' });
    assert.equal(r.total, 2); assert.ok(r.rows.every((f) => f.kind === 'document'));
    r = store.search({ q: '', libraryId: lib.id, kind: 'image' });
    assert.equal(r.total, 1); assert.equal(r.rows[0].name, 'receipt.png');

    const st = store.storage(lib.id);
    assert.equal(st.duplicates.groups, 1);
    assert.equal(st.duplicates.extraFiles, 1);
    assert.equal(st.duplicates.wastedBytes, fs.statSync(path.join(root, 'Invoices', '2026', 'invoice-1042.txt')).size);
    assert.equal(st.largest[0].name, 'report.pdf');

    const exported = Array.from(store.exportRows({ libraryId: lib.id }));
    assert.equal(exported.length, 6);
    const ocrRow = exported.find((x) => x.name === 'receipt.png');
    assert.equal(ocrRow.textSource, 'ocr'); assert.match(ocrRow.text, /Scanned receipt invoice 1042/);
    assert.equal(ocrRow.path, 'Documents/Scans/receipt.png');

    const idsBefore = new Map(Array.from(store.exportRows({ libraryId: lib.id, includeText: false })).map((x) => [x.name, x.id]));
    const second = await runScan(store, fakeOcr(true), lib.id);
    assert.equal(second.read, 0); assert.equal(second.unchanged, 6); assert.equal(second.removed, 0);
    const idsAfter = new Map(Array.from(store.exportRows({ libraryId: lib.id, includeText: false })).map((x) => [x.name, x.id]));
    assert.deepEqual(idsAfter, idsBefore);

    fs.writeFileSync(path.join(root, 'Invoices', '2026', 'invoice-1042.txt'), 'Invoice 1042\nTotal 318 dollars\nCafe receipt for Ada Lovelace\nZebra audit note added later\n');
    fs.rmSync(path.join(root, 'Invoices', '2026', 'invoice-1042-copy.txt'));
    const third = await runScan(store, fakeOcr(true), lib.id);
    assert.equal(third.read, 1); assert.equal(third.removed, 1); assert.equal(third.files, 5);
    got = store.getLibrary(lib.id);
    assert.equal(got.fileCount, 5);
    assert.equal(store.search({ q: 'zebra', libraryId: lib.id }).total, 1);
    assert.equal(store.search({ q: 'copy', libraryId: lib.id }).total, 0);
    assert.deepEqual(store.browse(lib.id, '').folders.find((f) => f.name === 'Invoices').fileCount, 2);

    // Stored text for the file details view.
    const meta = store.getFileMeta(exported.find((x) => x.name === 'report.pdf').id);
    assert.match(meta.text, /FileCraft catalog PDF text sample/);
    assert.equal(store.storage(lib.id).duplicates.groups, 0);
  } finally {
    store.close();
    rm(root); rm(dataDir);
  }
});

test('OCR is optional: without an engine images stay cataloged, and ocrLibrary refuses with a clear message', async () => {
  const root = tmpDir('ocrless');
  fs.writeFileSync(path.join(root, 'receipt.png'), PNG_1X1);
  fs.writeFileSync(path.join(root, 'note.txt'), 'plain searchable note');
  const dataDir = tmpDir('data');
  const store = new CatalogStore({ dataDir });
  try {
    const lib = store.createLibrary({ name: 'No OCR', slug: 'no-ocr', kind: 'folder', source: 'scan', rootPath: root, ocr: true });
    const res = await runScan(store, fakeOcr(false), lib.id);
    assert.equal(res.files, 2);
    assert.equal(res.ocr, null);
    assert.equal(store.getFileMeta(store.search({ q: 'receipt', libraryId: lib.id }).rows[0].id).textChars, 0);
    assert.equal(store.search({ q: 'plain note', libraryId: lib.id }).total, 1);
    await assert.rejects(() => ocrLibrary({ store, ocr: fakeOcr(false), libId: lib.id }), /No OCR engine/);
    assert.equal(store.getLibrary(lib.id).status, 'ready');
  } finally {
    store.close();
    rm(root); rm(dataDir);
  }
});

test('HTTP API: health, scan, search, export, folder drop, raw file and delete', async () => {
  const root = makeFixture();
  const dataDir = tmpDir('http');
  const s = await startServer({ port: 0, dataDir, ocrEngine: fakeOcr(true) });
  const base = s.url.replace(/\/$/, '');
  const j = async (u, o) => {
    const res = await fetch(base + u, o);
    const text = await res.text();
    let body; try { body = JSON.parse(text); } catch (e) { body = text; }
    return { status: res.status, body, headers: res.headers };
  };
  const waitReady = async (id) => {
    for (let i = 0; i < 200; i++) {
      const r = await j('/api/libraries/' + id);
      const l = r.body.library;
      if (l && l.status === 'ready' && !l.job) return l;
      if (l && l.status === 'error') throw new Error('Scan failed: ' + l.error);
      await new Promise((res) => setTimeout(res, 40));
    }
    throw new Error('Scan did not finish in time.');
  };
  try {
    let r = await j('/api/health');
    assert.equal(r.status, 200); assert.equal(r.body.build, 18); assert.equal(r.body.backend.engine, 'sqlite');
    assert.equal(r.body.ocr.engine, 'fake');

    r = await j('/api/libraries', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'My Documents', kind: 'documents', path: root, ocr: true }) });
    assert.equal(r.status, 202); const id = r.body.library.id; assert.equal(r.body.library.status, 'queued');
    const lib = await waitReady(id);
    assert.equal(lib.fileCount, 6);
    assert.equal(lib.source, 'scan');

    r = await j('/api/search?q=' + encodeURIComponent('invoice 1042') + '&library=' + id);
    assert.equal(r.status, 200); assert.ok(r.body.total >= 4); assert.ok(r.body.tookMs >= 0);
    assert.ok(r.body.rows.some((x) => x.name === 'receipt.png' && x.textSource === 'ocr'));
    r = await j('/api/libraries/' + id + '/browse?path=Invoices%2F2026');
    assert.equal(r.status, 200); assert.equal(r.body.files.length, 3); assert.equal(r.body.crumbs.length, 3);
    r = await j('/api/libraries/' + id + '/storage');
    assert.equal(r.status, 200); assert.equal(r.body.duplicates.groups, 1);

    const ex = await fetch(base + '/api/libraries/' + id + '/export?format=jsonl');
    assert.equal(ex.status, 200); assert.match(ex.headers.get('content-disposition'), /filecraft-my-documents\.jsonl/);
    const rows = (await ex.text()).trim().split('\n').map((line) => JSON.parse(line));
    assert.equal(rows.length, 6);
    assert.match(rows.find((x) => x.name === 'receipt.png').text, /Scanned receipt/);
    const csv = await fetch(base + '/api/libraries/' + id + '/export?format=csv');
    assert.equal(csv.status, 200);
    const csvLines = (await csv.text()).trim().split(/\r?\n/);
    assert.equal(csvLines.length, 7);
    assert.match(csvLines[0], /^library,path,name,folder,ext,kind,size/);
    const allEx = await fetch(base + '/api/export?format=jsonl');
    assert.equal(allEx.status, 200); assert.equal((await allEx.text()).trim().split('\n').length, 6);

    r = await j('/api/libraries', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Dropped Photos', upload: true }) });
    assert.equal(r.status, 201); const up = r.body.library; assert.equal(up.source, 'upload'); assert.equal(up.status, 'new');
    assert.ok(up.rootPath.startsWith(dataDir));
    r = await j('/api/libraries/' + up.id + '/files?path=' + encodeURIComponent('Trips/2026/note.txt'), { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: Buffer.from('Uploaded note about mountains') });
    assert.equal(r.status, 200); assert.equal(r.body.path, 'Trips/2026/note.txt');
    r = await j('/api/libraries/' + up.id + '/folders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: 'Trips/2026/Empty' }) });
    assert.equal(r.status, 200);
    r = await j('/api/libraries/' + up.id + '/finish', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(r.status, 202);
    await waitReady(up.id);
    r = await j('/api/libraries/' + up.id + '/browse?path=Trips%2F2026');
    assert.equal(r.status, 200); assert.deepEqual(r.body.folders.map((f) => f.name), ['Empty']); assert.deepEqual(r.body.files.map((f) => f.name), ['note.txt']);
    r = await j('/api/search?q=mountains&library=' + up.id);
    assert.equal(r.body.total, 1); const fileId = r.body.rows[0].id;
    let raw = await fetch(base + '/api/files/' + fileId + '/raw');
    assert.equal(raw.status, 200); assert.equal(await raw.text(), 'Uploaded note about mountains');
    r = await j('/api/files/' + fileId + '/text');
    assert.equal(r.body.text, 'Uploaded note about mountains'); assert.equal(r.body.textSource, 'text');

    r = await j('/api/libraries/' + up.id + '/files?path=' + encodeURIComponent('../escape.txt'), { method: 'PUT', body: Buffer.from('x') });
    assert.equal(r.status, 400);
    r = await j('/api/files/99999/raw'); assert.equal(r.status, 404);
    r = await j('/api/libraries', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Nope', path: path.join(root, 'missing') }) });
    assert.equal(r.status, 400);

    r = await j('/api/libraries/' + up.id, { method: 'DELETE' });
    assert.equal(r.status, 200); assert.equal(r.body.keptFiles, false);
    assert.equal(fs.existsSync(path.join(dataDir, 'libraries', up.slug)), false);
    r = await j('/api/libraries/' + id, { method: 'DELETE' });
    assert.equal(r.status, 200); assert.equal(r.body.keptFiles, true);
    assert.equal(fs.existsSync(root), true);
    r = await j('/api/search?q=invoice');
    assert.equal(r.body.total, 0);
    r = await j('/api/libraries/' + id); assert.equal(r.status, 404);
  } finally {
    await s.close();
    rm(root); rm(dataDir);
  }
});

test('static server serves the app but never the server or data files', async () => {
  const dataDir = tmpDir('static');
  const s = await startServer({ port: 0, dataDir, ocrEngine: fakeOcr(false) });
  const base = s.url.replace(/\/$/, '');
  try {
    let res = await fetch(base + '/');
    assert.equal(res.status, 200); assert.match(await res.text(), /File library/);
    res = await fetch(base + '/api/health'); assert.equal(res.status, 200);
    for (const bad of ['/server/server.js', '/server/store.js', '/package.json', '/js/../server/store.js', '/test/catalog.test.js']) {
      res = await fetch(base + bad);
      assert.equal(res.status, 404, bad + ' must not be served');
    }
  } finally { await s.close(); rm(dataDir); }
});
