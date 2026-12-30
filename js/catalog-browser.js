/* FileCraft — browser library backend.
   Stores databases and indexed folder records in this browser with IndexedDB.
   Also writes a readable database file into a folder picked with the File System
   Access API. Provides the same API paths as server/server.js so the File library
   page can use either mode. */
(function () {
  'use strict';

  const IDB_NAME = 'filecraft-browser';
  const STORE_DBS = 'databases';
  const STORE_HANDLES = 'handles';
  const DEFAULT_KEY = 'fc-lib-default-browser';
  const TAG_KEY = 'fc-browser-tag';
  const TEXT_EXT = new Set('txt text md markdown csv tsv json jsonl xml html htm css scss js mjs cjs ts tsx jsx py rb php java c h cpp hpp cs go rs swift kt sh bash bat ps1 sql log ini cfg conf yaml yml toml env rst tex'.split(' '));
  const TEXT_LIMIT = 2 * 1024 * 1024;

  const handles = new Map();
  let memoryFiles = new Map();

  function lsGet(k, fb) { try { const v = localStorage.getItem(k); return v == null ? fb : v; } catch (e) { return fb; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* browser memory off */ } }
  function err(status, message) { const e = new Error(message); e.status = status; return e; }
  function slugify(s) {
    return String(s || '').normalize('NFKD').replace(/[^\w\s-]/g, '').trim().toLowerCase().replace(/[\s_]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'db';
  }
  function extOf(name) { const m = String(name || '').match(/\.([A-Za-z0-9_+-]{1,12})$/); return m ? m[1].toLowerCase() : ''; }
  function browserTag() {
    let tag = lsGet(TAG_KEY, '');
    if (!tag) {
      const ua = navigator.userAgent || '';
      let b = 'Browser';
      if (/Edg\//.test(ua)) b = 'Edge';
      else if (/OPR\//.test(ua)) b = 'Opera';
      else if (/Chrome\//.test(ua)) b = 'Chrome';
      else if (/Firefox\//.test(ua)) b = 'Firefox';
      else if (/Safari\//.test(ua)) b = 'Safari';
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      let rnd = '';
      try { const a = new Uint8Array(4); crypto.getRandomValues(a); for (let i = 0; i < 4; i++) rnd += chars[a[i] % chars.length]; }
      catch (e) { rnd = Math.random().toString(36).slice(2, 6).toUpperCase(); }
      tag = b + '-' + rnd;
      lsSet(TAG_KEY, tag);
    }
    return tag;
  }
  const TAG = browserTag();

  /* ---------- IndexedDB ---------- */
  let idbPromise = null;
  function idb() {
    if (!idbPromise) {
      idbPromise = new Promise((resolve, reject) => {
        let req;
        try { req = indexedDB.open(IDB_NAME, 1); } catch (e) { reject(e); return; }
        req.onupgradeneeded = () => {
          const d = req.result;
          if (!d.objectStoreNames.contains(STORE_DBS)) d.createObjectStore(STORE_DBS, { keyPath: 'slug' });
          if (!d.objectStoreNames.contains(STORE_HANDLES)) d.createObjectStore(STORE_HANDLES);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('Browser storage is not available.'));
        req.onblocked = () => reject(new Error('Browser storage is blocked by another tab.'));
      });
    }
    return idbPromise;
  }
  async function idbReq(storeName, mode, fn) {
    const d = await idb();
    return new Promise((resolve, reject) => {
      let req;
      try { req = fn(d.transaction(storeName, mode).objectStore(storeName)); } catch (e) { reject(e); return; }
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Browser storage failed.'));
    });
  }
  const getDb = (slug) => idbReq(STORE_DBS, 'readonly', (s) => s.get(slug));
  const allDbs = () => idbReq(STORE_DBS, 'readonly', (s) => s.getAll());
  const putDb = async (db) => { db.updatedAt = Date.now(); await idbReq(STORE_DBS, 'readwrite', (s) => s.put(db)); };
  const deleteDbRecord = (slug) => idbReq(STORE_DBS, 'readwrite', (s) => s.delete(slug));
  const getHandleRec = (key) => idbReq(STORE_HANDLES, 'readonly', (s) => s.get(key));
  const putHandleRec = (key, h) => idbReq(STORE_HANDLES, 'readwrite', (s) => s.put(h, key));
  const deleteHandleRec = (key) => idbReq(STORE_HANDLES, 'readwrite', (s) => s.delete(key));

  function newDbRecord(slug, name) {
    return { slug, name, createdAt: Date.now(), updatedAt: Date.now(), tag: TAG, libraries: [], files: [], folders: [], pulls: {}, nextId: 1 };
  }
  function nextId(db) { return db.nextId++; }
  function dbOut(db, def) {
    return { slug: db.slug, name: db.name, path: 'Saved in this browser', browser: true, isDefault: db.slug === def };
  }
  async function ensureDefaultDb() {
    let dbs = await allDbs();
    let def = lsGet(DEFAULT_KEY, '');
    if (!dbs.length) {
      const rec = newDbRecord('browser-' + TAG.toLowerCase(), 'My browser (' + TAG + ')');
      await putDb(rec);
      dbs = [rec];
      def = rec.slug;
      lsSet(DEFAULT_KEY, def);
    }
    if (!def || !dbs.some((d) => d.slug === def)) {
      def = dbs[0].slug;
      lsSet(DEFAULT_KEY, def);
    }
    return { dbs, def };
  }
  async function resolveDb(slug) {
    const { dbs, def } = await ensureDefaultDb();
    const want = String(slug || def || '');
    const db = dbs.find((d) => d.slug === want) || dbs.find((d) => d.slug === def) || dbs[0];
    if (!db) throw err(404, 'Browser database not found.');
    return { db, dbs, def };
  }
  function listDatabaseOut(dbs, def) {
    return dbs.map((d) => dbOut(d, def)).sort((a, b) => (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0) || a.name.localeCompare(b.name));
  }
  function currentOut(db) { return { slug: db.slug, name: db.name }; }

  /* ---------- file scanning ---------- */
  async function readFileInfo(file, relPath) {
    const name = file.name || relPath.slice(relPath.lastIndexOf('/') + 1);
    const ext = extOf(name);
    let bytes = new Uint8Array(0);
    try {
      if (file.size <= TEXT_LIMIT) bytes = new Uint8Array(await file.arrayBuffer());
      else bytes = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
    } catch (e) { /* size only */ }
    let kind = 'other', mime = 'application/octet-stream';
    try {
      const I = window.FileCraftIdentify;
      if (I && I.identify) {
        const info = I.identify(bytes, name);
        if (info) { kind = info.kind || kind; mime = info.mime || mime; }
      }
    } catch (e) { /* keep other */ }
    let text = '', textSource = 'none', textState = 'none', textNote = '';
    if (TEXT_EXT.has(ext)) {
      if (bytes.length === file.size) {
        try {
          text = new TextDecoder('utf-8').decode(bytes).replace(/\u0000/g, '');
          if (ext === 'html' || ext === 'htm' || ext === 'xml') {
            text = text.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ');
          }
          text = text.replace(/\s+/g, ' ').trim().slice(0, 200000);
          textSource = 'text'; textState = text ? 'ok' : 'empty';
        } catch (e) { textState = 'error'; textNote = 'Could not read text.'; }
      } else { textState = 'skipped'; textNote = 'File is larger than the 2 MB browser text limit.'; }
    }
    let sha256 = null;
    if (bytes.length && bytes.length === file.size) {
      try {
        const h = await crypto.subtle.digest('SHA-256', bytes);
        sha256 = Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, '0')).join('');
      } catch (e) { /* no hash */ }
    }
    return { name, relPath, ext, kind, mime, size: file.size || 0, mtimeMs: Math.round(file.lastModified || Date.now()), sha256, text, textSource, textState, textNote, ocr: false };
  }

  async function walkHandle(dir, prefix, out) {
    for await (const [name, entry] of dir.entries()) {
      const rel = prefix ? prefix + '/' + name : name;
      if (entry.kind === 'directory') { out.dirs.push(rel); await walkHandle(entry, rel, out); }
      else if (entry.kind === 'file') {
        if (/^FileCraft-.*\.filedb\.json$/i.test(name)) continue;
        try { const file = await entry.getFile(); out.files.push({ file, rel }); }
        catch (e) { out.errors.push(rel + ': ' + (e.message || e)); }
      }
    }
  }
  function dirsFromFiles(files) {
    const dirs = new Set();
    for (const f of files) {
      let rel = f.rel;
      while (rel.includes('/')) { rel = rel.slice(0, rel.lastIndexOf('/')); dirs.add(rel); }
    }
    return Array.from(dirs);
  }
  async function ensurePerm(handle, mode) {
    if (!handle || typeof handle.queryPermission !== 'function') return true;
    try {
      let s = await handle.queryPermission({ mode });
      if (s !== 'granted' && typeof handle.requestPermission === 'function') s = await handle.requestPermission({ mode });
      return s === 'granted';
    } catch (e) { return false; }
  }
  async function scanInto(db, lib, files, dirs) {
    const dirSet = new Set();
    const addDir = (rel) => {
      let cur = String(rel || '').replace(/^\/+|\/+$/g, '');
      while (cur) { dirSet.add(cur); const i = cur.lastIndexOf('/'); cur = i >= 0 ? cur.slice(0, i) : ''; }
    };
    for (const d of dirs || []) addDir(d);
    for (const f of files) addDir(f.rel.includes('/') ? f.rel.slice(0, f.rel.lastIndexOf('/')) : '');
    const sorted = Array.from(dirSet).sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
    const folderMap = new Map();
    for (const rel of sorted) {
      const name = rel.slice(rel.lastIndexOf('/') + 1);
      folderMap.set(rel, { id: nextId(db), libraryId: lib.id, relPath: rel, parentRel: rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '', name, depth: rel.split('/').length });
    }
    const recs = [];
    for (const it of files) {
      const rec = await readFileInfo(it.file, it.rel);
      const i = it.rel.lastIndexOf('/');
      rec.folderRel = i >= 0 ? it.rel.slice(0, i) : '';
      rec.folderId = folderMap.has(rec.folderRel) ? folderMap.get(rec.folderRel).id : 0;
      rec.libraryId = lib.id; rec.libraryName = lib.name; rec.id = nextId(db);
      rec.textChars = (rec.text || '').length; rec.note = rec.textNote || '';
      recs.push(rec);
    }
    db.folders = db.folders.filter((f) => f.libraryId !== lib.id).concat(Array.from(folderMap.values()));
    db.files = db.files.filter((f) => f.libraryId !== lib.id).concat(recs);
    lib.status = 'ready'; lib.error = ''; lib.lastScanAt = Date.now();
    lib.fileCount = recs.length; lib.totalBytes = recs.reduce((s, f) => s + (f.size || 0), 0);
    lib.folderCount = folderMap.size; lib.textFiles = recs.filter((f) => f.textChars > 0).length; lib.ocrFiles = 0;
    lib.updatedAt = Date.now();
    return recs.length;
  }

  function snapshot(db, lib) {
    const files = db.files.filter((f) => f.libraryId === lib.id).map((f) => ({ id: f.id, folderRel: f.folderRel, name: f.name, relPath: f.relPath, ext: f.ext, kind: f.kind, mime: f.mime, size: f.size, mtimeMs: f.mtimeMs, sha256: f.sha256 || null, textSource: f.textSource, textState: f.textState, textChars: f.textChars || 0, textNote: f.textNote || '', text: f.text || '' }));
    const folders = db.folders.filter((f) => f.libraryId === lib.id).map((f) => ({ relPath: f.relPath, parentRel: f.parentRel, name: f.name, depth: f.depth }));
    return JSON.stringify({
      app: 'filecraft', format: 'filecraft-browser-db', version: 1, savedAt: new Date().toISOString(), browserTag: TAG,
      database: { slug: db.slug, name: db.name },
      library: { name: lib.name, slug: lib.slug, kind: lib.kind, rootPath: lib.rootPath, fileCount: lib.fileCount, totalBytes: lib.totalBytes, lastScanAt: lib.lastScanAt },
      folders, files,
    }, null, 1);
  }
  async function writeDbFile(db, lib, handle) {
    if (!handle) return false;
    const ok = await ensurePerm(handle, 'readwrite');
    if (!ok) { lib.dbError = 'Write access to the folder was not allowed.'; return false; }
    const fileName = lib.dbFile || ('FileCraft-' + slugify(db.name) + '-' + TAG + '.filedb.json');
    try {
      const fh = await handle.getFileHandle(fileName, { create: true });
      const w = await fh.createWritable();
      await w.write(snapshot(db, lib));
      await w.close();
      lib.dbFile = fileName; lib.dbError = '';
      return true;
    } catch (e) { lib.dbError = e.message || String(e); return false; }
  }
  async function handleForLib(db, lib) {
    if (!lib.handleKey) return null;
    if (handles.has(lib.handleKey)) return handles.get(lib.handleKey);
    try { const h = await getHandleRec(lib.handleKey); if (h) { handles.set(lib.handleKey, h); return h; } } catch (e) { /* ignore */ }
    return null;
  }
  async function findExistingDbFile(handle) {
    if (!handle || typeof handle.entries !== 'function') return '';
    try {
      for await (const [name, entry] of handle.entries()) {
        if (entry.kind === 'file' && /^FileCraft-.*\.filedb\.json$/i.test(name)) return name;
      }
    } catch (e) { /* ignore */ }
    return '';
  }

  async function addFolderFromHandle(handle, dbSlug) {
    const { db } = await resolveDb(dbSlug);
    if (!(await ensurePerm(handle, 'read'))) throw err(403, 'Read access to the folder was not allowed.');
    const walked = { files: [], dirs: [], errors: [] };
    await walkHandle(handle, '', walked);
    return addLibrary(db, handle.name, walked, handle);
  }
  async function addFolderFromFiles(sourceName, entries, dbSlug) {
    const { db } = await resolveDb(dbSlug);
    const files = (entries.files || []).map((x) => ({ file: x.file, rel: String(x.rel || x.file.name).replace(/\\/g, '/').replace(/^\/+/, '') })).filter((x) => x.rel && !/^FileCraft-.*\.filedb\.json$/i.test(x.rel.split('/').pop()));
    if (!files.length && !(entries.dirs || []).length) throw err(400, 'That folder has no files.');
    const walked = { files, dirs: (entries.dirs || []).map((d) => String(d).replace(/^\/+|\/+$/g, '')).filter(Boolean), errors: [] };
    for (const d of dirsFromFiles(files)) if (!walked.dirs.includes(d)) walked.dirs.push(d);
    return addLibrary(db, sourceName || 'Chosen folder', walked, null);
  }
  async function addLibrary(db, name, walked, handle) {
    const base = slugify(name) || 'folder';
    let slug = base;
    for (let i = 2; db.libraries.some((l) => l.slug === slug); i++) slug = base + '-' + i;
    const id = nextId(db);
    const lib = {
      id, name, slug, kind: 'folder', source: 'browser', rootPath: handle ? handle.name : name, ocr: false,
      status: 'scanning', createdAt: Date.now(), updatedAt: Date.now(), lastScanAt: null, error: '',
      fileCount: 0, totalBytes: 0, folderCount: 0, textFiles: 0, ocrFiles: 0,
      handleKey: handle ? (db.slug + ':' + id) : '', dbFile: '', dbError: '',
    };
    if (handle) {
      lib.dbFile = (await findExistingDbFile(handle)) || ('FileCraft-' + slugify(db.name) + '-' + TAG + '.filedb.json');
      handles.set(lib.handleKey, handle);
      try { await putHandleRec(lib.handleKey, handle); } catch (e) { /* handle kept in memory */ }
    } else {
      memoryFiles.set(db.slug + ':' + id, walked.files);
    }
    db.libraries.push(lib);
    await scanInto(db, lib, walked.files, walked.dirs);
    if (handle) await writeDbFile(db, lib, handle);
    await putDb(db);
    return libOut(db, lib);
  }

  async function rescanLibrary(db, lib) {
    let files = null, dirs = [];
    const handle = await handleForLib(db, lib);
    if (handle) {
      if (!(await ensurePerm(handle, 'read'))) throw err(409, 'Allow access to the folder again, then press Rescan.');
      const walked = { files: [], dirs: [], errors: [] };
      await walkHandle(handle, '', walked);
      files = walked.files; dirs = walked.dirs;
    } else {
      const mem = memoryFiles.get(db.slug + ':' + lib.id);
      if (!mem) throw err(409, 'This folder was added for one session only. Add the folder again to scan it.');
      files = mem.slice(); dirs = dirsFromFiles(files);
    }
    lib.status = 'scanning';
    await scanInto(db, lib, files, dirs);
    if (handle) await writeDbFile(db, lib, handle);
    await putDb(db);
    return libOut(db, lib);
  }

  async function readBytesFrom(db, lib, relPath) {
    const handle = await handleForLib(db, lib);
    if (handle) {
      if (!(await ensurePerm(handle, 'read'))) throw err(409, 'Allow access to the folder again, then open the file.');
      const parts = String(relPath).split('/');
      try {
        let dir = handle;
        for (let i = 0; i < parts.length - 1; i++) dir = await dir.getDirectoryHandle(parts[i]);
        const fh = await dir.getFileHandle(parts[parts.length - 1]);
        const file = await fh.getFile();
        return new Uint8Array(await file.arrayBuffer());
      } catch (e) { throw err(404, 'The file is no longer in that folder. Press Rescan.'); }
    }
    const mem = memoryFiles.get(db.slug + ':' + lib.id);
    if (mem) {
      const hit = mem.find((x) => x.rel === relPath);
      if (hit) return new Uint8Array(await hit.file.arrayBuffer());
    }
    throw err(404, 'This folder is not connected now. Add the folder again to open its files.');
  }
  async function readFile(id, dbSlug) {
    const { db } = await resolveDb(dbSlug);
    const f = db.files.find((x) => x.id === Number(id));
    if (!f) throw err(404, 'File not found in the catalog.');
    const lib = db.libraries.find((l) => l.id === f.libraryId);
    if (!lib) throw err(404, 'Source not found.');
    if (lib.source === 'pull' && lib.pull) {
      try {
        const odb = await getDb(lib.pull.originDb);
        const olib = odb && odb.libraries.find((l) => l.slug === lib.pull.originLibrarySlug);
        if (olib) return await readBytesFrom(odb, olib, f.relPath);
      } catch (e) { if (e && e.status) throw e; }
      throw err(404, 'The first database is not in this browser now. Add its folder again.');
    }
    return readBytesFrom(db, lib, f.relPath);
  }

  /* ---------- list, browse, search, storage ---------- */
  function pullOut(db, lib) {
    const p = db.pulls && db.pulls[lib.id];
    if (!p) return null;
    return { originDb: p.originDb, originDbName: p.originDbName, originLibrarySlug: p.originLibrarySlug, originLibraryName: p.originLibraryName, selectionCount: (p.selection || []).length };
  }
  function libOut(db, lib) {
    const files = db.files.filter((f) => f.libraryId === lib.id);
    const out = Object.assign({}, lib, {
      fileCount: files.length, totalBytes: files.reduce((s, f) => s + (f.size || 0), 0),
      folderCount: db.folders.filter((f) => f.libraryId === lib.id).length,
      textFiles: files.filter((f) => (f.text || '').length > 0).length, ocrFiles: 0,
    });
    const p = pullOut(db, lib);
    if (p) out.pull = p;
    return out;
  }
  function fileOut(db, f) {
    const lib = db.libraries.find((l) => l.id === f.libraryId);
    return {
      id: f.id, libraryId: f.libraryId, folderId: f.folderId, name: f.name, relPath: f.relPath, ext: f.ext, kind: f.kind, mime: f.mime,
      size: f.size, mtimeMs: f.mtimeMs, sha256: f.sha256 || null, textSource: f.textSource || 'none', textState: f.textState || 'none',
      textChars: f.textChars || (f.text || '').length, ocr: false, note: f.textNote || f.note || '', libraryName: lib ? lib.name : '',
    };
  }
  function foldStats(db, libId, rel) {
    const prefix = rel ? rel + '/' : '';
    let files = 0, bytes = 0;
    for (const f of db.files) {
      if (f.libraryId !== libId) continue;
      if (!rel || f.relPath.indexOf(prefix) === 0) { files++; bytes += f.size || 0; }
    }
    return { fileCount: files, totalBytes: bytes };
  }
  function browse(db, lib, relInput, limit, offset) {
    const rel = String(relInput || '').replace(/^\/+|\/+$/g, '');
    if (rel && !db.folders.some((f) => f.libraryId === lib.id && f.relPath === rel)) return null;
    const crumbs = [{ name: lib.name, path: '' }];
    if (rel) { let acc = ''; for (const part of rel.split('/')) { acc = acc ? acc + '/' + part : part; crumbs.push({ name: part, path: acc }); } }
    const folders = db.folders.filter((f) => f.libraryId === lib.id && f.parentRel === rel && f.relPath !== '')
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
      .map((f) => Object.assign({ id: f.id, name: f.name, relPath: f.relPath }, foldStats(db, lib.id, f.relPath)));
    const all = db.files.filter((f) => f.libraryId === lib.id && (f.folderRel || '') === rel)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.relPath.localeCompare(b.relPath));
    const lim = Math.min(500, Math.max(1, Number(limit) || 200));
    const off = Math.max(0, Number(offset) || 0);
    return {
      library: libOut(db, lib), path: rel, crumbs, folders,
      files: all.slice(off, off + lim).map((f) => fileOut(db, f)), totalFiles: all.length, totalFolders: folders.length, offset: off, limit: lim,
    };
  }
  function makeSnippet(text, token) {
    const low = String(text || '').toLowerCase();
    const t = String(token || '').toLowerCase();
    const at = t ? low.indexOf(t) : -1;
    if (at < 0) return String(text || '').slice(0, 140);
    const start = Math.max(0, at - 50);
    const end = Math.min(text.length, at + t.length + 110);
    return (start ? '…' : '') + text.slice(start, at) + '\u0001' + text.slice(at, at + t.length) + '\u0002' + text.slice(at + t.length, end) + (end < text.length ? '…' : '');
  }
  function search(db, p) {
    const started = Date.now();
    const q = String(p.q || ''), mode = p.mode || 'all';
    const libraryId = p.library ? Number(p.library) : null;
    const kind = p.kind || '';
    const tokens = (q.match(/[\p{L}\p{N}_]+/gu) || []).filter((t) => t.length <= 80).slice(0, 12).map((t) => t.toLowerCase());
    let rows = db.files.filter((f) => (!libraryId || f.libraryId === libraryId) && (!kind || f.kind === kind));
    if (q) {
      const phrase = q.toLowerCase().replace(/\s+/g, ' ').trim();
      rows = rows.filter((f) => {
        const lib = db.libraries.find((l) => l.id === f.libraryId);
        const name = String(f.name || '').toLowerCase();
        const path = ((lib ? lib.name : '') + '/' + f.relPath).toLowerCase();
        const text = String(f.text || '').toLowerCase();
        if (mode === 'name') return tokens.every((t) => name.indexOf(t) >= 0);
        if (mode === 'phrase') return (name + ' ' + path + ' ' + text).indexOf(phrase) >= 0;
        return tokens.every((t) => name.indexOf(t) >= 0 || path.indexOf(t) >= 0 || text.indexOf(t) >= 0);
      });
    }
    const sort = p.sort || 'relevance';
    if (sort === 'largest') rows.sort((a, b) => (b.size || 0) - (a.size || 0) || a.name.localeCompare(b.name));
    else if (sort === 'newest') rows.sort((a, b) => (b.mtimeMs || 0) - (a.mtimeMs || 0) || a.name.localeCompare(b.name));
    else rows.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.relPath.localeCompare(b.relPath));
    const lim = Math.min(100, Math.max(1, Number(p.limit) || 40));
    const off = Math.max(0, Number(p.offset) || 0);
    const out = rows.slice(off, off + lim).map((f, i) => {
      const o = fileOut(db, f);
      o.rank = i;
      o.snippet = q && mode !== 'name' && f.text ? makeSnippet(f.text, tokens[0]) : '';
      return o;
    });
    return { q, mode, total: rows.length, rows: out, limit: lim, offset: off, tookMs: Date.now() - started, fts: false };
  }
  function storage(db, libraryId) {
    const files = db.files.filter((f) => !libraryId || f.libraryId === libraryId);
    const byHash = new Map();
    for (const f of files) {
      if (!f.sha256 || !(f.size > 0)) continue;
      const k = f.sha256 + '|' + f.size;
      if (!byHash.has(k)) byHash.set(k, []);
      byHash.get(k).push(f);
    }
    const groups = Array.from(byHash.values()).filter((g) => g.length > 1).sort((a, b) => (b.length - 1) * b[0].size - (a.length - 1) * a[0].size).slice(0, 12);
    const dupOut = groups.map((g) => ({ sha256: g[0].sha256, size: g[0].size, copies: g.length, wasted: (g.length - 1) * g[0].size, files: g.slice(0, 6).map((f) => fileOut(db, f)) }));
    return {
      totals: { files: files.length, bytes: files.reduce((s, f) => s + (f.size || 0), 0), textFiles: files.filter((f) => (f.text || '').length > 0).length },
      duplicates: { groups: dupOut.length, extraFiles: dupOut.reduce((s, g) => s + g.copies - 1, 0), wastedBytes: dupOut.reduce((s, g) => s + g.wasted, 0), list: dupOut },
      largest: files.slice().sort((a, b) => (b.size || 0) - (a.size || 0)).slice(0, 20).map((f) => fileOut(db, f)),
    };
  }
  function exportRows(db, libraryId) {
    return db.files.filter((f) => !libraryId || f.libraryId === libraryId).map((f) => {
      const lib = db.libraries.find((l) => l.id === f.libraryId);
      const libName = lib ? lib.name : '';
      const cut = f.relPath.lastIndexOf('/');
      return {
        library: libName, path: libName + '/' + f.relPath, name: f.name, folder: cut >= 0 ? f.relPath.slice(0, cut) : '', ext: f.ext, kind: f.kind, mime: f.mime,
        size: f.size, modified: new Date(f.mtimeMs || 0).toISOString(), sha256: f.sha256 || '', textSource: f.textSource || 'none', textState: f.textState || 'none',
        textChars: f.textChars || (f.text || '').length, ocr: false, text: f.text || '',
      };
    });
  }
  function csvCell(v) { const s = String(v == null ? '' : v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function exportFile(format, libraryId, dbSlug) {
    return resolveDb(dbSlug).then(({ db }) => {
      const rows = exportRows(db, libraryId);
      const base = libraryId ? 'filecraft-' + ((db.libraries.find((l) => l.id === libraryId) || {}).slug || 'source') : 'filecraft-catalog';
      if (format === 'csv') {
        const lines = ['library,path,name,folder,ext,kind,size,modified,sha256,text_source,text_state,text_chars,ocr'];
        for (const r of rows) lines.push([r.library, r.path, r.name, r.folder, r.ext, r.kind, r.size, r.modified, r.sha256, r.textSource, r.textState, r.textChars, 'no'].map(csvCell).join(','));
        return { filename: base + '.csv', type: 'text/csv;charset=utf-8', text: lines.join('\r\n') + '\r\n' };
      }
      const lines = rows.map((r) => JSON.stringify({
        library: r.library, path: r.path, name: r.name, folder: r.folder, ext: r.ext, kind: r.kind, mime: r.mime, size: r.size, modified: r.modified,
        sha256: r.sha256, textSource: r.textSource, ocr: false, textChars: r.textChars, text: r.text,
      }));
      return { filename: base + '.jsonl', type: 'application/x-ndjson;charset=utf-8', text: lines.join('\n') + (lines.length ? '\n' : '') };
    });
  }

  /* ---------- pull selected items between browser databases ---------- */
  function collectSelection(db, items, skipMissing) {
    if (!Array.isArray(items) || !items.length) throw err(400, 'Select at least one file or folder.');
    const grouped = new Map();
    for (const raw of items) {
      const libraryId = Number(raw && raw.libraryId);
      const type = raw && (raw.type === 'folder' || raw.type === 'file') ? raw.type : '';
      const relPath = String(raw && raw.relPath != null ? raw.relPath : '').replace(/^\/+|\/+$/g, '');
      if (!Number.isFinite(libraryId) || libraryId <= 0 || !type || !relPath) throw err(400, 'Bad item in the selection.');
      if (!grouped.has(libraryId)) grouped.set(libraryId, []);
      grouped.get(libraryId).push({ type, relPath });
    }
    const out = [];
    for (const [libraryId, sel] of grouped) {
      const lib = db.libraries.find((l) => l.id === libraryId);
      if (!lib) throw err(400, 'Source not found in this database.');
      const libFolders = db.folders.filter((f) => f.libraryId === libraryId);
      const folderByPath = new Map(libFolders.map((f) => [f.relPath, f]));
      const needFolders = new Set(), seenFiles = new Map(), found = [];
      const addChain = (relDir) => {
        let cur = relDir;
        while (cur) { if (folderByPath.has(cur)) needFolders.add(cur); const i = cur.lastIndexOf('/'); cur = i >= 0 ? cur.slice(0, i) : ''; }
      };
      const addFile = (f) => {
        if (seenFiles.has(f.relPath)) return;
        seenFiles.set(f.relPath, f);
        addChain(f.folderRel || (f.relPath.includes('/') ? f.relPath.slice(0, f.relPath.lastIndexOf('/')) : ''));
      };
      for (const item of sel) {
        if (item.type === 'file') {
          const f = db.files.find((x) => x.libraryId === libraryId && x.relPath === item.relPath);
          if (!f) { if (skipMissing) continue; throw err(400, 'File not found in the database: ' + item.relPath); }
          addFile(f); found.push(item);
        } else {
          if (!folderByPath.has(item.relPath)) { if (skipMissing) continue; throw err(400, 'Folder not found in the database: ' + item.relPath); }
          addChain(item.relPath);
          const prefix = item.relPath + '/';
          for (const f of db.files) if (f.libraryId === libraryId && f.relPath.indexOf(prefix) === 0) addFile(f);
          for (const fo of libFolders) if (fo.relPath === item.relPath || fo.relPath.indexOf(prefix) === 0) needFolders.add(fo.relPath);
          found.push(item);
        }
      }
      if (!found.length) { if (skipMissing) continue; throw err(400, 'No files or folders were found in the selection.'); }
      const dirs = Array.from(needFolders).map((rel) => folderByPath.get(rel)).filter(Boolean)
        .map((f) => ({ relPath: f.relPath, parentRel: f.parentRel, name: f.name, depth: f.depth }))
        .sort((a, b) => a.depth - b.depth || a.relPath.localeCompare(b.relPath));
      out.push({
        library: { id: lib.id, slug: lib.slug, name: lib.name, kind: lib.kind, rootPath: lib.rootPath },
        selection: found, dirs, files: Array.from(seenFiles.values()).map((f) => Object.assign({}, f)),
      });
    }
    if (!out.length) throw err(400, 'None of the selected files or folders were found.');
    return out;
  }
  function applyPull(target, originDbSlug, originDbName, group) {
    const origin = group.library;
    let libId = null;
    for (const [id, p] of Object.entries(target.pulls || {})) {
      if (p.originDb === originDbSlug && p.originLibrarySlug === origin.slug) { libId = Number(id); break; }
    }
    let lib = libId ? target.libraries.find((l) => l.id === libId) : null;
    if (!lib) {
      const base = ('pull-' + originDbSlug + '-' + origin.slug).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/-+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70) || 'pull-source';
      let slug = base;
      for (let i = 2; target.libraries.some((l) => l.slug === slug); i++) slug = base + '-' + i;
      lib = {
        id: nextId(target), name: origin.name, slug, kind: origin.kind, source: 'pull', rootPath: origin.rootPath, ocr: false,
        status: 'ready', createdAt: Date.now(), updatedAt: Date.now(), lastScanAt: Date.now(), error: '',
        fileCount: 0, totalBytes: 0, folderCount: 0, textFiles: 0, ocrFiles: 0, handleKey: '', dbFile: '', dbError: '',
      };
      target.libraries.push(lib);
    } else {
      lib.name = origin.name; lib.kind = origin.kind; lib.rootPath = origin.rootPath;
    }
    const folderMap = new Map();
    const dirs = group.dirs.slice().sort((a, b) => a.depth - b.depth || a.relPath.localeCompare(b.relPath));
    for (const d of dirs) folderMap.set(d.relPath, { id: nextId(target), libraryId: lib.id, relPath: d.relPath, parentRel: d.parentRel, name: d.name, depth: d.depth });
    target.folders = target.folders.filter((f) => f.libraryId !== lib.id).concat(Array.from(folderMap.values()));
    const recs = group.files.map((f) => {
      const folderRel = f.relPath.includes('/') ? f.relPath.slice(0, f.relPath.lastIndexOf('/')) : '';
      const rec = Object.assign({}, f, {
        id: nextId(target), libraryId: lib.id, libraryName: lib.name, folderRel,
        folderId: folderMap.has(folderRel) ? folderMap.get(folderRel).id : 0,
      });
      rec.textChars = (rec.text || '').length; rec.note = rec.textNote || '';
      return rec;
    });
    target.files = target.files.filter((f) => f.libraryId !== lib.id).concat(recs);
    lib.status = 'ready'; lib.lastScanAt = Date.now(); lib.updatedAt = Date.now(); lib.error = '';
    lib.fileCount = recs.length; lib.totalBytes = recs.reduce((s, f) => s + (f.size || 0), 0);
    lib.folderCount = folderMap.size; lib.textFiles = recs.filter((f) => (f.text || '').length > 0).length;
    target.pulls = target.pulls || {};
    target.pulls[lib.id] = { originDb: originDbSlug, originDbName, originLibrarySlug: origin.slug, originLibraryName: origin.name, selection: group.selection };
    return { libraryId: lib.id, libraryName: lib.name, files: recs.length };
  }

  /* ---------- browser database save, clear, default ---------- */
  async function saveAll(dbSlug) {
    const { db } = await resolveDb(dbSlug);
    let folderFiles = 0;
    for (const lib of db.libraries) {
      if (lib.source === 'pull') continue;
      const h = await handleForLib(db, lib);
      if (h && await writeDbFile(db, lib, h)) folderFiles++;
    }
    await putDb(db);
    return { ok: true, browser: true, folderFiles, libraries: db.libraries.length };
  }
  async function clearData(dbSlug) {
    const { db } = await resolveDb(dbSlug);
    for (const lib of db.libraries) {
      const h = await handleForLib(db, lib);
      if (!h) continue;
      try {
        const ok = await ensurePerm(h, 'readwrite');
        if (!ok) continue;
        const fh = await h.getFileHandle(lib.dbFile, { create: true });
        const w = await fh.createWritable();
        await w.write(JSON.stringify({ app: 'filecraft', format: 'filecraft-browser-db', version: 1, savedAt: new Date().toISOString(), browserTag: TAG, database: { slug: db.slug, name: db.name }, cleared: true }));
        await w.close();
      } catch (e) { /* keep browser clear */ }
    }
    db.libraries = []; db.files = []; db.folders = []; db.pulls = {};
    for (const key of Array.from(memoryFiles.keys())) if (key.indexOf(db.slug + ':') === 0) memoryFiles.delete(key);
    await putDb(db);
    return { ok: true, cleared: true };
  }
  async function setDefault(slug) {
    const db = await getDb(String(slug || ''));
    if (!db) throw err(404, 'Database not found.');
    lsSet(DEFAULT_KEY, db.slug);
    const { dbs, def } = await ensureDefaultDb();
    return { ok: true, default: db.slug, databases: listDatabaseOut(dbs, def) };
  }

  /* ---------- API router ---------- */
  async function route(input, opts, dbSlug) {
    const u = new URL(String(input || '/'), 'http://browser.local');
    const p = u.pathname;
    const method = String((opts && opts.method) || 'GET').toUpperCase();
    let body = {};
    if (opts && opts.body) {
      try { body = typeof opts.body === 'string' ? JSON.parse(opts.body) : opts.body; }
      catch (e) { throw err(400, 'The request body is not valid JSON.'); }
    }
    const qs = u.searchParams;

    if (p === '/api/health' && method === 'GET') {
      const { db, dbs, def } = await resolveDb(dbSlug);
      return {
        ok: true, app: 'filecraft', browser: true, build: 0,
        database: { slug: db.slug, name: db.name, path: 'Saved in this browser' },
        databases: listDatabaseOut(dbs, def),
        backend: { engine: 'indexeddb', label: 'Browser storage', sqlite: 'IndexedDB', path: 'This browser', schema: 1 },
        ocr: { available: false, engine: null, languages: [], pdf: false },
        text: { plain: true, documents: false, pdf: false },
        suggestions: [],
      };
    }

    if (p === '/api/databases') {
      if (method === 'GET') {
        const { db, dbs, def } = await resolveDb(dbSlug);
        return { current: currentOut(db), databases: listDatabaseOut(dbs, def) };
      }
      if (method === 'POST') {
        const name = String(body.name == null ? '' : body.name).trim();
        if (!name) throw err(400, 'Type a name for the database.');
        if (name.length > 60) throw err(400, 'Keep the database name to 60 characters or less.');
        const { dbs, def } = await ensureDefaultDb();
        const dup = dbs.find((d) => d.name.toLowerCase() === name.toLowerCase());
        if (dup) throw err(409, 'A database named "' + dup.name + '" already exists. Pick it from the list.');
        let base = slugify(name);
        if (base === 'default') base = 'browser-default';
        let slug = base;
        for (let i = 2; dbs.some((d) => d.slug === slug); i++) slug = base + '-' + i;
        const rec = newDbRecord(slug, name);
        await putDb(rec);
        const all = await allDbs();
        return { database: { slug, name, path: 'Saved in this browser' }, current: currentOut(rec), databases: listDatabaseOut(all, def) };
      }
      throw err(405, 'Method not allowed.');
    }

    const dbm = /^\/api\/databases\/([a-z0-9][a-z0-9-]{0,39})$/.exec(p);
    if (dbm) {
      const slug = dbm[1];
      const { db, dbs, def } = await resolveDb(dbSlug);
      if (method === 'PATCH') {
        const target = dbs.find((d) => d.slug === slug);
        if (!target) throw err(404, 'Database not found.');
        const name = String(body.name == null ? '' : body.name).trim();
        if (!name) throw err(400, 'Type a name for the database.');
        if (name.length > 60) throw err(400, 'Keep the database name to 60 characters or less.');
        const dup = dbs.find((d) => d.slug !== slug && d.name.toLowerCase() === name.toLowerCase());
        if (dup) throw err(409, 'A database named "' + dup.name + '" already exists. Pick it from the list.');
        target.name = name;
        await putDb(target);
        const all = await allDbs();
        return { ok: true, database: { slug, name, path: 'Saved in this browser' }, current: currentOut(db), databases: listDatabaseOut(all, def) };
      }
      if (method === 'DELETE') {
        if (slug === def) throw err(400, 'The default database cannot be removed. Set another database as the default first.');
        const target = dbs.find((d) => d.slug === slug);
        if (!target) throw err(404, 'Database not found.');
        await deleteDbRecord(slug);
        for (const key of Array.from(handles.keys())) if (key.indexOf(slug + ':') === 0) { handles.delete(key); try { await deleteHandleRec(key); } catch (e) { /* ignore */ } }
        for (const key of Array.from(memoryFiles.keys())) if (key.indexOf(slug + ':') === 0) memoryFiles.delete(key);
        const all = await allDbs();
        return { ok: true, removed: target.name, current: currentOut(db), databases: listDatabaseOut(all, def), switched: db.slug === slug };
      }
      throw err(405, 'Method not allowed.');
    }

    if (p === '/api/libraries') {
      const { db } = await resolveDb(dbSlug);
      if (method === 'GET') return { libraries: db.libraries.map((l) => libOut(db, l)) };
      throw err(405, 'Add a folder from the page in this browser mode.');
    }

    if (p === '/api/pull' && method === 'POST') {
      const { db } = await resolveDb(dbSlug);
      const to = String(body.to || '').trim();
      const items = Array.isArray(body.items) ? body.items : [];
      if (!items.length) throw err(400, 'Select at least one file or folder.');
      if (!to) throw err(400, 'Pick a database to store the selected items in.');
      if (to === db.slug) throw err(400, 'The selected items are already in "' + db.name + '". Pick another database.');
      const target = await getDb(to);
      if (!target) throw err(404, 'Database not found: ' + to);
      const groups = collectSelection(db, items, false);
      const results = [];
      for (const fresh of groups) {
        let group = fresh;
        let oldLink = null;
        for (const p2 of Object.values(target.pulls || {})) {
          if (p2.originDb === db.slug && p2.originLibrarySlug === fresh.library.slug) { oldLink = p2; break; }
        }
        if (oldLink && oldLink.selection && oldLink.selection.length) {
          const seen = new Set(), merged = [];
          for (const it of oldLink.selection.concat(fresh.selection)) {
            if (!it || (it.type !== 'file' && it.type !== 'folder') || !it.relPath) continue;
            const k = it.type + '|' + it.relPath;
            if (seen.has(k)) continue;
            seen.add(k); merged.push({ type: it.type, relPath: it.relPath });
          }
          group = collectSelection(db, merged.map((it) => ({ libraryId: fresh.library.id, type: it.type, relPath: it.relPath })), false)[0];
        }
        results.push(applyPull(target, db.slug, db.name, group));
      }
      await putDb(target);
      const { dbs, def } = await ensureDefaultDb();
      return { ok: true, from: currentOut(db), to: { slug: target.slug, name: target.name }, results, totalFiles: results.reduce((s, r) => s + r.files, 0), databases: listDatabaseOut(dbs, def) };
    }

    if (p === '/api/search' && method === 'GET') {
      const { db } = await resolveDb(dbSlug);
      return search(db, { q: qs.get('q') || '', mode: qs.get('mode') || 'all', library: qs.get('library') || '', kind: qs.get('kind') || '', sort: qs.get('sort') || 'relevance', limit: qs.get('limit') || 40, offset: qs.get('offset') || 0 });
    }
    if (p === '/api/storage' && method === 'GET') {
      const { db } = await resolveDb(dbSlug);
      const lid = qs.get('library') ? Number(qs.get('library')) : null;
      if (lid && !db.libraries.some((l) => l.id === lid)) throw err(404, 'Source not found.');
      return storage(db, lid);
    }

    const fm = /^\/api\/files\/(\d+)(?:\/(text))?$/.exec(p);
    if (fm && method === 'GET') {
      const { db } = await resolveDb(dbSlug);
      const f = db.files.find((x) => x.id === Number(fm[1]));
      if (!f) throw err(404, 'File not found in the catalog.');
      const o = fileOut(db, f);
      if (fm[2] === 'text') return { id: o.id, name: o.name, libraryName: o.libraryName, relPath: o.relPath, text: f.text || '', textSource: f.textSource, textState: f.textState, textChars: o.textChars, ocr: false, note: o.note };
      return o;
    }

    const lm = /^\/api\/libraries\/(\d+)(?:\/([a-z]+))?$/.exec(p);
    if (lm) {
      const { db } = await resolveDb(dbSlug);
      const id = Number(lm[1]);
      const sub = lm[2] || '';
      const lib = db.libraries.find((l) => l.id === id);
      if (!lib) throw err(404, 'Source not found.');
      if (!sub) {
        if (method === 'GET') return { library: libOut(db, lib) };
        if (method === 'DELETE') {
          const name = lib.name;
          db.libraries = db.libraries.filter((l) => l.id !== id);
          db.files = db.files.filter((f) => f.libraryId !== id);
          db.folders = db.folders.filter((f) => f.libraryId !== id);
          if (db.pulls) delete db.pulls[id];
          if (lib.handleKey) { handles.delete(lib.handleKey); try { await deleteHandleRec(lib.handleKey); } catch (e) { /* ignore */ } }
          memoryFiles.delete(db.slug + ':' + id);
          await putDb(db);
          return { ok: true, removed: name, keptFiles: true };
        }
        throw err(405, 'Method not allowed.');
      }
      if (sub === 'rescan' && method === 'POST') {
        if (lib.source === 'pull') throw err(400, 'This source is pulled from another database. Press Pull again to refresh it.');
        return { library: await rescanLibrary(db, lib) };
      }
      if (sub === 'pull' && method === 'POST') {
        const link = db.pulls && db.pulls[id];
        if (!link) throw err(400, 'This source is not pulled from another database.');
        const origin = await getDb(link.originDb);
        if (!origin) throw err(404, 'The database "' + link.originDbName + '" no longer exists. The stored copy stays in this database.');
        const originLib = origin.libraries.find((l) => l.slug === link.originLibrarySlug);
        if (!originLib) throw err(404, 'The source "' + link.originLibraryName + '" no longer exists in "' + link.originDbName + '". The stored copy stays in this database.');
        const items = (link.selection || []).map((it) => ({ libraryId: originLib.id, type: it.type, relPath: it.relPath }));
        if (!items.length) throw err(400, 'This pulled source has no stored selection.');
        const groups = collectSelection(origin, items, true);
        const result = applyPull(db, origin.slug, origin.name, groups[0]);
        await putDb(db);
        return { ok: true, library: libOut(db, lib), from: { slug: origin.slug, name: origin.name }, files: result.files, libraryName: result.libraryName, libraryId: result.libraryId };
      }
      if (sub === 'browse' && method === 'GET') {
        const out = browse(db, lib, qs.get('path') || '', qs.get('limit') || 200, qs.get('offset') || 0);
        if (!out) throw err(404, 'Folder not found in this source. Scan the source again.');
        return out;
      }
      if (sub === 'storage' && method === 'GET') return storage(db, id);
      throw err(404, 'Not found.');
    }
    throw err(404, 'Not found.');
  }

  async function api(input, opts, dbSlug) {
    try { return await route(input, opts, dbSlug); }
    catch (e) { if (e && typeof e.status !== 'number') e.status = 500; throw e; }
  }

  window.FileCraftBrowser = {
    api, readFile, addFolderFromHandle, addFolderFromFiles, exportFile,
    saveAll, clearData, setDefault,
    defaultSlug: () => lsGet(DEFAULT_KEY, ''),
    tag: () => TAG,
  };
})();
