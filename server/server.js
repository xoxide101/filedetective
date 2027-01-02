/* FileCraft library server — serves the static FileCraft app and a local catalog API.
   Run:  node server/server.js  (Node 22.5 or newer; default http://127.0.0.1:4318/) */
'use strict';

const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { pipeline } = require('stream/promises');
const { CatalogStore, applyPull } = require('./store');
const { createOcrEngine } = require('./ocr');
const { scanLibrary, ocrLibrary } = require('./scanner');
const { DownloadManager } = require('./downloads');
const { relay, byteRange } = require('./library-proxy');
const artPages = require('./art-pages').createArtPages();
const artShops = require('./art-shops');

const BUILD = 18;
const DEFAULT_PORT = 4318;
const KINDS = new Set(['folder', 'documents', 'google-drive', 'onedrive', 'drop']);
const SCAN_KINDS = new Set(['folder', 'documents', 'google-drive', 'onedrive']);
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon', '.wasm': 'application/wasm', '.csv': 'text/csv; charset=utf-8',
};

function defaultDataDir() {
  if (process.platform === 'win32') return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'FileCraft');
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'FileCraft');
  return path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'filecraft');
}
function expandHome(p) {
  const s = String(p || '').trim().replace(/^"|"$/g, '');
  if (s === '~') return os.homedir();
  if (/^~[\\/]/.test(s)) return path.join(os.homedir(), s.slice(2));
  return fromUnc(s);
}
/* A network path as Windows shows it (\\server\share\folder) becomes the server's own path when the server
   runs on that NAS: FILECRAFT_UNC_BASE is where the shares are (on a QNAP container: /share). Without it
   the path is used as typed (Windows opens \\server\share itself). */
function fromUnc(s, env = process.env) {
  if (!/^(\\\\|\/\/)[^\\/]+[\\/]/.test(s)) return s;
  const parts = s.split(/[\\/]+/).filter(Boolean).slice(1);
  let base = env.FILECRAFT_UNC_BASE, rest = parts;
  /* FILECRAFT_UNC_MAP: share folder=server path, separated by ; (for example web/craft/data_files=/files):
     only those folders are translated, so the server sees no other share. */
  for (const pair of String(env.FILECRAFT_UNC_MAP || '').split(';')) {
    const i = pair.indexOf('=');
    if (i < 1) continue;
    const pre = pair.slice(0, i).split(/[\\/]+/).filter(Boolean);
    if (pre.length <= parts.length && pre.every((x, k) => x.toLowerCase() === parts[k].toLowerCase())) { base = pair.slice(i + 1).trim(); rest = parts.slice(pre.length); break; }
  }
  if (!base) return s;
  /* Windows shares ignore case (web = Web); match each folder name on disk the same way. */
  let cur = base;
  for (const part of rest) {
    let next = path.posix.join(cur, part);
    if (!fs.existsSync(next)) {
      try { const hit = fs.readdirSync(cur).find((n) => n.toLowerCase() === part.toLowerCase()); if (hit) next = path.posix.join(cur, hit); } catch (e) { /* keep as typed */ }
    }
    cur = next;
  }
  return cur;
}
function toUnc(p, env = process.env) {
  const host = env.FILECRAFT_UNC_HOST;
  if (!host) return '';
  const unc = (segs) => '\\\\' + host + '\\' + segs.filter(Boolean).join('\\');
  for (const pair of String(env.FILECRAFT_UNC_MAP || '').split(';')) {
    const i = pair.indexOf('=');
    if (i < 1) continue;
    const target = pair.slice(i + 1).trim(), rel = path.posix.relative(target, p);
    if (rel === '' || (rel && !rel.startsWith('..'))) return unc(pair.slice(0, i).split(/[\\/]+/).concat(rel ? rel.split('/') : []));
  }
  const base = env.FILECRAFT_UNC_BASE;
  if (!base) return '';
  const rel = path.posix.relative(base, p);
  if (!rel || rel.startsWith('..')) return '';
  return unc(rel.split('/'));
}
function slugify(name) {
  const s = String(name || '').normalize('NFKD').replace(/[^\w\s-]/g, '').trim().toLowerCase().replace(/[\s_]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  return s || 'source';
}
function uniqueSlug(store, name) {
  const base = slugify(name);
  if (!store.slugExists(base)) return base;
  for (let i = 2; i < 10000; i++) { const s = base + '-' + i; if (!store.slugExists(s)) return s; }
  return base + '-' + Date.now();
}
function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}
function isDir(p) {
  try { return fs.statSync(p).isDirectory(); } catch (e) { return false; }
}
/* Folders the server may show in its folder browser. FILECRAFT_ROOTS (separated by ; or ,) wins;
   in the NAS container that is /files. Otherwise: /files when it exists, else the home folder
   (plus drive letters on Windows). Browsing never leaves these roots. */
function browseRoots(env = process.env, platform = process.platform) {
  const list = String(env.FILECRAFT_ROOTS || '').split(/[;,]/).map((s) => s.trim()).filter(Boolean);
  if (list.length) return list.map((p) => path.resolve(p)).filter(isDir);
  if (platform !== 'win32' && isDir('/files')) return ['/files'];
  const out = [os.homedir()];
  if (platform === 'win32') for (const c of 'CDEFGHIJKLMNOPQRSTUVWXYZ') { const d = c + ':\\'; if (isDir(d)) out.push(d); }
  return out.filter(isDir);
}
function insideRoot(p, roots) {
  const r = path.resolve(p);
  return roots.some((root) => {
    const a = path.resolve(root);
    if (process.platform === 'win32') return r.toLowerCase() === a.toLowerCase() || r.toLowerCase().startsWith(a.toLowerCase().replace(/[\\/]+$/, '') + path.sep);
    return r === a || r.startsWith(a.replace(/\/+$/, '') + path.sep);
  });
}
function browseFolder(p, roots) {
  if (!p) {
    if (roots.length === 1) return browseFolder(roots[0], roots);
    return { roots, path: '', parent: '', dirs: roots.map((r) => ({ name: r, path: r, unc: toUnc(r) })), files: 0, bytes: 0 };
  }
  const dir = path.resolve(p);
  if (!insideRoot(dir, roots)) throw httpError(403, 'That folder is outside the folders this server may show.');
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { throw httpError(404, 'The server cannot open that folder.'); }
  const dirs = []; let files = 0, bytes = 0;
  for (const e of ents) {
    if (e.name.startsWith('.') || e.name.startsWith('@')) continue;
    /* system volumes and backup stores are not offered at the top of /share */
    if (dir === '/share' && /^(CACHEDEV\d+_DATA|HD[A-Z]{1,2}_DATA|Container|external|proxmox-backups|Browser Station|Multiple folders.*)$/i.test(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      let n = 0, d = 0;
      try { for (const c of fs.readdirSync(full, { withFileTypes: true })) { if (c.isDirectory()) d++; else n++; } } catch (x) { /* unreadable */ }
      dirs.push({ name: e.name, path: full, unc: toUnc(full), files: n, dirs: d });
    } else { files++; try { bytes += fs.statSync(full).size; } catch (x) { /* ignore */ } }
  }
  dirs.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  const up = path.dirname(dir);
  const atRoot = roots.some((r) => path.resolve(r) === dir);
  return { roots, path: dir, unc: toUnc(dir), parent: atRoot ? '' : up, dirs, files, bytes };
}
function findSuggestions(opts = {}) {
  const platform = opts.platform || process.platform;
  const env = opts.env || process.env;
  const home = opts.home || os.homedir();
  const testDir = opts.isDir || isDir;
  const out = [];
  const join = platform === 'win32' ? path.win32.join : path.join;
  const resolve = platform === 'win32' ? path.win32.resolve : path.resolve;
  const add = (kind, label, p) => {
    if (!p) return;
    let isFolder = false;
    try { isFolder = Boolean(testDir(p)); } catch (e) { isFolder = false; }
    if (isFolder) out.push({ kind, label, path: resolve(p) });
  };
  add('documents', 'Documents', join(home, 'Documents'));
  for (const envName of ['OneDrive', 'OneDriveConsumer', 'OneDriveCommercial']) {
    if (env[envName]) add('onedrive', 'OneDrive', env[envName]);
  }
  add('onedrive', 'OneDrive', join(home, 'OneDrive'));
  for (const c of [join(home, 'Google Drive'), join(home, 'GoogleDrive'), join(home, 'My Drive'), join(home, 'google-drive'), join(home, 'GoogleDrive-mount')]) add('google-drive', 'Google Drive', c);
  if (platform === 'darwin') {
    add('google-drive', 'Google Drive', '/Volumes/GoogleDrive');
    const cloud = join(home, 'Library', 'CloudStorage');
    try {
      for (const name of fs.readdirSync(cloud)) {
        if (/^GoogleDrive/i.test(name)) add('google-drive', 'Google Drive', join(cloud, name));
        else if (/^OneDrive/i.test(name)) add('onedrive', 'OneDrive', join(cloud, name));
      }
    } catch (e) { /* no cloud storage */ }
  }
  if (platform === 'win32') {
    // Google Drive for desktop mounts a virtual drive letter, for example G:\\My Drive.
    for (let i = 68; i <= 90; i++) {
      const drive = String.fromCharCode(i) + ':\\';
      add('google-drive', 'Google Drive', join(drive, 'My Drive'));
      add('google-drive', 'Google Drive', join(drive, 'Shared drives'));
    }
  }
  const seen = new Set();
  return out.filter((s) => { const k = s.kind + '|' + s.path; if (seen.has(k)) return false; seen.add(k); return true; });
}

async function readJson(req, limit = 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw httpError(413, 'Request is too large.');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch (e) { throw httpError(400, 'The request body is not valid JSON.'); }
}
function sendJson(res, status, obj) {
  if (res.headersSent) return;
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store' });
  res.end(body);
}
function safeRelPath(raw) {
  let s = String(raw == null ? '' : raw).replace(/\\/g, '/').replace(/^\/+/, '');
  if (!s || s.indexOf('\0') !== -1) throw httpError(400, 'A file path is required.');
  const parts = s.split('/').filter((x) => x !== '' && x !== '.');
  if (!parts.length || parts.some((x) => x === '..' || x.length > 255)) throw httpError(400, 'The file path is not allowed.');
  return parts.join('/');
}
function resolveInside(root, rel) {
  const base = path.resolve(root);
  const target = path.resolve(base, rel);
  if (target !== base && !target.startsWith(base + path.sep)) throw httpError(400, 'The path leaves the source folder.');
  return target;
}
function csvCell(v) {
  const s = String(v == null ? '' : v);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function downloadName(s) {
  return String(s || 'file').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'file';
}

async function startServer(opts = {}) {
  const appRoot = path.resolve(opts.appRoot || path.resolve(__dirname, '..'));
  const dataDir = path.resolve(opts.dataDir || process.env.FILECRAFT_DATA_DIR || defaultDataDir());
  fs.mkdirSync(dataDir, { recursive: true });
  let store = new CatalogStore({ dataDir });
  let currentDb = { slug: 'default', name: 'Default', dir: dataDir };
  const dbsRoot = path.join(dataDir, 'databases');
  const dbRegistryPath = path.join(dataDir, 'databases.json');
  let dbRegistry = {};
  try {
    const rawDb = JSON.parse(fs.readFileSync(dbRegistryPath, 'utf8'));
    if (rawDb && typeof rawDb === 'object' && !Array.isArray(rawDb)) dbRegistry = rawDb;
  } catch (e) { /* no named databases yet */ }
  const ocr = opts.ocrEngine || await createOcrEngine({ dataDir, appRoot });
  const host = opts.host || '127.0.0.1';
  const port = opts.port == null ? DEFAULT_PORT : Number(opts.port);
  let closed = false;
  let active = null;
  const jobs = new Map();
  const queue = [];

  const dbSlugRe = /^[a-z0-9][a-z0-9-]{0,39}$/;
  const dbDirFor = (slug) => slug === 'default' ? dataDir : path.join(dbsRoot, slug);
  function saveDbRegistry() {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(dbRegistryPath, JSON.stringify(dbRegistry, null, 2));
  }
  function dbSourcesFor(slug, dir) {
    let s = null;
    try {
      if (slug === currentDb.slug) s = store;
      else s = new CatalogStore({ dataDir: dir });
      return s.listLibraries().map((l) => ({
        id: l.id, name: l.name, kind: l.kind, source: l.source, rootPath: l.rootPath || '',
        fileCount: l.fileCount || 0, totalBytes: l.totalBytes || 0, status: l.status || '',
      }));
    } catch (e) { return []; }
    finally { if (s && s !== store) { try { s.close(); } catch (e) { /* ignore */ } } }
  }
  function listDatabases(details) {
    const out = [];
    const seen = new Set(['default']);
    const add = (slug, name, dir, pathFile) => {
      const item = { slug, name, path: path.join(dir, 'catalog.db') };
      if (details) item.sources = dbSourcesFor(slug, dir);
      out.push(item);
    };
    add('default', 'Default', dataDir, 'catalog.db');
    for (const slug of Object.keys(dbRegistry)) {
      if (!dbSlugRe.test(slug) || seen.has(slug)) continue;
      const dir = dbDirFor(slug);
      if (!fs.existsSync(path.join(dir, 'catalog.db'))) continue;
      const info = dbRegistry[slug] || {};
      add(slug, info.name ? String(info.name) : slug, dir, 'catalog.db');
      seen.add(slug);
    }
    return out;
  }
  const dbIsBusy = () => Boolean(active || jobs.size || queue.length);
  function selectDb(slug) {
    const s = String(slug || 'default');
    if (!dbSlugRe.test(s)) throw httpError(400, 'Bad database name.');
    if (s === currentDb.slug) return currentDb;
    let info = null;
    if (s !== 'default') {
      info = listDatabases().find((d) => d.slug === s) || null;
      if (!info) throw httpError(404, 'Database not found: ' + s);
    }
    if (dbIsBusy()) throw httpError(409, 'Wait for the current scan or OCR job to finish before you change the database.');
    const dir = dbDirFor(s);
    const next = new CatalogStore({ dataDir: dir });
    const old = store;
    store = next;
    currentDb = { slug: s, name: s === 'default' ? 'Default' : (info && info.name) || s, dir };
    try { old.close(); } catch (e) { /* ignore */ }
    return currentDb;
  }

  const firstRunPath = path.join(dataDir, 'first-run.json');
  let firstRunMarked = fs.existsSync(firstRunPath);
  function markFirstRunDone(extra) {
    if (firstRunMarked) return;
    firstRunMarked = true;
    try { fs.writeFileSync(firstRunPath, JSON.stringify(Object.assign({ done: true, at: Date.now() }, extra || {}), null, 2)); }
    catch (e) { /* marker is not critical */ }
  }
  function firstRunNeedsSetup() {
    if (firstRunMarked) return false;
    const hasLibs = store.listLibraries().length > 0;
    if (hasLibs || currentDb.slug !== 'default' || Object.keys(dbRegistry).length > 0) {
      markFirstRunDone({ existing: true });
      return false;
    }
    return true;
  }
  function folderEntries(body) {
    const raw = Array.isArray(body && body.folders) ? body.folders : [];
    const out = [];
    const seen = new Set();
    for (const f of raw) {
      const obj = typeof f === 'string' ? { path: f } : (f || {});
      const pin = String(obj.path || '').trim();
      if (!pin) continue;
      const rootPath = path.resolve(expandHome(pin));
      if (!isDir(rootPath)) throw httpError(400, 'Folder not found: ' + rootPath);
      if (seen.has(rootPath)) continue;
      seen.add(rootPath);
      const name = String(obj.name || '').trim().replace(/\s+/g, ' ').slice(0, 80) || path.basename(rootPath) || rootPath;
      const kind = SCAN_KINDS.has(obj.kind) ? obj.kind : 'folder';
      out.push({ rootPath, name, kind, ocr: true });
    }
    return out;
  }
  function addFolderLibraries(folders, doScan) {
    const added = [];
    const skipped = [];
    const existing = new Set(store.listLibraries().filter((l) => l.source === 'scan' && l.rootPath).map((l) => path.resolve(l.rootPath)));
    for (const f of folders) {
      if (existing.has(f.rootPath)) { skipped.push(f.name); continue; }
      const slug = uniqueSlug(store, f.name);
      const lib = store.createLibrary({ name: f.name, slug, kind: f.kind, source: 'scan', rootPath: f.rootPath, ocr: f.ocr });
      if (doScan) enqueue(lib.id, 'scan', {});
      existing.add(f.rootPath);
      added.push(store.getLibrary(lib.id));
    }
    return { added, skipped };
  }

  const withJob = (lib) => lib ? Object.assign({}, lib, { job: jobs.get(lib.id) || null }) : null;
  const requireLib = (id) => {
    const lib = store.getLibrary(id);
    if (!lib) throw httpError(404, 'Source not found.');
    return lib;
  };
  const assertIdle = (id) => {
    if (jobs.has(id)) throw httpError(409, 'This source is busy. Wait for the scan to finish.');
  };

  async function pump() {
    if (active || closed || !queue.length) return;
    const item = queue.shift();
    active = item;
    const started = Date.now();
    jobs.set(item.libId, { type: item.type, phase: item.type === 'ocr' ? 'ocr' : 'scan', processed: 0, total: 0, current: '', startedAt: started });
    const onProgress = (p) => {
      const cur = jobs.get(item.libId) || {};
      jobs.set(item.libId, Object.assign({ type: item.type, startedAt: started }, cur, p));
    };
    const args = { store, ocr, libId: item.libId, opts: item.opts || {}, onProgress };
    try {
      if (item.type === 'ocr') await ocrLibrary(args);
      else await scanLibrary(args);
    } catch (e) {
      console.error('[filecraft] ' + item.type + ' failed for source ' + item.libId + ': ' + (e.message || e));
    } finally {
      jobs.delete(item.libId);
      active = null;
      if (!closed) setImmediate(pump);
    }
  }

  function enqueue(libId, type, jobOpts) {
    assertIdle(libId);
    const rec = { type, phase: 'queued', processed: 0, total: 0, current: '', startedAt: Date.now() };
    jobs.set(libId, rec);
    queue.push({ libId, type, opts: jobOpts || {} });
    setImmediate(pump);
    return rec;
  }

  const downloads = new DownloadManager({
    dataDir,
    getStore: () => store,
    getDbSlug: () => currentDb.slug,
    onComplete: (job) => {
      if (!job.libraryId || job.dbSlug !== currentDb.slug) return;
      try {
        const lib = store.getLibrary(job.libraryId);
        if (lib && lib.source !== 'pull' && !jobs.has(lib.id)) enqueue(lib.id, 'scan', {});
      } catch (e) { /* source was removed */ }
    },
  });

  async function serveStatic(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') throw httpError(405, 'Method not allowed.');
    let rel;
    try { rel = decodeURIComponent(pathname); } catch (e) { throw httpError(400, 'Bad path.'); }
    if (rel === '/' || rel === '') rel = '/index.html';
    if (rel.indexOf('\0') !== -1) throw httpError(400, 'Bad path.');
    const norm = path.posix.normalize(rel);
    const allowedRoot = new Set(['/index.html', '/app.css', '/build.json', '/VERSION', '/LICENSE', '/README.md', '/catalog.html']);
    const allowed = allowedRoot.has(norm) || norm.startsWith('/js/') || norm.startsWith('/docs/');
    if (!allowed || norm.startsWith('/js/vendor/../') || norm.indexOf('..') !== -1) throw httpError(404, 'Not found.');
    const abs = path.resolve(appRoot, '.' + norm);
    if (abs !== appRoot && !abs.startsWith(appRoot + path.sep)) throw httpError(404, 'Not found.');
    let st;
    try { st = await fsp.stat(abs); } catch (e) { throw httpError(404, 'Not found.'); }
    if (!st.isFile()) throw httpError(404, 'Not found.');
    const type = MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    if (req.method === 'HEAD') { res.end(); return; }
    await pipeline(fs.createReadStream(abs), res).catch(() => {});
  }

  function sendExport(res, { libraryId = null, kind = '', format = 'jsonl' } = {}) {
    let base = 'filecraft-catalog';
    if (libraryId) { const lib = requireLib(libraryId); base = 'filecraft-' + lib.slug; }
    res.writeHead(200, {
      'Content-Type': format === 'csv' ? 'text/csv; charset=utf-8' : 'application/x-ndjson; charset=utf-8',
      'Content-Disposition': 'attachment; filename="' + downloadName(base) + (format === 'csv' ? '.csv' : '.jsonl') + '"',
      'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    });
    try {
      if (format === 'csv') {
        res.write('library,path,name,folder,ext,kind,size,modified,sha256,text_source,text_state,text_chars,ocr\r\n');
        for (const r of store.exportRows({ libraryId, kind, includeText: false })) {
          res.write([r.library, r.path, r.name, r.folder, r.ext, r.kind, r.size, r.modified, r.sha256, r.textSource, r.textState, r.textChars, r.ocr ? 'yes' : 'no'].map(csvCell).join(',') + '\r\n');
        }
      } else {
        for (const r of store.exportRows({ libraryId, kind, includeText: true })) {
          const row = {
            library: r.library, path: r.path, name: r.name, folder: r.folder, ext: r.ext, kind: r.kind, mime: r.mime,
            size: r.size, modified: r.modified, sha256: r.sha256, textSource: r.textSource, ocr: r.ocr,
            textChars: r.textChars, text: r.text,
          };
          res.write(JSON.stringify(row) + '\n');
        }
      }
    } catch (e) { /* client closed the download */ }
    res.end();
  }

  async function handleApi(req, res, u) {
    const method = req.method || 'GET';
    const p = u.pathname;

    if (p === '/api/library-proxy' && method === 'POST') return relay(req, res, await readJson(req));
    if (p === '/api/art-shop' && method === 'POST') return artShops.handle(req, res, await readJson(req));
    /* One book's Library of Congress record by ISBN, for pages served through api.php on the NAS: digits only, one fixed
       catalogue address, paced per host like every outside request, so it cannot be used to fetch anything else. */
    if (p === '/api/loc' && method === 'GET') {
      const isbn = String(u.searchParams.get('isbn') || '').replace(/[^\dXx]/g, '').toUpperCase();
      const xml = await artPages.congress(isbn);
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
      return res.end(xml);
    }
    if ((p === '/api/art-page' || p === '/api/art-image' || p === '/api/art-deezer' || p === '/api/art-ddc') && method === 'POST') return artPages.handle(req, res, p.slice(9), await readJson(req));

    if (p === '/api/downloads') {
      if (method === 'GET') return sendJson(res, 200, downloads.list());
      if (method === 'POST') {
        const body = await readJson(req);
        const download = await downloads.add(body);
        return sendJson(res, 201, { download, ...downloads.list() });
      }
      throw httpError(405, 'Method not allowed.');
    }
    if (p === '/api/downloads/settings') {
      if (method === 'GET') return sendJson(res, 200, { settings: downloads.publicSettings() });
      if (method === 'POST') {
        const body = await readJson(req);
        const settings = downloads.updateSettings(body);
        return sendJson(res, 200, { settings, ...downloads.list() });
      }
      throw httpError(405, 'Method not allowed.');
    }
    const dm = /^\/api\/downloads\/(\d+)(?:\/([a-z]+))?$/.exec(p);
    if (dm) {
      const id = Number(dm[1]);
      const action = dm[2] || '';
      if (!action) {
        if (method === 'GET') return sendJson(res, 200, { download: downloads.get(id) });
        if (method === 'DELETE') return sendJson(res, 200, { ...downloads.remove(id), ...downloads.list() });
        throw httpError(405, 'Method not allowed.');
      }
      if (method === 'POST') {
        if (action === 'pause') return sendJson(res, 200, { download: downloads.pause(id), ...downloads.list() });
        if (action === 'resume') return sendJson(res, 200, { download: downloads.resume(id), ...downloads.list() });
        if (action === 'retry') return sendJson(res, 200, { download: downloads.retry(id), ...downloads.list() });
        if (action === 'cancel') return sendJson(res, 200, { download: downloads.cancel(id), ...downloads.list() });
      }
      throw httpError(405, 'Method not allowed.');
    }

    if (p === '/api/setup/first-run' && method === 'POST') {
      if (!firstRunNeedsSetup()) {
        return sendJson(res, 200, { ok: true, already: true, added: [], libraries: store.listLibraries().map(withJob), firstRun: false });
      }
      if (currentDb.slug !== 'default') selectDb('default');
      const docs = findSuggestions().find((s) => s.kind === 'documents' && s.label === 'Documents');
      const added = [];
      if (docs && isDir(docs.path)) {
        const lib = store.createLibrary({ name: 'My Documents', slug: uniqueSlug(store, 'My Documents'), kind: 'documents', source: 'scan', rootPath: path.resolve(docs.path), ocr: true });
        enqueue(lib.id, 'scan', {});
        added.push({ name: lib.name, path: lib.rootPath, library: withJob(store.getLibrary(lib.id)) });
      }
      markFirstRunDone({ added: added.map((a) => a.path) });
      return sendJson(res, added.length ? 201 : 200, {
        ok: true, already: false, added,
        libraries: store.listLibraries().map(withJob),
        current: { slug: currentDb.slug, name: currentDb.name },
        databases: listDatabases(), firstRun: false,
        message: added.length ? '' : 'No Documents folder was found on this computer. Add a folder on the left, or make a database with folders in Database files…',
      });
    }

    if (p === '/api/databases') {
      if (method === 'GET') {
        return sendJson(res, 200, { current: { slug: currentDb.slug, name: currentDb.name }, databases: listDatabases(u.searchParams.get('details') === '1') });
      }
      if (method === 'POST') {
        const body = await readJson(req);
        const name = String(body.name == null ? '' : body.name).trim();
        if (!name) throw httpError(400, 'Type a name for the database.');
        if (name.length > 60) throw httpError(400, 'Keep the database name to 60 characters or less.');
        const folders = folderEntries(body);
        const dup = listDatabases().find((d) => d.name.toLowerCase() === name.toLowerCase());
        if (dup) throw httpError(409, 'A database named "' + dup.name + '" already exists. Pick it from the list.');
        if (dbIsBusy()) throw httpError(409, 'Wait for the current scan or OCR job to finish before you change the database.');
        let base = slugify(name).slice(0, 32);
        if (!base || base === 'source') base = 'db';
        if (base === 'default') base = 'default-2';
        let slug = base;
        for (let i = 2; i < 10000 && (dbRegistry[slug] || fs.existsSync(path.join(dbsRoot, slug))); i++) slug = base + '-' + i;
        const dir = dbDirFor(slug);
        fs.mkdirSync(dir, { recursive: true });
        const tmp = new CatalogStore({ dataDir: dir });
        tmp.close();
        dbRegistry[slug] = { name, createdAt: Date.now() };
        saveDbRegistry();
        selectDb(slug);
        markFirstRunDone({ existing: true });
        const resFolders = folders.length ? addFolderLibraries(folders, body.scan !== false) : { added: [], skipped: [] };
        return sendJson(res, 201, {
          database: { slug, name, path: path.join(dir, 'catalog.db') }, current: { slug, name }, databases: listDatabases(),
          added: resFolders.added.length, skipped: resFolders.skipped, libraries: resFolders.added.map(withJob),
        });
      }
      throw httpError(405, 'Method not allowed.');
    }

    const dbm = /^\/api\/databases\/([a-z0-9][a-z0-9-]{0,39})(?:\/([a-z]+))?$/.exec(p);
    if (dbm) {
      const slug = dbm[1];
      const sub = dbm[2] || '';
      if (sub === 'folders' && method === 'POST') {
        const info = listDatabases().find((d) => d.slug === slug);
        if (!info) throw httpError(404, 'Database not found.');
        const body = await readJson(req);
        const folders = folderEntries(body);
        if (!folders.length) throw httpError(400, 'Pick at least one folder.');
        if (slug !== currentDb.slug) {
          if (dbIsBusy()) throw httpError(409, 'Wait for the current scan or OCR job to finish before you change the database.');
          selectDb(slug);
        }
        const resFolders = addFolderLibraries(folders, body.scan !== false);
        markFirstRunDone({ existing: true });
        return sendJson(res, resFolders.added.length ? 202 : 200, {
          ok: true, database: { slug, name: currentDb.name, path: info.path },
          current: { slug: currentDb.slug, name: currentDb.name }, databases: listDatabases(),
          added: resFolders.added.length, skipped: resFolders.skipped,
          libraries: store.listLibraries().map(withJob),
        });
      }
      if (sub) throw httpError(404, 'Not found.');
      if (method === 'PATCH') {
        if (slug === 'default') throw httpError(400, 'The default database cannot be renamed.');
        const info = listDatabases().find((d) => d.slug === slug);
        if (!info) throw httpError(404, 'Database not found.');
        const body = await readJson(req);
        const name = String(body.name == null ? '' : body.name).trim();
        if (!name) throw httpError(400, 'Type a name for the database.');
        if (name.length > 60) throw httpError(400, 'Keep the database name to 60 characters or less.');
        const dup = listDatabases().find((d) => d.slug !== slug && d.name.toLowerCase() === name.toLowerCase());
        if (dup) throw httpError(409, 'A database named "' + dup.name + '" already exists. Pick it from the list.');
        dbRegistry[slug] = Object.assign({}, dbRegistry[slug] || {}, { name });
        saveDbRegistry();
        if (currentDb.slug === slug) currentDb = Object.assign({}, currentDb, { name });
        return sendJson(res, 200, { ok: true, database: { slug, name, path: info.path }, current: { slug: currentDb.slug, name: currentDb.name }, databases: listDatabases() });
      }
      if (method === 'DELETE') {
        if (slug === 'default') throw httpError(400, 'The default database cannot be removed.');
        const info = listDatabases().find((d) => d.slug === slug);
        if (!info) throw httpError(404, 'Database not found.');
        if (currentDb.slug === slug && dbIsBusy()) throw httpError(409, 'Wait for the current scan or OCR job to finish before you remove this database.');
        let switched = false;
        if (currentDb.slug === slug) {
          const next = new CatalogStore({ dataDir });
          const old = store;
          store = next;
          currentDb = { slug: 'default', name: 'Default', dir: dataDir };
          try { old.close(); } catch (e) { /* ignore */ }
          switched = true;
        }
        delete dbRegistry[slug];
        saveDbRegistry();
        await fsp.rm(path.join(dbsRoot, slug), { recursive: true, force: true });
        return sendJson(res, 200, { ok: true, removed: info.name, current: { slug: currentDb.slug, name: currentDb.name }, databases: listDatabases(), switched });
      }
      throw httpError(405, 'Method not allowed.');
    }

    const dbParam = u.searchParams.get('db');
    if (dbParam) selectDb(dbParam);

    if (p === '/api/pull' && method === 'POST') {
      const body = await readJson(req);
      const to = String(body.to || '').trim();
      const items = Array.isArray(body.items) ? body.items : [];
      if (!items.length) throw httpError(400, 'Select at least one file or folder.');
      if (!to) throw httpError(400, 'Pick a database to store the selected items in.');
      if (to === currentDb.slug) throw httpError(400, 'The selected items are already in "' + currentDb.name + '". Pick another database.');
      const targetInfo = listDatabases().find((d) => d.slug === to);
      if (!targetInfo) throw httpError(404, 'Database not found: ' + to);
      if (dbIsBusy()) throw httpError(409, 'Wait for the current scan or OCR job to finish before you store items.');
      const groups = store.collectSelection(items);
      const targetStore = new CatalogStore({ dataDir: dbDirFor(to) });
      try {
        const results = [];
        for (const fresh of groups) {
          let group = fresh;
          const existingId = targetStore.findPullLibrary(currentDb.slug, fresh.library.slug);
          const oldLink = existingId ? targetStore.getPullLink(existingId) : null;
          if (oldLink && oldLink.selection && oldLink.selection.length) {
            const seen = new Set();
            const merged = [];
            for (const it of oldLink.selection.concat(fresh.selection)) {
              if (!it || (it.type !== 'file' && it.type !== 'folder') || !it.relPath) continue;
              const k = it.type + '|' + it.relPath;
              if (seen.has(k)) continue;
              seen.add(k); merged.push({ type: it.type, relPath: it.relPath });
            }
            group = store.collectSelection(merged.map((it) => ({ libraryId: fresh.library.id, type: it.type, relPath: it.relPath })))[0];
          }
          results.push(applyPull(targetStore, { originDb: currentDb.slug, originDbName: currentDb.name, group }));
        }
        const totalFiles = results.reduce((sum, r) => sum + r.files, 0);
        return sendJson(res, 200, {
          ok: true, from: { slug: currentDb.slug, name: currentDb.name }, to: { slug: to, name: targetInfo.name },
          results, totalFiles, databases: listDatabases(),
        });
      } finally { targetStore.close(); }
    }

    if (p === '/api/browse' && method === 'GET') {
      const bp = String(u.searchParams.get('path') || '');
      return sendJson(res, 200, browseFolder(bp ? expandHome(bp) : '', browseRoots()));
    }
    if (p === '/api/health' && method === 'GET') {
      const st = ocr.status();
      return sendJson(res, 200, {
        ok: true, app: 'filecraft', build: BUILD, dataDir,
        firstRun: firstRunNeedsSetup(),
        database: { slug: currentDb.slug, name: currentDb.name, path: store.dbPath },
        databases: listDatabases(),
        backend: { engine: 'sqlite', label: 'SQLite + FTS5', sqlite: store.version(), path: store.dbPath, schema: 1 },
        ocr: st,
        text: { plain: true, documents: true, pdf: true },
        suggestions: findSuggestions(),
        serverName: os.hostname(), roots: browseRoots(), uncHost: process.env.FILECRAFT_UNC_HOST || '',
      });
    }

    if (p === '/api/libraries') {
      if (method === 'GET') return sendJson(res, 200, { libraries: store.listLibraries().map(withJob) });
      if (method === 'POST') {
        const body = await readJson(req);
        const upload = Boolean(body.upload || body.source === 'upload');
        const pathIn = String(body.path || '').trim();
        let name = String(body.name || '').trim().replace(/\s+/g, ' ').slice(0, 80);
        if (!name && !upload && pathIn) name = path.basename(path.resolve(expandHome(pathIn)));
        if (!name) throw httpError(400, 'Give the source a name.');
        const wantOcr = body.ocr !== false;
        if (upload) {
          const kind = KINDS.has(body.kind) && body.kind !== 'folder' ? body.kind : 'drop';
          const slug = uniqueSlug(store, name);
          const rootPath = path.join(currentDb.dir, 'libraries', slug, 'files');
          fs.mkdirSync(rootPath, { recursive: true });
          const lib = store.createLibrary({ name, slug, kind, source: 'upload', rootPath, ocr: wantOcr, status: 'new' });
          markFirstRunDone({ existing: true });
          return sendJson(res, 201, { library: withJob(lib) });
        }
        if (!pathIn) throw httpError(400, 'Type the folder path on this computer.');
        const rootPath = path.resolve(expandHome(pathIn));
        if (!isDir(rootPath)) throw httpError(400, 'Folder not found: ' + rootPath);
        const kind = SCAN_KINDS.has(body.kind) ? body.kind : 'folder';
        const slug = uniqueSlug(store, name);
        const lib = store.createLibrary({ name, slug, kind, source: 'scan', rootPath, ocr: wantOcr });
        enqueue(lib.id, 'scan', {});
        markFirstRunDone({ existing: true });
        return sendJson(res, 202, { library: withJob(store.getLibrary(lib.id)) });
      }
      throw httpError(405, 'Method not allowed.');
    }

    if (p === '/api/storage' && method === 'GET') {
      const lid = u.searchParams.get('library') ? Number(u.searchParams.get('library')) : null;
      if (lid) requireLib(lid);
      return sendJson(res, 200, store.storage(lid));
    }

    if (p === '/api/analysis' && method === 'GET') {
      const q = u.searchParams;
      const lid = q.get('library') ? Number(q.get('library')) : null;
      if (q.get('library') && (!Number.isFinite(lid) || lid <= 0)) throw httpError(400, 'Bad library id.');
      if (lid) requireLib(lid);
      return sendJson(res, 200, store.analysis({
        libraryId: lid, path: q.get('path') || '', minSize: q.get('minSize'), maxSize: q.get('maxSize'),
        olderDays: q.get('olderDays'), ext: q.get('ext') || '', exclude: q.get('exclude') || '',
      }));
    }

    if (p === '/api/snapshots') {
      if (method === 'GET') return sendJson(res, 200, { snapshots: store.listSnapshots() });
      if (method === 'POST') {
        const body = await readJson(req);
        const libId = body.libraryId ? Number(body.libraryId) : null;
        if (libId) requireLib(libId);
        const snapshot = store.createSnapshot(body.name, libId);
        return sendJson(res, 201, { snapshot, snapshots: store.listSnapshots() });
      }
      throw httpError(405, 'Method not allowed.');
    }

    if (p === '/api/snapshots/compare' && method === 'GET') {
      const q = u.searchParams;
      const from = q.get('from') || '', to = q.get('to') || '';
      if (!from || !to) throw httpError(400, 'Pick two snapshots to compare.');
      const libId = q.get('library') ? Number(q.get('library')) : null;
      if (q.get('library') && (!Number.isFinite(libId) || libId <= 0)) throw httpError(400, 'Bad library id.');
      if (libId) requireLib(libId);
      return sendJson(res, 200, store.compareSnapshots(from, to, libId));
    }

    const snapM = /^\/api\/snapshots\/(\d+)$/.exec(p);
    if (snapM && method === 'DELETE') {
      const id = Number(snapM[1]);
      const snap = store.getSnapshot(id);
      if (!snap) throw httpError(404, 'Snapshot not found.');
      store.deleteSnapshot(id);
      return sendJson(res, 200, { ok: true, removed: snap.name, snapshots: store.listSnapshots() });
    }

    if (p === '/api/search' && method === 'GET') {
      const q = u.searchParams;
      const libraryId = q.get('library') ? Number(q.get('library')) : null;
      if (libraryId && !Number.isFinite(libraryId)) throw httpError(400, 'Bad library id.');
      return sendJson(res, 200, store.search({
        q: q.get('q') || '', mode: q.get('mode') || 'all', libraryId,
        kind: q.get('kind') || '', ext: q.get('ext') || '', sort: q.get('sort') || 'relevance',
        limit: Number(q.get('limit') || 40), offset: Number(q.get('offset') || 0),
      }));
    }

    if (p === '/api/export' && method === 'GET') {
      const q = u.searchParams;
      const libraryId = q.get('library') ? Number(q.get('library')) : null;
      if (libraryId && !Number.isFinite(libraryId)) throw httpError(400, 'Bad library id.');
      return sendExport(res, { libraryId, kind: q.get('kind') || '', format: q.get('format') === 'csv' ? 'csv' : 'jsonl' });
    }

    const fm = /^\/api\/files\/(\d+)(?:\/(raw|text))?$/.exec(p);
    if (fm && method === 'GET') {
      const id = Number(fm[1]);
      const part = fm[2] || '';
      if (part === 'raw') {
        const f = store.getFileRaw(id);
        if (!f) throw httpError(404, 'File not found in the catalog.');
        const abs = resolveInside(f.rootPath, f.relPath);
        let st;
        try { st = await fsp.stat(abs); } catch (e) { throw httpError(404, 'The file is no longer on disk. Scan the source again.'); }
        if (!st.isFile()) throw httpError(404, 'The file is no longer on disk.');
        const dl = u.searchParams.get('download') === '1';
        /* head=N returns only the first N bytes (at most 64 MB). FileCraft uses it
           to read the start of files larger than 4 GB without loading the whole file. */
        const headWanted = u.searchParams.get('head') ? Math.floor(Number(u.searchParams.get('head')) || 0) : 0;
        const headLen = headWanted > 0 ? Math.min(headWanted, st.size, 64 * 1024 * 1024) : 0;
        const sendLen = headWanted > 0 ? headLen : st.size;
        const range = headWanted > 0 ? null : byteRange(req.headers.range, st.size);
        if (range && range.invalid) { res.writeHead(416, { 'Content-Range': 'bytes */' + st.size }); res.end(); return; }
        const asciiName = f.name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\\r\n]/g, '_');
        const headers = {
          'Content-Type': f.mime || 'application/octet-stream', 'Content-Length': range ? range.end - range.start + 1 : sendLen,
          'Content-Disposition': (dl ? 'attachment' : 'inline') + '; filename="' + asciiName + '"; filename*=UTF-8\'\'' + encodeURIComponent(f.name),
          'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes',
        };
        if (range) headers['Content-Range'] = 'bytes ' + range.start + '-' + range.end + '/' + st.size;
        res.writeHead(range ? 206 : 200, headers);
        if (range) {
          await pipeline(fs.createReadStream(abs, range), res).catch(() => {});
        } else if (headWanted > 0) {
          if (headLen > 0) await pipeline(fs.createReadStream(abs, { start: 0, end: headLen - 1 }), res).catch(() => {});
          else res.end();
        } else {
          await pipeline(fs.createReadStream(abs), res).catch(() => {});
        }
        return;
      }
      const meta = store.getFileMeta(id);
      if (!meta) throw httpError(404, 'File not found in the catalog.');
      if (part === 'text') {
        return sendJson(res, 200, { id: meta.id, name: meta.name, libraryName: meta.libraryName, relPath: meta.relPath, text: meta.text, textSource: meta.textSource, textState: meta.textState, textChars: meta.textChars, ocr: meta.ocr, note: meta.note });
      }
      return sendJson(res, 200, meta);
    }

    const lm = /^\/api\/libraries\/(\d+)(?:\/([a-z]+))?$/.exec(p);
    if (lm) {
      const id = Number(lm[1]);
      const sub = lm[2] || '';
      if (!sub) {
        if (method === 'GET') return sendJson(res, 200, { library: withJob(requireLib(id)) });
        if (method === 'DELETE') {
          const lib = requireLib(id);
          assertIdle(id);
          const removed = store.deleteLibrary(id);
          if (removed && removed.source === 'upload') {
            try { await fsp.rm(path.join(currentDb.dir, 'libraries', removed.slug), { recursive: true, force: true }); } catch (e) { /* ignore */ }
          }
          return sendJson(res, 200, { ok: true, removed: lib.name, keptFiles: lib.source !== 'upload' });
        }
        throw httpError(405, 'Method not allowed.');
      }
      if (sub === 'rescan' && method === 'POST') {
        const lib = requireLib(id); assertIdle(id);
        if (lib.source === 'pull') throw httpError(400, 'This source is pulled from another database. Press Pull again to refresh it.');
        const body = await readJson(req);
        enqueue(id, 'scan', { force: Boolean(body.force) });
        return sendJson(res, 202, { library: withJob(store.getLibrary(id)) });
      }
      if (sub === 'pull' && method === 'POST') {
        const lib = requireLib(id);
        assertIdle(id);
        const link = store.getPullLink(id);
        if (!link) throw httpError(400, 'This source is not pulled from another database.');
        if (dbIsBusy()) throw httpError(409, 'Wait for the current scan or OCR job to finish before you pull again.');
        const originInfo = listDatabases().find((d) => d.slug === link.originDb);
        if (!originInfo) throw httpError(404, 'The database "' + link.originDbName + '" no longer exists. The stored copy stays in this database.');
        const originStore = new CatalogStore({ dataDir: dbDirFor(originInfo.slug) });
        try {
          const originLib = originStore.listLibraries().find((l) => l.slug === link.originLibrarySlug);
          if (!originLib) throw httpError(404, 'The source "' + link.originLibraryName + '" no longer exists in "' + link.originDbName + '". The stored copy stays in this database.');
          const items = (link.selection || []).map((it) => ({ libraryId: originLib.id, type: it.type, relPath: it.relPath }));
          if (!items.length) throw httpError(400, 'This pulled source has no stored selection.');
          const groups = originStore.collectSelection(items, { skipMissing: true });
          const result = applyPull(store, { originDb: originInfo.slug, originDbName: originInfo.name, group: groups[0] });
          return sendJson(res, 200, { ok: true, library: withJob(store.getLibrary(id)), from: { slug: originInfo.slug, name: originInfo.name }, ...result });
        } finally { originStore.close(); }
      }
      if (sub === 'ocr' && method === 'POST') {
        requireLib(id); assertIdle(id);
        const st = ocr.status();
        if (!st.available) throw httpError(409, 'No OCR engine is available. Install Tesseract, or run npm install in apps/filecraft to add the optional tesseract.js package.');
        const body = await readJson(req);
        enqueue(id, 'ocr', { force: Boolean(body.force) });
        return sendJson(res, 202, { library: withJob(store.getLibrary(id)) });
      }
      if (sub === 'browse' && method === 'GET') {
        requireLib(id);
        const rel = (u.searchParams.get('path') || '').replace(/^\/+|\/+$/g, '');
        const out = store.browse(id, rel, { limit: Number(u.searchParams.get('limit') || 200), offset: Number(u.searchParams.get('offset') || 0), sort: u.searchParams.get('sort') || 'name' });
        if (!out) throw httpError(404, 'Folder not found in this source. Scan the source again.');
        out.library = withJob(out.library);
        return sendJson(res, 200, out);
      }
      if (sub === 'storage' && method === 'GET') {
        requireLib(id);
        return sendJson(res, 200, store.storage(id));
      }
      if (sub === 'analysis' && method === 'GET') {
        requireLib(id);
        const q = u.searchParams;
        return sendJson(res, 200, store.analysis({
          libraryId: id, path: q.get('path') || '', minSize: q.get('minSize'), maxSize: q.get('maxSize'),
          olderDays: q.get('olderDays'), ext: q.get('ext') || '', exclude: q.get('exclude') || '',
        }));
      }
      if (sub === 'export' && method === 'GET') {
        requireLib(id);
        return sendExport(res, { libraryId: id, kind: u.searchParams.get('kind') || '', format: u.searchParams.get('format') === 'csv' ? 'csv' : 'jsonl' });
      }
      if (sub === 'finish' && method === 'POST') {
        const lib = requireLib(id);
        if (lib.source !== 'upload') throw httpError(400, 'Only a dropped folder needs a finish call.');
        assertIdle(id);
        enqueue(id, 'scan', {});
        return sendJson(res, 202, { library: withJob(store.getLibrary(id)) });
      }
      if (sub === 'files' && method === 'PUT') {
        const lib = requireLib(id);
        if (lib.source !== 'upload') throw httpError(400, 'Only a dropped folder source accepts file copies.');
        const rel = safeRelPath(u.searchParams.get('path'));
        const target = resolveInside(lib.rootPath, rel);
        await fsp.mkdir(path.dirname(target), { recursive: true });
        try {
          await pipeline(req, fs.createWriteStream(target));
        } catch (e) {
          try { await fsp.rm(target, { force: true }); } catch (e2) { /* ignore */ }
          throw httpError(400, 'The upload stopped before the file was complete.');
        }
        const mt = Number(req.headers['x-fc-mtime']);
        if (Number.isFinite(mt) && mt > 0) { try { const d = new Date(mt); await fsp.utimes(target, d, d); } catch (e) { /* ignore */ } }
        return sendJson(res, 200, { ok: true, path: rel });
      }
      if (sub === 'folders' && method === 'POST') {
        const lib = requireLib(id);
        if (lib.source !== 'upload') throw httpError(400, 'Only a dropped folder source accepts folders.');
        const body = await readJson(req);
        const rel = safeRelPath(body.path);
        const target = resolveInside(lib.rootPath, rel);
        await fsp.mkdir(target, { recursive: true });
        return sendJson(res, 200, { ok: true, path: rel });
      }
      throw httpError(404, 'Not found.');
    }

    throw httpError(404, 'Not found.');
  }

  const server = http.createServer((req, res) => {
    (async () => {
      const u = new URL(req.url || '/', 'http://localhost');
      if (u.pathname.startsWith('/api/')) return handleApi(req, res, u);
      return serveStatic(req, res, u.pathname);
    })().catch((e) => {
      const status = e && e.status ? e.status : 500;
      if (status >= 500) console.error('[filecraft] ' + (e && e.stack ? e.stack : e));
      if (res.headersSent) { try { res.end(); } catch (e2) { /* ignore */ } return; }
      sendJson(res, status, { error: (e && e.message) || 'Something went wrong.' });
    });
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => { server.removeListener('error', reject); resolve(); });
  });
  const actualPort = server.address().port;

  async function close() {
    if (closed) return;
    closed = true;
    queue.length = 0;
    await new Promise((resolve) => {
      server.close(() => resolve());
      if (server.closeAllConnections) server.closeAllConnections();
    });
    for (let i = 0; i < 400 && active; i++) await new Promise((r) => setTimeout(r, 25));
    try { await downloads.close(); } catch (e) { /* ignore */ }
    try { await ocr.close(); } catch (e) { /* ignore */ }
    store.close();
  }

  return { server, port: actualPort, host, url: 'http://' + (host === '0.0.0.0' ? '127.0.0.1' : host) + ':' + actualPort + '/', store, ocr, downloads, dataDir, close };
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--port' || a === '-p') out.port = Number(argv[++i]);
    else if (a === '--host') out.host = argv[++i];
    else if (a === '--data' || a === '--data-dir') out.dataDir = argv[++i];
    else if (a === '--help' || a === '-h') out.help = true;
  }
  return out;
}

if (require.main === module) {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('FileCraft library server\n  node server/server.js [--port 4318] [--host 127.0.0.1] [--data <folder>]\n  Env: FILECRAFT_DATA_DIR, FILECRAFT_PORT, FILECRAFT_OCR_LANG, FILECRAFT_OCR=off');
    process.exit(0);
  }
  if (args.port == null && process.env.FILECRAFT_PORT) args.port = Number(process.env.FILECRAFT_PORT);
  startServer(args).then((s) => {
    const st = s.ocr.status();
    console.log('FileCraft library: ' + s.url);
    console.log('Catalog: ' + path.join(s.dataDir, 'catalog.db') + ' (SQLite ' + s.store.version() + ' + FTS5)');
    console.log('OCR: ' + (st.available ? st.engine + ' (' + st.languages.join(', ') + ')' + (st.pdf ? ' + PDF pages' : '; images only, no pdftoppm for PDF pages') : 'not available (install Tesseract or run npm install for tesseract.js)'));
    console.log('Press Ctrl+C to stop.');
    const stop = () => { s.close().then(() => process.exit(0)).catch(() => process.exit(0)); };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
  }).catch((e) => { console.error('Could not start the FileCraft library: ' + (e.message || e)); process.exit(1); });
}

module.exports = { startServer, defaultDataDir, findSuggestions, fromUnc, toUnc };
